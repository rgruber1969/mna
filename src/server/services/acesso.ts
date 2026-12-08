import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { auth, SESSAO_DURACAO_MAXIMA_S } from "@/server/auth/auth";
import { banco, comTenant } from "@/server/db/cliente";
import {
  aceiteDeTermos,
  chaveApi,
  chaveDeAcesso,
  eventoAuditoria,
  eventoPlataforma,
  sessao,
  tenant,
  usuario as usuarioTabela,
  vinculoTenant,
} from "@/server/db/esquema";
import { resolverArea } from "@/server/enderecos";
import { exigidosPorPerfil } from "./exigencia-2fa";
import { foraDaRede } from "./rede-do-escritorio";
import { termosExigidos, VERSAO_DOS_TERMOS } from "@/config/termos";
import { enderecoDaFoto } from "./foto-da-conta";
import { enderecoDaImagem } from "@/config/marca";
import { entradaDeDesenvolvimentoLigada, hostLocal } from "@/server/auth/entrada-de-desenvolvimento";
import {
  consumirLimite,
  devolverNoLimite,
  ipDoPedido,
  zerarLimite,
  type RegraDeLimite,
} from "./limite-de-uso";

/**
 * Acesso e sessão (ADR-0011, ADR-0019; docs/projeto/autenticacao-e-sessao.md).
 * Toda tela e rota protegida obtém o acesso por `obterAcesso`, que confere:
 * área do endereço, área gravada na sessão, duração máxima, sessão única por
 * endereço e vínculo/papel ainda válidos.
 */

export type UsuarioDoAcesso = {
  id: string;
  nome: string;
  email: string;
  temAutenticador: boolean;
  temPasskey: boolean;
  /** Tem algum segundo fator configurado (autenticador ou passkey). */
  doisFatoresAtivo: boolean;
  /** Endereço da foto da conta, se houver (foto-da-conta.ts). */
  foto?: string | null;
  /** Tema da interface (claro, escuro ou igual ao sistema). */
  tema?: "claro" | "escuro" | "sistema";
  /** Menu lateral no tema oposto ao da tela. */
  menuInvertido?: boolean;
};
export type TenantDoAcesso = {
  id: string;
  slug: string;
  nome: string;
  exigeDoisFatoresDeTodos: boolean;
  modoPermissoes: "perfil" | "usuario";
  /** Nome mostrado nas telas (de exibição, ou o do cadastro) e logo (white label). */
  nomeExibido: string;
  logo: string | null;
};

export type Acesso =
  | { area: "console"; usuario: UsuarioDoAcesso; sessaoId: string; segundoFatorNaSessao: boolean }
  | {
      area: "tenant";
      tenant: TenantDoAcesso;
      usuario: UsuarioDoAcesso;
      administrador: boolean;
      /** 2FA exigido desta pessoa neste tenant (as regras se somam). */
      exigeDoisFatores: boolean;
      /**
       * Fora da rede do escritório (ADR-0033): perfil marcado e endereço fora da lista.
       * Guarda o endereço visto (para a tela de aviso); nada do tenant pode ser usado.
       */
      foraDaRede?: { ip: string | null };
      /** Ainda não aceitou a versão atual dos termos de uso (src/config/termos.ts). */
      termosPendentes?: true;
      sessaoId: string;
      segundoFatorNaSessao: boolean;
    };

export type AcessoTenant = Extract<Acesso, { area: "tenant" }>;

export class AcessoNegado extends Error {
  constructor() {
    super("erros.acessoNegado"); // chave das mensagens (erros.json); nunca mostrada como frase
  }
}

/** Chave da mensagem única para falhas de login: não revela se a conta existe (ADR-0019, regra 5). */
export const ERRO_LOGIN = "acesso.erros.loginInvalido";

export function gerarToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashDoToken(token) };
}

export function hashDoToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Tenant ativo pelo endereço. Tenant suspenso conta como inexistente para
 * sessão e convites (perfis-e-permissoes.md, "Suspensão do tenant").
 */
export async function tenantPorSlug(slug: string): Promise<TenantDoAcesso | null> {
  const [t] = await banco()
    .select({
      id: tenant.id,
      slug: tenant.slug,
      nome: tenant.nome,
      exigeDoisFatoresDeTodos: tenant.exigeDoisFatoresDeTodos,
      modoPermissoes: tenant.modoPermissoes,
      nomeExibicao: tenant.nomeExibicao,
      logoClaro: tenant.logoClaro,
    })
    .from(tenant)
    .where(and(eq(tenant.slug, slug), isNull(tenant.suspensoEm)));
  if (!t) return null;
  const { nomeExibicao, logoClaro, ...resto } = t;
  return { ...resto, nomeExibido: nomeExibicao || t.nome, logo: enderecoDaImagem(t.id, logoClaro) };
}

/** Para a tela de entrada: o endereço é de um tenant suspenso? */
export async function tenantSuspenso(slug: string): Promise<boolean> {
  const [t] = await banco()
    .select({ suspensoEm: tenant.suspensoEm })
    .from(tenant)
    .where(eq(tenant.slug, slug));
  return Boolean(t?.suspensoEm);
}

async function revogarSessao(id: string): Promise<void> {
  await banco().delete(sessao).where(eq(sessao.id, id));
}

/** Prefixo das chaves de API (identifica o tipo do segredo; sem o nome do produto). */
export const PREFIXO_DA_CHAVE = "chv_";

/**
 * Acesso por chave de API (ADR-0013, regra 11): só no endereço do tenant da
 * chave (ADR-0011), chave não revogada nem vencida e usuário de serviço com
 * vínculo ativo. Age como esse usuário, com o perfil dele.
 */
/**
 * Acesso em nome de um usuário para o servidor de edição de documentos
 * (ADR-0026): só depois de conferido o token assinado que a própria aplicação
 * emitiu ao abrir o editor. Exatamente as permissões do usuário que abriu o
 * editor; o vínculo precisa estar ativo.
 */
export async function acessoDoEditorDeDocumentos(
  tenantId: string,
  usuarioId: string,
): Promise<AcessoTenant | null> {
  const [slug] = await banco().select({ slug: tenant.slug }).from(tenant).where(eq(tenant.id, tenantId));
  const t = slug ? await tenantPorSlug(slug.slug) : null;
  if (!t) return null;
  const [u] = await comTenant(t.id, (tx) =>
    tx
      .select({
        nome: usuarioTabela.name,
        email: usuarioTabela.email,
        vinculo: vinculoTenant.situacao,
        administrador: vinculoTenant.administrador,
      })
      .from(usuarioTabela)
      .innerJoin(
        vinculoTenant,
        and(eq(vinculoTenant.usuarioId, usuarioTabela.id), eq(vinculoTenant.tenantId, t.id)),
      )
      .where(eq(usuarioTabela.id, usuarioId)),
  );
  if (!u || u.vinculo !== "ativo") return null;
  return {
    area: "tenant",
    tenant: t,
    usuario: {
      id: usuarioId,
      nome: u.nome,
      email: u.email,
      temAutenticador: false,
      temPasskey: false,
      doisFatoresAtivo: true,
    },
    administrador: u.administrador,
    exigeDoisFatores: false,
    sessaoId: `editor:${usuarioId}`,
    segundoFatorNaSessao: true,
  };
}

async function acessoPorChave(t: TenantDoAcesso, segredo: string): Promise<AcessoTenant | null> {
  const hash = hashDoToken(segredo);
  const [c] = await comTenant(t.id, (tx) =>
    tx
      .select({
        id: chaveApi.id,
        usuarioId: chaveApi.usuarioId,
        nome: usuarioTabela.name,
        email: usuarioTabela.email,
        expiraEm: chaveApi.expiraEm,
        revogadaEm: chaveApi.revogadaEm,
        ultimoUsoEm: chaveApi.ultimoUsoEm,
        vinculo: vinculoTenant.situacao,
      })
      .from(chaveApi)
      .innerJoin(usuarioTabela, eq(usuarioTabela.id, chaveApi.usuarioId))
      .innerJoin(
        vinculoTenant,
        and(eq(vinculoTenant.usuarioId, chaveApi.usuarioId), eq(vinculoTenant.tenantId, chaveApi.tenantId)),
      )
      .where(eq(chaveApi.hash, hash)),
  );
  if (!c || c.revogadaEm || c.vinculo !== "ativo") return null;
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  if (c.expiraEm && c.expiraEm < hoje) return null;
  // Último uso: no máximo uma gravação a cada 5 minutos.
  if (!c.ultimoUsoEm || Date.now() - c.ultimoUsoEm.getTime() > 5 * 60_000)
    await comTenant(t.id, (tx) =>
      tx.update(chaveApi).set({ ultimoUsoEm: new Date() }).where(eq(chaveApi.id, c.id)),
    );
  return {
    area: "tenant",
    tenant: t,
    usuario: {
      id: c.usuarioId,
      nome: c.nome,
      email: c.email,
      temAutenticador: false,
      temPasskey: false,
      doisFatoresAtivo: false,
    },
    administrador: false,
    exigeDoisFatores: false,
    sessaoId: `chave:${c.id}`,
    segundoFatorNaSessao: true,
  };
}

export async function obterAcesso(headers: Headers): Promise<Acesso | null> {
  const area = resolverArea(headers.get("host"));
  if (area.tipo !== "console" && area.tipo !== "tenant") return null;

  // Chave de API no cabeçalho Authorization (sistemas e integrações).
  const autorizacao = headers.get("authorization");
  if (autorizacao?.startsWith(`Bearer ${PREFIXO_DA_CHAVE}`)) {
    if (area.tipo !== "tenant") return null;
    const t = await tenantPorSlug(area.slug);
    const porChave = t ? await acessoPorChave(t, autorizacao.slice("Bearer ".length)) : null;
    // Lista de IPs do escritório (ADR-0033): fora da rede, a chave não vale.
    if (porChave && (await foraDaRede(porChave.tenant.id, porChave.usuario.id, ipDoPedido(headers))))
      return null;
    return porChave;
  }

  const atual = await auth.api.getSession({ headers });
  if (!atual) return null;
  const { session: s, user: u } = atual;

  // Regra 7: a sessão só vale na área onde nasceu.
  const t = area.tipo === "tenant" ? await tenantPorSlug(area.slug) : null;
  const areaEsperada = area.tipo === "console" ? "console" : t ? `tenant:${t.id}` : null;
  if (!areaEsperada || s.area !== areaEsperada) return null;

  // Duração máxima (8 h), independentemente do uso.
  if (Date.now() - new Date(s.createdAt).getTime() > SESSAO_DURACAO_MAXIMA_S * 1000) {
    await revogarSessao(s.id);
    return null;
  }

  // Regra 8: só a sessão mais recente do usuário neste endereço vale.
  const [maisRecente] = await banco()
    .select({ id: sessao.id })
    .from(sessao)
    .where(and(eq(sessao.userId, u.id), eq(sessao.area, s.area)))
    .orderBy(desc(sessao.createdAt))
    .limit(1);
  if (maisRecente?.id !== s.id) {
    await revogarSessao(s.id);
    return null;
  }

  const [chave] = await banco()
    .select({ id: chaveDeAcesso.id })
    .from(chaveDeAcesso)
    .where(eq(chaveDeAcesso.userId, u.id))
    .limit(1);
  const temAutenticador = Boolean(u.twoFactorEnabled);
  const [preferencias] = await banco()
    .select({ tema: usuarioTabela.tema, menuInvertido: usuarioTabela.menuInvertido })
    .from(usuarioTabela)
    .where(eq(usuarioTabela.id, u.id));
  const usuario: UsuarioDoAcesso = {
    id: u.id,
    nome: u.name,
    email: u.email,
    temAutenticador,
    temPasskey: Boolean(chave),
    doisFatoresAtivo: temAutenticador || Boolean(chave),
    foto: enderecoDaFoto(u.id, u.image),
    tema: preferencias?.tema ?? "claro",
    menuInvertido: preferencias?.menuInvertido ?? false,
  };
  const segundoFatorNaSessao = Boolean(s.segundoFator);

  if (area.tipo === "console") {
    if (u.papelPlataforma !== "admin") return null;
    return { area: "console", usuario, sessaoId: s.id, segundoFatorNaSessao };
  }

  const [v] = await comTenant(t!.id, async (tx) => {
    const vinculos = await tx
      .select({ administrador: vinculoTenant.administrador, exige: vinculoTenant.exigeDoisFatores })
      .from(vinculoTenant)
      .where(and(eq(vinculoTenant.usuarioId, u.id), eq(vinculoTenant.situacao, "ativo")));
    const porPerfil = vinculos.length > 0 && (await exigidosPorPerfil(tx, [u.id])).has(u.id);
    const termosPendentes = vinculos.length > 0 && !(await aceitouTermos(tx, u.id));
    return vinculos.map((x) => ({ ...x, porPerfil, termosPendentes }));
  });
  if (!v) {
    await revogarSessao(s.id);
    return null;
  }
  return {
    area: "tenant",
    tenant: t!,
    usuario,
    administrador: v.administrador,
    // Regras somadas: administrador sempre, todos do tenant, perfil ou marcação individual.
    exigeDoisFatores: v.administrador || t!.exigeDoisFatoresDeTodos || v.porPerfil || v.exige,
    sessaoId: s.id,
    segundoFatorNaSessao,
    ...((await foraDaRede(t!.id, u.id, ipDoPedido(headers)))
      ? { foraDaRede: { ip: ipDoPedido(headers) } }
      : {}),
    ...(v.termosPendentes ? { termosPendentes: true as const } : {}),
  };
}

/** A pessoa já aceitou a versão atual dos termos neste tenant? (na transação do tenant). */
export async function aceitouTermos(
  tx: Parameters<Parameters<typeof comTenant>[1]>[0],
  usuarioId: string,
): Promise<boolean> {
  if (!termosExigidos()) return true;
  const [a] = await tx
    .select({ id: aceiteDeTermos.id })
    .from(aceiteDeTermos)
    .where(and(eq(aceiteDeTermos.usuarioId, usuarioId), eq(aceiteDeTermos.versao, VERSAO_DOS_TERMOS)))
    .limit(1);
  return Boolean(a);
}

/**
 * O que falta para a pessoa usar o tenant quando o 2FA é exigido dela:
 * configurar um fator, ou entrar de novo com dois fatores.
 */
export function pendenciaDeDoisFatores(acesso: Acesso): "configurar" | "reentrar" | null {
  const exige = acesso.area === "console" || acesso.exigeDoisFatores;
  if (!exige) return null;
  if (!acesso.usuario.doisFatoresAtivo) return "configurar";
  return acesso.segundoFatorNaSessao ? null : "reentrar";
}

/** Acesso de tenant em dia com a exigência de 2FA. Toda operação de tenant passa por aqui. */
export function exigirTenant(acesso: Acesso | null): AcessoTenant {
  if (
    acesso?.area !== "tenant" ||
    pendenciaDeDoisFatores(acesso) ||
    acesso.foraDaRede ||
    acesso.termosPendentes
  )
    throw new AcessoNegado();
  return acesso;
}

/** Administrador do tenant (sempre com sessão de dois fatores). */
export function exigirAdministrador(acesso: Acesso | null): AcessoTenant {
  const a = exigirTenant(acesso);
  if (!a.administrador) throw new AcessoNegado();
  return a;
}

/**
 * Quem já tem um fator só cadastra outro numa sessão aberta com dois fatores;
 * senão, quem descobrisse só a senha cadastraria a própria passkey.
 */
async function podeCadastrarFator(headers: Headers): Promise<boolean> {
  const a = await obterAcesso(headers);
  return Boolean(a && (!a.usuario.doisFatoresAtivo || a.segundoFatorNaSessao));
}

const ENTRE_COM_DOIS_FATORES = "acesso.erros.entreComDoisFatores";

// --- Login, segundo fator e saída ------------------------------------------

/** Erros dos serviços são chaves das mensagens (ADR-0020); as ações os traduzem. */
export type ResultadoLogin =
  | { etapa: "concluido" }
  | { etapa: "dois-fatores" }
  | { erro: string; parametros?: Record<string, string | number> };

export async function registrarEntrada(headers: Headers, usuarioId: string, metodo: string): Promise<void> {
  await registrarEventoDeAcesso(headers, usuarioId, "sessao.entrada", { metodo });
}

/** Evento de acesso na auditoria do endereço (console ou tenant). */
export async function registrarEventoDeAcesso(
  headers: Headers,
  usuarioId: string,
  tipo: string,
  detalhes: Record<string, string | number | boolean | null>,
): Promise<void> {
  const area = resolverArea(headers.get("host"));
  if (area.tipo === "console") {
    await banco().insert(eventoPlataforma).values({ tipo, atorId: usuarioId, detalhes });
  } else if (area.tipo === "tenant") {
    const t = await tenantPorSlug(area.slug);
    if (t)
      await comTenant(t.id, (tx) =>
        tx.insert(eventoAuditoria).values({ tenantId: t.id, tipo, atorId: usuarioId, detalhes }),
      );
  }
}

// --- Limite de tentativas (revisão de segurança 2026-12, A1) -----------------

/** Mensagem única de bloqueio: não diz se a conta existe (o limite conta igual nos dois casos). */
export const MUITAS_TENTATIVAS = "acesso.erros.muitasTentativas";

export type MotivoDoLimite = "senha" | "link" | "senha_esquecida" | "link_uso" | "confirmacao";

/**
 * Máximo e janela (segundos) de cada regra. Senha: na prática conta só as
 * falhas (a tentativa certa é devolvida), por IP + conta, pela conta em
 * qualquer endereço (NIST 800-63B 5.2.2: bem abaixo de 100 falhas) e por IP
 * (password spraying). Pedidos de link e de senha: contam todos os pedidos
 * (inundação da caixa e da cota de e-mail).
 */
const POLITICAS: Record<
  MotivoDoLimite,
  { ipConta?: [number, number]; conta?: [number, number]; ip: [number, number] }
> = {
  senha: { ipConta: [5, 15 * 60], conta: [30, 60 * 60], ip: [100, 15 * 60] },
  link: { ipConta: [3, 15 * 60], conta: [6, 60 * 60], ip: [30, 15 * 60] },
  senha_esquecida: { ipConta: [3, 15 * 60], conta: [6, 60 * 60], ip: [30, 15 * 60] },
  link_uso: { ip: [20, 15 * 60] },
  // Confirmação de operação sensível (confirmacao-recente.ts): só as falhas contam.
  confirmacao: { ipConta: [5, 15 * 60], conta: [10, 60 * 60], ip: [50, 15 * 60] },
};

async function tenantDoPedido(headers: Headers): Promise<string | null> {
  const area = resolverArea(headers.get("host"));
  return area.tipo === "tenant" ? ((await tenantPorSlug(area.slug))?.id ?? null) : null;
}

async function regrasDeAcesso(
  motivo: MotivoDoLimite,
  headers: Headers,
  email: string | null,
): Promise<RegraDeLimite[]> {
  const p = POLITICAS[motivo];
  const tenantId = await tenantDoPedido(headers);
  const ip = ipDoPedido(headers);
  const conta = email?.trim().toLowerCase() || null;
  const regras: RegraDeLimite[] = [];
  if (ip) regras.push({ partes: [motivo + ":ip", ip], maximo: p.ip[0], janelaS: p.ip[1], tenantId });
  if (ip && conta && p.ipConta)
    regras.push({
      partes: [motivo + ":ip+conta", ip, conta],
      maximo: p.ipConta[0],
      janelaS: p.ipConta[1],
      tenantId,
    });
  // A conta é única entre os endereços (ADR-0019): esta regra é global.
  if (conta && p.conta)
    regras.push({
      partes: [motivo + ":conta", conta],
      maximo: p.conta[0],
      janelaS: p.conta[1],
      tenantId: null,
    });
  return regras;
}

/**
 * Conta a tentativa e diz se ela está bloqueada. No bloqueio, grava a
 * auditoria (uma vez por janela e por conta/IP), sem e-mail nem IP em claro:
 * só o motivo e, se a conta existe, o id dela como alvo.
 */
export async function tentativaDeAcesso(
  motivo: MotivoDoLimite,
  headers: Headers,
  email: string | null,
): Promise<{ bloqueado: boolean; regras: RegraDeLimite[] }> {
  const regras = await regrasDeAcesso(motivo, headers, email);
  const r = await consumirLimite(regras);
  if (r.bloqueado) {
    const ultima = regras[regras.length - 1]!;
    const ja = await consumirLimite([{ ...ultima, partes: ["auditado", ...ultima.partes], maximo: 1 }]);
    if (!ja.bloqueado) await auditarBloqueio(motivo, headers, email).catch(() => undefined);
  }
  return { bloqueado: r.bloqueado, regras };
}

/**
 * Senha trocada por "Esqueci minha senha" (quem trocou provou que recebe os
 * e-mails da conta): apaga as falhas de senha da conta e deste endereço, e o
 * bloqueio acaba na hora. A regra só por IP (password spraying) continua.
 */
export async function zerarFalhasDeSenha(headers: Headers, email: string): Promise<void> {
  const regras = (await regrasDeAcesso("senha", headers, email)).filter((r) => r.partes[0] !== "senha:ip");
  await zerarLimite(regras).catch(() => undefined);
}

/** A tentativa deu certo: não conta como falha. */
export const tentativaCerta = (regras: RegraDeLimite[]) => devolverNoLimite(regras).catch(() => undefined);

async function auditarBloqueio(
  motivo: MotivoDoLimite,
  headers: Headers,
  email: string | null,
): Promise<void> {
  const [u] = email
    ? await banco()
        .select({ id: usuarioTabela.id })
        .from(usuarioTabela)
        .where(eq(usuarioTabela.email, email.trim().toLowerCase()))
    : [];
  const evento = {
    tipo: "acesso.bloqueado",
    alvoTipo: u ? "usuario" : null,
    alvoId: u?.id ?? null,
    detalhes: { motivo },
  };
  const area = resolverArea(headers.get("host"));
  if (area.tipo === "console") await banco().insert(eventoPlataforma).values(evento);
  else if (area.tipo === "tenant") {
    const tenantId = await tenantDoPedido(headers);
    if (tenantId)
      await comTenant(tenantId, (tx) => tx.insert(eventoAuditoria).values({ ...evento, tenantId }));
  }
}

export async function entrar(
  dados: { email: string; senha: string },
  headers: Headers,
): Promise<ResultadoLogin> {
  const email = dados.email.trim().toLowerCase();
  const limite = await tentativaDeAcesso("senha", headers, email);
  if (limite.bloqueado) return { erro: MUITAS_TENTATIVAS };
  try {
    const r = await auth.api.signInEmail({ body: { email, password: dados.senha }, headers });
    await tentativaCerta(limite.regras);
    if ("twoFactorRedirect" in r && r.twoFactorRedirect) return { etapa: "dois-fatores" };
    if ("user" in r && r.user) await registrarEntrada(headers, r.user.id, "senha");
    return { etapa: "concluido" };
  } catch {
    return { erro: ERRO_LOGIN };
  }
}

/** Mostrar a entrada só com e-mail neste endereço? (travas em entrada-de-desenvolvimento.ts) */
export function entradaDeDesenvolvimentoDisponivel(headers: Headers): boolean {
  return entradaDeDesenvolvimentoLigada() && hostLocal(headers.get("host"));
}

/**
 * Entrada de desenvolvimento: só e-mail (autenticacao-e-sessao.md). O
 * endpoint recusa se as três travas não estiverem satisfeitas.
 */
export async function entrarSoComEmail(email: string, headers: Headers): Promise<ResultadoLogin> {
  try {
    const r = await auth.api.entrarSoComEmail({ body: { email }, headers });
    if (!r.ok || !r.usuarioId) return { erro: ERRO_LOGIN };
    await registrarEntrada(headers, r.usuarioId, "desenvolvimento-so-email");
    return { etapa: "concluido" };
  } catch {
    return { erro: ERRO_LOGIN };
  }
}

export async function verificarSegundoFator(
  dados: { codigo: string; recuperacao?: boolean },
  headers: Headers,
): Promise<ResultadoLogin> {
  try {
    const codigo = dados.codigo.replace(/\s/g, "");
    const r = dados.recuperacao
      ? await auth.api.verifyBackupCode({ body: { code: codigo }, headers })
      : await auth.api.verifyTOTP({ body: { code: codigo }, headers });
    await registrarEntrada(
      headers,
      r.user.id,
      dados.recuperacao ? "senha+recuperacao" : "senha+autenticador",
    );
    return { etapa: "concluido" };
  } catch {
    return { erro: "acesso.erros.codigoInvalido" };
  }
}

export async function sair(headers: Headers): Promise<void> {
  try {
    await auth.api.signOut({ headers });
  } catch {
    // Sessão já encerrada: nada a fazer.
  }
}

// --- Configuração do aplicativo autenticador --------------------------------

export async function iniciarAutenticador(
  senha: string,
  headers: Headers,
): Promise<{ uri: string; codigosRecuperacao: string[] } | { erro: string }> {
  if (!(await podeCadastrarFator(headers))) return { erro: ENTRE_COM_DOIS_FATORES };
  try {
    const r = await auth.api.enableTwoFactor({ body: { password: senha }, headers });
    if (r.method !== "totp") return { erro: "acesso.erros.metodoNaoSuportado" };
    return { uri: r.totpURI, codigosRecuperacao: r.backupCodes };
  } catch {
    return { erro: "acesso.erros.senhaIncorreta" };
  }
}

export async function confirmarAutenticador(
  codigo: string,
  headers: Headers,
): Promise<{ ok: true } | { erro: string }> {
  try {
    const r = await auth.api.verifyTOTP({ body: { code: codigo.replace(/\s/g, "") }, headers });
    await registrarEntrada(headers, r.user.id, "autenticador-configurado");
    return { ok: true };
  } catch {
    return { erro: "acesso.erros.codigoDoAutenticadorInvalido" };
  }
}

// --- Link mágico (política 1A: substitui só a senha) --------------------------

/** Pede o link. A resposta é sempre a mesma, exista a conta ou não (ADR-0019, regra 5). */
export async function pedirLinkMagico(email: string, headers: Headers): Promise<{ ok: true }> {
  // Bloqueado: a resposta é a mesma, só não envia (A1).
  if ((await tentativaDeAcesso("link", headers, email)).bloqueado) return { ok: true };
  try {
    await auth.api.signInMagicLink({ body: { email: email.trim().toLowerCase() }, headers });
  } catch {
    // Mesmo resultado para quem não tem conta ou acesso.
  }
  return { ok: true };
}

/** Usa o link. Quem tem autenticador segue para o código (etapa "dois-fatores"). */
export async function entrarComLinkMagico(token: string, headers: Headers): Promise<ResultadoLogin> {
  const limite = await tentativaDeAcesso("link_uso", headers, null);
  if (limite.bloqueado) return { erro: MUITAS_TENTATIVAS };
  try {
    const r = (await auth.api.magicLinkVerify({ query: { token }, headers })) as {
      twoFactorRedirect?: boolean;
      user?: { id: string };
    };
    await tentativaCerta(limite.regras);
    if (r.twoFactorRedirect) return { etapa: "dois-fatores" };
    if (r.user) await registrarEntrada(headers, r.user.id, "link");
    return { etapa: "concluido" };
  } catch {
    return { erro: "acesso.erros.linkInvalido" };
  }
}

// --- Passkeys (política 2A: login completo, já com dois fatores) -----------------

export type OpcoesWebAuthn = Record<string, unknown>;

export async function opcoesParaCriarPasskey(headers: Headers): Promise<OpcoesWebAuthn | { erro: string }> {
  if (!(await podeCadastrarFator(headers))) return { erro: ENTRE_COM_DOIS_FATORES };
  try {
    return (await auth.api.generatePasskeyRegistrationOptions({ headers })) as unknown as OpcoesWebAuthn;
  } catch {
    return { erro: "acesso.erros.passkeyNaoIniciouCadastro" };
  }
}

export async function salvarPasskey(
  resposta: unknown,
  nome: string,
  headers: Headers,
): Promise<{ ok: true } | { erro: string }> {
  try {
    const r = await auth.api.verifyPasskeyRegistration({
      body: { response: resposta as never, name: nome.trim().slice(0, 60) || undefined },
      headers,
    });
    const usuarioId = (r as { passkey?: { userId?: string } }).passkey?.userId;
    if (usuarioId) await registrarEntrada(headers, usuarioId, "passkey-cadastrada");
    return { ok: true };
  } catch {
    return { erro: "acesso.erros.passkeyNaoCadastrada" };
  }
}

export async function opcoesParaEntrarComPasskey(
  headers: Headers,
): Promise<OpcoesWebAuthn | { erro: string }> {
  try {
    return (await auth.api.generatePasskeyAuthenticationOptions({ headers })) as unknown as OpcoesWebAuthn;
  } catch {
    return { erro: "acesso.erros.passkeyNaoIniciouLogin" };
  }
}

export async function entrarComPasskey(resposta: unknown, headers: Headers): Promise<ResultadoLogin> {
  try {
    const r = await auth.api.verifyPasskeyAuthentication({ body: { response: resposta as never }, headers });
    await registrarEntrada(headers, r.user.id, "passkey");
    return { etapa: "concluido" };
  } catch {
    return { erro: "acesso.erros.passkeyNaoReconhecida" };
  }
}

/** Acesso de outra pessoa do tenant, para tarefas em segundo plano conferirem o que ela vê. */
export function acessoDeOutraPessoa(
  t: TenantDoAcesso,
  u: { usuarioId: string; nome: string; email: string; administrador: boolean },
): AcessoTenant {
  return {
    area: "tenant",
    tenant: t,
    usuario: {
      id: u.usuarioId,
      nome: u.nome,
      email: u.email,
      temAutenticador: false,
      temPasskey: false,
      doisFatoresAtivo: false,
    },
    administrador: u.administrador,
    exigeDoisFatores: false,
    sessaoId: "",
    segundoFatorNaSessao: false,
  };
}

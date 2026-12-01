import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { auth, SENHA_TAMANHO_MINIMO, type ProvedorSocial } from "@/server/auth/auth";
import { banco, comTenant } from "@/server/db/cliente";
import {
  conta,
  convite,
  convitePlataforma,
  eventoAuditoria,
  eventoPlataforma,
  usuario,
  vinculoTenant,
} from "@/server/db/esquema";
import { enviarEmail } from "@/server/email/enviar";
import { montarEmail, type MarcaDoEmail } from "@/server/email/modelo";
import { marcaParaEmail } from "./marca";
import { resolverArea, urlDaArea } from "@/server/enderecos";
import { produto } from "@/config/produto";
import { tradutor } from "@/i18n/servidor";
import {
  entrar,
  gerarToken,
  hashDoToken,
  MUITAS_TENTATIVAS,
  tenantPorSlug,
  tentativaCerta,
  tentativaDeAcesso,
  type ResultadoLogin,
} from "./acesso";
import { atribuirPerfis, filtrarPerfisDoTenant } from "./perfis";
import { ligarContaAPessoa } from "./pessoas";
import { notificar } from "./notificacoes";

/**
 * Convites (ADR-0019, regra 4; docs/projeto/autenticacao-e-sessao.md):
 * cadastro só por convite, validade de 3 dias, uso único, token guardado
 * apenas como hash. Aceitar o convite confirma o e-mail.
 */

export const VALIDADE_CONVITE_MS = 3 * 24 * 60 * 60 * 1000;

const Pessoa = z.object({
  nome: z.string().trim().min(2, "acesso.erros.informeNome").max(120),
  email: z.email("acesso.erros.emailInvalido").trim().toLowerCase(),
});

export type DadosPessoa = z.input<typeof Pessoa>;

function validarPessoa(dados: DadosPessoa): z.output<typeof Pessoa> | { erro: string } {
  const r = Pessoa.safeParse(dados);
  return r.success ? r.data : { erro: r.error.issues[0]?.message ?? "acesso.erros.dadosInvalidos" };
}

async function enviarConvite(
  para: string,
  nome: string,
  link: string,
  /** Nome do tenant; null = console da plataforma. */
  nomeDoLugar: string | null,
  marca?: MarcaDoEmail | null,
): Promise<void> {
  const t = await tradutor();
  const onde = nomeDoLugar ?? t("emails.convite.ondeConsole");
  await enviarEmail(
    montarEmail({
      para,
      assunto: t("emails.convite.assunto", { onde }),
      saudacao: t("emails.saudacao", { nome }),
      paragrafos: [
        t("emails.convite.paragrafo1", { onde, produto: produto.nome }),
        t("emails.convite.paragrafo2"),
      ],
      link: { texto: t("emails.convite.botao"), url: link },
      linkAlternativo: t("emails.linkAlternativo"),
      rodape: t("emails.convite.rodape"),
      marca,
    }),
  );
}

// --- Emissão -----------------------------------------------------------------

/** Convite para o console. Emitido pelo script local ou por um usuário do console. */
export async function convidarUsuarioDaPlataforma(
  dados: DadosPessoa,
  atorId: string | null,
): Promise<{ ok: true } | { erro: string }> {
  const p = validarPessoa(dados);
  if ("erro" in p) return p;
  const { token, hash } = gerarToken();
  const [c] = await banco()
    .insert(convitePlataforma)
    .values({
      email: p.email,
      nome: p.nome,
      tokenHash: hash,
      expiraEm: new Date(Date.now() + VALIDADE_CONVITE_MS),
    })
    .returning({ id: convitePlataforma.id });
  await banco()
    .insert(eventoPlataforma)
    .values({ tipo: "convite.plataforma.emitido", atorId, alvoTipo: "convite_plataforma", alvoId: c.id });
  await enviarConvite(p.email, p.nome, urlDaArea({ tipo: "console" }, `/convite/${token}`), null);
  return { ok: true };
}

/** Convite para um tenant. Só administradores (do tenant ou da plataforma) chamam. */
export async function emitirConviteDoTenant(
  t: { id: string; slug: string; nome: string },
  dados: DadosPessoa & { administrador: boolean; perfis?: string[]; exigeDoisFatores?: boolean },
  atorId: string,
): Promise<{ ok: true } | { erro: string }> {
  const p = validarPessoa(dados);
  if ("erro" in p) return p;
  const { token, hash } = gerarToken();
  await comTenant(t.id, async (tx) => {
    const [c] = await tx
      .insert(convite)
      .values({
        tenantId: t.id,
        email: p.email,
        nome: p.nome,
        administrador: dados.administrador,
        perfis: dados.perfis ?? [],
        exigeDoisFatores: dados.exigeDoisFatores ?? true,
        tokenHash: hash,
        expiraEm: new Date(Date.now() + VALIDADE_CONVITE_MS),
        criadoPor: atorId,
      })
      .returning({ id: convite.id });
    await tx.insert(eventoAuditoria).values({
      tenantId: t.id,
      tipo: "convite.emitido",
      atorId,
      alvoTipo: "convite",
      alvoId: c.id,
      detalhes: { administrador: dados.administrador },
    });
  });
  // O convite já está gravado: se o e-mail falhar, a tela avisa e o administrador
  // usa "Reenviar" em vez de a ação estourar sem mensagem.
  try {
    const marca = await marcaParaEmail(t.id);
    await enviarConvite(
      p.email,
      p.nome,
      urlDaArea({ tipo: "tenant", slug: t.slug }, `/convite/${token}`),
      marca?.nome ?? t.nome,
      marca,
    );
  } catch {
    return { erro: "administracao.erros.conviteSemEmail" };
  }
  return { ok: true };
}

// --- Consulta e aceite ---------------------------------------------------------

type ConviteValido = {
  id: string;
  nome: string;
  email: string;
  administrador: boolean;
  /** Perfis do tenant a atribuir ao aceitar. */
  perfis: string[];
  /** Marcação individual de 2FA a gravar no vínculo. */
  exigeDoisFatores: boolean;
  tenant: { id: string; slug: string; nome: string } | null;
  /** Quem convidou (avisado quando o convite é aceito). */
  criadoPor?: string | null;
};

/**
 * Convite pendente e dentro da validade neste endereço, pelo token do link
 * ou (no aceite com Google ou Microsoft, só no tenant) pelo id guardado no
 * estado do provedor.
 */
async function conviteValido(
  host: string | null,
  token: string,
  porId?: string,
): Promise<ConviteValido | null> {
  const area = resolverArea(host);
  const hash = hashDoToken(token);
  const agora = new Date();
  if (porId !== undefined && area.tipo !== "tenant") return null;
  if (area.tipo === "console") {
    const [c] = await banco()
      .select()
      .from(convitePlataforma)
      .where(
        and(
          eq(convitePlataforma.tokenHash, hash),
          isNull(convitePlataforma.aceitoEm),
          gt(convitePlataforma.expiraEm, agora),
        ),
      );
    return c
      ? {
          id: c.id,
          nome: c.nome,
          email: c.email,
          administrador: true,
          perfis: [],
          exigeDoisFatores: true,
          tenant: null,
        }
      : null;
  }
  if (area.tipo === "tenant") {
    const t = await tenantPorSlug(area.slug);
    if (!t) return null;
    const [c] = await comTenant(t.id, (tx) =>
      tx
        .select()
        .from(convite)
        .where(
          and(
            porId !== undefined ? eq(convite.id, porId) : eq(convite.tokenHash, hash),
            isNull(convite.aceitoEm),
            gt(convite.expiraEm, agora),
          ),
        ),
    );
    return c
      ? {
          id: c.id,
          nome: c.nome,
          email: c.email,
          administrador: c.administrador,
          perfis: c.perfis,
          exigeDoisFatores: c.exigeDoisFatores,
          tenant: t,
          criadoPor: c.criadoPor,
        }
      : null;
  }
  return null;
}

/** `onde`: nome do tenant; null = console da plataforma (a tela traduz). */
export type ConviteParaTela = { nome: string; email: string; onde: string | null; contaExiste: boolean };

/** Dados para a tela do convite. O convidado é o dono do e-mail, então pode saber se já tem conta. */
export async function obterConvite(host: string | null, token: string): Promise<ConviteParaTela | null> {
  const c = await conviteValido(host, token);
  if (!c) return null;
  const [u] = await banco().select({ id: usuario.id }).from(usuario).where(eq(usuario.email, c.email));
  return {
    nome: c.nome,
    email: c.email,
    onde: c.tenant?.nome ?? null,
    contaExiste: Boolean(u),
  };
}

const CONVITE_INVALIDO = "acesso.erros.conviteInvalido";

export async function aceitarConvite(
  token: string,
  dados: { nome?: string; senha: string },
  headers: Headers,
): Promise<ResultadoLogin> {
  const c = await conviteValido(headers.get("host"), token);
  if (!c) return { erro: CONVITE_INVALIDO };

  const ctx = await auth.$context;
  const [existente] = await banco()
    .select({ id: usuario.id })
    .from(usuario)
    .where(eq(usuario.email, c.email));
  let usuarioId: string;

  if (existente) {
    // Conta já existe: confirma a identidade pela senha atual, com o mesmo limite do login (A1).
    const limite = await tentativaDeAcesso("senha", headers, c.email);
    if (limite.bloqueado) return { erro: MUITAS_TENTATIVAS };
    const [credencial] = await banco()
      .select({ hash: conta.password })
      .from(conta)
      .where(and(eq(conta.userId, existente.id), eq(conta.providerId, "credential")));
    const senhaOk = credencial?.hash
      ? await ctx.password.verify({ hash: credencial.hash, password: dados.senha })
      : false;
    if (!senhaOk) return { erro: "acesso.erros.senhaIncorreta" };
    await tentativaCerta(limite.regras);
    usuarioId = existente.id;
  } else {
    if (dados.senha.length < SENHA_TAMANHO_MINIMO || dados.senha.length > 128)
      return { erro: "acesso.erros.senhaCurta", parametros: { minimo: SENHA_TAMANHO_MINIMO } };
    const nome = (dados.nome ?? c.nome).trim();
    if (nome.length < 2) return { erro: "acesso.erros.informeNome" };
    const novo = await ctx.internalAdapter.createUser(
      { name: nome, email: c.email, emailVerified: true },
      { method: "email-password" },
    );
    await ctx.internalAdapter.linkAccount({
      userId: novo.id,
      providerId: "credential",
      accountId: novo.id,
      password: await ctx.password.hash(dados.senha),
    });
    usuarioId = novo.id;
  }

  if (c.tenant) {
    if (!(await ativarConviteDoTenant(c, usuarioId, "senha"))) return { erro: CONVITE_INVALIDO };
  } else {
    await banco().update(usuario).set({ papelPlataforma: "admin" }).where(eq(usuario.id, usuarioId));
    await banco()
      .update(convitePlataforma)
      .set({ aceitoEm: new Date() })
      .where(eq(convitePlataforma.id, c.id));
    await banco().insert(eventoPlataforma).values({
      tipo: "convite.plataforma.aceito",
      atorId: usuarioId,
      alvoTipo: "convite_plataforma",
      alvoId: c.id,
    });
  }

  return entrar({ email: c.email, senha: dados.senha }, headers);
}

/**
 * Aceite no tenant (pela senha ou pelo provedor): marca o convite como usado
 * (só se ainda estiver pendente: dois aceites ao mesmo tempo não passam),
 * ativa o vínculo com os perfis e a marcação de 2FA do convite, liga a conta
 * à pessoa do tenant, avisa quem convidou e grava a auditoria (método, sem
 * dados pessoais). Devolve false se o convite já foi usado.
 */
async function ativarConviteDoTenant(
  c: ConviteValido,
  usuarioId: string,
  metodo: "senha" | ProvedorSocial,
): Promise<boolean> {
  const t = c.tenant;
  if (!t) return false;
  const [u] = await banco().select({ nome: usuario.name }).from(usuario).where(eq(usuario.id, usuarioId));
  return comTenant(t.id, async (tx) => {
    const usado = await tx
      .update(convite)
      .set({ aceitoEm: new Date() })
      .where(and(eq(convite.id, c.id), isNull(convite.aceitoEm)))
      .returning({ id: convite.id });
    if (usado.length === 0) return false;
    await tx
      .insert(vinculoTenant)
      .values({
        tenantId: t.id,
        usuarioId,
        situacao: "ativo",
        administrador: c.administrador,
        exigeDoisFatores: c.exigeDoisFatores,
      })
      .onConflictDoUpdate({
        target: [vinculoTenant.tenantId, vinculoTenant.usuarioId],
        set: {
          situacao: "ativo",
          administrador: c.administrador,
          exigeDoisFatores: c.exigeDoisFatores,
          atualizadoEm: new Date(),
        },
      });
    // Perfis do convite (os que ainda existem) substituem os anteriores.
    await atribuirPerfis(tx, t.id, usuarioId, await filtrarPerfisDoTenant(tx, c.perfis));
    // A conta passa a ser uma pessoa do tenant (ligada pelo e-mail, se já cadastrada).
    await ligarContaAPessoa(tx, t.id, { usuarioId, nome: u?.nome ?? c.nome, email: c.email });
    if (c.criadoPor && c.criadoPor !== usuarioId)
      await notificar(
        tx,
        t.id,
        c.criadoPor,
        "convite_aceito",
        { nome: u?.nome ?? c.nome },
        `/usuarios/${usuarioId}`,
      );
    await tx.insert(eventoAuditoria).values({
      tenantId: t.id,
      tipo: "convite.aceito",
      atorId: usuarioId,
      alvoTipo: "convite",
      alvoId: c.id,
      detalhes: { metodo },
    });
    return true;
  });
}

// --- Aceite com Google ou Microsoft ----------------------------------------------

/**
 * Aceitar o convite entrando com Google ou Microsoft (autenticacao-e-sessao.md):
 * só no tenant, só se o e-mail confirmado pelo provedor for o do convite. O
 * fluxo passa pelo Better Auth (src/server/auth/auth.ts): o início guarda o id
 * do convite no estado do provedor (dado do servidor, o navegador não altera);
 * na volta, a criação da conta e a abertura da sessão chamam as funções abaixo.
 */

/** Motivos de recusa devolvidos à tela do convite (códigos, sem dados pessoais). */
export const RECUSA_EMAIL_DIFERENTE = "email_diferente_do_convite";
export const RECUSA_CONVITE_INVALIDO = "convite_invalido";
export type ResultadoDoAceiteSocial = "ok" | typeof RECUSA_EMAIL_DIFERENTE | typeof RECUSA_CONVITE_INVALIDO;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Comparação de e-mails normalizada (espaços, maiúsculas e forma Unicode). */
export function mesmoEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (e: string) => e.normalize("NFC").trim().toLowerCase();
  return Boolean(a && b && n(a) === n(b));
}

async function conviteSocialPorId(host: string | null, conviteId: string): Promise<ConviteValido | null> {
  if (!UUID.test(conviteId)) return null;
  const c = await conviteValido(host, "", conviteId);
  return c?.tenant ? c : null;
}

/** Id do convite do tenant válido neste endereço, para levar ao provedor (o token não vai). */
export async function conviteParaAceiteSocial(host: string | null, token: string): Promise<string | null> {
  const c = await conviteValido(host, token);
  return c?.tenant ? c.id : null;
}

/**
 * Antes de criar a conta na volta do provedor: o convite continua válido e o
 * e-mail confirmado pelo provedor é o do convite.
 */
export async function podeCriarContaPeloConvite(
  host: string | null,
  conviteId: string,
  dados: { email: string | null | undefined; emailVerificado: boolean },
): Promise<ResultadoDoAceiteSocial> {
  const c = await conviteSocialPorId(host, conviteId);
  if (!c) return RECUSA_CONVITE_INVALIDO;
  return dados.emailVerificado && mesmoEmail(dados.email, c.email) ? "ok" : RECUSA_EMAIL_DIFERENTE;
}

/**
 * Antes de abrir a sessão na volta do provedor: confere de novo o convite e o
 * e-mail (confirmado) da conta e aceita o convite. Recusas também vão para a
 * auditoria do tenant (só o motivo e o método).
 */
export async function concluirAceiteSocial(
  host: string | null,
  conviteId: string,
  usuarioId: string,
  provedor: ProvedorSocial,
): Promise<ResultadoDoAceiteSocial> {
  const c = await conviteSocialPorId(host, conviteId);
  if (!c?.tenant) return RECUSA_CONVITE_INVALIDO;
  const [u] = await banco()
    .select({ email: usuario.email, verificado: usuario.emailVerified })
    .from(usuario)
    .where(eq(usuario.id, usuarioId));
  const resultado: ResultadoDoAceiteSocial =
    u?.verificado && mesmoEmail(u.email, c.email)
      ? (await ativarConviteDoTenant(c, usuarioId, provedor))
        ? "ok"
        : RECUSA_CONVITE_INVALIDO
      : RECUSA_EMAIL_DIFERENTE;
  if (resultado !== "ok") await registrarRecusaDoAceiteSocial(c, provedor, resultado);
  return resultado;
}

async function registrarRecusaDoAceiteSocial(
  c: ConviteValido,
  provedor: ProvedorSocial,
  motivo: Exclude<ResultadoDoAceiteSocial, "ok">,
): Promise<void> {
  const t = c.tenant;
  if (!t) return;
  await comTenant(t.id, (tx) =>
    tx.insert(eventoAuditoria).values({
      tenantId: t.id,
      tipo: "convite.aceite_recusado",
      alvoTipo: "convite",
      alvoId: c.id,
      detalhes: { metodo: provedor, motivo },
    }),
  );
}

/** Recusa antes de a conta existir (e-mail diferente na criação): auditoria do tenant. */
export async function registrarRecusaPorId(
  host: string | null,
  conviteId: string,
  provedor: ProvedorSocial,
  motivo: Exclude<ResultadoDoAceiteSocial, "ok">,
): Promise<void> {
  const c = await conviteSocialPorId(host, conviteId);
  if (c) await registrarRecusaDoAceiteSocial(c, provedor, motivo);
}

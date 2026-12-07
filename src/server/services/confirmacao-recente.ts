import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import {
  CONFIRMACAO_NECESSARIA,
  JANELA_DA_CONFIRMACAO_S,
  MINUTOS_DA_CONFIRMACAO_MAX,
  MINUTOS_DA_CONFIRMACAO_MIN,
  MINUTOS_DA_CONFIRMACAO_PADRAO,
} from "@/config/confirmacao";
import type { ErroDeServico } from "@/i18n/servidor";
import { auth } from "@/server/auth/auth";
import { banco } from "@/server/db/cliente";
import { chaveDeAcesso, conta, sessao, tenant } from "@/server/db/esquema";
import { dominio, protocolo } from "@/server/enderecos";
import {
  exigirAdministrador,
  exigirTenant,
  MUITAS_TENTATIVAS,
  tentativaCerta,
  tentativaDeAcesso,
  type Acesso,
  type AcessoTenant,
} from "./acesso";
import { auditar } from "./empresas";

/**
 * Confirmação recente de operações sensíveis (autenticacao-e-sessao.md, "Confirmar que é você").
 *
 * Antes de excluir, baixar em lote, revelar dado sensível, trocar permissões ou atender titular, o
 * serviço exige que a pessoa tenha provado quem é nos últimos minutos (5 por padrão; o administrador
 * do tenant escolhe de 1 a 15 em Configurações → Prazos). A prova vale na SESSÃO
 * (coluna `confirmado_em`), nunca no navegador: um cookie ou armazenamento local não a forja.
 *
 * Como a pessoa confirma (um só método, o mais forte que ela tem): passkey; sem passkey, código do
 * aplicativo autenticador (TOTP); sem nenhum dos dois, a senha. Quem só tem login social e nenhum
 * fator não tem como confirmar: precisa cadastrar uma passkey ou o autenticador em "Segurança".
 *
 * Credenciais sem pessoa para perguntar (chave de API, token do MCP, editor de documentos) não pedem
 * confirmação: o `sessaoId` delas não é uma sessão de navegador. A chave de API só existe por decisão
 * de um administrador, e o MCP é só leitura (dados sensíveis saem mascarados).
 */

export { CONFIRMACAO_NECESSARIA, JANELA_DA_CONFIRMACAO_S };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DESAFIO_VALIDADE_S = 5 * 60;

export type MetodoDeConfirmacao = "passkey" | "totp" | "senha";

/**
 * Só nos testes automáticos (NODE_ENV=test) a exigência pode ser desligada pelo ambiente, para que os
 * testes de cada serviço não repitam a confirmação. Fora dos testes a variável é ignorada.
 */
function desligadaNosTestes(): boolean {
  return process.env.NODE_ENV === "test" && process.env.CONFIRMACAO_RECENTE_DESLIGADA === "sim";
}

const semPessoaParaConfirmar = (a: AcessoTenant) => !UUID.test(a.sessaoId);

/** Minutos em que a confirmação vale no tenant. */
async function minutosDoTenant(tenantId: string): Promise<number> {
  const [t] = await banco()
    .select({ m: tenant.minutosConfirmacao })
    .from(tenant)
    .where(eq(tenant.id, tenantId));
  return t?.m ?? MINUTOS_DA_CONFIRMACAO_PADRAO;
}

export async function obterMinutosDaConfirmacao(acesso: Acesso | null): Promise<number> {
  return minutosDoTenant(exigirTenant(acesso).tenant.id);
}

/** Prazo do "Confirme que é você" (administradores): 1 a 15 minutos. */
export async function salvarMinutosDaConfirmacao(
  acesso: Acesso | null,
  texto: string,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const minutos = Number(texto.trim());
  if (
    !Number.isInteger(minutos) ||
    minutos < MINUTOS_DA_CONFIRMACAO_MIN ||
    minutos > MINUTOS_DA_CONFIRMACAO_MAX
  )
    return { erro: "confirmacao.erros.minutosInvalidos", campo: "minutosConfirmacao" };
  await banco().update(tenant).set({ minutosConfirmacao: minutos }).where(eq(tenant.id, a.tenant.id));
  await auditar(a, "tenant.configuracoes_alteradas", "tenant", a.tenant.id, { minutosConfirmacao: minutos });
  return { ok: true };
}

/** A sessão tem confirmação dentro da janela? */
async function confirmadaNaJanela(a: AcessoTenant): Promise<boolean> {
  const segundos = (await minutosDoTenant(a.tenant.id)) * 60;
  const [s] = await banco()
    .select({ id: sessao.id })
    .from(sessao)
    .where(
      and(
        eq(sessao.id, a.sessaoId),
        eq(sessao.userId, a.usuario.id),
        isNotNull(sessao.confirmadoEm),
        gt(sessao.confirmadoEm, sql`now() - make_interval(secs => ${segundos})`),
      ),
    );
  return Boolean(s);
}

/**
 * Chamada dos serviços de operação sensível, DEPOIS da conferência de permissão. Devolve o erro
 * `confirmacao.erros.necessaria` quando falta a confirmação recente; null quando pode seguir.
 */
export async function exigirConfirmacaoRecente(a: AcessoTenant): Promise<ErroDeServico | null> {
  if (desligadaNosTestes() || semPessoaParaConfirmar(a)) return null;
  return (await confirmadaNaJanela(a)) ? null : { erro: CONFIRMACAO_NECESSARIA };
}

async function temSenha(usuarioId: string): Promise<boolean> {
  const [c] = await banco()
    .select({ hash: conta.password })
    .from(conta)
    .where(and(eq(conta.userId, usuarioId), eq(conta.providerId, "credential")));
  return Boolean(c?.hash);
}

/** Método de confirmação da pessoa: passkey, depois TOTP, depois senha; null se não há nenhum. */
export async function metodoDeConfirmacao(a: AcessoTenant): Promise<MetodoDeConfirmacao | null> {
  if (a.usuario.temPasskey) return "passkey";
  if (a.usuario.temAutenticador) return "totp";
  return (await temSenha(a.usuario.id)) ? "senha" : null;
}

// --- Passkey ------------------------------------------------------------------------

function hostDoPedido(headers: Headers): string {
  return (headers.get("host") ?? "").trim().toLowerCase();
}

/** Mesmo critério do Better Auth: no localhost a passkey é presa ao subdomínio; fora, vale no domínio. */
function rpIdDoPedido(headers: Headers): string {
  const base = dominio().split(":")[0];
  return base === "localhost" ? hostDoPedido(headers).split(":")[0] : base;
}

const transportes = (t: string | null) => (t?.split(",").filter(Boolean) ?? []) as never;

export type PedidoDeConfirmacao =
  | { metodo: "passkey"; opcoes: Record<string, unknown>; minutos: number }
  | { metodo: "totp" | "senha"; minutos: number }
  | ErroDeServico;

/** Primeiro passo: diz como confirmar e, para a passkey, prepara o desafio (guardado só na sessão). */
export async function iniciarConfirmacao(
  acesso: Acesso | null,
  headers: Headers,
): Promise<PedidoDeConfirmacao> {
  if (acesso?.area !== "tenant" || semPessoaParaConfirmar(acesso)) return { erro: "erros.acessoNegado" };
  const metodo = await metodoDeConfirmacao(acesso);
  if (!metodo) return { erro: "confirmacao.erros.semMetodo" };
  const minutos = await minutosDoTenant(acesso.tenant.id);
  if (metodo !== "passkey") return { metodo, minutos };
  const chaves = await banco()
    .select({ id: chaveDeAcesso.credentialID, transports: chaveDeAcesso.transports })
    .from(chaveDeAcesso)
    .where(eq(chaveDeAcesso.userId, acesso.usuario.id));
  const opcoes = await generateAuthenticationOptions({
    rpID: rpIdDoPedido(headers),
    userVerification: "required",
    allowCredentials: chaves.map((c) => ({ id: c.id, transports: transportes(c.transports) })),
  });
  await banco()
    .update(sessao)
    .set({
      desafioDeConfirmacao: opcoes.challenge,
      desafioDeConfirmacaoExpiraEm: new Date(Date.now() + DESAFIO_VALIDADE_S * 1000),
    })
    .where(and(eq(sessao.id, acesso.sessaoId), eq(sessao.userId, acesso.usuario.id)));
  return { metodo: "passkey", opcoes: opcoes as unknown as Record<string, unknown>, minutos };
}

/** Consome o desafio da sessão (uso único): devolve o texto, ou null se não há ou venceu. */
async function consumirDesafio(a: AcessoTenant): Promise<string | null> {
  const [s] = await banco()
    .select({ d: sessao.desafioDeConfirmacao })
    .from(sessao)
    .where(
      and(
        eq(sessao.id, a.sessaoId),
        eq(sessao.userId, a.usuario.id),
        gt(sessao.desafioDeConfirmacaoExpiraEm, sql`now()`),
      ),
    );
  if (!s?.d) return null;
  const apagado = await banco()
    .update(sessao)
    .set({ desafioDeConfirmacao: null, desafioDeConfirmacaoExpiraEm: null })
    .where(and(eq(sessao.id, a.sessaoId), eq(sessao.desafioDeConfirmacao, s.d)))
    .returning({ id: sessao.id });
  return apagado.length ? s.d : null;
}

/** Confere a resposta da passkey contra o desafio da sessão e a chave da própria pessoa. */
async function conferirPasskey(a: AcessoTenant, resposta: unknown, headers: Headers): Promise<boolean> {
  const r = resposta as AuthenticationResponseJSON | null;
  const desafio = await consumirDesafio(a);
  if (!desafio || !r || typeof r !== "object" || typeof r.id !== "string") return false;
  const [chave] = await banco()
    .select()
    .from(chaveDeAcesso)
    .where(and(eq(chaveDeAcesso.credentialID, r.id), eq(chaveDeAcesso.userId, a.usuario.id)));
  if (!chave) return false;
  try {
    const v = await verifyAuthenticationResponse({
      response: r,
      expectedChallenge: desafio,
      expectedOrigin: `${protocolo()}://${hostDoPedido(headers)}`,
      expectedRPID: rpIdDoPedido(headers),
      requireUserVerification: true,
      credential: {
        id: chave.credentialID,
        publicKey: new Uint8Array(Buffer.from(chave.publicKey, "base64")),
        counter: chave.counter,
        transports: transportes(chave.transports),
      },
    });
    if (!v.verified) return false;
    await banco()
      .update(chaveDeAcesso)
      .set({ counter: v.authenticationInfo.newCounter })
      .where(eq(chaveDeAcesso.id, chave.id));
    return true;
  } catch {
    return false;
  }
}

// --- TOTP e senha ---------------------------------------------------------------------

/** Com sessão aberta, o Better Auth só confere o código: não cria nem troca a sessão. */
async function conferirTotp(codigo: string, headers: Headers): Promise<boolean> {
  try {
    await auth.api.verifyTOTP({ body: { code: codigo.replace(/\s/g, "") }, headers });
    return true;
  } catch {
    return false;
  }
}

async function conferirSenha(a: AcessoTenant, senha: string): Promise<boolean> {
  const [c] = await banco()
    .select({ hash: conta.password })
    .from(conta)
    .where(and(eq(conta.userId, a.usuario.id), eq(conta.providerId, "credential")));
  if (!c?.hash || !senha) return false;
  const ctx = await auth.$context;
  return ctx.password.verify({ hash: c.hash, password: senha });
}

export type DadosDaConfirmacao = { codigo?: string; senha?: string; resposta?: unknown };

const ERRO_DO_METODO: Record<MetodoDeConfirmacao, string> = {
  passkey: "confirmacao.erros.passkeyNaoReconhecida",
  totp: "confirmacao.erros.codigoInvalido",
  senha: "confirmacao.erros.senhaIncorreta",
};

/**
 * Segundo passo: confere a prova pelo método da pessoa e grava a confirmação na sessão. Falhas
 * contam no limite de tentativas ("confirmacao", limite-de-uso.ts); a certa não conta. Auditoria sem
 * dados: só o método (ou o motivo "limite").
 */
export async function confirmarOperacaoSensivel(
  acesso: Acesso | null,
  headers: Headers,
  dados: DadosDaConfirmacao,
): Promise<{ ok: true } | ErroDeServico> {
  if (acesso?.area !== "tenant" || semPessoaParaConfirmar(acesso)) return { erro: "erros.acessoNegado" };
  const a = acesso;
  const metodo = await metodoDeConfirmacao(a);
  if (!metodo) return { erro: "confirmacao.erros.semMetodo" };

  const limite = await tentativaDeAcesso("confirmacao", headers, a.usuario.email);
  if (limite.bloqueado) {
    await auditar(a, "confirmacao.recusada", "usuario", a.usuario.id, { motivo: "limite" });
    return { erro: MUITAS_TENTATIVAS };
  }
  const certo =
    metodo === "passkey"
      ? await conferirPasskey(a, dados.resposta, headers)
      : metodo === "totp"
        ? await conferirTotp(dados.codigo ?? "", headers)
        : await conferirSenha(a, dados.senha ?? "");
  if (!certo) {
    await auditar(a, "confirmacao.recusada", "usuario", a.usuario.id, { metodo });
    return { erro: ERRO_DO_METODO[metodo] };
  }
  await tentativaCerta(limite.regras);
  await banco()
    .update(sessao)
    .set({ confirmadoEm: new Date() })
    .where(and(eq(sessao.id, a.sessaoId), eq(sessao.userId, a.usuario.id)));
  await auditar(a, "confirmacao.confirmada", "usuario", a.usuario.id, { metodo });
  return { ok: true };
}

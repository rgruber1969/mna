import {
  auth,
  CAMPO_DO_CONVITE,
  PROVEDORES_SOCIAIS_CONFIGURADOS,
  type ProvedorSocial,
} from "@/server/auth/auth";
import { conviteParaAceiteSocial } from "@/server/services/convites";
import { modoDa } from "@/config/funcionalidades";
import { resolverArea, urlDaArea } from "@/server/enderecos";
import { exigirAdministrador, type Acesso } from "@/server/services/acesso";
import { exigirConsole, listarTenants } from "@/server/services/console";

/**
 * Entrar com Google ou Microsoft (item 3; autenticacao-e-sessao.md). O
 * cadastro continua só por convite: o provedor só abre sessão para conta com
 * vínculo ativo no tenant do endereço (src/server/auth/auth.ts); o 2FA
 * exigido continua exigido depois.
 */

export const PROVEDORES_SOCIAIS: ProvedorSocial[] = ["google", "microsoft"];
/** Para onde o Better Auth volta se o login social não der certo (aviso-da-entrada.tsx). */
export const ENTRADA_COM_ERRO_SOCIAL = "/entrar?erro=social";

export type BotaoSocial = { id: ProvedorSocial; real: boolean };

/**
 * Botões da tela de entrada (regra das funcionalidades simuladas): provedor
 * configurado aparece de verdade; sem as variáveis, fica simulado (com aviso)
 * fora da produção e some em produção. "loginSocial:desligada" tira todos.
 */
export function botoesDeLoginSocial(
  ambiente: { FUNCIONALIDADES?: string; NODE_ENV?: string } = process.env,
  configurados: ProvedorSocial[] = PROVEDORES_SOCIAIS_CONFIGURADOS,
): BotaoSocial[] {
  const modo = modoDa("loginSocial", ambiente);
  if (modo === "desligada") return [];
  if (modo === "simulada") return PROVEDORES_SOCIAIS.map((id) => ({ id, real: false }));
  return PROVEDORES_SOCIAIS.flatMap((id): BotaoSocial[] =>
    configurados.includes(id)
      ? [{ id, real: true }]
      : ambiente.NODE_ENV === "production"
        ? []
        : [{ id, real: false }],
  );
}

/** Começa o login no provedor: devolve o endereço do Google ou da Microsoft para o navegador seguir. */
export async function iniciarLoginSocial(
  provedor: string,
  headers: Headers,
): Promise<{ url: string } | { erro: string }> {
  const id = PROVEDORES_SOCIAIS.find((p) => p === provedor);
  if (!id || !PROVEDORES_SOCIAIS_CONFIGURADOS.includes(id) || modoDa("loginSocial") !== "real")
    return { erro: "acesso.loginSocial.indisponivel" };
  if (resolverArea(headers.get("host")).tipo !== "tenant") return { erro: "acesso.loginSocial.indisponivel" };
  try {
    const r = await auth.api.signInSocial({
      body: {
        provider: id,
        callbackURL: "/",
        errorCallbackURL: `${ENTRADA_COM_ERRO_SOCIAL}&provedor=${id}`,
        disableRedirect: true,
      },
      headers,
    });
    return r.url ? { url: r.url } : { erro: "acesso.loginSocial.indisponivel" };
  } catch {
    return { erro: "acesso.loginSocial.indisponivel" };
  }
}

/**
 * Aceitar o convite entrando com Google ou Microsoft: confere o convite e
 * leva ao provedor. Na volta, o convite só é aceito se o e-mail confirmado
 * pelo provedor for o do convite (auth.ts e convites.ts); recusas voltam
 * para a tela do convite com o motivo (`?erro=social&error=<código>`).
 */
export async function iniciarAceiteDeConviteSocial(
  token: string,
  provedor: string,
  headers: Headers,
): Promise<{ url: string } | { erro: string }> {
  const id = PROVEDORES_SOCIAIS.find((p) => p === provedor);
  if (!id || !PROVEDORES_SOCIAIS_CONFIGURADOS.includes(id) || modoDa("loginSocial") !== "real")
    return { erro: "acesso.loginSocial.indisponivel" };
  if (resolverArea(headers.get("host")).tipo !== "tenant") return { erro: "acesso.loginSocial.indisponivel" };
  if (!(await conviteParaAceiteSocial(headers.get("host"), token)))
    return { erro: "acesso.erros.conviteInvalido" };
  try {
    const r = await auth.api.signInSocial({
      body: {
        provider: id,
        callbackURL: "/",
        newUserCallbackURL: "/",
        errorCallbackURL: `/convite/${encodeURIComponent(token)}?erro=social&provedor=${id}`,
        requestSignUp: true,
        additionalData: { [CAMPO_DO_CONVITE]: token },
        disableRedirect: true,
      },
      headers,
    });
    return r.url ? { url: r.url } : { erro: "acesso.loginSocial.indisponivel" };
  } catch {
    return { erro: "acesso.erros.conviteInvalido" };
  }
}

type Ambiente = { FUNCIONALIDADES?: string; NODE_ENV?: string };

export type SituacaoDoLoginSocial = {
  /** "real": botões de verdade para os provedores configurados; "simulada"/"desligada": regra das funcionalidades. */
  modo: "real" | "simulada" | "desligada";
  provedores: { id: ProvedorSocial; configurado: boolean }[];
};

function situacao(ambiente: Ambiente, configurados: ProvedorSocial[]): SituacaoDoLoginSocial {
  const modo = modoDa("loginSocial", ambiente);
  return {
    modo,
    provedores: PROVEDORES_SOCIAIS.map((id) => ({
      id,
      configurado: modo === "real" && configurados.includes(id),
    })),
  };
}

/** Endereço de retorno de um tenant num provedor (um por tenant: os provedores não aceitam curinga). */
export function enderecoDeRetorno(slug: string, provedor: ProvedorSocial): string {
  return urlDaArea({ tipo: "tenant", slug }, `/api/auth/callback/${provedor}`);
}

/**
 * Situação do login social para a aba de "Usuários e acesso" (só
 * administradores do tenant): se cada provedor está configurado, sem revelar
 * as variáveis. A parte técnica fica só no console (página do console).
 */
export function situacaoDoLoginSocial(
  acesso: Acesso | null,
  ambiente: Ambiente = process.env,
  configurados: ProvedorSocial[] = PROVEDORES_SOCIAIS_CONFIGURADOS,
): SituacaoDoLoginSocial {
  exigirAdministrador(acesso);
  return situacao(ambiente, configurados);
}

/** Dias antes do vencimento em que o console passa a avisar. */
export const DIAS_DE_AVISO_DO_SEGREDO = 45;

/**
 * Vencimento do segredo do aplicativo da Microsoft (o do Google não vence),
 * informado em MICROSOFT_CLIENT_SECRET_VENCIMENTO (AAAA-MM-DD), porque o
 * sistema não tem como consultar a Microsoft. Vencido, o login com Microsoft
 * para de funcionar.
 */
export type VencimentoDoSegredo =
  | { situacao: "sem-data" | "data-invalida" }
  | { situacao: "em-dia" | "perto" | "vencido"; data: string; dias: number };

const DIA_EM_MS = 24 * 60 * 60 * 1000;

export function vencimentoDoSegredoMicrosoft(
  valor: string | undefined,
  hoje: Date = new Date(),
): VencimentoDoSegredo {
  const texto = (valor ?? "").trim();
  if (!texto) return { situacao: "sem-data" };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return { situacao: "data-invalida" };
  const vence = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (new Date(vence).toISOString().slice(0, 10) !== texto) return { situacao: "data-invalida" };
  const dias = Math.round(
    (vence - Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate())) / DIA_EM_MS,
  );
  const situacao = dias < 0 ? "vencido" : dias <= DIAS_DE_AVISO_DO_SEGREDO ? "perto" : "em-dia";
  return { situacao, data: texto, dias };
}

type AmbienteDaMicrosoft = { MICROSOFT_TENANT_ID?: string; MICROSOFT_CLIENT_SECRET_VENCIMENTO?: string };

/**
 * Aviso do início do console: só quando a Microsoft está configurada e o
 * segredo vence em até DIAS_DE_AVISO_DO_SEGREDO dias, já venceu ou a data
 * informada não é válida. Só a equipe da RGRUBER com 2FA na sessão.
 */
export function avisoDoSegredoMicrosoft(
  acesso: Acesso | null,
  ambiente: Ambiente & AmbienteDaMicrosoft = process.env,
  configurados: ProvedorSocial[] = PROVEDORES_SOCIAIS_CONFIGURADOS,
  hoje: Date = new Date(),
): VencimentoDoSegredo | null {
  exigirConsole(acesso);
  const microsoft = situacao(ambiente, configurados).provedores.find((p) => p.id === "microsoft");
  if (!microsoft?.configurado) return null;
  const v = vencimentoDoSegredoMicrosoft(ambiente.MICROSOFT_CLIENT_SECRET_VENCIMENTO, hoje);
  return v.situacao === "perto" || v.situacao === "vencido" || v.situacao === "data-invalida" ? v : null;
}

export type SituacaoDoLoginSocialNoConsole = SituacaoDoLoginSocial & {
  /** Vencimento do segredo da Microsoft; null se a Microsoft não está configurada. */
  microsoftVencimento: VencimentoDoSegredo | null;
  /** Diretório da Microsoft restrito (MICROSOFT_TENANT_ID preenchido) ou qualquer conta ("common"). */
  microsoftRestrito: boolean;
  /** Tenants ativos (não suspensos) com os endereços de retorno de cada provedor, para copiar. */
  tenants: { slug: string; nome: string; retornos: Record<ProvedorSocial, string> }[];
};

/**
 * Situação e endereços de retorno de todos os tenants ativos neste ambiente,
 * para a página "Login Google e Microsoft" do console (só a equipe da
 * RGRUBER, com 2FA na sessão). Nunca devolve as credenciais.
 */
export async function situacaoDoLoginSocialNoConsole(
  acesso: Acesso | null,
  ambiente: Ambiente & AmbienteDaMicrosoft = process.env,
  configurados: ProvedorSocial[] = PROVEDORES_SOCIAIS_CONFIGURADOS,
  hoje: Date = new Date(),
): Promise<SituacaoDoLoginSocialNoConsole> {
  const tenants = (await listarTenants(acesso)).filter((t) => !t.suspensoEm);
  const base = situacao(ambiente, configurados);
  const microsoft = base.provedores.find((p) => p.id === "microsoft");
  return {
    ...base,
    microsoftVencimento: microsoft?.configurado
      ? vencimentoDoSegredoMicrosoft(ambiente.MICROSOFT_CLIENT_SECRET_VENCIMENTO, hoje)
      : null,
    microsoftRestrito: Boolean(ambiente.MICROSOFT_TENANT_ID && ambiente.MICROSOFT_TENANT_ID !== "common"),
    tenants: tenants.map((t) => ({
      slug: t.slug,
      nome: t.nome,
      retornos: {
        google: enderecoDeRetorno(t.slug, "google"),
        microsoft: enderecoDeRetorno(t.slug, "microsoft"),
      },
    })),
  };
}

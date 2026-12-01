import { auth, PROVEDORES_SOCIAIS_CONFIGURADOS, type ProvedorSocial } from "@/server/auth/auth";
import { modoDa } from "@/config/funcionalidades";
import { resolverArea, urlDaArea } from "@/server/enderecos";
import { exigirAdministrador, type Acesso } from "@/server/services/acesso";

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
        errorCallbackURL: ENTRADA_COM_ERRO_SOCIAL,
        disableRedirect: true,
      },
      headers,
    });
    return r.url ? { url: r.url } : { erro: "acesso.loginSocial.indisponivel" };
  } catch {
    return { erro: "acesso.loginSocial.indisponivel" };
  }
}

export type SituacaoDoLoginSocial = {
  /** "real": botões de verdade para os provedores configurados; "simulada"/"desligada": regra das funcionalidades. */
  modo: "real" | "simulada" | "desligada";
  provedores: { id: ProvedorSocial; configurado: boolean; retorno: string }[];
};

/**
 * Situação do login social para o guia em "Usuários e acesso" (só
 * administradores do tenant): se cada provedor está configurado no servidor
 * (sem revelar as variáveis) e o endereço de retorno deste tenant, que a
 * RGRUBER cadastra no Google e na Microsoft.
 */
export function situacaoDoLoginSocial(
  acesso: Acesso | null,
  ambiente: { FUNCIONALIDADES?: string; NODE_ENV?: string } = process.env,
  configurados: ProvedorSocial[] = PROVEDORES_SOCIAIS_CONFIGURADOS,
): SituacaoDoLoginSocial {
  const a = exigirAdministrador(acesso);
  const modo = modoDa("loginSocial", ambiente);
  return {
    modo,
    provedores: PROVEDORES_SOCIAIS.map((id) => ({
      id,
      configurado: modo === "real" && configurados.includes(id),
      retorno: urlDaArea({ tipo: "tenant", slug: a.tenant.slug }, `/api/auth/callback/${id}`),
    })),
  };
}

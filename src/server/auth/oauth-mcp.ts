import { oauthProviderAuthServerMetadata, verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { auth } from "./auth";

/**
 * Ponte entre a camada de serviços e o servidor OAuth do Better Auth
 * (ADR-0028). Só este módulo toca a biblioteca (ADR-0019); as regras do
 * projeto (tenant, vínculo, 2FA, auditoria) ficam em services/oauth-mcp.ts.
 */

/** Repassa um pedido HTTP já conferido para o Better Auth. */
export function repassarAoBetterAuth(pedido: Request): Promise<Response> {
  return auth.handler(pedido);
}

/** Metadados do servidor de autorização (RFC 8414) do endereço do pedido. */
export const metadadosDoServidorDeAutorizacao = oauthProviderAuthServerMetadata(auth, {
  headers: { "access-control-allow-origin": "*" },
});

/**
 * Confere a assinatura e a validade da consulta que o servidor OAuth manda
 * para a tela de consentimento (evita mostrar uma tela forjada).
 */
export async function consultaAssinadaValida(consulta: string): Promise<boolean> {
  const secret = (await auth.$context).secret;
  if (!(await verifyOAuthQueryParams(consulta, secret).catch(() => false))) return false;
  const exp = Number(new URLSearchParams(consulta).get("exp"));
  return Number.isFinite(exp) && exp * 1000 > Date.now();
}

/** Grava a resposta da pessoa (autorizar ou recusar) e devolve o endereço de retorno ao aplicativo. */
export async function responderConsentimento(
  headers: Headers,
  consulta: string,
  aceitar: boolean,
): Promise<string | null> {
  try {
    const r = (await auth.api.oauth2Consent({
      body: { accept: aceitar, oauth_query: consulta },
      headers,
    })) as { url?: string };
    return typeof r?.url === "string" ? r.url : null;
  } catch {
    return null;
  }
}

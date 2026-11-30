import { metadadosDoServidor } from "@/server/services/oauth-mcp";

/**
 * Metadados do servidor de autorização (RFC 8414) do tenant (ADR-0028):
 * /.well-known/oauth-authorization-server/api/auth (emissor com caminho) e a
 * raiz, para clientes antigos.
 */
export const GET = metadadosDoServidor;

import { atenderPedidoDeAutenticacao } from "@/server/services/oauth-mcp";

/**
 * Rotas HTTP do Better Auth: só as do servidor OAuth do MCP (ADR-0028) e o
 * retorno do login com Google e Microsoft,
 * liberadas uma a uma em services/oauth-mcp.ts. O login das telas segue
 * pelas ações (sem rota pública).
 */
export const GET = atenderPedidoDeAutenticacao;
export const POST = atenderPedidoDeAutenticacao;

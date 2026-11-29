import { atenderMcp } from "@/server/mcp/servidor";

/**
 * Servidor MCP só de leitura (src/server/mcp/servidor.ts). Rota própria do
 * Next.js: tem prioridade sobre a rota geral da API (Hono).
 */
export const POST = atenderMcp;
export const GET = atenderMcp;
export const DELETE = atenderMcp;

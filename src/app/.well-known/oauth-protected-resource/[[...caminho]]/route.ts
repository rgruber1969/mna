import { metadadosDoRecurso } from "@/server/services/oauth-mcp";

/**
 * Metadados do recurso protegido (RFC 9728) do MCP do tenant, pedidos pelos
 * assistentes depois do 401 (ADR-0028). Respondem com e sem o caminho
 * (/.well-known/oauth-protected-resource/api/mcp).
 */
export async function GET(pedido: Request) {
  const corpo = await metadadosDoRecurso(pedido.headers.get("host"));
  if (!corpo) return new Response(null, { status: 404 });
  return Response.json(corpo, {
    headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" },
  });
}

import { resolverArea } from "@/server/enderecos";
import { receberAvisoDaPlataforma } from "@/server/services/assinaturas";

/**
 * Aviso automático da plataforma de assinatura (webhook, ADR-0024, regra 7):
 * o tenant vem do endereço; o conteúdo só serve para saber qual documento
 * consultar. Responde 200 sempre (a plataforma repete o aviso se falhar).
 */
export async function POST(pedido: Request): Promise<Response> {
  const area = resolverArea(pedido.headers.get("host"));
  if (area.tipo === "tenant") {
    const corpo = await pedido.json().catch(() => null);
    await receberAvisoDaPlataforma(area.slug, corpo).catch(() => undefined);
  }
  return new Response(null, { status: 200 });
}

import { salvarDoEditor, type AvisoDoEditor } from "@/server/services/editor-docx";

/** Aviso de salvamento do servidor de edição (ADR-0026): tokens conferidos no serviço. */
export async function POST(pedido: Request): Promise<Response> {
  const corpo = ((await pedido.json().catch(() => ({}))) ?? {}) as AvisoDoEditor;
  const r = await salvarDoEditor(
    new URL(pedido.url).searchParams.get("t"),
    corpo,
    pedido.headers.get("authorization"),
  );
  return Response.json(r);
}

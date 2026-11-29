import { arquivoParaOEditor } from "@/server/services/editor-docx";

/** Arquivo para o servidor de edição (ADR-0026): só com o link assinado. */
export async function GET(pedido: Request): Promise<Response> {
  const r = await arquivoParaOEditor(new URL(pedido.url).searchParams.get("t"));
  if (!r) return new Response(null, { status: 404 });
  return new Response(Buffer.from(r.conteudo), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "cache-control": "no-store",
    },
  });
}

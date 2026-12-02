import { NextResponse, type NextRequest } from "next/server";
import { nomeDoCookieDoEnvio } from "@/server/envio-cookie";
import { baixarPeloLink } from "@/server/services/envios-externos";

/** Download do envio para fora: só com a sessão aberta pelo código; redireciona ao link temporário do arquivo. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; token: string; item: string }> },
) {
  const { slug, token, item } = await params;
  const sessao = request.cookies.get(nomeDoCookieDoEnvio(token))?.value;
  const r = await baixarPeloLink(slug, token, sessao, item);
  const resposta =
    "url" in r
      ? NextResponse.redirect(r.url, 302)
      : new NextResponse("Link inválido ou expirado.", { status: 404 });
  resposta.headers.set("Cache-Control", "no-store");
  resposta.headers.set("Referrer-Policy", "no-referrer");
  return resposta;
}

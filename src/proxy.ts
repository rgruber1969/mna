import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/server/auth/auth";
import { resolverArea } from "@/server/enderecos";
import { COOKIE_RETORNO_OAUTH, destinoDoRetorno } from "@/server/services/oauth-mcp";
import { cabecalhosDasPaginas } from "@/server/cabecalhos-de-seguranca";

/** CSP, frame-ancestors, nosniff, HSTS (produção) e Permissions-Policy em toda página (M1). */
function comCabecalhos(r: NextResponse): NextResponse {
  for (const [k, v] of Object.entries(cabecalhosDasPaginas())) r.headers.set(k, v);
  return r;
}

/**
 * Roteamento por endereço (ADR-0011): cada host é reescrito para a pasta da
 * sua área, então uma rota do console nunca responde num tenant e vice-versa.
 *   admin.<domínio>/x  → /console/x
 *   <slug>.<domínio>/x → /t/<slug>/x
 *   <domínio>/x        → /raiz/x
 * Também renova o cookie da sessão em uso (saída só após 1 h sem uso) e,
 * depois do login pedido por um assistente de IA (OAuth do MCP, ADR-0028),
 * retoma o pedido de autorização guardado ao chegar em "/". A
 * autorização de verdade fica nas telas, via camada de serviços.
 */
export async function proxy(request: NextRequest) {
  const area = resolverArea(request.headers.get("host"));
  if (area.tipo === "invalido")
    return comCabecalhos(new NextResponse("Endereço não encontrado.", { status: 404 }));

  const temSessao = request.cookies.getAll().some((c) => c.name.endsWith("app.session_token"));
  const navegacao = request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
  const retorno = destinoDoRetorno(request.cookies.get(COOKIE_RETORNO_OAUTH)?.value);
  if (area.tipo === "tenant" && retorno && temSessao && navegacao && request.nextUrl.pathname === "/") {
    const r = NextResponse.redirect(new URL(retorno, request.url));
    r.cookies.delete(COOKIE_RETORNO_OAUTH);
    return comCabecalhos(r);
  }

  const prefixo = area.tipo === "console" ? "/console" : area.tipo === "tenant" ? `/t/${area.slug}` : "/raiz";
  const url = request.nextUrl.clone();
  url.pathname = `${prefixo}${url.pathname === "/" ? "" : url.pathname}`;
  const resposta = NextResponse.rewrite(url);

  if (area.tipo !== "raiz" && temSessao && navegacao) {
    const r = await auth.api.getSession({ headers: request.headers, asResponse: true });
    for (const c of r.headers.getSetCookie()) resposta.headers.append("set-cookie", c);
  }
  return comCabecalhos(resposta);
}

export const config = {
  // Fora do proxy: API e metadados OAuth (resolvem o host por conta própria) e arquivos estáticos.
  matcher: ["/((?!api|\\.well-known|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|webp)$).*)"],
};

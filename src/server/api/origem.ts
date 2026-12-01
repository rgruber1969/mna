/**
 * Defesa contra CSRF nas rotas Hono (revisão de segurança 2026-12, B3).
 *
 * Pedido que muda dados (POST/PUT/PATCH/DELETE) autenticado por cookie de
 * sessão (sem `Authorization: Bearer`) só é aceito se vier do próprio
 * endereço: `Sec-Fetch-Site: same-origin` ou `Origin` com o mesmo host. Sem
 * nenhum dos dois cabeçalhos (cliente que não é navegador), passa: navegador
 * moderno sempre manda pelo menos um deles em pedido de outro site.
 */
const METODOS_QUE_MUDAM = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function origemRecusada(metodo: string, headers: Headers): boolean {
  if (!METODOS_QUE_MUDAM.has(metodo.toUpperCase())) return false;
  if (/^Bearer\s+/i.test(headers.get("authorization") ?? "")) return false;
  if (!headers.get("cookie")) return false;
  const site = headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origem = headers.get("origin");
  if (!origem) return false;
  try {
    return new URL(origem).host !== (headers.get("host") ?? "");
  } catch {
    return true;
  }
}

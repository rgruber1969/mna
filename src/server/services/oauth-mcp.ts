import { foraDaRede } from "./rede-do-escritorio";
import { ipDoPedido } from "./limite-de-uso";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, max } from "drizzle-orm";
import { ESCOPO_MCP, PREFIXO_TOKEN_OAUTH } from "@/server/auth/auth";
import {
  consultaAssinadaValida,
  metadadosDoServidorDeAutorizacao,
  repassarAoBetterAuth,
  responderConsentimento,
} from "@/server/auth/oauth-mcp";
import { banco, comTenant } from "@/server/db/cliente";
import {
  chaveDeAcesso,
  eventoAuditoria,
  oauthCliente,
  oauthConsentimento,
  oauthRecurso,
  oauthTokenAcesso,
  oauthTokenRenovacao,
  usuario as usuarioTabela,
  vinculoTenant,
} from "@/server/db/esquema";
import { dominio, protocolo, resolverArea } from "@/server/enderecos";
import {
  AcessoNegado,
  aceitouTermos,
  exigirAdministrador,
  exigirTenant,
  obterAcesso,
  pendenciaDeDoisFatores,
  tenantPorSlug,
  type Acesso,
  type AcessoTenant,
  type TenantDoAcesso,
} from "./acesso";
import { exigidosPorPerfil } from "./exigencia-2fa";

/**
 * OAuth no servidor MCP (ADR-0028). O Better Auth faz o protocolo (registro
 * dinâmico, autorização com PKCE, tokens); aqui ficam as regras do projeto:
 * - só no endereço de um tenant, e o token vale só nele (referenceId);
 * - antes de autorizar: login, vínculo ativo e 2FA quando exigido;
 * - o token age como a pessoa que autorizou, só leitura (escopo mcp:leitura);
 * - autorização, recusa e revogação vão para a auditoria.
 */

export const CAMINHO_DO_MCP = "/api/mcp";
/** Guarda, durante o login, o pedido de autorização a retomar (proxy.ts o retoma em "/"). */
export const COOKIE_RETORNO_OAUTH = "app.retorno_oauth";
const CAMINHO_AUTORIZAR = "/api/auth/oauth2/authorize";

/** Endereço do MCP do tenant (o "recurso protegido" do OAuth). */
export const enderecoDoMcp = (host: string) => `${protocolo()}://${host}${CAMINHO_DO_MCP}`;
/** Metadados do recurso protegido (RFC 9728), no formato com o caminho do recurso. */
export const enderecoDosMetadadosDoRecurso = (host: string) =>
  `${protocolo()}://${host}/.well-known/oauth-protected-resource${CAMINHO_DO_MCP}`;

/** Host de tenant ativo, ou null (console, raiz, endereço inválido ou tenant suspenso). */
async function tenantDoHost(host: string | null): Promise<TenantDoAcesso | null> {
  const area = resolverArea(host);
  return area.tipo === "tenant" ? tenantPorSlug(area.slug) : null;
}

/** Metadados do recurso protegido (RFC 9728) do MCP deste tenant. */
export async function metadadosDoRecurso(host: string | null) {
  const t = await tenantDoHost(host);
  if (!t || !host) return null;
  return {
    resource: enderecoDoMcp(host),
    authorization_servers: [`${protocolo()}://${host}/api/auth`],
    scopes_supported: [ESCOPO_MCP, "offline_access"],
    bearer_methods_supported: ["header"],
    resource_name: t.nomeExibido,
  };
}

/** Metadados do servidor de autorização (RFC 8414), só no endereço de um tenant. */
export async function metadadosDoServidor(pedido: Request): Promise<Response> {
  if (!(await tenantDoHost(pedido.headers.get("host")))) return new Response(null, { status: 404 });
  return metadadosDoServidorDeAutorizacao(pedido);
}

/** Cabeçalho WWW-Authenticate da resposta 401 do MCP (especificação de autorização do MCP). */
export function desafioDoMcp(host: string, tokenInvalido = false): string {
  const erro = tokenInvalido ? ', error="invalid_token"' : "";
  return `Bearer resource_metadata="${enderecoDosMetadadosDoRecurso(host)}", scope="${ESCOPO_MCP} offline_access"${erro}`;
}

// --- Rotas HTTP do Better Auth (/api/auth/*) -----------------------------------

/**
 * Só estes caminhos do Better Auth respondem por HTTP: o servidor OAuth do
 * MCP e o retorno do login com Google e Microsoft. O resto da autenticação
 * é chamado pelas ações das telas (sem rota pública).
 */
const ROTAS_LIBERADAS: Record<string, ("GET" | "POST")[]> = {
  "/oauth2/authorize": ["GET"],
  "/oauth2/token": ["POST"],
  "/oauth2/register": ["POST"],
  "/oauth2/revoke": ["POST"],
  "/error": ["GET"],
  "/callback/google": ["GET", "POST"],
  "/callback/microsoft": ["GET", "POST"],
};

const recursosGarantidos = new Set<string>();

/**
 * O endereço do MCP do tenant vira um recurso OAuth no primeiro pedido (com
 * a grafia pedida pelo assistente, que pode trazer barra no fim).
 */
async function garantirRecurso(host: string, t: TenantDoAcesso, pedidos: string[]): Promise<void> {
  for (const identificador of new Set([enderecoDoMcp(host), ...pedidos])) {
    if (recursosGarantidos.has(identificador)) continue;
    const agora = new Date();
    await banco()
      .insert(oauthRecurso)
      .values({ identifier: identificador, name: `MCP ${t.slug}`, createdAt: agora, updatedAt: agora })
      .onConflictDoNothing();
    recursosGarantidos.add(identificador);
  }
}

/** É o MCP deste endereço (aceita barra no fim)? */
const mesmoRecurso = (recurso: string, host: string) => recurso.replace(/\/+$/, "") === enderecoDoMcp(host);

const erroOAuth = (error: string, descricao: string, status = 400) =>
  new Response(JSON.stringify({ error, error_description: descricao }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/** O pedido só pode citar o recurso (MCP) deste tenant: nunca o de outro endereço. */
function recursosDeOutroTenant(recursos: string[], host: string): boolean {
  return recursos.some((r) => !mesmoRecurso(r, host));
}

function cookieDeRetorno(valor: string, maxAge: number): string {
  const seguro = protocolo() === "https" ? "; Secure" : "";
  return `${COOKIE_RETORNO_OAUTH}=${encodeURIComponent(valor)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${seguro}`;
}

/** Leva ao login (ou à configuração do 2FA) guardando o pedido para retomar depois. */
function irParaOLogin(destino: string, retorno: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      location: destino,
      "set-cookie": cookieDeRetorno(retorno, 15 * 60),
      "cache-control": "no-store",
    },
  });
}

/** Pedido de autorização sem prompt=login (o login já foi feito por nós). */
function retornoDoPedido(url: URL): string {
  const q = new URLSearchParams(url.search);
  const prompt = (q.get("prompt") ?? "").split(" ").filter((p) => p && p !== "login");
  if (prompt.length) q.set("prompt", prompt.join(" "));
  else q.delete("prompt");
  return `${CAMINHO_AUTORIZAR}?${q.toString()}`;
}

/** Atende /api/auth/*: confere endereço, recurso, login e 2FA e repassa ao Better Auth. */
export async function atenderPedidoDeAutenticacao(original: Request): Promise<Response> {
  let pedido = original;
  const url = new URL(pedido.url);
  const caminho = url.pathname.replace(/^\/api\/auth/, "") || "/";
  const metodos = ROTAS_LIBERADAS[caminho];
  if (!metodos) return new Response(null, { status: 404 });
  if (!metodos.includes(pedido.method as "GET"))
    return new Response(null, { status: 405, headers: { allow: metodos.join(", ") } });
  const host = pedido.headers.get("host");
  const t = await tenantDoHost(host);
  if (!t || !host) return new Response(null, { status: 404 });

  if (caminho === "/oauth2/authorize") {
    const recursos = url.searchParams.getAll("resource");
    if (recursosDeOutroTenant(recursos, host))
      return erroOAuth("invalid_target", "resource must be this tenant's MCP endpoint");
    await garantirRecurso(host, t, recursos);
    // Sempre com renovação: o assistente que pede só "mcp:leitura" não perde a conexão a cada hora.
    const escopo = url.searchParams.get("scope");
    if (escopo && !escopo.split(" ").includes("offline_access")) {
      url.searchParams.set("scope", `${escopo} offline_access`);
      pedido = new Request(url, { headers: pedido.headers, method: "GET" });
    }
    const acesso = await obterAcesso(pedido.headers);
    const retorno = retornoDoPedido(url);
    if (acesso?.area !== "tenant") return irParaOLogin("/entrar?oauth=1", retorno);
    const pendencia = pendenciaDeDoisFatores(acesso);
    if (pendencia === "configurar") return irParaOLogin("/configurar-2fa", retorno);
    if (pendencia === "reentrar") return irParaOLogin("/entrar?oauth=2fa", retorno);
    const r = await repassarAoBetterAuth(pedido);
    // prompt=login ou max_age vencido: o Better Auth manda ao login; guardamos o retorno.
    if (r.headers.get("location")?.startsWith("/entrar")) return irParaOLogin("/entrar?oauth=1", retorno);
    return r;
  }

  if (caminho === "/oauth2/token") {
    const recursos = new URLSearchParams(await pedido.clone().text()).getAll("resource");
    if (recursosDeOutroTenant(recursos, host))
      return erroOAuth("invalid_target", "resource must be this tenant's MCP endpoint");
    await garantirRecurso(host, t, recursos);
  }
  return repassarAoBetterAuth(pedido);
}

/** Destino do retorno guardado no login, se for um pedido de autorização válido. */
export function destinoDoRetorno(valor: string | undefined): string | null {
  if (!valor) return null;
  const destino = decodeURIComponent(valor);
  return destino.startsWith(`${CAMINHO_AUTORIZAR}?`) ? destino : null;
}

// --- Token OAuth no MCP ------------------------------------------------------

export type AcessoOAuth = { acesso: AcessoTenant; cliente: string };

const hashDoTokenOAuth = (token: string) => createHash("sha256").update(token).digest("base64url");

/** É um token OAuth (e não uma chave de API)? */
export const ehTokenOAuth = (autorizacao: string | null) =>
  Boolean(autorizacao?.startsWith(`Bearer ${PREFIXO_TOKEN_OAUTH}`));

/**
 * Acesso pelo token OAuth do cabeçalho Authorization: token ativo, emitido
 * neste tenant e para o MCP deste endereço, aplicativo não desativado e
 * vínculo ativo da pessoa. Age exatamente como ela (perfis e participações).
 */
export async function acessoPorTokenOAuth(headers: Headers): Promise<AcessoOAuth | null> {
  const autorizacao = headers.get("authorization");
  const host = headers.get("host");
  if (!ehTokenOAuth(autorizacao) || !host) return null;
  const t = await tenantDoHost(host);
  if (!t) return null;
  const segredo = autorizacao!.slice(`Bearer ${PREFIXO_TOKEN_OAUTH}`.length).trim();
  const [tk] = await banco()
    .select({
      id: oauthTokenAcesso.id,
      usuarioId: oauthTokenAcesso.userId,
      tenantId: oauthTokenAcesso.referenceId,
      escopos: oauthTokenAcesso.scopes,
      recursos: oauthTokenAcesso.resources,
      expiraEm: oauthTokenAcesso.expiresAt,
      revogado: oauthTokenAcesso.revoked,
      cliente: oauthCliente.name,
      clienteDesativado: oauthCliente.disabled,
    })
    .from(oauthTokenAcesso)
    .innerJoin(oauthCliente, eq(oauthCliente.clientId, oauthTokenAcesso.clientId))
    .where(eq(oauthTokenAcesso.token, hashDoTokenOAuth(segredo)));
  if (!tk || tk.revogado || tk.clienteDesativado || !tk.usuarioId) return null;
  if (!tk.expiraEm || tk.expiraEm.getTime() <= Date.now()) return null;
  if (tk.tenantId !== t.id) return null; // token de outro tenant
  if (!tk.escopos.includes(ESCOPO_MCP)) return null;
  if (tk.recursos?.length && !tk.recursos.some((r) => mesmoRecurso(r, host))) return null;

  const usuarioId = tk.usuarioId;
  const [u] = await banco()
    .select({
      nome: usuarioTabela.name,
      email: usuarioTabela.email,
      autenticador: usuarioTabela.twoFactorEnabled,
    })
    .from(usuarioTabela)
    .where(eq(usuarioTabela.id, usuarioId));
  if (!u) return null;
  const [passkey] = await banco()
    .select({ id: chaveDeAcesso.id })
    .from(chaveDeAcesso)
    .where(eq(chaveDeAcesso.userId, usuarioId))
    .limit(1);
  const [v] = await comTenant(t.id, async (tx) => {
    const vinculos = await tx
      .select({ administrador: vinculoTenant.administrador, exige: vinculoTenant.exigeDoisFatores })
      .from(vinculoTenant)
      .where(and(eq(vinculoTenant.usuarioId, usuarioId), eq(vinculoTenant.situacao, "ativo")));
    const porPerfil = vinculos.length > 0 && (await exigidosPorPerfil(tx, [usuarioId])).has(usuarioId);
    return vinculos.map((x) => ({ ...x, porPerfil }));
  });
  if (!v) return null; // vínculo revogado: corta na hora (ADR-0019, regra 9)
  const doisFatoresAtivo = Boolean(u.autenticador) || Boolean(passkey);
  const exigeDoisFatores = v.administrador || t.exigeDoisFatoresDeTodos || v.porPerfil || v.exige;
  // Passou a ser obrigado e ainda não tem segundo fator: bloqueado, como nas telas.
  if (exigeDoisFatores && !doisFatoresAtivo) return null;
  // Lista de IPs do escritório (ADR-0033): fora da rede, o token não vale.
  if (await foraDaRede(t.id, usuarioId, ipDoPedido(headers))) return null;
  // Termos de uso: sem o aceite da versão atual (feito na tela), o token não vale.
  if (!(await comTenant(t.id, (tx) => aceitouTermos(tx, usuarioId)))) return null;
  return {
    cliente: tk.cliente ?? "",
    acesso: {
      area: "tenant",
      tenant: t,
      usuario: {
        id: usuarioId,
        nome: u.nome,
        email: u.email,
        temAutenticador: Boolean(u.autenticador),
        temPasskey: Boolean(passkey),
        doisFatoresAtivo,
      },
      administrador: v.administrador,
      exigeDoisFatores,
      sessaoId: `oauth:${tk.id}`,
      // O consentimento foi dado numa sessão em dia com o 2FA (atenderPedidoDeAutenticacao).
      segundoFatorNaSessao: true,
    },
  };
}

// --- Tela de consentimento ------------------------------------------------------

export type PedidoDeAutorizacao = {
  cliente: { id: string; nome: string; destino: string };
  somenteLeitura: true;
  usuario: { nome: string; email: string };
  tenant: string;
};

/** Monta a consulta (texto) a partir dos parâmetros da tela, preservando valores repetidos. */
export function consultaDosParametros(parametros: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(parametros)) {
    if (Array.isArray(v)) v.forEach((x) => q.append(k, x));
    else if (typeof v === "string") q.append(k, v);
  }
  return q.toString();
}

/** Dados da tela de consentimento, só para pedido assinado pelo servidor e no tenant da sessão. */
export async function pedidoDeAutorizacao(
  acesso: Acesso,
  consulta: string,
): Promise<PedidoDeAutorizacao | null> {
  const a = exigirTenant(acesso);
  if (!(await consultaAssinadaValida(consulta))) return null;
  const q = new URLSearchParams(consulta);
  const clienteId = q.get("client_id");
  const retorno = q.get("redirect_uri");
  if (!clienteId || !retorno) return null;
  if (recursosDeOutroTenant(q.getAll("resource"), `${a.tenant.slug}.${dominio()}`)) return null;
  const [c] = await banco()
    .select({ id: oauthCliente.id, nome: oauthCliente.name, desativado: oauthCliente.disabled })
    .from(oauthCliente)
    .where(eq(oauthCliente.clientId, clienteId));
  if (!c || c.desativado) return null;
  let destino = "";
  try {
    destino = new URL(retorno).host;
  } catch {
    return null;
  }
  return {
    cliente: { id: c.id, nome: c.nome?.trim() || destino, destino },
    somenteLeitura: true,
    usuario: { nome: a.usuario.nome, email: a.usuario.email },
    tenant: a.tenant.nomeExibido,
  };
}

async function auditarOAuth(
  a: AcessoTenant,
  tipo: string,
  alvoId: string,
  detalhes: Record<string, string | boolean>,
): Promise<void> {
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(eventoAuditoria).values({
      tenantId: a.tenant.id,
      tipo,
      atorId: a.usuario.id,
      alvoTipo: "conexao_mcp",
      alvoId,
      detalhes,
    }),
  );
}

/** Autoriza ou recusa; devolve o endereço de volta ao aplicativo (com o código, se autorizado). */
export async function responderAutorizacao(
  headers: Headers,
  consulta: string,
  aceitar: boolean,
): Promise<{ url: string } | { erro: string }> {
  const acesso = await obterAcesso(headers);
  let a: AcessoTenant;
  try {
    a = exigirTenant(acesso);
  } catch {
    return { erro: "acesso.autorizar.erroSessao" };
  }
  const pedido = await pedidoDeAutorizacao(a, consulta);
  if (!pedido) return { erro: "acesso.autorizar.erroPedido" };
  const url = await responderConsentimento(headers, consulta, aceitar);
  if (!url) return { erro: "acesso.autorizar.erroPedido" };
  await auditarOAuth(a, aceitar ? "mcp.oauth.autorizado" : "mcp.oauth.recusado", pedido.cliente.id, {
    cliente: pedido.cliente.nome,
    destino: pedido.cliente.destino,
  });
  return { url };
}

// --- Conexões autorizadas (ver e revogar) --------------------------------------

export type ConexaoMcp = {
  id: string;
  cliente: string;
  destino: string;
  usuario: { id: string; nome: string; email: string } | null;
  autorizadaEm: Date | null;
  ultimoAcesso: Date | null;
};

async function listar(t: TenantDoAcesso, usuarioId: string | null): Promise<ConexaoMcp[]> {
  const filtros = [eq(oauthConsentimento.referenceId, t.id)];
  if (usuarioId) filtros.push(eq(oauthConsentimento.userId, usuarioId));
  const linhas = await banco()
    .select({
      id: oauthConsentimento.id,
      clienteId: oauthConsentimento.clientId,
      usuarioId: oauthConsentimento.userId,
      autorizadaEm: oauthConsentimento.updatedAt,
      cliente: oauthCliente.name,
      retornos: oauthCliente.redirectUris,
      nome: usuarioTabela.name,
      email: usuarioTabela.email,
    })
    .from(oauthConsentimento)
    .innerJoin(oauthCliente, eq(oauthCliente.clientId, oauthConsentimento.clientId))
    .leftJoin(usuarioTabela, eq(usuarioTabela.id, oauthConsentimento.userId))
    .where(and(...filtros))
    .orderBy(desc(oauthConsentimento.updatedAt));
  if (!linhas.length) return [];
  const usos = await banco()
    .select({
      clienteId: oauthTokenAcesso.clientId,
      usuarioId: oauthTokenAcesso.userId,
      ultimo: max(oauthTokenAcesso.createdAt),
    })
    .from(oauthTokenAcesso)
    .where(
      and(
        eq(oauthTokenAcesso.referenceId, t.id),
        inArray(
          oauthTokenAcesso.clientId,
          linhas.map((l) => l.clienteId),
        ),
      ),
    )
    .groupBy(oauthTokenAcesso.clientId, oauthTokenAcesso.userId);
  const destinoDe = (uris: string[]) => {
    try {
      return new URL(uris[0] ?? "").host;
    } catch {
      return "";
    }
  };
  return linhas.map((l) => ({
    id: l.id,
    cliente: l.cliente?.trim() || destinoDe(l.retornos),
    destino: destinoDe(l.retornos),
    usuario: l.usuarioId && l.nome ? { id: l.usuarioId, nome: l.nome, email: l.email ?? "" } : null,
    autorizadaEm: l.autorizadaEm,
    ultimoAcesso:
      usos.find((u) => u.clienteId === l.clienteId && u.usuarioId === l.usuarioId)?.ultimo ?? null,
  }));
}

/** Conexões que a própria pessoa autorizou neste tenant (Minha conta). */
export async function minhasConexoes(acesso: Acesso | null): Promise<ConexaoMcp[]> {
  const a = exigirTenant(acesso);
  return listar(a.tenant, a.usuario.id);
}

/** Todas as conexões autorizadas no tenant (administrador). */
export async function conexoesDoTenant(acesso: Acesso | null): Promise<ConexaoMcp[]> {
  const a = exigirAdministrador(acesso);
  return listar(a.tenant, null);
}

/**
 * Revoga uma conexão: apaga o consentimento e invalida na hora os tokens de
 * acesso e de renovação daquele aplicativo para a pessoa neste tenant. A
 * própria pessoa revoga as suas; o administrador, qualquer uma do tenant.
 */
export async function revogarConexao(acesso: Acesso | null, consentimentoId: string): Promise<{ ok: true }> {
  const a = exigirTenant(acesso);
  const [c] = await banco()
    .select({
      id: oauthConsentimento.id,
      clienteId: oauthConsentimento.clientId,
      usuarioId: oauthConsentimento.userId,
      cliente: oauthCliente.name,
      registroId: oauthCliente.id,
    })
    .from(oauthConsentimento)
    .innerJoin(oauthCliente, eq(oauthCliente.clientId, oauthConsentimento.clientId))
    .where(and(eq(oauthConsentimento.id, consentimentoId), eq(oauthConsentimento.referenceId, a.tenant.id)));
  if (!c || !c.usuarioId) throw new AcessoNegado();
  const propria = c.usuarioId === a.usuario.id;
  if (!propria) exigirAdministrador(a);
  const agora = new Date();
  const mesmos = <T extends typeof oauthTokenAcesso | typeof oauthTokenRenovacao>(tb: T) =>
    and(
      eq(tb.clientId, c.clienteId),
      eq(tb.userId, c.usuarioId!),
      eq(tb.referenceId, a.tenant.id),
      isNull(tb.revoked),
    );
  await banco().transaction(async (tx) => {
    await tx.delete(oauthConsentimento).where(eq(oauthConsentimento.id, c.id));
    await tx.update(oauthTokenAcesso).set({ revoked: agora }).where(mesmos(oauthTokenAcesso));
    await tx.update(oauthTokenRenovacao).set({ revoked: agora }).where(mesmos(oauthTokenRenovacao));
  });
  await auditarOAuth(a, "mcp.oauth.revogado", c.registroId, {
    cliente: c.cliente ?? "",
    pelaPropriaPessoa: propria,
    usuarioId: c.usuarioId,
  });
  return { ok: true };
}

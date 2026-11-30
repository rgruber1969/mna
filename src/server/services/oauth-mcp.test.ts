import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { atenderMcp } from "@/server/mcp/servidor";
import { obterAcesso } from "./acesso";
import {
  atenderPedidoDeAutenticacao,
  conexoesDoTenant,
  enderecoDoMcp,
  metadadosDoRecurso,
  metadadosDoServidor,
  minhasConexoes,
  pedidoDeAutorizacao,
  responderAutorizacao,
  revogarConexao,
} from "./oauth-mcp";

/**
 * OAuth no servidor MCP (ADR-0028) contra o banco de testes: metadados,
 * registro dinâmico, autorização com PKCE, token preso ao tenant, recusa
 * sem login, permissões da pessoa e revogação.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
const sufixo = Date.now().toString(36);
const slugA = `oa-${sufixo}`;
const slugB = `ob-${sufixo}`;
const hostA = `${slugA}.${dominio}`;
const hostB = `${slugB}.${dominio}`;
const senha = "senha-de-teste-123";
const emails = { ana: `ana-oauth-${sufixo}@exemplo.test`, rui: `rui-oauth-${sufixo}@exemplo.test` };
const RETORNO = "https://assistente.exemplo.test/callback";
let tenantA = "";
let tenantB = "";
let clienteId = "";

const url = (host: string, caminho: string) => `http://${host}${caminho}`;

async function criarConta(nome: string, email: string): Promise<string> {
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: nome, email, emailVerified: true },
    { method: "admin" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: u.id,
    providerId: "credential",
    accountId: u.id,
    password: await ctx.password.hash(senha),
  });
  return u.id;
}

async function login(host: string, email: string): Promise<string> {
  const r = await auth.api.signInEmail({
    body: { email, password: senha },
    headers: new Headers({ host }),
    returnHeaders: true,
  });
  return r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

function pkce() {
  const verificador = randomBytes(32).toString("base64url");
  return { verificador, desafio: createHash("sha256").update(verificador).digest("base64url") };
}

function pedidoDeAutorizar(host: string, desafio: string, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clienteId,
    redirect_uri: RETORNO,
    code_challenge: desafio,
    code_challenge_method: "S256",
    state: "estado-123",
    resource: enderecoDoMcp(host),
    ...extra,
  });
  return url(host, `/api/auth/oauth2/authorize?${q}`);
}

const navegar = (endereco: string, host: string, cookie?: string) =>
  atenderPedidoDeAutenticacao(
    new Request(endereco, {
      headers: { host, accept: "text/html", ...(cookie ? { cookie } : {}) },
      redirect: "manual",
    }),
  );

const trocar = (host: string, campos: Record<string, string>) =>
  atenderPedidoDeAutenticacao(
    new Request(url(host, "/api/auth/oauth2/token"), {
      method: "POST",
      headers: { host, "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(campos).toString(),
    }),
  );

/** Faz todo o fluxo (login, autorização, consentimento) e devolve o código e o verificador. */
async function autorizar(
  email: string,
  extra: Record<string, string> = {},
): Promise<{ codigo: string; verificador: string; cookie: string }> {
  const { verificador, desafio } = pkce();
  const cookie = await login(hostA, email);
  const r = await navegar(pedidoDeAutorizar(hostA, desafio, extra), hostA, cookie);
  expect(r.status).toBe(302);
  const consentimento = new URL(r.headers.get("location")!, url(hostA, "/"));
  if (consentimento.pathname !== "/autorizar") {
    // Já autorizado antes: o código vem direto, sem nova tela de consentimento.
    expect(consentimento.origin + consentimento.pathname).toBe(RETORNO);
    return { codigo: consentimento.searchParams.get("code")!, verificador, cookie };
  }
  const headers = new Headers({ host: hostA, cookie });
  const consulta = consentimento.search.slice(1);
  const pedido = await pedidoDeAutorizacao((await obterAcesso(headers))!, consulta);
  expect(pedido).toMatchObject({
    cliente: { nome: "Assistente de Teste", destino: "assistente.exemplo.test" },
  });
  const resposta = await responderAutorizacao(headers, consulta, true);
  expect(resposta).toHaveProperty("url");
  const volta = new URL((resposta as { url: string }).url);
  expect(volta.origin + volta.pathname).toBe(RETORNO);
  expect(volta.searchParams.get("state")).toBe("estado-123");
  return { codigo: volta.searchParams.get("code")!, verificador, cookie };
}

async function obterTokens(email: string) {
  const { codigo, verificador } = await autorizar(email);
  const r = await trocar(hostA, {
    grant_type: "authorization_code",
    code: codigo,
    redirect_uri: RETORNO,
    client_id: clienteId,
    code_verifier: verificador,
    resource: enderecoDoMcp(hostA),
  });
  expect(r.status).toBe(200);
  return (await r.json()) as { access_token: string; refresh_token: string; token_type: string };
}

const mcp = (host: string, token: string | null, corpo: unknown) =>
  atenderMcp(
    new Request(url(host, "/api/mcp"), {
      method: "POST",
      headers: {
        host,
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(corpo),
    }),
  );

const listarEmpresas = (host: string, token: string) =>
  mcp(host, token, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "listar_empresas", arguments: {} },
  });

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Tenant OAuth A'), ($2, 'Tenant OAuth B') returning id`,
    [slugA, slugB],
  );
  [tenantA, tenantB] = t.rows.map((x) => x.id);
  const ana = await criarConta("Ana OAuth", emails.ana);
  const rui = await criarConta("Rui OAuth", emails.rui);
  await dono.query(
    `insert into vinculo_tenant (tenant_id, usuario_id, situacao, administrador) values ($1, $2, 'ativo', false), ($1, $3, 'ativo', false), ($4, $2, 'ativo', false)`,
    [tenantA, ana, rui, tenantB],
  );
  const perfil = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, matriz) values ($1, 'tenant', 'Leitura', $2) returning id`,
    [tenantA, JSON.stringify({ empresas: ["ver"] })],
  );
  await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
    tenantA,
    ana,
    perfil.rows[0].id,
  ]);
});

afterAll(async () => {
  await dono.query(`delete from oauth_cliente where id_cliente = $1`, [clienteId]);
  await dono.query(`delete from oauth_recurso where identificador like $1`, [`%-${sufixo}.%`]);
  await dono.query(`delete from tenant where slug in ($1, $2)`, [slugA, slugB]);
  await dono.query(`delete from usuario where email like $1`, [`%-oauth-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("OAuth do MCP: descoberta e registro", () => {
  it("MCP sem credencial responde 401 apontando para os metadados do recurso", async () => {
    const r = await mcp(hostA, null, { jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain(
      `resource_metadata="http://${hostA}/.well-known/oauth-protected-resource/api/mcp"`,
    );
  });

  it("publica os metadados do recurso e do servidor de autorização do tenant", async () => {
    expect(await metadadosDoRecurso(hostA)).toMatchObject({
      resource: `http://${hostA}/api/mcp`,
      authorization_servers: [`http://${hostA}/api/auth`],
    });
    expect(await metadadosDoRecurso(`admin.${dominio}`)).toBeNull();
    const r = await metadadosDoServidor(
      new Request(url(hostA, "/.well-known/oauth-authorization-server/api/auth"), {
        headers: { host: hostA },
      }),
    );
    expect(r.status).toBe(200);
    const m = (await r.json()) as Record<string, unknown>;
    expect(m).toMatchObject({
      issuer: `http://${hostA}/api/auth`,
      authorization_endpoint: `http://${hostA}/api/auth/oauth2/authorize`,
      token_endpoint: `http://${hostA}/api/auth/oauth2/token`,
      registration_endpoint: `http://${hostA}/api/auth/oauth2/register`,
    });
    expect(m.code_challenge_methods_supported).toContain("S256");
  });

  it("aceita registro dinâmico de cliente público (sem login)", async () => {
    const r = await atenderPedidoDeAutenticacao(
      new Request(url(hostA, "/api/auth/oauth2/register"), {
        method: "POST",
        headers: { host: hostA, "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Assistente de Teste",
          redirect_uris: [RETORNO],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      }),
    );
    expect([200, 201]).toContain(r.status);
    clienteId = ((await r.json()) as { client_id: string }).client_id;
    expect(clienteId).toBeTruthy();
  });

  it("libera só as rotas do OAuth: o login do Better Auth não responde por HTTP", async () => {
    const r = await atenderPedidoDeAutenticacao(
      new Request(url(hostA, "/api/auth/sign-in/email"), { method: "POST", headers: { host: hostA } }),
    );
    expect(r.status).toBe(404);
  });
});

describe("OAuth do MCP: autorização", () => {
  it("sem login, leva à tela de entrada guardando o pedido para retomar", async () => {
    const r = await navegar(pedidoDeAutorizar(hostA, pkce().desafio), hostA);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/entrar?oauth=1");
    expect(r.headers.get("set-cookie")).toMatch(/app\.retorno_oauth=%2Fapi%2Fauth%2Foauth2%2Fauthorize/);
  });

  it("recusa pedir o MCP de outro tenant", async () => {
    const r = await navegar(
      pedidoDeAutorizar(hostA, pkce().desafio, { resource: enderecoDoMcp(hostB) }),
      hostA,
      await login(hostA, emails.ana),
    );
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: "invalid_target" });
  });

  it("troca o código só com o verificador PKCE certo e o token age como a pessoa, só no tenant", async () => {
    const { codigo } = await autorizar(emails.ana);
    const errado = await trocar(hostA, {
      grant_type: "authorization_code",
      code: codigo,
      redirect_uri: RETORNO,
      client_id: clienteId,
      code_verifier: pkce().verificador,
    });
    expect(errado.status).toBe(400);
    expect(await errado.json()).toMatchObject({ error: "invalid_grant" });
    const { access_token, refresh_token } = await obterTokens(emails.ana);
    expect(access_token.startsWith("oat_")).toBe(true);
    expect(refresh_token.startsWith("ort_")).toBe(true);

    const r = await listarEmpresas(hostA, access_token);
    expect(r.status).toBe(200);
    const corpo = (await r.json()) as { result: { isError: boolean } };
    expect(corpo.result.isError).toBe(false);
    const ev = await dono.query<{ detalhes: Record<string, string> }>(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'mcp.ferramenta'`,
      [tenantA],
    );
    expect(
      ev.rows.some((e) => e.detalhes.via === "oauth" && e.detalhes.cliente === "Assistente de Teste"),
    ).toBe(true);

    // Ana também tem vínculo em B, mas o token foi emitido em A.
    const outro = await listarEmpresas(hostB, access_token);
    expect(outro.status).toBe(401);
    expect(outro.headers.get("www-authenticate")).toContain('error="invalid_token"');

    // Renovação sem novo login.
    const renovado = await trocar(hostA, {
      grant_type: "refresh_token",
      refresh_token,
      client_id: clienteId,
    });
    expect(renovado.status).toBe(200);
    const novo = ((await renovado.json()) as { access_token: string }).access_token;
    expect((await listarEmpresas(hostA, novo)).status).toBe(200);
  });

  it("aceita o endereço do MCP com barra no fim e sempre devolve a renovação", async () => {
    const recurso = `${enderecoDoMcp(hostA)}/`;
    const { codigo, verificador } = await autorizar(emails.ana, { scope: "mcp:leitura", resource: recurso });
    const r = await trocar(hostA, {
      grant_type: "authorization_code",
      code: codigo,
      redirect_uri: RETORNO,
      client_id: clienteId,
      code_verifier: verificador,
      resource: recurso,
    });
    expect(r.status).toBe(200);
    const tokens = (await r.json()) as { access_token: string; refresh_token?: string };
    expect(tokens.refresh_token).toBeTruthy();
    expect((await listarEmpresas(hostA, tokens.access_token)).status).toBe(200);
  });

  it("respeita as permissões de quem autorizou", async () => {
    const { access_token } = await obterTokens(emails.rui); // Rui não tem perfil
    const r = (await (await listarEmpresas(hostA, access_token)).json()) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toMatch(/Sem permissão/);
  });

  it("a chave de API continua valendo (credencial falsa recusada com 401)", async () => {
    const r = await mcp(hostA, "chv_falsa", { jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(r.status).toBe(401);
  });
});

describe("OAuth do MCP: conexões e revogação", () => {
  it("a pessoa vê e revoga a própria conexão; o token deixa de valer na hora; tudo auditado", async () => {
    const { access_token } = await obterTokens(emails.ana);
    const headers = new Headers({ host: hostA, cookie: await login(hostA, emails.ana) });
    const acesso = await obterAcesso(headers);
    const minhas = await minhasConexoes(acesso);
    expect(minhas).toHaveLength(1);
    expect(minhas[0]).toMatchObject({ cliente: "Assistente de Teste", destino: "assistente.exemplo.test" });
    // Não é administrador: não vê as do tenant.
    await expect(conexoesDoTenant(acesso)).rejects.toThrow();

    // Rui não revoga a conexão de Ana.
    const rui = await obterAcesso(new Headers({ host: hostA, cookie: await login(hostA, emails.rui) }));
    await expect(revogarConexao(rui, minhas[0].id)).rejects.toThrow();

    await revogarConexao(acesso, minhas[0].id);
    expect((await listarEmpresas(hostA, access_token)).status).toBe(401);
    expect(await minhasConexoes(acesso)).toHaveLength(0);

    const tipos = await dono.query<{ tipo: string }>(
      `select tipo from evento_auditoria where tenant_id = $1 and tipo like 'mcp.oauth.%'`,
      [tenantA],
    );
    const lista = tipos.rows.map((x) => x.tipo);
    expect(lista).toContain("mcp.oauth.autorizado");
    expect(lista).toContain("mcp.oauth.revogado");
  });

  it("o administrador vê e revoga as conexões do tenant", async () => {
    const { access_token } = await obterTokens(emails.rui);
    // Ana passa a administradora, numa sessão aberta com dois fatores (exigência do administrador).
    const cookie = await login(hostA, emails.ana);
    await dono.query(
      `update vinculo_tenant set administrador = true where tenant_id = $1 and usuario_id = (select id from usuario where email = $2)`,
      [tenantA, emails.ana],
    );
    await dono.query(`update usuario set dois_fatores_ativo = true where email = $1`, [emails.ana]);
    await dono.query(
      `update sessao set segundo_fator = true where usuario_id = (select id from usuario where email = $1) and area = $2`,
      [emails.ana, `tenant:${tenantA}`],
    );
    try {
      const admin = await obterAcesso(new Headers({ host: hostA, cookie }));
      const todas = await conexoesDoTenant(admin);
      const doRui = todas.find((c) => c.usuario?.email === emails.rui);
      expect(doRui).toBeTruthy();
      await revogarConexao(admin, doRui!.id);
      expect((await listarEmpresas(hostA, access_token)).status).toBe(401);
      const ev = await dono.query<{ detalhes: Record<string, unknown> }>(
        `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'mcp.oauth.revogado'`,
        [tenantA],
      );
      expect(ev.rows.some((e) => e.detalhes.pelaPropriaPessoa === false)).toBe(true);
    } finally {
      await dono.query(`update vinculo_tenant set administrador = false where tenant_id = $1`, [tenantA]);
      await dono.query(`update usuario set dois_fatores_ativo = false where email = $1`, [emails.ana]);
    }
  });

  it("vínculo revogado corta o token na hora", async () => {
    const { access_token } = await obterTokens(emails.rui);
    await dono.query(
      `update vinculo_tenant set situacao = 'revogado' where tenant_id = $1 and usuario_id = (select id from usuario where email = $2)`,
      [tenantA, emails.rui],
    );
    expect((await listarEmpresas(hostA, access_token)).status).toBe(401);
    await dono.query(
      `update vinculo_tenant set situacao = 'ativo' where tenant_id = $1 and usuario_id = (select id from usuario where email = $2)`,
      [tenantA, emails.rui],
    );
  });
});

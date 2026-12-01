import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import type { AcessoTenant } from "@/server/services/acesso";
import { atenderMcp, FERRAMENTAS, responder } from "@/server/mcp/servidor";

/** Servidor MCP contra o banco de testes: protocolo, permissões e auditoria. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `mcp-${sufixo}`;
let tenantId = "";
let dealId = "";
const ids: Record<"leitor" | "semPerfil", string> = { leitor: "", semPerfil: "" };

const acesso = (quem: keyof typeof ids): AcessoTenant =>
  ({
    area: "tenant",
    tenant: { id: tenantId, slug, nome: "MCP", nomeExibido: "Escritório MCP", modoPermissoes: "perfil" },
    usuario: { id: ids[quem], nome: quem, email: "" },
    administrador: false,
  }) as unknown as AcessoTenant;

const chamar = async (quem: keyof typeof ids, name: string, args: Record<string, unknown> = {}) =>
  (
    await responder(acesso(quem), {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    })
  )?.result as { isError: boolean; content: { text: string }[] };

beforeAll(async () => {
  tenantId = (
    await dono.query<{ id: string }>(`insert into tenant (slug, nome) values ($1, 'MCP') returning id`, [
      slug,
    ])
  ).rows[0].id;
  const perfil = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, matriz) values ($1, 'tenant', 'Leitura', $2) returning id`,
    [tenantId, JSON.stringify({ deals: ["ver"], empresas: ["ver"] })],
  );
  const ctx = await auth.$context;
  for (const quem of Object.keys(ids) as (keyof typeof ids)[]) {
    const u = await ctx.internalAdapter.createUser(
      { name: `${quem} teste`, email: `${quem}-mcp-${sufixo}@exemplo.test`, emailVerified: true },
      { method: "admin" },
    );
    ids[quem] = u.id;
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`,
      [tenantId, u.id],
    );
    if (quem === "leitor")
      await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
        tenantId,
        u.id,
        perfil.rows[0].id,
      ]);
  }
  dealId = (
    await dono.query<{ id: string }>(
      `insert into deal (tenant_id, numero, nome_interno, codinome, data_inicio)
       values ($1, 1, 'Venda Teste', 'Projeto Teste', '2026-11-01') returning id`,
      [tenantId],
    )
  ).rows[0].id;
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like $1`, [`%-mcp-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("servidor MCP", () => {
  it("apresenta-se e lista só ferramentas de leitura", async () => {
    const ini = await responder(acesso("leitor"), {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(ini?.result).toMatchObject({ protocolVersion: "2025-03-26", capabilities: { tools: {} } });
    expect(
      await responder(acesso("leitor"), { jsonrpc: "2.0", method: "notifications/initialized" }),
    ).toBeNull();
    const lista = (await responder(acesso("leitor"), { jsonrpc: "2.0", id: 2, method: "tools/list" }))
      ?.result as {
      tools: { name: string; annotations: { readOnlyHint: boolean } }[];
    };
    expect(lista.tools).toHaveLength(FERRAMENTAS.length);
    expect(lista.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
    expect(lista.tools.map((t) => t.name)).not.toContain("criar_tarefa");
  });

  it("aplica as mesmas permissões das telas e da API e audita cada chamada", async () => {
    const empresas = await chamar("leitor", "listar_empresas");
    expect(empresas.isError).toBe(false);
    expect(JSON.parse(empresas.content[0].text)).toHaveProperty("itens");
    // Sem perfil: negado, como na API (403).
    expect((await chamar("semPerfil", "listar_empresas")).content[0].text).toMatch(/Sem permissão/);
    // Negócio em que não participa: nada aparece (mesmo sigilo da API).
    const ofertas = await chamar("leitor", "listar_ofertas", { negocio_id: dealId });
    expect(ofertas.isError).toBe(true);
    const negocios = JSON.parse((await chamar("leitor", "listar_negocios")).content[0].text);
    expect(negocios.itens).toHaveLength(0);
    // Parâmetros inválidos não chegam ao serviço.
    expect((await chamar("leitor", "ver_negocio", { id: "x" })).content[0].text).toMatch(
      /Parâmetros inválidos/,
    );
    const eventos = await dono.query(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'mcp.ferramenta'`,
      [tenantId],
    );
    expect(eventos.rows.length).toBeGreaterThanOrEqual(4);
  });

  it("só aceita chave de API (nunca a sessão das telas) e só POST", async () => {
    const semChave = await atenderMcp(
      new Request(`http://${slug}.localhost:3000/api/mcp`, { method: "POST", body: "{}" }),
    );
    expect(semChave.status).toBe(401);
    const chaveFalsa = await atenderMcp(
      new Request(`http://${slug}.localhost:3000/api/mcp`, {
        method: "POST",
        headers: { authorization: "Bearer chv_falsa", host: `${slug}.localhost:3000` },
        body: "{}",
      }),
    );
    expect(chaveFalsa.status).toBe(401);
    expect((await atenderMcp(new Request(`http://${slug}.localhost:3000/api/mcp`))).status).toBe(405);
  });

  it("lote limitado e executado em sequência; limite de requisições por credencial (M4)", async () => {
    const { criarChave } = await import("./chaves-api");
    const { LIMITE_DA_API } = await import("./limite-de-uso");
    const [{ id: perfilId }] = (
      await dono.query(`select id from perfil where tenant_id = $1 and nome = 'Leitura'`, [tenantId])
    ).rows as { id: string }[];
    const adm = { ...acesso("leitor"), administrador: true } as AcessoTenant;
    const chave = await criarChave(adm, { nome: "MCP lote", perfilId, expiraEm: "" });
    if (!("segredo" in chave)) throw new Error(chave.erro);
    const pedir = (corpo: unknown, segredo = chave.segredo) =>
      atenderMcp(
        new Request(`http://${slug}.localhost:3000/api/mcp`, {
          method: "POST",
          headers: { authorization: `Bearer ${segredo}`, host: `${slug}.localhost:3000` },
          body: JSON.stringify(corpo),
        }),
      );
    const ping = (id: number) => ({ jsonrpc: "2.0", id, method: "ping" });
    const ok = await pedir([ping(1), ping(2)]);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toHaveLength(2);
    const grande = await pedir(Array.from({ length: 21 }, (_, i) => ping(i)));
    expect(grande.status).toBe(400);
    // Limite por credencial (reduzido no teste): a 4ª requisição no minuto recebe 429 com Retry-After.
    const antes = LIMITE_DA_API.porCredencial;
    LIMITE_DA_API.porCredencial = 3;
    try {
      const falsa = `chv_limite-${sufixo}`;
      for (let i = 0; i < 3; i++) expect((await pedir(ping(1), falsa)).status).toBe(401);
      const bloqueada = await pedir(ping(1), falsa);
      expect(bloqueada.status).toBe(429);
      expect(Number(bloqueada.headers.get("retry-after"))).toBeGreaterThan(0);
    } finally {
      LIMITE_DA_API.porCredencial = antes;
    }
  });
});

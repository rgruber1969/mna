import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import type { AcessoTenant } from "./acesso";
import { paginaDaAuditoria } from "./auditoria";
import { referenciasDoEvento } from "./auditoria-nomes";

/** Nomes legíveis na auditoria contra o banco de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `an-${sufixo}`;
let tenantId = "";
const ids: Record<"ana" | "rui" | "eva", string> = { ana: "", rui: "", eva: "" };
let dealId = "";
let empresaId = "";
let valuationId = "";
let valuationLivreId = "";

function acesso(quem: keyof typeof ids, administrador = false): AcessoTenant {
  return {
    area: "tenant",
    tenant: { id: tenantId, slug, nome: "Nomes", nomeExibido: "Nomes", modoPermissoes: "perfil" },
    usuario: { id: ids[quem], nome: quem, email: "" },
    administrador,
  } as unknown as AcessoTenant;
}

const uuidInexistente = "00000000-0000-4000-8000-000000000001";
const pedido = { pagina: 1, porPagina: 50, ordem: "ocorridoEm" as const, direcao: "desc" as const };

async function evento(tipo: string, alvoTipo: string | null, alvoId: string | null, detalhes: object) {
  await dono.query(
    `insert into evento_auditoria (tenant_id, tipo, ator_id, alvo_tipo, alvo_id, detalhes) values ($1,$2,$3,$4,$5,$6)`,
    [tenantId, tipo, ids.ana, alvoTipo, alvoId, JSON.stringify(detalhes)],
  );
}

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Nomes') returning id`,
    [slug],
  );
  tenantId = t.rows[0].id;
  const p = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, matriz) values ($1, 'tenant', 'Auditor', $2) returning id`,
    [tenantId, JSON.stringify({ auditoria: ["ver"], empresas: ["ver"], valuations: ["ver"] })],
  );
  const ctx = await auth.$context;
  for (const quem of Object.keys(ids) as (keyof typeof ids)[]) {
    const u = await ctx.internalAdapter.createUser(
      { name: `${quem} teste`, email: `${quem}-an2-${sufixo}@exemplo.test`, emailVerified: true },
      { method: "admin" },
    );
    ids[quem] = u.id;
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`,
      [tenantId, u.id],
    );
    if (quem !== "ana")
      await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
        tenantId,
        u.id,
        p.rows[0].id,
      ]);
  }
  dealId = (
    await dono.query<{ id: string }>(
      `insert into deal (tenant_id, numero, nome_interno, codinome, data_inicio)
       values ($1, 7, 'Venda interna', 'Projeto Aurora', '2026-11-01') returning id`,
      [tenantId],
    )
  ).rows[0].id;
  empresaId = (
    await dono.query<{ id: string }>(
      `insert into empresa (tenant_id, razao_social) values ($1, 'Alfa Participações Ltda.') returning id`,
      [tenantId],
    )
  ).rows[0].id;
  valuationId = (
    await dono.query<{ id: string }>(
      `insert into valuation (tenant_id, titulo, dados, criado_por) values ($1, 'Valuation Reservado', '{}', $2) returning id`,
      [tenantId, ids.ana],
    )
  ).rows[0].id;
  valuationLivreId = (
    await dono.query<{ id: string }>(
      `insert into valuation (tenant_id, titulo, dados, criado_por) values ($1, 'Valuation Aberto', '{}', $2) returning id`,
      [tenantId, ids.ana],
    )
  ).rows[0].id;
  await dono.query(`insert into valuation_acesso (tenant_id, valuation_id, usuario_id) values ($1, $2, $3)`, [
    tenantId,
    valuationLivreId,
    ids.rui,
  ]);
  // Rui participa do negócio; Eva não.
  const pessoa = await dono.query<{ id: string }>(
    `insert into pessoa (tenant_id, nome, email, usuario_id) values ($1, 'Rui Pessoa', $2, $3) returning id`,
    [tenantId, `rui-an2-${sufixo}@exemplo.test`, ids.rui],
  );
  await dono.query(`insert into participacao_deal (tenant_id, deal_id, pessoa_id) values ($1, $2, $3)`, [
    tenantId,
    dealId,
    pessoa.rows[0].id,
  ]);
  await evento("negocio.empresa_incluida", "deal", dealId, { empresaId });
  await evento("valuation.visto", "valuation", valuationId, { dealId });
  await evento("valuation.visto", "valuation", valuationLivreId, {});
  await evento("empresa.excluida", "empresa", uuidInexistente, { dealId: uuidInexistente, cpf: "nunca" });
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like $1`, [`%-an2-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("auditoria: nomes legíveis", () => {
  it("lista os identificadores conhecidos do alvo e dos detalhes (e ignora o resto)", () => {
    const r = referenciasDoEvento({
      alvoTipo: "deal",
      alvoId: dealId,
      detalhes: { empresaId, versao: 3, documentoId: "nao-e-uuid", cpf: "123" },
    });
    expect(r.map((x) => [x.origem, x.pedido.tipo])).toEqual([
      ["alvo", "negocio"],
      ["empresaId", "empresa"],
    ]);
  });

  it("administrador vê os nomes; registro que não existe mais vira excluído; o identificador fica no evento", async () => {
    const p = await paginaDaAuditoria(acesso("ana", true), {}, pedido);
    const inclusao = p.itens.find((e) => e.tipo === "negocio.empresa_incluida")!;
    expect(inclusao.negocio).toBe("N-0007 Projeto Aurora");
    expect(inclusao.referencias.alvo).toMatchObject({
      tipo: "negocio",
      estado: "nome",
      nome: "N-0007 Projeto Aurora",
    });
    expect(inclusao.referencias.empresaId).toMatchObject({
      estado: "nome",
      nome: "Alfa Participações Ltda.",
    });
    expect(inclusao.detalhes.empresaId).toBe(empresaId);
    expect(inclusao.alvoId).toBe(dealId);
    const excluida = p.itens.find((e) => e.tipo === "empresa.excluida")!;
    expect(excluida.referencias.alvo).toMatchObject({ estado: "excluido", nome: null });
    expect(excluida.referencias.dealId).toMatchObject({ estado: "excluido", nome: null });
    // Dado pessoal nunca é resolvido nem exibido por este caminho.
    expect(Object.keys(excluida.referencias)).not.toContain("cpf");
  });

  it("quem não participa vê 'sem acesso' no negócio; quem participa, o nome; lista de acesso do valuation vale", async () => {
    const eva = await paginaDaAuditoria(acesso("eva"), {}, pedido);
    const inclusaoEva = eva.itens.find((e) => e.tipo === "negocio.empresa_incluida")!;
    expect(inclusaoEva.referencias.alvo).toMatchObject({ estado: "semAcesso", nome: null });
    expect(inclusaoEva.negocio).toBeNull();
    // Empresa: Eva tem "Empresas × ver", então vê o nome.
    expect(inclusaoEva.referencias.empresaId).toMatchObject({ estado: "nome" });

    const rui = await paginaDaAuditoria(acesso("rui"), {}, pedido);
    const inclusaoRui = rui.itens.find((e) => e.tipo === "negocio.empresa_incluida")!;
    expect(inclusaoRui.referencias.alvo).toMatchObject({ estado: "nome", nome: "N-0007 Projeto Aurora" });

    const vistos = (quem: "eva" | "rui", lista: typeof eva) =>
      Object.fromEntries(
        lista.itens
          .filter((e) => e.tipo === "valuation.visto")
          .map((e) => [e.alvoId, e.referencias.alvo.estado]),
      ) as Record<string, string>;
    expect(vistos("eva", eva)).toEqual({ [valuationId]: "semAcesso", [valuationLivreId]: "semAcesso" });
    expect(vistos("rui", rui)).toEqual({ [valuationId]: "semAcesso", [valuationLivreId]: "nome" });
  });

  it("sem a permissão de empresas, o nome da empresa não aparece", async () => {
    await dono.query(`update perfil set matriz = $2 where tenant_id = $1 and nome = 'Auditor'`, [
      tenantId,
      JSON.stringify({ auditoria: ["ver"] }),
    ]);
    const p = await paginaDaAuditoria(acesso("eva"), {}, pedido);
    const inclusao = p.itens.find((e) => e.tipo === "negocio.empresa_incluida")!;
    expect(inclusao.referencias.empresaId).toMatchObject({ estado: "semAcesso", nome: null });
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import type { AcessoTenant } from "./acesso";
import {
  aprovarValuation,
  criarValuation,
  definirAcessoDoValuation,
  excluirValuation,
  exportarValuation,
  gravarVersaoDoValuation,
  listarValuations,
  obterValuation,
  salvarPesosDoValuation,
  salvarValuation,
} from "./valuations";

/** Valuations reais (V2) contra o banco de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `vl-${sufixo}`;
let tenantId = "";
let perfilId = "";
const ids: Record<"ana" | "rui" | "eva", string> = { ana: "", rui: "", eva: "" };

function acesso(quem: keyof typeof ids, administrador = false): AcessoTenant {
  return {
    area: "tenant",
    tenant: { id: tenantId, slug, nome: "Valuations", nomeExibido: "Valuations", modoPermissoes: "perfil" },
    usuario: { id: ids[quem], nome: quem, email: "" },
    administrador,
  } as unknown as AcessoTenant;
}

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Valuations') returning id`,
    [slug],
  );
  tenantId = t.rows[0].id;
  const p = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, matriz) values ($1, 'tenant', 'Advisor', $2) returning id`,
    [tenantId, JSON.stringify({ valuations: ["ver", "criar", "editar", "excluir", "baixar"] })],
  );
  perfilId = p.rows[0].id;
  const ctx = await auth.$context;
  for (const quem of Object.keys(ids) as (keyof typeof ids)[]) {
    const u = await ctx.internalAdapter.createUser(
      { name: `${quem} teste`, email: `${quem}-vl-${sufixo}@exemplo.test`, emailVerified: true },
      { method: "admin" },
    );
    ids[quem] = u.id;
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`,
      [tenantId, u.id],
    );
    await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
      tenantId,
      u.id,
      perfilId,
    ]);
  }
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like $1`, [`%-vl-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("valuations reais", () => {
  it("visibilidade de quem criou, lista de acesso, edição, versões, aprovação, saídas e exclusão", async () => {
    const r = await criarValuation(acesso("ana"), {
      titulo: "Valuation Alfa",
      empresa: "Alfa Ltda.",
      dealId: "",
    });
    if (!("id" in r) || !r.id) throw new Error("não criou");
    const vê = async (quem: keyof typeof ids, admin = false) =>
      (await listarValuations(acesso(quem, admin))).valuations.some((v) => v.id === r.id);
    // Só quem criou (e administrador) vê; ligar a negócio não amplia (sem negócio aqui).
    expect(await vê("ana")).toBe(true);
    expect(await vê("rui")).toBe(false);
    expect(await vê("eva", true)).toBe(true);
    expect(await obterValuation(acesso("rui"), r.id)).toBeNull();
    // Lista de acesso: por usuário e por perfil; só quem criou define.
    expect(
      await definirAcessoDoValuation(acesso("rui"), r.id, { usuarios: [ids.rui], perfis: [] }),
    ).toHaveProperty("erro");
    expect(await definirAcessoDoValuation(acesso("ana"), r.id, { usuarios: [ids.rui], perfis: [] })).toEqual({
      ok: true,
    });
    expect(await vê("rui")).toBe(true);
    expect(await vê("eva")).toBe(false);
    expect(await definirAcessoDoValuation(acesso("ana"), r.id, { usuarios: [], perfis: [perfilId] })).toEqual(
      { ok: true },
    );
    expect(await vê("eva")).toBe(true);
    // Edição: pesos precisam somar 100; editar volta a rascunho.
    const t = (await obterValuation(acesso("ana"), r.id))!;
    const dados = {
      ...t.dados,
      dre: t.dados.dre.map((x, i) => ({ ...x, receita: 10_000_000 * (i + 1), ebitda: 2_000_000 * (i + 1) })),
      projecao: t.dados.projecao.map((x) => ({ ...x, crescimento: 10, margemEbitda: 20 })),
      ajusteCapitalDeGiro: 100_000,
    };
    expect(
      await salvarValuation(acesso("ana"), r.id, { ...dados, pesos: { ...dados.pesos, dcf: 99 } }),
    ).toEqual({
      erro: "valuation.erros.pesos",
    });
    expect(await salvarValuation(acesso("rui"), r.id, dados)).toEqual({ ok: true, id: r.id });
    expect(await aprovarValuation(acesso("ana"), r.id)).toEqual({ erro: "valuation.erros.semVersao" });
    expect(await gravarVersaoDoValuation(acesso("ana"), r.id, "Primeira versão")).toEqual({ ok: true });
    expect(await aprovarValuation(acesso("rui"), r.id)).toEqual({ ok: true });
    let tela = (await obterValuation(acesso("ana"), r.id))!;
    expect(tela).toMatchObject({ versaoAtual: 1, situacao: "aprovado", aprovadoPor: "rui teste" });
    expect(tela.versoes[0]).toMatchObject({ numero: 1, comentario: "Primeira versão" });
    expect(tela.ponte.equity).toBeCloseTo(tela.ponte.ev + 100_000, 0);
    expect(await salvarValuation(acesso("ana"), r.id, dados)).toEqual({ ok: true, id: r.id });
    tela = (await obterValuation(acesso("ana"), r.id))!;
    expect(tela.situacao).toBe("rascunho");
    // Saídas.
    const pdf = await exportarValuation(acesso("ana"), r.id, "pdf");
    expect(Buffer.from(pdf!.conteudo.subarray(0, 4)).toString()).toBe("%PDF");
    // Valuation novo: pesos padrão (40/30/30); patrimonial e regra de bolso (peso 0) ficam fora do PDF.
    expect(tela.dados.pesos).toEqual({
      dcf: 40,
      multiplos: 30,
      transacoes: 30,
      patrimonial: 0,
      regraDeBolso: 0,
    });
    expect(tela.resultado.metodosNoComparativo).toEqual(["dcf", "multiplos", "transacoes"]);
    const textoDoPdf = Buffer.from(pdf!.conteudo).toString("latin1");
    expect(textoDoPdf).toContain("  dcf:");
    expect(textoDoPdf).not.toContain("patrimonial:");
    expect(textoDoPdf).not.toContain("regraDeBolso:");
    const xlsx = await exportarValuation(acesso("ana"), r.id, "xlsx");
    expect(xlsx!.nome.endsWith(".xlsx")).toBe(true);
    // Sem transações comparáveis: método sem dados, ponderado sem NaN, PDF com "sem dados".
    expect(tela.resultado.valores.transacoes).toBeNull();
    expect(Number.isFinite(tela.resultado.ponderado)).toBe(true);
    expect(textoDoPdf).toContain("transacoes: sem dados");
    // Pesos pela aba Métodos e ponderação: soma 100% conferida no serviço.
    const pesos = { dcf: 50, multiplos: 50, transacoes: 0, patrimonial: 0, regraDeBolso: 0 };
    expect(await salvarPesosDoValuation(acesso("ana"), r.id, { ...pesos, dcf: 40 })).toEqual({
      erro: "valuation.erros.pesos",
    });
    expect(await salvarPesosDoValuation(acesso("ana"), r.id, { ...pesos, dcf: -1 })).toEqual({
      erro: "valuation.erros.pesoInvalido",
    });
    expect(await salvarPesosDoValuation(acesso("ana"), r.id, pesos)).toEqual({ ok: true, id: r.id });
    tela = (await obterValuation(acesso("ana"), r.id))!;
    expect(tela.dados.pesos).toEqual(pesos);
    expect(tela.resultado.metodosNoComparativo).toEqual(["dcf", "multiplos"]);
    // "Remover" na lista: só para quem criou (ou administrador).
    const linha = async (quem: keyof typeof ids, admin = false) =>
      (await listarValuations(acesso(quem, admin))).valuations.find((v) => v.id === r.id);
    expect((await linha("ana"))?.podeExcluir).toBe(true);
    expect((await linha("rui"))?.podeExcluir).toBe(false);
    expect((await linha("eva", true))?.podeExcluir).toBe(true);
    // Exclusão: só quem criou ou administrador.
    expect(await excluirValuation(acesso("rui"), r.id)).toEqual({ erro: "valuation.erros.soQuemCriou" });
    expect(await excluirValuation(acesso("ana"), r.id)).toEqual({ ok: true });
    expect(await vê("ana")).toBe(false);
  });

  it('abrir pelo link um valuation que não vê: "não encontrado" e "Acesso negado" na auditoria', async () => {
    const r = await criarValuation(acesso("ana"), {
      titulo: "Valuation Sigiloso",
      empresa: "Beta S.A.",
      dealId: "",
    });
    if (!("id" in r) || !r.id) throw new Error("não criou");
    const negacoes = async (alvoId: string) =>
      (
        await dono.query(
          `select 1 from evento_auditoria where tenant_id = $1 and tipo = 'acesso.negado' and ator_id = $2
             and detalhes->>'alvoId' = $3 and detalhes->>'recurso' = 'valuations'`,
          [tenantId, ids.eva, alvoId],
        )
      ).rowCount;
    expect(await obterValuation(acesso("eva"), r.id)).toBeNull();
    expect(await negacoes(r.id)).toBe(1);
    // Identificador que não existe: só "não encontrado", sem evento (não houve tentativa sobre dado real).
    const inexistente = "00000000-0000-4000-8000-000000000000";
    expect(await obterValuation(acesso("eva"), inexistente)).toBeNull();
    expect(await negacoes(inexistente)).toBe(0);
    // Quem vê não gera negação.
    expect(await obterValuation(acesso("ana"), r.id)).not.toBeNull();
    expect(await negacoes(r.id)).toBe(1);
  });
});

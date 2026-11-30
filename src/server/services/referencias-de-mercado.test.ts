import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { AcessoNegado, type Acesso, type AcessoTenant } from "./acesso";
import {
  excluirReferenciaDeMercado,
  listarReferenciasDeMercado,
  referenciasParaOWacc,
  salvarReferenciaDeMercado,
} from "./dados-de-mercado";

/**
 * Tabela de referência de beta e prêmios (global): só o console escreve; os
 * tenants só leem, como sugestão no WACC. Contra o banco de testes.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const setor = `Setor de teste ${sufixo}`;
let rg = "";

function acessoConsole(segundoFator = true): Acesso {
  return {
    area: "console",
    usuario: {
      id: rg,
      nome: "RG",
      email: "",
      temAutenticador: true,
      temPasskey: false,
      doisFatoresAtivo: true,
    },
    sessaoId: "00000000-0000-0000-0000-000000000000",
    segundoFatorNaSessao: segundoFator,
  };
}

const tenant = {
  area: "tenant",
  tenant: { id: "00000000-0000-0000-0000-000000000001", slug: "x", nome: "X", nomeExibido: "X" },
  usuario: { id: "00000000-0000-0000-0000-000000000002", nome: "ana", email: "" },
  administrador: true,
} as unknown as AcessoTenant;

beforeAll(async () => {
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: "RG referências", email: `rg-ref-${sufixo}@exemplo.test`, emailVerified: true },
    { method: "admin" },
  );
  rg = u.id;
  await dono.query(`update usuario set papel_plataforma = 'admin' where id = $1`, [rg]);
});

afterAll(async () => {
  await dono.query(`delete from referencia_de_mercado where setor like $1`, [`%${sufixo}%`]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("referências de mercado", () => {
  it("console cadastra, altera e exclui (com data, fonte e auditoria); duplicado é recusado", async () => {
    const dados = { tipo: "beta", setor, valor: 0.95, data: "2026-11-30", fonte: "Fonte fictícia de teste" };
    const r = await salvarReferenciaDeMercado(acessoConsole(), dados);
    if (!("ok" in r)) throw new Error(r.erro);
    expect(await salvarReferenciaDeMercado(acessoConsole(), dados)).toEqual({
      erro: "referenciasDeMercado.erros.jaExiste",
    });
    expect(await salvarReferenciaDeMercado(acessoConsole(), { ...dados, setor: "" })).toEqual({
      erro: "referenciasDeMercado.erros.setor",
    });
    expect(await salvarReferenciaDeMercado(acessoConsole(), { ...dados, valor: 9 })).toEqual({
      erro: "referenciasDeMercado.erros.valor",
    });
    expect(await salvarReferenciaDeMercado(acessoConsole(), { ...dados, fonte: "" })).toEqual({
      erro: "referenciasDeMercado.erros.fonte",
    });
    expect(
      await salvarReferenciaDeMercado(acessoConsole(), { ...dados, id: r.id, valor: 1.1, exemplo: true }),
    ).toEqual({ ok: true, id: r.id });
    const lista = await listarReferenciasDeMercado(acessoConsole());
    expect(lista.find((x) => x.id === r.id)).toMatchObject({
      tipo: "beta",
      setor,
      valor: 1.1,
      data: "2026-11-30",
      fonte: "Fonte fictícia de teste",
      exemplo: true,
    });
    const eventos = await dono.query(
      `select tipo from evento_plataforma where alvo_id = $1 order by ocorrido_em`,
      [r.id],
    );
    expect(eventos.rows.map((e) => e.tipo)).toEqual([
      "referencia_de_mercado.criada",
      "referencia_de_mercado.alterada",
    ]);
    expect(await excluirReferenciaDeMercado(acessoConsole(), r.id)).toEqual({ ok: true });
    expect(await excluirReferenciaDeMercado(acessoConsole(), r.id)).toEqual({
      erro: "referenciasDeMercado.erros.naoEncontrada",
    });
  });

  it("só o console escreve: tenant e sessão do console sem 2FA são recusados", async () => {
    const dados = { tipo: "beta", setor, valor: 1, data: "2026-11-30", fonte: "Fonte" };
    await expect(salvarReferenciaDeMercado(tenant, dados)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(salvarReferenciaDeMercado(acessoConsole(false), dados)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(listarReferenciasDeMercado(tenant)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(excluirReferenciaDeMercado(tenant, rg)).rejects.toBeInstanceOf(AcessoNegado);
  });

  it("tenant lê as sugestões do WACC (beta por setor e prêmios), com data e fonte; console não", async () => {
    const r = await salvarReferenciaDeMercado(acessoConsole(), {
      tipo: "beta",
      setor,
      valor: 0.8,
      data: "2026-10-31",
      fonte: "Fonte fictícia",
    });
    if (!("ok" in r)) throw new Error(r.erro);
    const s = await referenciasParaOWacc(tenant);
    expect(s.betas.find((b) => b.id === r.id)).toEqual({
      id: r.id,
      tipo: "beta",
      setor,
      valor: 0.8,
      data: "2026-10-31",
      fonte: "Fonte fictícia",
      exemplo: false,
    });
    expect(s.betas.every((b) => b.tipo === "beta")).toBe(true);
    for (const [tipo, p] of Object.entries(s.premios)) expect(p).toMatchObject({ tipo, setor: null });
    await expect(referenciasParaOWacc(acessoConsole())).rejects.toBeInstanceOf(AcessoNegado);
  });
});

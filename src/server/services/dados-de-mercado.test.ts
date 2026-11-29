import { beforeEach, describe, expect, it } from "vitest";
import type { AcessoTenant } from "./acesso";
import { esquecerDadosDeMercado, taxaLivreDeRisco } from "./dados-de-mercado";

const acesso = { area: "tenant", tenant: { id: "t" }, usuario: { id: "u" } } as unknown as AcessoTenant;
const resposta = (corpo: unknown, ok = true) =>
  (async () => ({ ok, json: async () => corpo })) as unknown as typeof fetch;

describe("dados de mercado (Banco Central)", () => {
  beforeEach(() => esquecerDadosDeMercado());

  it("lê a Selic meta, converte a data e guarda por um dia", async () => {
    const r = await taxaLivreDeRisco(acesso, resposta([{ data: "09/12/2026", valor: "13.75" }]));
    expect(r).toMatchObject({ valor: 13.75, data: "2026-12-09", serie: "432" });
    // Segunda chamada usa o valor guardado (o "fetch" quebrado nem é chamado).
    expect(await taxaLivreDeRisco(acesso, resposta(null, false))).toMatchObject({ valor: 13.75 });
  });

  it("fora do ar ou resposta estranha: erro amigável (preenchimento manual continua)", async () => {
    expect(await taxaLivreDeRisco(acesso, resposta(null, false))).toEqual({
      erro: "valuation.erros.mercadoForaDoAr",
    });
    expect(await taxaLivreDeRisco(acesso, resposta([{ data: "x", valor: "abc" }]))).toEqual({
      erro: "valuation.erros.mercadoForaDoAr",
    });
  });
});

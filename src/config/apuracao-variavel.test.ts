import { describe, expect, it } from "vitest";
import { valorDaApuracao } from "./apuracao-variavel";

const base = { variavelValorHora: null, variavelPercentual: null, variavelTeto: null };

describe("valorDaApuracao", () => {
  it("horas × valor-hora", () => {
    expect(
      valorDaApuracao(
        { ...base, variavelCriterio: "horas", variavelValorHora: "450.00" },
        { horas: 12.5, base: null },
      ),
    ).toEqual({ calculado: 5625, final: 5625, tetoAplicado: false });
  });
  it("percentual sobre a base do mês, com arredondamento em centavos", () => {
    expect(
      valorDaApuracao(
        { ...base, variavelCriterio: "percentual", variavelPercentual: "1.5000" },
        { horas: null, base: 33333.33 },
      ),
    ).toEqual({ calculado: 500, final: 500, tetoAplicado: false });
  });
  it("outro: o valor lançado entra direto", () => {
    expect(
      valorDaApuracao({ ...base, variavelCriterio: "outro" }, { horas: null, base: 1234.5 }),
    ).toMatchObject({
      final: 1234.5,
    });
  });
  it("aplica o limite mensal e indica que cortou; abaixo do limite não corta", () => {
    const regra = {
      ...base,
      variavelCriterio: "horas" as const,
      variavelValorHora: "500",
      variavelTeto: "10000",
    };
    expect(valorDaApuracao(regra, { horas: 30, base: null })).toEqual({
      calculado: 15000,
      final: 10000,
      tetoAplicado: true,
    });
    expect(valorDaApuracao(regra, { horas: 20, base: null })).toEqual({
      calculado: 10000,
      final: 10000,
      tetoAplicado: false,
    });
  });
  it("sem dado para a regra devolve null; nunca negativo", () => {
    expect(valorDaApuracao({ ...base, variavelCriterio: "horas" }, { horas: 5, base: null })).toBeNull();
    expect(valorDaApuracao({ ...base, variavelCriterio: null }, { horas: 5, base: 5 })).toBeNull();
    expect(valorDaApuracao({ ...base, variavelCriterio: "outro" }, { horas: null, base: -50 })).toMatchObject(
      {
        final: 0,
      },
    );
  });
});

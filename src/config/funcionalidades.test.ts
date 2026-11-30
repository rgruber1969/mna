import { describe, expect, it } from "vitest";
import { conferirFuncionalidadesSimuladas, modoDa } from "./funcionalidades";

describe("funcionalidades simuladas", () => {
  it("fora da produção, o que ainda não é real fica simulado; em produção, desligado", () => {
    expect(modoDa("diagramaDeEtapas", { NODE_ENV: "development" })).toBe("simulada");
    expect(modoDa("diagramaDeEtapas", { NODE_ENV: "production" })).toBe("desligada");
    // O que já é real fica real em qualquer ambiente.
    expect(modoDa("valuation", { NODE_ENV: "production" })).toBe("real");
  });

  it("a variável escolhe o modo; 'real' não vale para o que ainda não foi construído", () => {
    const ambiente = {
      NODE_ENV: "development",
      FUNCIONALIDADES: "valuation:desligada, diagramaDeEtapas:real, x:simulada",
    };
    expect(modoDa("valuation", ambiente)).toBe("desligada");
    expect(modoDa("diagramaDeEtapas", ambiente)).toBe("simulada");
    // Versão futura: desligada mesmo pedindo outro modo.
    expect(
      modoDa("exportacaoDoNegocio", {
        NODE_ENV: "development",
        FUNCIONALIDADES: "exportacaoDoNegocio:simulada",
      }),
    ).toBe("desligada");
  });

  it("recusa iniciar em produção com alguma funcionalidade simulada", () => {
    expect(() => conferirFuncionalidadesSimuladas({ NODE_ENV: "production" })).not.toThrow();
    expect(() =>
      conferirFuncionalidadesSimuladas({ NODE_ENV: "production", FUNCIONALIDADES: "valuation:simulada" }),
    ).toThrow(/valuation/);
    expect(() =>
      conferirFuncionalidadesSimuladas({ NODE_ENV: "development", FUNCIONALIDADES: "valuation:simulada" }),
    ).not.toThrow();
  });
});

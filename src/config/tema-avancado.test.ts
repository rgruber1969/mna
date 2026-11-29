import { describe, expect, it } from "vitest";
import { baseDoTema, conferirTema, cssDoTemaAvancado, PADRAO_DO_TEMA } from "./tema-avancado";

describe("editor completo de tema (ADR-0025)", () => {
  it("o padrão passa em todos os pares de contraste, nos dois modos", () => {
    expect(conferirTema({}, {}).problemas).toEqual([]);
  });

  it("parte das cores do modo simples", () => {
    const b = baseDoTema({ primaria: "#7a1238", destaque: "#c2410c" });
    expect(b.claro.primary).toBe("#7a1238");
    expect(b.claro.background).toBe(PADRAO_DO_TEMA.claro.background);
  });

  it("aponta par ilegível e recusa formato inválido ou token fora da lista", () => {
    const r = conferirTema({ claro: { text: "#eeeeee", foo: "#000000" }, escuro: { primary: "red" } }, {});
    expect(r.formatoInvalido).toBe(true);
    expect(r.tema).toEqual({ claro: { text: "#eeeeee" }, escuro: {} });
    expect(
      r.problemas.some((p) => p.modo === "claro" && p.frente === "text" && p.fundo === "background"),
    ).toBe(true);
  });

  it("gera CSS só com tokens da lista e cores válidas (nada de CSS livre)", () => {
    const css = cssDoTemaAvancado({
      claro: { primary: "#123456", text: "red;}body{display:none" } as never,
      escuro: { surface: "#000000" },
    });
    expect(css).toContain("--primary:#123456");
    expect(css).toContain("--surface:#000000");
    expect(css).not.toContain("display");
    expect(cssDoTemaAvancado(null)).toBe("");
  });
});

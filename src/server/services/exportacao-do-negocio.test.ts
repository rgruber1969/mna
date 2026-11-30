import { describe, expect, it } from "vitest";
import { quebrarLinhas } from "./exportacao-do-negocio";

describe("quebrarLinhas (PDF da exportação)", () => {
  it("quebra por palavras, respeita o recuo e as quebras de linha", () => {
    const linhas = quebrarLinhas("um dois três quatro cinco\nseis", "  ", 13);
    expect(linhas).toEqual(["  um dois", "  três quatro", "  cinco", "  seis"]);
    expect(linhas.every((l) => l.length <= 13)).toBe(true);
  });

  it("corta palavras maiores que a linha e troca o que a fonte não mostra", () => {
    expect(quebrarLinhas("a".repeat(25), "", 10)).toEqual(["a".repeat(10), "a".repeat(10), "a".repeat(5)]);
    expect(quebrarLinhas("ok 👍\tfim")).toEqual(["ok ? fim"]);
  });
});

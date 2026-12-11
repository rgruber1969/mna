import { describe, expect, it } from "vitest";
import { nivelDaSenha } from "./forca-da-senha";

describe("nível da senha (só orienta; não recusa)", () => {
  it("menos de 12 caracteres é curta, mesmo com tudo misturado", () => {
    expect(nivelDaSenha("")).toBe(0);
    expect(nivelDaSenha("Senha@2026")).toBe(0);
  });
  it("sequências, repetições e palavras muito usadas pesam pouco", () => {
    expect(nivelDaSenha("abcdefghijkl")).toBe(1);
    expect(nivelDaSenha("123456789012")).toBe(1);
    expect(nivelDaSenha("senhasenha12")).toBe(1);
    expect(nivelDaSenha("aaaaaaaaaaaa")).toBe(1);
  });
  it("uma frase longa é forte mesmo só com minúsculas", () => {
    expect(nivelDaSenha("minha casa amarela fica longe")).toBe(4);
  });
  it("12 caracteres variados e sem padrão ficam no meio da escala", () => {
    expect(nivelDaSenha("tR7#kq2!Lm9z")).toBeGreaterThanOrEqual(3);
    expect(nivelDaSenha("Ricardo12345")).toBeLessThanOrEqual(3);
  });
});

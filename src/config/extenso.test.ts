import { describe, expect, it } from "vitest";
import {
  formatarPercentual,
  formatarReais,
  inteiroPorExtenso,
  percentualPorExtenso,
  reaisPorExtenso,
  unirComE,
} from "./extenso";

describe("números por extenso", () => {
  it("inteiros: cem/cento, mil sem 'um', 'e' antes do último grupo", () => {
    expect(inteiroPorExtenso(0)).toBe("zero");
    expect(inteiroPorExtenso(1)).toBe("um");
    expect(inteiroPorExtenso(16)).toBe("dezesseis");
    expect(inteiroPorExtenso(21)).toBe("vinte e um");
    expect(inteiroPorExtenso(100)).toBe("cem");
    expect(inteiroPorExtenso(101)).toBe("cento e um");
    expect(inteiroPorExtenso(345)).toBe("trezentos e quarenta e cinco");
    expect(inteiroPorExtenso(1000)).toBe("mil");
    expect(inteiroPorExtenso(1015)).toBe("mil e quinze");
    expect(inteiroPorExtenso(1500)).toBe("mil e quinhentos");
    expect(inteiroPorExtenso(1234)).toBe("mil duzentos e trinta e quatro");
    expect(inteiroPorExtenso(1_000_000)).toBe("um milhão");
    expect(inteiroPorExtenso(2_000_001)).toBe("dois milhões e um");
    expect(inteiroPorExtenso(1_234_567)).toBe(
      "um milhão duzentos e trinta e quatro mil quinhentos e sessenta e sete",
    );
    expect(inteiroPorExtenso(3_000_000_000)).toBe("três bilhões");
    expect(inteiroPorExtenso(1_100_000_000)).toBe("um bilhão e cem milhões");
  });

  it("reais: milhões com 'de', centavos, singular de 1 real e 1 centavo", () => {
    expect(reaisPorExtenso("8500000.00")).toBe("oito milhões e quinhentos mil reais");
    expect(reaisPorExtenso("R$ 8.500.000,00")).toBe("oito milhões e quinhentos mil reais");
    expect(reaisPorExtenso(1_000_000)).toBe("um milhão de reais");
    expect(reaisPorExtenso(2_000_000_000)).toBe("dois bilhões de reais");
    expect(reaisPorExtenso(1)).toBe("um real");
    expect(reaisPorExtenso("0.01")).toBe("um centavo");
    expect(reaisPorExtenso("1.01")).toBe("um real e um centavo");
    expect(reaisPorExtenso("1250.50")).toBe("mil duzentos e cinquenta reais e cinquenta centavos");
    expect(reaisPorExtenso("0")).toBe("zero real");
    expect(reaisPorExtenso(null)).toBe("");
    expect(reaisPorExtenso("abc")).toBe("");
  });

  it("percentuais e formatação", () => {
    expect(percentualPorExtenso(100)).toBe("cem por cento");
    expect(percentualPorExtenso("12.5000")).toBe("doze vírgula cinco por cento");
    expect(percentualPorExtenso(3.25)).toBe("três vírgula vinte e cinco por cento");
    expect(percentualPorExtenso(7.05)).toBe("sete vírgula zero cinco por cento");
    expect(formatarPercentual("100.0000")).toBe("100,00%");
    expect(formatarReais("8500000.00")).toBe("R$ 8.500.000,00");
    expect(unirComE(["A"])).toBe("A");
    expect(unirComE(["A", "B"])).toBe("A e B");
    expect(unirComE(["A", "B", "C"])).toBe("A, B e C");
  });
});

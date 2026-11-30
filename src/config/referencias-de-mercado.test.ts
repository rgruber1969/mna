import { describe, expect, it } from "vitest";
import { sugestaoParaOWacc, type ReferenciaDeMercado, type SugestoesDoWacc } from "./referencias-de-mercado";

const ref = (p: Partial<ReferenciaDeMercado>): ReferenciaDeMercado => ({
  id: "x",
  tipo: "beta",
  setor: null,
  valor: 0,
  data: "2026-11-30",
  fonte: "Fonte fictícia",
  exemplo: true,
  ...p,
});

describe("sugestão da tabela de referência no WACC", () => {
  const sugestoes: SugestoesDoWacc = {
    betas: [ref({ id: "a", setor: "Setor A", valor: 0.9 }), ref({ id: "b", setor: "Setor B", valor: 1.2 })],
    premios: {
      premioDeMercado: ref({ tipo: "premioDeMercado", valor: 5 }),
      riscoPais: ref({ tipo: "riscoPais", valor: 3 }),
    },
  };

  it("traz o beta do setor escolhido e os prêmios cadastrados", () => {
    expect(sugestaoParaOWacc(sugestoes, "b")).toEqual({ beta: 1.2, premioDeMercado: 5, riscoPais: 3 });
  });

  it("sem setor ou prêmio cadastrado, não mexe no campo (fica o que quem monta digitou)", () => {
    expect(sugestaoParaOWacc(sugestoes, null)).toEqual({ premioDeMercado: 5, riscoPais: 3 });
    expect(sugestaoParaOWacc({ betas: [], premios: {} }, "a")).toEqual({});
  });
});

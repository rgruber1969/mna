import { describe, expect, it } from "vitest";
import { textoParaAIa } from "./onepager-ia";

describe("OnePager com IA: texto que sai (etapa 1,5)", () => {
  const pedido = {
    secoes: [
      {
        titulo: "Sumário executivo",
        texto:
          "A Vendedora Exemplo Ltda, fundada por José da Silva, atende a Compradora Alfa e a Cliente Beta. Fale com jose@exemplo.test ou (11) 98765-4321. CNPJ 12.345.678/0001-90.",
      },
      { titulo: "Vazia", texto: "  " },
    ],
    titulosDoOnePager: { sumario: "Sumário", tese: "Tese", proximos: "Próximos" },
    nomes: {
      codinome: "Projeto Ipê",
      vendedoras: ["Vendedora Exemplo Ltda"],
      empresas: ["Advisor Gama"],
      compradoras: ["Compradora Alfa"],
      pessoas: ["José da Silva"],
      clientes: [{ termo: "Cliente Beta", codigo: "C00001" }],
    },
  };

  it("troca nomes por apelidos, a vendedora pelo codinome e mascara dados de contato", () => {
    const { texto, apelidos } = textoParaAIa(pedido);
    expect(texto).toContain("Projeto Ipê");
    expect(texto).not.toMatch(/vendedora exemplo|josé|compradora alfa|cliente beta|jose@|98765|12\.345/i);
    expect(texto).toContain("[Pessoa 1]");
    expect(texto).toContain("[Compradora 1]");
    expect(texto).toContain("C00001");
    expect(texto).not.toContain("Vazia");
    // Na volta, os apelidos voltam aos nomes reais.
    expect(apelidos.restaurar("[Pessoa 1] fala com a [Compradora 1].")).toBe(
      "José da Silva fala com a Compradora Alfa.",
    );
  });

  it("acha os nomes sem diferenciar maiúsculas e acentos", () => {
    const { texto } = textoParaAIa({
      ...pedido,
      secoes: [{ titulo: "Tese", texto: "JOSE DA SILVA e compradora alfa conversaram." }],
    });
    expect(texto).toContain("[Pessoa 1] e [Compradora 1] conversaram.");
  });
});

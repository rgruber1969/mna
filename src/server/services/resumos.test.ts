import { describe, expect, it } from "vitest";
import { compararTextos, frasesPrincipais, propostaDeOnePager, semNomesProibidos } from "./resumos";

/** Resumo local do histórico de documento: o que mudou entre versões (item 31). */
describe("comparar versões", () => {
  it("conta linhas novas e retiradas e aponta as cláusulas", () => {
    const v1 =
      "Cláusula 1 Objeto\nVenda de quotas.\nCláusula 4 Preço\nR$ 10 milhões.\nCláusula 7 Multa\nMulta de 10%.";
    const v2 =
      "Cláusula 1 Objeto\nVenda de quotas.\nCláusula 4 Preço\nR$ 12 milhões.\nCláusula 7 Multa\nMulta de 20%.\nCláusula 8 Foro\nSão Paulo.";
    const r = compararTextos(v1, v2);
    expect(r.adicionadas).toBe(4);
    expect(r.removidas).toBe(2);
    expect(r.secoes).toEqual(["Cláusula 4", "Cláusula 7", "Cláusula 8"]);
  });

  it("itens numerados também viram seção", () => {
    const r = compararTextos("4.1 Prazo de 30 dias", "4.1 Prazo de 60 dias");
    expect(r.secoes).toEqual(["4.1"]);
  });
});

/** OnePager a partir do e-book, pelo resumo local (decisão menor de 2026-11-30). */
describe("OnePager a partir do e-book", () => {
  const titulos = {
    capa: "Capa com codinome do projeto",
    sumario: "Sumário executivo e grandes números",
    historico: "Histórico e marcos",
    societaria: "Estrutura societária",
    financeiro: "Dados financeiros (histórico e projeções)",
    tese: "Tese de investimento",
    transacao: "Estrutura da transação proposta",
    proximos: "Próximos passos e contatos do advisor",
  };
  const titulosDoOnePager = { sumario: "Sumário", tese: "Tese", proximos: "Próximos passos" };
  const secoes = [
    { titulo: "Capa com codinome do projeto", texto: "Projeto Fictício" },
    {
      titulo: "Sumário executivo e grandes números",
      texto:
        "A Vendedora Fictícia Ltda fatura R$ 50 mi. Margem de 20%. Presente em 5 estados. Fundada em 1990.",
    },
    { titulo: "Histórico e marcos", texto: "Fundada em 1990 pela família. Abriu a 2ª fábrica em 2010." },
    { titulo: "Estrutura societária", texto: "Sócios: Fulano de Tal (60%) e Beltrano (40%)." },
    {
      titulo: "Dados financeiros (histórico e projeções)",
      texto: "Receita cresce 15% ao ano. EBITDA de R$ 10 mi.",
    },
    { titulo: "Tese de investimento", texto: "Líder regional da VENDEDORA FICTÍCIA com receita recorrente." },
    { titulo: "Estrutura da transação proposta", texto: "Venda de 100% das quotas." },
    { titulo: "Próximos passos e contatos do advisor", texto: "Assinar o NDA. Receber o e-book completo." },
    { titulo: "Diferenciais", texto: "Marca própria reconhecida. Logística integrada." },
  ];

  it("propõe sumário, tese e próximos passos com as primeiras frases das seções do e-book", () => {
    const r = propostaDeOnePager({
      secoes,
      titulos,
      titulosDoOnePager,
      teaser: false,
      nomesProibidos: [],
      substituto: "",
    });
    expect(r.map((s) => s.titulo)).toEqual(["Sumário", "Tese", "Próximos passos"]);
    // Seção de mesmo tema: até 3 frases; as demais, a primeira; seção própria entra no sumário.
    expect(r[0].texto).toContain(
      "A Vendedora Fictícia Ltda fatura R$ 50 mi. Margem de 20%. Presente em 5 estados.",
    );
    expect(r[0].texto).not.toContain("Fundada em 1990. ");
    expect(r[0].texto).toContain("Fundada em 1990 pela família.");
    expect(r[0].texto).toContain("Marca própria reconhecida.");
    expect(r[1].texto).toContain("Líder regional");
    expect(r[1].texto).toContain("Receita cresce 15% ao ano.");
    expect(r[2].texto).toContain("Venda de 100% das quotas.");
    expect(r[2].texto).toContain("Assinar o NDA. Receber o e-book completo.");
    // Capa e estrutura societária ficam fora do OnePager.
    expect(r.map((s) => s.texto).join(" ")).not.toContain("Fulano");
  });

  it("teaser: o nome real da vendedora sai (sem diferenciar maiúsculas, acentos e Ltda)", () => {
    const r = propostaDeOnePager({
      secoes,
      titulos,
      titulosDoOnePager,
      teaser: true,
      nomesProibidos: ["Vendedora Fictícia Ltda", "Fictícia Alimentos"],
      substituto: "Projeto Fictício",
    });
    const tudo = r.map((s) => s.texto).join(" ");
    expect(tudo.toLowerCase()).not.toContain("vendedora fict");
    expect(tudo).toContain("A Projeto Fictício fatura");
    expect(tudo).toContain("Líder regional da Projeto Fictício");
  });

  it("frases e nomes: listas, acentos e núcleo do nome", () => {
    expect(frasesPrincipais("- Item um\n- Item dois\nTexto. Mais.", 3)).toEqual([
      "• Item um",
      "• Item dois",
      "Texto.",
    ]);
    expect(
      semNomesProibidos("A CONSTRUÇÕES ÁGUA S.A. e a Construcoes Agua", ["Construções Água S.A."], "X"),
    ).toBe("A X e a X");
  });
});

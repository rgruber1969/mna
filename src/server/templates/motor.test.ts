import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { docxDeParagrafos } from "@/server/arquivos/docx-simples";
import {
  acharPadroes,
  acharValores,
  aplicarTags,
  paragrafosDoModelo,
  preencherModelo,
  tagsDoModelo,
  tagsForaDoCatalogo,
  variantes,
} from "./motor";

const docx = (...linhas: string[]) => docxDeParagrafos(linhas.map((texto) => ({ texto })));
const texto = (conteudo: Uint8Array) => paragrafosDoModelo(conteudo).join("\n");

const DADOS = {
  negocio: { codinome: "Projeto Atlas", valorEstimado: "R$ 25.000.000,00" },
  escritorio: { nome: "Escritório Exemplo" },
  data: { hoje: "29/11/2026" },
  vendedoras: [
    { nome: "Agro Exemplo Ltda", cnpj: "11.222.333/0001-81" },
    { nome: "Sementes Teste S.A.", cnpj: "" },
  ],
};

describe("preenchimento dos templates (docxtemplater)", () => {
  it("troca as tags simples, com caminho, e tag sem valor vira vazio", () => {
    const r = preencherModelo(
      docx(
        "{{negocio.codinome}}, por {{escritorio.nome}}, em {{data.hoje}}.",
        "Valor: {{negocio.valorEstimado}}{{nada.aqui}}",
      ),
      DADOS,
    );
    if ("erro" in r) throw new Error(r.erro);
    expect(texto(r)).toBe("Projeto Atlas, por Escritório Exemplo, em 29/11/2026.\nValor: R$ 25.000.000,00");
  });

  it("repete parágrafos e trechos de lista, com as tags de fora visíveis dentro da repetição", () => {
    const r = preencherModelo(
      docx(
        "{{#vendedoras}}",
        "{{nome}} – {{cnpj}} ({{escritorio.nome}})",
        "{{/vendedoras}}",
        "Partes: {{#vendedoras}}{{nome}}; {{/vendedoras}}",
      ),
      DADOS,
    );
    if ("erro" in r) throw new Error(r.erro);
    expect(paragrafosDoModelo(r)).toEqual([
      "Agro Exemplo Ltda – 11.222.333/0001-81 (Escritório Exemplo)",
      "Sementes Teste S.A. –  (Escritório Exemplo)",
      "Partes: Agro Exemplo Ltda; Sementes Teste S.A.; ",
    ]);
  });

  it("aponta tags fora do catálogo e recusa modelo malformado", () => {
    const m = docx(
      "{{negocio.codinome}} {{negocio.inventado}}",
      "{{#vendedoras}}{{nome}}{{apelido}}{{/vendedoras}}",
    );
    const tags = tagsDoModelo(m);
    if ("erro" in tags) throw new Error(tags.erro);
    expect(tags.listas.vendedoras).toEqual(["nome", "apelido"]);
    expect(tagsForaDoCatalogo("negocio", tags)).toEqual(["{{negocio.inventado}}", "{{vendedoras: apelido}}"]);
    expect(tagsForaDoCatalogo("contrato", tags)).toContain("{{#vendedoras}}");
    expect(preencherModelo(docx("{{#vendedoras}} sem fim"), DADOS)).toMatchObject({
      erro: "modelo_invalido",
    });
    expect(preencherModelo(new Uint8Array([1, 2, 3]), DADOS)).toEqual({ erro: "arquivo_invalido" });
  });
});

describe("proposta de tags ao enviar o modelo", () => {
  const preenchido = docx(
    "ACORDO DE CONFIDENCIALIDADE – PROJETO ATLAS",
    "Agro Exemplo Ltda, CNPJ 11222333000181, e o Projeto Atlas, no valor de R$25.000.000,00.",
    "São Paulo, 29 de novembro de 2026. Vigência até 31/12/2027.",
  );

  it("registro de base: os valores do registro encontrados viram tags propostas", () => {
    const valores = [
      { valor: "Projeto Atlas", tag: "{{negocio.codinome}}", tipo: "texto" as const },
      ...variantes("11.222.333/0001-81", "cnpj").map((valor) => ({
        valor,
        tag: "{{#vendedoras}}{{cnpj}}{{/vendedoras}}",
        tipo: "cnpj" as const,
      })),
      ...variantes("R$ 25.000.000,00", "valor").map((valor) => ({
        valor,
        tag: "{{negocio.valorEstimado}}",
        tipo: "valor" as const,
      })),
      { valor: "Não aparece Ltda", tag: "{{negocio.vendedoras}}", tipo: "texto" as const },
    ];
    const achadas = acharValores(paragrafosDoModelo(preenchido), valores);
    expect(achadas.map((x) => [x.valor, x.vezes, x.trecho])).toEqual([
      ["Projeto Atlas", 2, "PROJETO ATLAS"],
      ["11222333000181", 1, "11222333000181"],
      ["R$25.000.000,00", 1, "R$25.000.000,00"],
    ]);
    // Só as confirmadas são trocadas (o CNPJ ficou de fora).
    const r = aplicarTags(preenchido, [
      { valor: "Projeto Atlas", tag: "{{negocio.codinome}}" },
      { valor: "R$25.000.000,00", tag: "{{negocio.valorEstimado}}" },
    ]);
    if ("erro" in r) throw new Error(r.erro);
    expect(r.trocadas).toBe(3);
    const xml = strFromU8(unzipSync(r.conteudo)["word/document.xml"]);
    expect(xml).toContain("ACORDO DE CONFIDENCIALIDADE – {{negocio.codinome}}");
    expect(xml).toContain(
      "CNPJ 11222333000181, e o {{negocio.codinome}}, no valor de {{negocio.valorEstimado}}.",
    );
    // O modelo resultante preenche de volta.
    const de = preencherModelo(r.conteudo, DADOS);
    if ("erro" in de) throw new Error(de.erro);
    expect(texto(de)).toContain("e o Projeto Atlas, no valor de R$ 25.000.000,00.");
  });

  it("genérico: acha CNPJs, datas e valores, cada valor uma vez, sem tag escolhida", () => {
    const achados = acharPadroes(paragrafosDoModelo(preenchido));
    expect(achados.map((x) => [x.tipo, x.valor, x.tag])).toEqual([
      ["cnpj", "11222333000181", ""],
      ["valor", "R$25.000.000,00", ""],
      ["data", "29 de novembro de 2026", ""],
      ["data", "31/12/2027", ""],
    ]);
    // CNPJ inválido (dígitos verificadores) não é proposto.
    expect(acharPadroes(["Número 12345678901234."])).toEqual([]);
  });
});

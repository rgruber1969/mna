import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { pdfDeTexto } from "@/server/arquivos/pdf-simples";
import { textoDoPdf } from "@/server/services/leitor-de-documentos";
import { analisarArquivo, anonimizarArquivo } from "./index";
import { acharParecidos, criarBuscador, distancia, type Termo } from "./termos";

const TERMOS: Termo[] = [
  { termo: "Agro Vale do Sul Ltda", codigo: "C00001" },
  { termo: "Agro Vale", codigo: "C00001" },
  { termo: "Clínica Horizonte", codigo: "C00087.001" },
  { termo: "AB", codigo: "C00009" },
];

const TERMOS_KS = [{ termo: "KS", codigo: "C00172" }];

describe("buscador de nomes", () => {
  it("acha sem diferenciar acentos, maiúsculas e espaços, e prefere o termo mais longo", () => {
    const b = criarBuscador(TERMOS);
    const r = b.substituir("Contrato da AGRO VALE DO SUL LTDA com a clinica  horizonte e a Agro Vale.");
    expect(r.texto).toBe("Contrato da C00001 com a C00087.001 e a C00001.");
    expect(r.ocorrencias).toHaveLength(3);
  });

  it("troca o CNPJ com pontuação e só com dígitos (2026-11-29)", () => {
    const b = criarBuscador([
      { termo: "11.222.333/0001-81", codigo: "C00002" },
      { termo: "11222333000181", codigo: "C00002" },
    ]);
    expect(b.substituir("CNPJ 11.222.333/0001-81 ou 11222333000181.").texto).toBe("CNPJ C00002 ou C00002.");
  });

  it("respeita o limite de palavra e ignora termos curtos demais", () => {
    const b = criarBuscador([...TERMOS, { termo: "X", codigo: "C00010" }]);
    expect(b.contem("Agro Valente S.A.")).toBe(false);
    expect(b.contem("Plano X e CD")).toBe(false);
  });

  it("troca siglas de 2 letras só em maiúsculas e como palavra inteira (2026-12-07)", () => {
    const b = criarBuscador(TERMOS);
    expect(b.substituir("Cliente AB, ab e Ab; ABC.").texto).toBe("Cliente C00009, ab e Ab; ABC.");
  });

  it("sigla curta em outra caixa vira sugestão; aprovada como variação, troca só aquela forma (2026-12-19)", () => {
    const p = acharParecidos("KS Fomento, ks e Ks.", TERMOS_KS);
    expect(p.map((x) => x.trecho).sort()).toEqual(["Ks", "ks"]);
    expect(p[0]).toMatchObject({ codigo: "C00172", termo: "KS" });
    const b = criarBuscador([...TERMOS_KS, { termo: "ks", codigo: "C00172" }]);
    expect(b.substituir("KS Fomento, ks e Ks.").texto).toBe("C00172 Fomento, C00172 e Ks.");
    expect(
      acharParecidos("KS, ks e Ks.", [...TERMOS_KS, { termo: "ks", codigo: "C00172" }]).map((x) => x.trecho),
    ).toEqual(["Ks"]);
  });

  it("sugere nomes parecidos (erros de grafia), sem repetir os exatos", () => {
    const p = acharParecidos("Pagamento da Clinica Horisonte e da Clínica Horizonte.", TERMOS);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ trecho: "Clinica Horisonte", codigo: "C00087.001", ocorrencias: 1 });
    expect(distancia("abcd", "acbd")).toBe(1);
  });
});

describe("anonimização de arquivos", () => {
  it("CSV em Windows-1252 continua na mesma codificação", async () => {
    const original = new Uint8Array(Buffer.from("cliente;valor\r\nClínica Horizonte;10\r\n", "latin1"));
    const r = await anonimizarArquivo(original, "text/csv", TERMOS);
    if ("erro" in r) throw new Error(r.erro);
    expect(Buffer.from(r.conteudo).toString("latin1")).toBe("cliente;valor\r\nC00087.001;10\r\n");
  });

  it("DOCX com o nome partido em trechos de formatação, nome de aba e propriedades", async () => {
    const docx = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8(
        '<w:document><w:body><w:p><w:r><w:t>Cliente: Agro </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Vale</w:t></w:r><w:r><w:t xml:space="preserve"> do Sul Ltda, ok</w:t></w:r></w:p><w:p><w:del><w:r><w:delText>Clínica Horizonte</w:delText></w:r></w:del></w:p></w:body></w:document>',
      ),
      "docProps/core.xml": strToU8(
        "<cp:coreProperties><dc:title>Clínica Horizonte &amp; cia</dc:title></cp:coreProperties>",
      ),
    });
    const r = await anonimizarArquivo(
      docx,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      TERMOS,
    );
    if ("erro" in r) throw new Error(r.erro);
    const saida = unzipSync(r.conteudo);
    const doc = strFromU8(saida["word/document.xml"]);
    expect(doc).toContain("<w:t>Cliente: C00001</w:t>");
    expect(doc).toContain("<w:delText>C00087.001</w:delText>");
    expect(doc).not.toMatch(/Vale|Horizonte/);
    expect(strFromU8(saida["docProps/core.xml"])).toContain("C00087.001 &amp; cia");
    expect(r.porCodigo.get("C00001")).toBe(1);
  });

  it("XLSX: textos compartilhados e nome da aba", async () => {
    const xlsx = zipSync({
      "xl/workbook.xml": strToU8(
        '<workbook><sheets><sheet name="Agro Vale" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/sharedStrings.xml": strToU8(
        "<sst><si><t>Clínica Horizonte</t></si><si><r><t>Agro</t></r><r><t> Vale</t></r></si></sst>",
      ),
    });
    const r = await anonimizarArquivo(
      xlsx,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      TERMOS,
    );
    if ("erro" in r) throw new Error(r.erro);
    const saida = unzipSync(r.conteudo);
    expect(strFromU8(saida["xl/workbook.xml"])).toContain('name="C00001"');
    expect(strFromU8(saida["xl/sharedStrings.xml"])).not.toMatch(/Horizonte|Vale/);
  });

  it("PDF: remove o texto de verdade e escreve o código (tarja + código)", async () => {
    const pdf = pdfDeTexto([
      ["Relatório de vendas", "Maior cliente: Clínica Horizonte (desde 2019)", "Outro: Agro Vale"],
    ]);
    const antes = await analisarArquivo(pdf, "application/pdf", TERMOS);
    expect(antes.porCodigo.get("C00087.001")).toBe(1);
    const r = await anonimizarArquivo(pdf, "application/pdf", TERMOS);
    if ("erro" in r) throw new Error(r.erro);
    const texto = await textoDoPdf(r.conteudo);
    expect(texto).not.toMatch(/Horizonte|Agro Vale/i);
    expect(texto).toContain("C00087.001");
    expect(texto).toContain("Maior cliente:");
    expect(texto).toContain("(desde 2019)");
    // O nome não fica escondido em nenhum lugar do arquivo.
    expect(Buffer.from(r.conteudo).toString("latin1")).not.toContain("Horizonte");
  });

  it("recusa formatos sem suporte", async () => {
    const r = await anonimizarArquivo(new Uint8Array([1, 2, 3]), "image/png", TERMOS);
    expect(r).toEqual({ erro: "formato" });
  });
});

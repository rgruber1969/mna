import { zipSync, strToU8 } from "fflate";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ehImagem, lerComOcr, TAMANHO_MAXIMO_OCR } from "./ocr";
import { digitoMrz, lerIdentidade } from "@/server/services/leitor-de-identidade";
import { fotoDeDocumento, imagemComTexto, pdfComTabelaEmImagem, pdfEscaneado } from "./ocr.fixture";

/** OCR local (ADR-0029): leitura real com o Tesseract em WASM; por isso o tempo maior. */
const LENTO = 60_000;

describe("OCR local", () => {
  it(
    "lê o texto de uma imagem PNG, JPEG e WebP",
    async () => {
      for (const formato of ["png", "jpeg", "webp"] as const) {
        const img = await imagemComTexto(["Contrato de Locação", "CNPJ 11.222.333/0001-81"], formato);
        const r = await lerComOcr(img, `image/${formato}`);
        if ("erro" in r) throw new Error(r.erro);
        expect(r.texto).toContain("Contrato de Locação");
        expect(r.texto).toContain("11.222.333/0001-81");
        expect(r).toMatchObject({ paginasLidas: 1, paginasTotal: 1 });
      }
    },
    LENTO,
  );

  it(
    "foto de lado (texto deitado): lê de novo com a imagem girada",
    async () => {
      const img = await imagemComTexto([
        "Carteira de Identidade do Estado",
        "Nome Maria Exemplo da Silva Teste",
        "Filiação José Exemplo e Ana Exemplo",
      ]);
      const deitada = await sharp(img).rotate(90).png().toBuffer();
      const r = await lerComOcr(deitada, "image/png");
      if ("erro" in r) throw new Error(r.erro);
      expect(r.texto).toContain("Maria Exemplo");
    },
    3 * LENTO,
  );

  it(
    "PDF escaneado: lê as imagens das páginas e respeita o limite de páginas",
    async () => {
      const pdf = await pdfEscaneado([["Primeira página"], ["Segunda página"], ["Terceira página"]]);
      const tudo = await lerComOcr(pdf, "application/pdf");
      if ("erro" in tudo) throw new Error(tudo.erro);
      expect(tudo.texto).toContain("Primeira página");
      expect(tudo.texto).toContain("Terceira página");
      expect(tudo).toMatchObject({ paginasLidas: 3, paginasTotal: 3 });

      const parcial = await lerComOcr(pdf, "application/pdf", 2);
      if ("erro" in parcial) throw new Error(parcial.erro);
      expect(parcial.texto).toContain("Segunda página");
      expect(parcial.texto).not.toContain("Terceira");
      expect(parcial).toMatchObject({ paginasLidas: 2, paginasTotal: 3 });
    },
    LENTO,
  );

  it(
    "DOCX só com imagem (ex.: recibo colado no Word): lê o texto da imagem",
    async () => {
      const img = await imagemComTexto(["Recibo de viagem", "Obrigado por viajar"], "png");
      const docx = zipSync({
        "word/document.xml": strToU8("<w:document><w:body><w:p/></w:body></w:document>"),
        "word/media/image1.png": img,
      });
      const tipo = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const r = await lerComOcr(docx, tipo);
      if ("erro" in r) throw new Error(r.erro);
      expect(r.texto).toContain("Recibo de viagem");
      expect(r).toMatchObject({ paginasLidas: 1, paginasTotal: 1 });
    },
    LENTO,
  );

  describe("fotos e scans de documento de identidade (dados fictícios)", () => {
    const FRENTE = [
      "REPÚBLICA FEDERATIVA DO BRASIL",
      "ESTADO DO RIO DE JANEIRO",
      "SECRETARIA DE SEGURANÇA PÚBLICA",
      "CARTEIRA DE IDENTIDADE",
    ];
    const VERSO = [
      "REGISTRO GERAL 12.345.678-9",
      "NOME",
      "MARIA EXEMPLO DA SILVA TESTE",
      "FILIAÇÃO JOSÉ EXEMPLO",
      "DATA DE NASCIMENTO 15/03/1980",
    ];
    // Foto pequena, lavada (texto verde-acinzentado), com sombra de um lado e fundo com padrão.
    // Antes do tratamento: "REGISTRO GERAL 12.345.678" sem o dígito e a data ilegível.
    const rgLavado = () =>
      fotoDeDocumento([[...FRENTE, ...VERSO]], { largura: 480, tinta: "#7d9a7a", sombra: 0.6 });

    it(
      "RG sobre fundo verde, foto lavada e pequena: lê com o contraste nivelado e ampliada",
      async () => {
        const r = await lerComOcr(await rgLavado(), "image/jpeg");
        if ("erro" in r) throw new Error(r.erro);
        expect(r.texto).toContain("12.345.678-9");
        expect(r.texto).toContain("15/03/1980");
        const i = lerIdentidade(r.texto);
        expect(i).toMatchObject({
          tipo: "rg",
          numero: "12.345.678-9",
          dataNascimento: "1980-03-15",
          uf: "RJ",
        });
        expect(i?.nome).toMatch(/^Maria Exemplo/);
      },
      LENTO,
    );

    it(
      "com posições (tarja): não amplia nem recorta; as caixas continuam na escala da imagem",
      async () => {
        const r = await lerComOcr(await rgLavado(), "image/jpeg", undefined, { posicoes: true });
        if ("erro" in r) throw new Error(r.erro);
        const [img] = r.imagens!;
        expect(img.largura).toBe(480);
        const caixas = img.linhas.flat().map((p) => p.caixa);
        expect(caixas.length).toBeGreaterThan(0);
        for (const [x0, y0, x1, y1] of caixas) {
          expect(Math.max(x0, x1)).toBeLessThanOrEqual(img.largura);
          expect(Math.max(y0, y1)).toBeLessThanOrEqual(img.altura);
        }
      },
      LENTO,
    );

    it(
      "scan com as duas faces lado a lado: lê cada face separada e o nome fica depois do rótulo",
      async () => {
        const r = await lerComOcr(await fotoDeDocumento([FRENTE, VERSO]), "image/jpeg");
        if ("erro" in r) throw new Error(r.erro);
        // Lida inteira, a linha sai "ESTADO DO RIO DE JANEIRO NOME" e o nome se perde.
        expect(r.texto).toMatch(/^NOME\nMARIA EXEMPLO DA SILVA TESTE$/m);
        expect(lerIdentidade(r.texto)).toMatchObject({
          nome: "Maria Exemplo da Silva Teste",
          numero: "12.345.678-9",
        });
      },
      LENTO,
    );

    it(
      "passaporte: a MRZ é lida de novo recortada, só com A-Z, 0-9 e <, e o dígito verificador confere",
      async () => {
        const p = (t: string) => t.padEnd(44, "<");
        const linha2 = p(`FZ123456<${digitoMrz("FZ123456<")}BRA800315${digitoMrz("800315")}F3501014`);
        const img = await fotoDeDocumento([["REPÚBLICA FEDERATIVA DO BRASIL", "PASSAPORTE"]], {
          mrz: [p("P<BRATESTE<<MARIA<CLARA"), linha2],
        });
        const r = await lerComOcr(img, "image/jpeg");
        if ("erro" in r) throw new Error(r.erro);
        // Sem o recorte, a linha 2 sai com ruído no número e a nacionalidade errada.
        expect(r.texto).toContain("FZ123456<1BRA");
        expect(lerIdentidade(r.texto)).toMatchObject({
          tipo: "passaporte",
          nome: "Maria Clara Teste",
          numero: "FZ123456",
          nacionalidade: "BRA",
          dataNascimento: "1980-03-15",
        });
      },
      LENTO,
    );
  });

  it(
    "tabela colada como imagem num PDF: lê as linhas da grade, com posições (2026-12-19)",
    async () => {
      const pdf = await pdfComTabelaEmImagem(
        ["Resumo de contratos.", "A tabela abaixo foi colada como imagem."],
        [
          ["Empresa", "Contrato", "Status"],
          ["KS", "CT-2027-001", "Ativo"],
          ["DELTA", "CT-2027-002", "Pendente"],
          ["KS", "CT-2027-003", "Encerrado"],
        ],
      );
      for (const posicoes of [false, true]) {
        const r = await lerComOcr(pdf, "application/pdf", 30, { posicoes });
        if ("erro" in r) throw new Error(r.erro);
        expect(r.texto).toContain("DELTA");
        expect(r.texto).toContain("Encerrado");
        if (posicoes) {
          const palavras = r.imagens!.flatMap((i) => i.linhas.flat()).map((p) => p.texto);
          // Antes da correção, a leitura em bloco único trazia só o cabeçalho da tabela.
          expect(palavras).toEqual(expect.arrayContaining(["DELTA", "Pendente", "Encerrado"]));
        }
      }
    },
    LENTO * 2,
  );

  it("recusa o que não pode ser lido", async () => {
    expect(await lerComOcr(Uint8Array.from([1, 2, 3]), "image/png")).toEqual({ erro: "falhou" });
    expect(await lerComOcr(Uint8Array.from([1, 2, 3]), "text/plain")).toEqual({ erro: "nada_para_ler" });
    expect(await lerComOcr(Uint8Array.from([1, 2, 3]), "application/pdf")).toEqual({ erro: "falhou" });
    expect(await lerComOcr(new Uint8Array(TAMANHO_MAXIMO_OCR + 1), "image/png")).toEqual({ erro: "grande" });
    expect(ehImagem("image/webp")).toBe(true);
    expect(ehImagem("image/gif")).toBe(false);
  });
});

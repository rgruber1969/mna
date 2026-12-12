import { zipSync, strToU8 } from "fflate";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ehImagem, lerComOcr, TAMANHO_MAXIMO_OCR } from "./ocr";
import { imagemComTexto, pdfEscaneado } from "./ocr.fixture";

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

  it("recusa o que não pode ser lido", async () => {
    expect(await lerComOcr(Uint8Array.from([1, 2, 3]), "image/png")).toEqual({ erro: "falhou" });
    expect(await lerComOcr(Uint8Array.from([1, 2, 3]), "text/plain")).toEqual({ erro: "nada_para_ler" });
    expect(await lerComOcr(Uint8Array.from([1, 2, 3]), "application/pdf")).toEqual({ erro: "falhou" });
    expect(await lerComOcr(new Uint8Array(TAMANHO_MAXIMO_OCR + 1), "image/png")).toEqual({ erro: "grande" });
    expect(ehImagem("image/webp")).toBe(true);
    expect(ehImagem("image/gif")).toBe(false);
  });
});

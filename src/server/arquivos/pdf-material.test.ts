import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { pdfDoMaterial } from "./pdf-material";

describe("PDF do material (e-book e OnePager)", () => {
  it("leva a logomarca, aceita setas e aspas e quebra em páginas", async () => {
    const logo = new Uint8Array(
      await sharp({ create: { width: 240, height: 80, channels: 4, background: "#123e7a" } })
        .png()
        .toBuffer(),
    );
    const longo = Array.from({ length: 400 }, (_, i) => `Linha ${i} com texto → “aspas”.`).join("\n");
    const pdf = await pdfDoMaterial({
      material: "E-book completo",
      codinome: "Projeto Exemplo",
      subtitulo: "Escritório Exemplo · Versão 1",
      secoes: [{ titulo: "Sumário executivo", texto: longo }],
      cor: "#123e7a",
      logo,
      rodape: "E-book completo · Projeto Exemplo",
    });
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    expect(Buffer.from(pdf).toString("latin1")).toContain("/Image");
  });

  it("sem logomarca também gera o PDF", async () => {
    const pdf = await pdfDoMaterial({
      material: "OnePager",
      codinome: "Projeto Exemplo",
      subtitulo: "Da vendedora",
      secoes: [{ titulo: "Resumo", texto: "" }],
      cor: "inválida",
      rodape: "OnePager",
    });
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });
});

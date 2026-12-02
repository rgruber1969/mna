import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

/** Arquivos fictícios para os testes de OCR: texto simples desenhado numa imagem, sem arquivos no repositório. */
export async function imagemComTexto(linhas: string[], formato: "png" | "jpeg" | "webp" = "png") {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const altura = 40 + linhas.length * 90;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="${altura}"><rect width="100%" height="100%" fill="white"/>${linhas
    .map(
      (l, i) =>
        `<text x="30" y="${80 + i * 90}" font-size="48" font-family="Arial, sans-serif" fill="black">${esc(l)}</text>`,
    )
    .join("")}</svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg))[formato]().toBuffer());
}

/** PDF "escaneado": uma imagem por página e nenhuma camada de texto. */
export async function pdfEscaneado(paginas: string[][]) {
  const doc = await PDFDocument.create();
  for (const linhas of paginas) {
    const img = await doc.embedPng(await imagemComTexto(linhas));
    const p = doc.addPage([612, 300]);
    p.drawImage(img, { x: 0, y: 0, width: 612, height: (img.height / img.width) * 612 });
  }
  return new Uint8Array(await doc.save());
}

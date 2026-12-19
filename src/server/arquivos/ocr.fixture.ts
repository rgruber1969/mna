import { PDFDocument, StandardFonts } from "pdf-lib";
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

/** PDF com texto curto (ex.: aviso de assinatura no rodapé) e o documento em imagem (ex.: CNH digital). */
export async function pdfComTextoEImagem(rodape: string[], linhasDaImagem: string[]) {
  const doc = await PDFDocument.create();
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const img = await doc.embedPng(await imagemComTexto(linhasDaImagem));
  const p = doc.addPage([612, 792]);
  const altura = (img.height / img.width) * 612;
  p.drawImage(img, { x: 0, y: 792 - altura, width: 612, height: altura });
  rodape.forEach((l, i) => p.drawText(l, { x: 30, y: 40 - i * 12, size: 8, font: fonte }));
  return new Uint8Array(await doc.save());
}

/**
 * Tabela colada como imagem (planilha copiada): cabeçalho escuro com letra branca, linhas
 * alternadas e grade cinza, num PDF que também tem texto (caso real de 2026-12-19).
 */
export async function pdfComTabelaEmImagem(texto: string[], tabela: string[][]) {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const colunas = tabela[0].length;
  const [lw, lh] = [260, 70];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${colunas * lw}" height="${tabela.length * lh}">${tabela
    .map((linha, i) =>
      linha
        .map(
          (celula, j) =>
            `<rect x="${j * lw}" y="${i * lh}" width="${lw}" height="${lh}" fill="${i === 0 ? "#1f4e79" : i % 2 ? "#eaeff6" : "#ffffff"}" stroke="#999999" stroke-width="3"/><text x="${j * lw + lw / 2}" y="${i * lh + 46}" text-anchor="middle" font-size="28" font-family="Arial, sans-serif" font-weight="${i === 0 ? "bold" : "normal"}" fill="${i === 0 ? "white" : "#222222"}">${esc(celula)}</text>`,
        )
        .join(""),
    )
    .join("")}</svg>`;
  const doc = await PDFDocument.create();
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const img = await doc.embedPng(await sharp(Buffer.from(svg)).png().toBuffer());
  const p = doc.addPage([612, 792]);
  texto.forEach((l, i) => p.drawText(l, { x: 50, y: 740 - i * 16, size: 11, font: fonte }));
  const largura = 512;
  const altura = (img.height / img.width) * largura;
  p.drawImage(img, { x: 50, y: 680 - altura, width: largura, height: altura });
  return new Uint8Array(await doc.save());
}

/** Ruído determinístico (mesma imagem a cada teste). */
function aleatorio(semente: number) {
  let s = semente;
  return () => {
    s = (s * 1_103_515_245 + 12_345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

/**
 * Foto ou scan fictício de documento de identidade: texto escuro sobre fundo verde claro com
 * padrão de linhas (como o RG), reflexo num canto, ruído e desfoque leve, em JPEG. `faces`: uma
 * lista de linhas por face, lado a lado (scan com frente e verso). `mrz`: linhas da zona de
 * leitura por máquina (passaporte/visto), em fonte monoespaçada, no pé da imagem. `largura`:
 * tamanho final (ex.: 700 para foto pequena).
 */
export async function fotoDeDocumento(
  faces: string[][],
  opcoes: {
    mrz?: string[];
    largura?: number;
    /** Cor do texto (foto lavada: cinza-esverdeado claro). */
    tinta?: string;
    /** Sombra de um lado (iluminação desigual), de 0 a 1. */
    sombra?: number;
  } = {},
) {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const larguraDaFace = 1000;
  const vao = 40;
  const w = faces.length * larguraDaFace + (faces.length - 1) * vao;
  const linhasMax = Math.max(...faces.map((f) => f.length));
  const alturaMrz = opcoes.mrz ? 40 + opcoes.mrz.length * 64 : 0;
  const h = 60 + linhasMax * 70 + alturaMrz;
  const fundo = "#cfe6c9";
  const padrao = "#a9cfa3";
  const tinta = opcoes.tinta ?? "#262626";
  const ondas = Array.from({ length: Math.ceil(h / 12) }, (_, i) => {
    const y = i * 12;
    return `<path d="M0 ${y} Q ${w / 8} ${y - 10} ${w / 4} ${y} T ${w / 2} ${y} T ${(3 * w) / 4} ${y} T ${w} ${y}" stroke="${padrao}" stroke-width="2" fill="none"/>`;
  }).join("");
  const textos = faces
    .map((linhas, f) =>
      linhas
        .map(
          (l, i) =>
            `<text x="${f * (larguraDaFace + vao) + 30}" y="${70 + i * 70}" font-size="38" font-family="Arial, sans-serif" fill="${tinta}">${esc(l)}</text>`,
        )
        .join(""),
    )
    .join("");
  const mrz = (opcoes.mrz ?? [])
    .map(
      (l, i) =>
        `<text x="30" y="${h - alturaMrz + 60 + i * 64}" font-size="36" font-family="OCR-B, Courier New, Consolas, DejaVu Sans Mono, monospace" fill="#1e1e1e">${esc(l)}</text>`,
    )
    .join("");
  const separadores = faces
    .slice(1)
    .map(
      (_, f) =>
        `<rect x="${(f + 1) * (larguraDaFace + vao) - vao}" y="0" width="${vao}" height="${h}" fill="#f4f4f4"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="s"><stop offset="0" stop-color="black" stop-opacity="0"/><stop offset="1" stop-color="black" stop-opacity="${opcoes.sombra ?? 0}"/></linearGradient><radialGradient id="r"><stop offset="0" stop-color="white" stop-opacity="0.75"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient></defs>
    <rect width="100%" height="100%" fill="${fundo}"/>${ondas}${separadores}
    <ellipse cx="${w * 0.8}" cy="${h * 0.2}" rx="${w * 0.18}" ry="${h * 0.25}" fill="url(#r)"/>${textos}${mrz}<rect width="100%" height="100%" fill="url(#s)"/></svg>`;
  const sorteio = aleatorio(42);
  const ruido = Buffer.alloc(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    const v = Math.round(sorteio() * 255);
    ruido.set([v, v, v, 45], p * 4);
  }
  const img = sharp(Buffer.from(svg))
    .composite([{ input: ruido, raw: { width: w, height: h, channels: 4 } }])
    .blur(1.1);
  const final = opcoes.largura
    ? sharp(await img.png().toBuffer()).resize({ width: opcoes.largura })
    : sharp(await img.png().toBuffer());
  return new Uint8Array(await final.jpeg({ quality: 70 }).toBuffer());
}

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * PDF dos materiais montados no sistema (e-book e OnePager): faixa na cor do
 * escritório, logomarca (PNG, quando houver), título, seções com texto
 * quebrado pela largura e número da página. Biblioteca pdf-lib (JavaScript
 * puro, sem serviço externo).
 */

export type MaterialEmPdf = {
  material: string;
  codinome: string;
  subtitulo: string;
  secoes: { titulo: string; texto: string }[];
  /** Cor da faixa (#RRGGBB). */
  cor: string;
  /** Logomarca para fundo claro (PNG). */
  logo?: Uint8Array | null;
  rodape: string;
  /** Data gravada no PDF (padrão: agora). Fixa, o mesmo conteúdo gera o mesmo arquivo. */
  data?: Date;
};

const A4: [number, number] = [595.28, 841.89];
const MARGEM = 56;

const deHex = (hex: string) => {
  const n = Number.parseInt(/^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "1f3a5f", 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

/** Troca caracteres que a fonte padrão do PDF não tem (setas, emojis) por equivalentes simples. */
function limpar(texto: string, fonte: PDFFont): string {
  const tem = new Set(fonte.getCharacterSet());
  return texto
    .replace(/[→⇒]/g, "->")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\t/g, " ")
    .split("")
    .map((c) => (c === "\n" || tem.has(c.codePointAt(0)!) ? c : "?"))
    .join("");
}

function quebrarPorLargura(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const linhas: string[] = [];
  for (const paragrafo of texto.split(/\r?\n/)) {
    if (!paragrafo.trim()) {
      linhas.push("");
      continue;
    }
    let atual = "";
    for (const palavra of paragrafo.split(/\s+/)) {
      const teste = atual ? `${atual} ${palavra}` : palavra;
      if (fonte.widthOfTextAtSize(teste, tamanho) <= largura) atual = teste;
      else {
        if (atual) linhas.push(atual);
        atual = palavra;
      }
    }
    if (atual) linhas.push(atual);
  }
  return linhas;
}

export async function pdfDoMaterial(m: MaterialEmPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (m.data) {
    doc.setCreationDate(m.data);
    doc.setModificationDate(m.data);
  }
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const cor = deHex(m.cor);
  const cinza = rgb(0.2, 0.2, 0.24);
  const logo = m.logo ? await doc.embedPng(m.logo).catch(() => null) : null;
  const largura = A4[0] - 2 * MARGEM;
  const paginas: PDFPage[] = [];
  let pagina!: PDFPage;
  let y = 0;

  const novaPagina = () => {
    pagina = doc.addPage(A4);
    paginas.push(pagina);
    pagina.drawRectangle({ x: 0, y: A4[1] - 8, width: A4[0], height: 8, color: cor });
    y = A4[1] - MARGEM;
    if (logo) {
      const escala = Math.min(120 / logo.width, 36 / logo.height);
      const w = logo.width * escala;
      const h = logo.height * escala;
      pagina.drawImage(logo, { x: A4[0] - MARGEM - w, y: A4[1] - 24 - h, width: w, height: h });
    }
  };
  const garantir = (altura: number) => {
    if (y - altura < MARGEM + 20) novaPagina();
  };
  const escrever = (texto: string, fonte: PDFFont, tamanho: number, tinta = cinza, espaco = 1.4) => {
    for (const linha of quebrarPorLargura(limpar(texto, fonte), fonte, tamanho, largura)) {
      garantir(tamanho * espaco);
      if (linha)
        pagina.drawText(linha, { x: MARGEM, y: y - tamanho, size: tamanho, font: fonte, color: tinta });
      y -= tamanho * espaco;
    }
  };

  // Capa no alto da primeira página.
  novaPagina();
  y -= 40;
  escrever(m.material.toUpperCase(), negrito, 11, cor);
  y -= 4;
  escrever(m.codinome, negrito, 26, cinza, 1.2);
  y -= 2;
  escrever(m.subtitulo, normal, 11, rgb(0.4, 0.42, 0.46));
  y -= 14;
  pagina.drawLine({ start: { x: MARGEM, y }, end: { x: A4[0] - MARGEM, y }, thickness: 1, color: cor });
  y -= 22;

  for (const s of m.secoes) {
    garantir(40);
    escrever(s.titulo, negrito, 14, cor, 1.3);
    y -= 2;
    escrever(s.texto || "—", normal, 10.5);
    y -= 14;
  }

  paginas.forEach((p, i) => {
    const texto = limpar(`${m.rodape} · ${i + 1}/${paginas.length}`, normal);
    p.drawText(texto, { x: MARGEM, y: 28, size: 8, font: normal, color: rgb(0.45, 0.47, 0.5) });
  });
  return doc.save();
}

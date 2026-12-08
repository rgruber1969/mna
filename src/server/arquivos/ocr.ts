import path from "node:path";
import sharp from "sharp";
import { descompactarZip } from "./zip-seguro";

/**
 * Leitura de texto de imagens e PDFs escaneados (OCR local, ADR-0029).
 * Tesseract em WASM (tesseract.js), idioma português, tudo no próprio
 * servidor: o arquivo nunca sai daqui. O pacote de idioma vem do npm
 * (`@tesseract.js-data/por`), então não há download em tempo de execução.
 * PDF escaneado: cada página costuma ser uma imagem; extraímos essa imagem
 * (sem rasterizar, sem binário nativo além do `sharp` que já usamos) e lemos.
 * Nunca registra o texto lido em log.
 */

export const TIPOS_DE_IMAGEM = ["image/png", "image/jpeg", "image/webp"];
export const ehImagem = (tipo: string | null | undefined): boolean =>
  !!tipo && TIPOS_DE_IMAGEM.includes(tipo);

/** Word e PowerPoint: o OCR lê as imagens guardadas dentro do arquivo (ex.: recibo colado no Word). */
export const ehOfficeComImagens = (tipo: string | null | undefined): boolean =>
  !!tipo && (tipo.includes("wordprocessingml") || tipo.includes("presentationml"));

/** Páginas lidas por arquivo na tarefa em segundo plano. */
export const LIMITE_DE_PAGINAS_OCR = 30;
/** Páginas lidas quando a pessoa espera na tela (cadastro por documento). */
export const LIMITE_DE_PAGINAS_OCR_NA_TELA = 8;
/** Acima disso o arquivo não passa por OCR. */
export const TAMANHO_MAXIMO_OCR = 30 * 1024 * 1024;
/** Imagens maiores que isso (largura × altura) são recusadas, para não estourar a memória. */
const PIXELS_MAXIMOS = 80_000_000;
/** Lado maior depois de reduzir: o suficiente para texto de página A4 a ~250 dpi. */
const LADO_MAXIMO = 3000;
/** Tempo máximo de uma leitura inteira. */
const TEMPO_MAXIMO_MS = 4 * 60 * 1000;

export type ResultadoDoOcr =
  | { texto: string; paginasLidas: number; paginasTotal: number }
  | { erro: "grande" | "nada_para_ler" | "falhou" };

const PASTA_DO_IDIOMA = () =>
  path.join(process.cwd(), "node_modules", "@tesseract.js-data", "por", "4.0.0_best_int");

/** Deixa a imagem em tons de cinza, na orientação certa e de tamanho razoável, em PNG. */
async function prepararImagem(
  origem: Buffer | Uint8Array,
  bruta?: { w: number; h: number; c: 1 | 2 | 3 | 4 },
) {
  const base = bruta
    ? sharp(origem, { raw: { width: bruta.w, height: bruta.h, channels: bruta.c } })
    : sharp(origem, { limitInputPixels: PIXELS_MAXIMOS });
  return base
    .rotate()
    .flatten({ background: "#ffffff" })
    .greyscale()
    .resize({ width: LADO_MAXIMO, height: LADO_MAXIMO, fit: "inside", withoutEnlargement: true })
    .withMetadata({ density: 300 })
    .png()
    .toBuffer();
}

/** A maior imagem de cada página (páginas escaneadas são uma imagem cobrindo a folha). */
async function imagensDoPdf(conteudo: Uint8Array, limite: number) {
  const { extractImages, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(conteudo));
  const total = pdf.numPages;
  const paginas: Buffer[] = [];
  for (let p = 1; p <= Math.min(total, limite); p++) {
    const imagens = await extractImages(pdf, p).catch(() => []);
    const maior = imagens
      .filter((i) => i.width * i.height <= PIXELS_MAXIMOS && i.width * i.height >= 200 * 200)
      .sort((x, y) => y.width * y.height - x.width * x.height)[0];
    if (!maior) continue;
    const c = Math.round(maior.data.length / (maior.width * maior.height));
    if (c < 1 || c > 4) continue;
    paginas.push(
      await prepararImagem(Buffer.from(maior.data.buffer, maior.data.byteOffset, maior.data.byteLength), {
        w: maior.width,
        h: maior.height,
        c: c as 1 | 2 | 3 | 4,
      }),
    );
  }
  return { paginas, total };
}

/** Imagens que o OCR consegue ler dentro do DOCX/PPTX (EMF/WMF, desenhos vetoriais, ficam de fora). */
const IMAGEM_DO_OFFICE = /^(word|ppt)\/media\/[^/]+\.(png|jpe?g|webp|tiff?|gif)$/i;

/** O DOCX/PPTX tem alguma imagem legível pelo OCR (para ler também os que já têm texto). */
export function officeTemImagens(conteudo: Uint8Array): boolean {
  try {
    return (
      Object.keys(
        descompactarZip(conteudo, {
          filter: (f) => IMAGEM_DO_OFFICE.test(f.name) && f.originalSize > 5_000,
        }),
      ).length > 0
    );
  } catch {
    return false;
  }
}

/**
 * PDF com texto que também tem imagem de bom tamanho (ao menos 5% de alguma página, para
 * não ler logos): vale passar pelo OCR (ex.: tabela colada como imagem).
 */
export async function pdfTemImagens(conteudo: Uint8Array): Promise<boolean> {
  try {
    const { inspectPages } = await import("unpdf");
    const { pages } = await inspectPages(new Uint8Array(conteudo));
    return pages.slice(0, LIMITE_DE_PAGINAS_OCR).some((p) => p.imageCount > 0 && p.imageCoverage >= 0.05);
  } catch {
    return false;
  }
}

/** Imagens PNG, JPEG, WebP, TIFF e GIF guardadas no DOCX/PPTX, na ordem dos nomes; ícones pequenos ficam de fora. */
async function imagensDoOffice(conteudo: Uint8Array, limite: number) {
  const zip = descompactarZip(conteudo, {
    filter: (f) => IMAGEM_DO_OFFICE.test(f.name),
  });
  const nomes = Object.keys(zip).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  const imagens: Buffer[] = [];
  for (const nome of nomes) {
    if (imagens.length >= limite) break;
    const meta = await sharp(zip[nome], { limitInputPixels: PIXELS_MAXIMOS })
      .metadata()
      .catch(() => null);
    if (!meta?.width || !meta.height || meta.width * meta.height < 200 * 200) continue;
    imagens.push(await prepararImagem(zip[nome]));
  }
  return { paginas: imagens, total: nomes.length };
}

/**
 * Lê o texto de uma imagem (PNG, JPEG, WebP), de um PDF escaneado ou das
 * imagens dentro de um DOCX/PPTX. Para PDF
 * lê no máximo `maxPaginas` páginas (as primeiras); `paginasTotal` diz quantas
 * o arquivo tem, para a tela avisar quando ficou parcial.
 */
export async function lerComOcr(
  conteudo: Uint8Array,
  tipo: string,
  maxPaginas = LIMITE_DE_PAGINAS_OCR,
): Promise<ResultadoDoOcr> {
  if (conteudo.length > TAMANHO_MAXIMO_OCR) return { erro: "grande" };
  let worker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | null = null;
  let relogio: NodeJS.Timeout | undefined;
  try {
    let imagens: Buffer[];
    let total: number;
    if (ehImagem(tipo)) {
      imagens = [await prepararImagem(conteudo)];
      total = 1;
    } else if (tipo === "application/pdf") {
      ({ paginas: imagens, total } = await imagensDoPdf(conteudo, maxPaginas));
    } else if (ehOfficeComImagens(tipo)) {
      ({ paginas: imagens, total } = await imagensDoOffice(conteudo, maxPaginas));
    } else return { erro: "nada_para_ler" };
    if (imagens.length === 0) return { erro: "nada_para_ler" };

    const { createWorker } = await import("tesseract.js");
    worker = await createWorker("por", 1, { langPath: PASTA_DO_IDIOMA(), gzip: true, cacheMethod: "none" });
    const w = worker;
    const lerTudo = (async () => {
      const textos: string[] = [];
      for (const img of imagens) textos.push((await w.recognize(img)).data.text);
      return textos;
    })();
    const expirou = new Promise<never>((_, rejeitar) => {
      relogio = setTimeout(() => rejeitar(new Error("tempo")), TEMPO_MAXIMO_MS);
    });
    const textos = await Promise.race([lerTudo, expirou]);
    const texto = textos
      .map((t) =>
        t
          .replace(/[ \t]+/g, " ")
          .replace(/\s*\n\s*/g, "\n")
          .trim(),
      )
      .filter(Boolean)
      .join("\n\n");
    return { texto, paginasLidas: imagens.length, paginasTotal: total };
  } catch {
    // Sem detalhes: a mensagem de erro de bibliotecas pode citar trechos do arquivo.
    return { erro: "falhou" };
  } finally {
    if (relogio) clearTimeout(relogio);
    await worker?.terminate().catch(() => undefined);
  }
}

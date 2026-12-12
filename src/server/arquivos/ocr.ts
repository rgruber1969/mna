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
/**
 * Nota de uma leitura: palavras de 3 letras ou mais × confiança média do Tesseract (0 a 100).
 * Texto deitado (foto de lado, carteira de identidade) vira "palavras" sem sentido, mas com
 * confiança baixa; abaixo de `NOTA_PARA_ACEITAR` a imagem é lida de novo girada.
 */
export const notaDaLeitura = (texto: string, confianca: number): number =>
  (texto.match(/\p{L}{3,}/gu) ?? []).length * (confianca / 100);
const NOTA_PARA_ACEITAR = 8;
const GIROS = [90, 270, 180] as const;

/** Imagens maiores que isso (largura × altura) são recusadas, para não estourar a memória. */
const PIXELS_MAXIMOS = 80_000_000;
/** Lado maior depois de reduzir: o suficiente para texto de página A4 a ~250 dpi. */
const LADO_MAXIMO = 3000;
/** Tempo máximo de uma leitura inteira. */
const TEMPO_MAXIMO_MS = 4 * 60 * 1000;

/** De onde veio cada imagem lida (para pôr a tarja de volta no mesmo lugar). */
export type OrigemDaImagem =
  | { tipo: "imagem" }
  /** Imagem `ordem` (na lista do leitor de PDF) da página `pagina`, com o tamanho original. */
  | { tipo: "pdf"; pagina: number; ordem: number; largura: number; altura: number }
  /** Arquivo dentro do DOCX/PPTX (ex.: word/media/image1.png). */
  | { tipo: "office"; nome: string };

/** Caixa de uma palavra lida, em pixels da imagem preparada (x0, y0, x1, y1). */
export type Caixa = [number, number, number, number];
export type PalavraLida = { texto: string; caixa: Caixa };
/** Imagem lida com a posição de cada palavra, linha a linha (anonimização de imagens). */
export type ImagemLida = {
  origem: OrigemDaImagem;
  /** Tamanho da imagem preparada (as caixas estão nessa escala). */
  largura: number;
  altura: number;
  linhas: PalavraLida[][];
};

export type ResultadoDoOcr =
  | { texto: string; paginasLidas: number; paginasTotal: number; imagens?: ImagemLida[] }
  | { erro: "grande" | "nada_para_ler" | "falhou" };

type ImagemParaLer = { png: Buffer; largura: number; altura: number; origem: OrigemDaImagem };
/** Imagens lidas por página de PDF (as maiores; páginas com tabela colada podem ter mais de uma). */
const IMAGENS_POR_PAGINA = 4;
/** Imagens menores que isso (largura × altura) são ícones ou logos: não são lidas. */
export const PIXELS_MINIMOS = 200 * 200;

const PASTA_DO_IDIOMA = () =>
  path.join(process.cwd(), "node_modules", "@tesseract.js-data", "por", "4.0.0_best_int");

/** Deixa a imagem em tons de cinza, na orientação certa e de tamanho razoável, em PNG. */
async function prepararImagem(
  origem: Buffer | Uint8Array,
  bruta?: { w: number; h: number; c: 1 | 2 | 3 | 4 },
): Promise<{ png: Buffer; largura: number; altura: number }> {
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
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) => ({ png: data, largura: info.width, altura: info.height }));
}

/** Imagens de uma página de PDF que valem a leitura, com a posição na lista do leitor. */
export async function imagensDaPagina(
  pdf: Awaited<ReturnType<typeof import("unpdf").getDocumentProxy>>,
  pagina: number,
) {
  const { extractImages } = await import("unpdf");
  const imagens = await extractImages(pdf, pagina).catch(() => []);
  return imagens
    .map((i, ordem) => ({ ...i, ordem }))
    .filter((i) => i.width * i.height <= PIXELS_MAXIMOS && i.width * i.height >= PIXELS_MINIMOS)
    .sort((x, y) => y.width * y.height - x.width * x.height)
    .slice(0, IMAGENS_POR_PAGINA);
}

/** Canais por pixel de uma imagem extraída do PDF (1 a 4), ou null. */
export const canaisDe = (i: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }) => {
  const c = Math.round(i.data.length / (i.width * i.height));
  return c >= 1 && c <= 4 ? (c as 1 | 2 | 3 | 4) : null;
};

/**
 * As maiores imagens de cada página (páginas escaneadas são uma imagem cobrindo a
 * folha; páginas com tabela colada como imagem podem ter mais de uma).
 */
async function imagensDoPdf(conteudo: Uint8Array, limite: number) {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(conteudo));
  const total = pdf.numPages;
  const imagens: ImagemParaLer[] = [];
  let paginasLidas = 0;
  for (let p = 1; p <= Math.min(total, limite); p++) {
    let leu = false;
    for (const i of await imagensDaPagina(pdf, p)) {
      const c = canaisDe(i);
      if (!c) continue;
      const preparada = await prepararImagem(
        Buffer.from(i.data.buffer, i.data.byteOffset, i.data.byteLength),
        {
          w: i.width,
          h: i.height,
          c,
        },
      );
      imagens.push({
        ...preparada,
        origem: { tipo: "pdf", pagina: p, ordem: i.ordem, largura: i.width, altura: i.height },
      });
      leu = true;
    }
    if (leu) paginasLidas++;
  }
  return { imagens, total, paginasLidas };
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
  const imagens: ImagemParaLer[] = [];
  for (const nome of nomes) {
    if (imagens.length >= limite) break;
    const meta = await sharp(zip[nome], { limitInputPixels: PIXELS_MAXIMOS })
      .metadata()
      .catch(() => null);
    if (!meta?.width || !meta.height || meta.width * meta.height < PIXELS_MINIMOS) continue;
    imagens.push({ ...(await prepararImagem(zip[nome])), origem: { tipo: "office", nome } });
  }
  return { imagens, total: nomes.length, paginasLidas: imagens.length };
}

/**
 * Lê o texto de uma imagem (PNG, JPEG, WebP), de um PDF escaneado ou das
 * imagens dentro de um DOCX/PPTX. Para PDF
 * lê no máximo `maxPaginas` páginas (as primeiras); `paginasTotal` diz quantas
 * o arquivo tem, para a tela avisar quando ficou parcial. Com `posicoes`,
 * devolve também a caixa de cada palavra (para a anonimização de imagens).
 */
export async function lerComOcr(
  conteudo: Uint8Array,
  tipo: string,
  maxPaginas = LIMITE_DE_PAGINAS_OCR,
  opcoes: { posicoes?: boolean } = {},
): Promise<ResultadoDoOcr> {
  if (conteudo.length > TAMANHO_MAXIMO_OCR) return { erro: "grande" };
  let worker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | null = null;
  let relogio: NodeJS.Timeout | undefined;
  try {
    let imagens: ImagemParaLer[];
    let total: number;
    let paginasLidas: number;
    if (ehImagem(tipo)) {
      imagens = [{ ...(await prepararImagem(conteudo)), origem: { tipo: "imagem" } }];
      total = 1;
      paginasLidas = 1;
    } else if (tipo === "application/pdf") {
      ({ imagens, total, paginasLidas } = await imagensDoPdf(conteudo, maxPaginas));
    } else if (ehOfficeComImagens(tipo)) {
      ({ imagens, total, paginasLidas } = await imagensDoOffice(conteudo, maxPaginas));
    } else return { erro: "nada_para_ler" };
    if (imagens.length === 0) return { erro: "nada_para_ler" };

    const { createWorker } = await import("tesseract.js");
    worker = await createWorker("por", 1, { langPath: PASTA_DO_IDIOMA(), gzip: true, cacheMethod: "none" });
    const w = worker;
    const lidas: ImagemLida[] = [];
    const lerTudo = (async () => {
      const textos: string[] = [];
      for (const img of imagens) {
        const { data } = await w.recognize(
          img.png,
          {},
          opcoes.posicoes ? { text: true, blocks: true } : { text: true },
        );
        // Leitura fraca (pouca palavra ou pouca confiança): tenta a imagem girada e fica com a
        // de melhor nota. Com posições (tarja), não gira: as caixas são da imagem original.
        let melhor = data.text;
        let nota = notaDaLeitura(data.text, data.confidence);
        if (!opcoes.posicoes && nota < NOTA_PARA_ACEITAR) {
          for (const graus of GIROS) {
            const girada = await sharp(img.png).rotate(graus).png().toBuffer();
            const outra = (await w.recognize(girada)).data;
            const notaOutra = notaDaLeitura(outra.text, outra.confidence);
            if (notaOutra > nota) [melhor, nota] = [outra.text, notaOutra];
            if (nota >= NOTA_PARA_ACEITAR) break;
          }
        }
        textos.push(melhor);
        if (opcoes.posicoes)
          lidas.push({
            origem: img.origem,
            largura: img.largura,
            altura: img.altura,
            linhas: (data.blocks ?? []).flatMap((b) =>
              b.paragraphs.flatMap((p) =>
                p.lines.map((l) =>
                  l.words
                    .filter((x) => x.text.trim())
                    .map((x) => ({
                      texto: x.text,
                      caixa: [x.bbox.x0, x.bbox.y0, x.bbox.x1, x.bbox.y1] as Caixa,
                    })),
                ),
              ),
            ),
          });
      }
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
    return { texto, paginasLidas, paginasTotal: total, ...(opcoes.posicoes ? { imagens: lidas } : {}) };
  } catch {
    // Sem detalhes: a mensagem de erro de bibliotecas pode citar trechos do arquivo.
    return { erro: "falhou" };
  } finally {
    if (relogio) clearTimeout(relogio);
    await worker?.terminate().catch(() => undefined);
  }
}

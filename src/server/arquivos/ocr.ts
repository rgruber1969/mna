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
/**
 * Confiança média (0 a 100) abaixo da qual a leitura é tida como fraca e a imagem é lida de
 * novo tratada (contraste nivelado, ampliada, binarizada): foto de documento com fundo
 * colorido, reflexo ou sombra. Scans limpos passam disso e não gastam tempo a mais.
 */
const CONFIANCA_BOA = 80;
/** Imagens com lado menor que isso são ampliadas no tratamento (texto pequeno demais para o OCR). */
const LADO_PEQUENO = 1500;
/** Lado maior depois de ampliar. */
const LADO_AMPLIADO = 2500;
/** Largura ÷ altura acima disso: pode ser scan com as duas faces lado a lado. */
const RAZAO_DE_DUAS_FACES = 1.6;
/** Caracteres da zona de leitura por máquina (MRZ) do passaporte e do visto. */
const CARACTERES_DA_MRZ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<";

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
type Trabalhador = Awaited<ReturnType<typeof import("tesseract.js").createWorker>>;
type Blocos = NonNullable<Awaited<ReturnType<Trabalhador["recognize"]>>["data"]["blocks"]>;
/** Uma leitura de uma versão da imagem (original, girada, tratada…). */
type Leitura = {
  texto: string;
  confianca: number;
  /** `notaDaLeitura` (decide o giro). */
  nota: number;
  /** `pontosDasPalavras` (compara as versões tratadas). */
  pontos: number;
  png: Buffer;
  blocos: Blocos | null;
};

/**
 * Pontos de uma leitura pelas palavras: cada palavra de 3 letras ou mais vale mais quanto maior a
 * confiança dela, e nada abaixo de 50. Diferente da nota geral, ruído lido como muitas
 * "palavras" de confiança baixa (fundo com padrão) não ganha de um texto menor e certo.
 */
const pontosDasPalavras = (blocos: Blocos | null) =>
  (blocos ?? [])
    .flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
    .filter((x) => /\p{L}{3,}/u.test(x.text))
    .reduce((soma, x) => soma + Math.max(0, (x.confidence - 50) / 50), 0);

async function lerPng(w: Trabalhador, png: Buffer): Promise<Leitura> {
  const { data } = await w.recognize(png, {}, { text: true, blocks: true });
  const blocos = data.blocks ?? null;
  return {
    texto: data.text,
    confianca: data.confidence,
    nota: notaDaLeitura(data.text, data.confidence),
    pontos: pontosDasPalavras(blocos),
    png,
    blocos,
  };
}

/**
 * Nivela o contraste de uma foto: divide cada pixel pelo fundo local (o mais claro de cada
 * bloco, suavizado), o que tira sombra, reflexo e a cor do papel; depois estica os tons.
 * Com `binarizar`, vira preto e branco pelo mesmo fundo local (limiar adaptativo), o que
 * apaga o padrão de linhas claras do RG. `escala` > 1 amplia antes (texto pequeno).
 */
async function tratarImagem(png: Buffer, escala: number, binarizar: boolean): Promise<Buffer> {
  let img = sharp(png).greyscale();
  if (escala > 1) {
    const meta = await sharp(png).metadata();
    img = img.resize({ width: Math.round((meta.width ?? 0) * escala), kernel: "lanczos3" });
  }
  // Suaviza o granulado (ruído do celular, linhas finas do fundo) antes de medir o fundo.
  img = sharp(
    await img
      .blur(Math.max(1, escala / 2))
      .png()
      .toBuffer(),
  );
  const { data, info } = await img.toColourspace("b-w").raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  // Fundo: o pixel mais claro de cada bloco (maior que o traço das letras), suavizado e ampliado.
  const lado = Math.max(16, Math.round(Math.min(w, h) / 25));
  const bw = Math.ceil(w / lado);
  const bh = Math.ceil(h / lado);
  const blocos = Buffer.alloc(bw * bh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const b = Math.floor(y / lado) * bw + Math.floor(x / lado);
      if (data[y * w + x] > blocos[b]) blocos[b] = data[y * w + x];
    }
  const fundo = await sharp(blocos, { raw: { width: bw, height: bh, channels: 1 } })
    .blur(1)
    .resize({ width: w, height: h, fit: "fill", kernel: "cubic" })
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  const saida = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) {
    const razao = data[i] / Math.max(fundo[i], 1);
    // Fundo (razão ~1) fica branco; padrão claro do papel (~0,85), cinza-claro; letras, escuras.
    saida[i] = binarizar
      ? razao < LIMIAR
        ? 0
        : 255
      : Math.max(0, Math.min(255, Math.round((255 * (razao - 0.55)) / 0.4)));
  }
  return sharp(saida, { raw: { width: w, height: h, channels: 1 } })
    .withMetadata({ density: 300 })
    .png()
    .toBuffer();
}

/** Razão pixel ÷ fundo local abaixo da qual o pixel é tinta (preto) na versão binarizada. */
const LIMIAR = 0.8;

/**
 * Coluna do vão vertical entre duas faces lado a lado (scan de frente e verso do RG): uma faixa
 * do meio (35% a 65% da largura) quase sem tinta e larga (3% da largura, bem mais que o espaço
 * entre palavras), com tinta dos dois lados em boa parte das linhas. Null se não houver vão: um
 * texto comum com linhas curtas não é cortado no meio.
 */
async function vaoEntreFaces(png: Buffer): Promise<number | null> {
  const { data, info } = await sharp(await tratarImagem(png, 1, true))
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const tinta = new Array<number>(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[y * w + x] === 0) tinta[x]++;
  const faixa = Math.max(6, Math.round(w * 0.03));
  let melhor: { x: number; soma: number } | null = null;
  for (let x = Math.round(w * 0.35); x + faixa < Math.round(w * 0.65); x++) {
    let soma = 0;
    for (let k = 0; k < faixa; k++) soma += tinta[x + k];
    if (!melhor || soma < melhor.soma) melhor = { x: x + Math.floor(faixa / 2), soma };
  }
  if (!melhor || melhor.soma / faixa > h * 0.01) return null;
  // Linhas com tinta de cada lado do vão: as duas faces têm texto em boa parte da altura.
  const corte = melhor.x;
  let comTinta = 0;
  let esquerda = 0;
  let direita = 0;
  for (let y = 0; y < h; y++) {
    let e = false;
    let d = false;
    for (let x = 0; x < w && !(e && d); x++) {
      if (data[y * w + x] !== 0) continue;
      if (x < corte) e = true;
      else d = true;
    }
    if (e || d) comTinta++;
    if (e) esquerda++;
    if (d) direita++;
  }
  return esquerda >= comTinta * 0.4 && direita >= comTinta * 0.4 ? corte : null;
}

/** Linha que parece da MRZ (passaporte/visto): "P<"/"V<" no começo ou vários "<" seguidos. */
const LINHA_DA_MRZ = /^\s*[PV]\s*[<«]|<\s*<|«/;

/**
 * Lê de novo a zona de leitura por máquina: recorta as linhas MRZ (pelas caixas da leitura,
 * ou a faixa de baixo da imagem, ~28%), amplia e lê só com A-Z, 0-9 e "<", como um bloco de linhas.
 * Devolve as linhas novas (2 ou 3, de 30 caracteres ou mais) ou null.
 */
async function lerMrz(w: Trabalhador, leitura: Leitura): Promise<string[] | null> {
  const { PSM } = await import("tesseract.js");
  const meta = await sharp(leitura.png).metadata();
  const largura = meta.width ?? 0;
  const altura = meta.height ?? 0;
  const linhas = (leitura.blocos ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  const daMrz = linhas.filter((l) => LINHA_DA_MRZ.test(l.text));
  let topo = Math.round(altura * 0.72);
  let base = altura;
  if (daMrz.length) {
    const alturaDaLinha = Math.max(...daMrz.map((l) => l.bbox.y1 - l.bbox.y0));
    topo = Math.max(0, Math.min(...daMrz.map((l) => l.bbox.y0)) - alturaDaLinha);
    base = Math.min(altura, Math.max(...daMrz.map((l) => l.bbox.y1)) + alturaDaLinha);
  }
  if (base - topo < 20 || largura < 50) return null;
  const recorte = await sharp(leitura.png)
    .extract({ left: 0, top: topo, width: largura, height: base - topo })
    .resize({ width: Math.max(largura, 2000), kernel: "lanczos3" })
    .png()
    .toBuffer();
  await w.setParameters({
    tessedit_char_whitelist: CARACTERES_DA_MRZ,
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
  });
  try {
    const { data } = await w.recognize(await tratarImagem(recorte, 1, false));
    const novas = data.text
      .split("\n")
      .map((l) => l.replace(/\s+/g, ""))
      .filter((l) => l.length >= 30 && /^[A-Z0-9<]+$/.test(l));
    return novas.length >= 2 ? novas : null;
  } finally {
    // De volta ao padrão do leitor (bloco único, todos os caracteres) para as próximas imagens.
    await w.setParameters({ tessedit_char_whitelist: "", tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  }
}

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

/** Ainda há tempo para tentativas extras (metade do tempo máximo, para sobrar para o resto). */
const temTempo = (inicio: number) => Date.now() - inicio < TEMPO_MAXIMO_MS / 2;
const melhorEntre = (a: Leitura, b: Leitura) => (b.pontos > a.pontos ? b : a);

/**
 * Leitura como texto esparso (palavras soltas, sem exigir blocos). Tabela colada como imagem
 * tem linhas de grade que confundem a leitura em bloco único: ela lia só o cabeçalho e perdia as
 * linhas (nomes de clientes sem tarja, teste de 2026-12-19). Mesma imagem: as caixas valem.
 */
async function lerEsparso(w: Trabalhador, png: Buffer): Promise<Leitura> {
  const { PSM } = await import("tesseract.js");
  await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  try {
    return await lerPng(w, png);
  } finally {
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  }
}

/**
 * Com posições (tarja da anonimização): as caixas têm de ser da imagem original, então nada de
 * girar, recortar ou ampliar; só o contraste nivelado no mesmo tamanho, quando a leitura é fraca.
 */
async function melhorarComMesmaGeometria(w: Trabalhador, principal: Leitura): Promise<Leitura> {
  if (principal.confianca >= CONFIANCA_BOA) return principal;
  const nivelada = await lerPng(w, await tratarImagem(principal.png, 1, false));
  return melhorEntre(principal, { ...nivelada, png: principal.png });
}

/** Junta a leitura de cada face (scan com frente e verso lado a lado), se houver vão entre elas. */
async function lerFaces(w: Trabalhador, png: Buffer): Promise<Leitura | null> {
  const vao = await vaoEntreFaces(png);
  const { width: largura = 0, height: altura = 0 } = await sharp(png).metadata();
  if (vao === null || !largura || !altura) return null;
  const recortar = (left: number, width: number) =>
    sharp(png).extract({ left, top: 0, width, height: altura }).png().toBuffer();
  const esquerda = await lerPng(w, await recortar(0, vao));
  const direita = await lerPng(w, await recortar(vao, largura - vao));
  const texto = `${esquerda.texto.trim()}\n\n${direita.texto.trim()}`;
  const confianca = (esquerda.confianca + direita.confianca) / 2;
  return {
    texto,
    confianca,
    nota: notaDaLeitura(texto, confianca),
    pontos: esquerda.pontos + direita.pontos,
    png,
    blocos: null,
  };
}

/**
 * Tentativas extras quando a leitura principal é fraca ou há sinais (foto de documento):
 * 1. pouca palavra: a imagem girada (foto de lado);
 * 2. pouca confiança: o contraste nivelado (e ampliada, se pequena) e a versão em preto e branco;
 * 3. imagem bem mais larga que alta, com vão no meio: cada face lida separada (sem isso, o OCR
 *    junta numa linha só o que está lado a lado e o rótulo "NOME" se perde);
 * 4. linhas com "<<" ou "P<": a MRZ lida de novo, recortada e só com os caracteres dela.
 * Fica com a versão de mais pontos.
 */
async function melhorar(w: Trabalhador, principal: Leitura, inicio: number): Promise<Leitura> {
  let melhor = principal;
  if (melhor.nota < NOTA_PARA_ACEITAR)
    for (const graus of GIROS) {
      const girada = await lerPng(w, await sharp(principal.png).rotate(graus).png().toBuffer());
      // Girar só vale se também ler mais palavras confiáveis: na tabela colada como imagem, a
      // leitura girada (ruído) ganhava pela nota geral e apagava o texto certo (2026-12-19).
      if (girada.nota > melhor.nota && girada.pontos >= melhor.pontos) melhor = girada;
      if (melhor.nota >= NOTA_PARA_ACEITAR) break;
    }
  const { width: largura = 0, height: altura = 0 } = await sharp(melhor.png).metadata();
  if (melhor.confianca < CONFIANCA_BOA && temTempo(inicio)) {
    const escala =
      Math.min(largura, altura) < LADO_PEQUENO ? Math.min(4, LADO_AMPLIADO / Math.max(largura, altura)) : 1;
    const base = melhor.png;
    melhor = melhorEntre(melhor, await lerPng(w, await tratarImagem(base, escala, false)));
    if (melhor.confianca < CONFIANCA_BOA && temTempo(inicio))
      melhor = melhorEntre(melhor, await lerPng(w, await tratarImagem(base, escala, true)));
  }
  if (largura / Math.max(altura, 1) > RAZAO_DE_DUAS_FACES && temTempo(inicio)) {
    const faces = await lerFaces(w, melhor.png);
    // As mesmas palavras, mas cada face em ordem: fica com as faces se não perder pontos.
    if (faces && faces.pontos >= melhor.pontos * 0.9) melhor = faces;
  }
  if (/<\s*<|«|^\s*[PV]\s*</m.test(melhor.texto) && temTempo(inicio)) {
    const mrz = await lerMrz(w, melhor);
    if (mrz) {
      const sem = melhor.texto.split("\n").filter((l) => !LINHA_DA_MRZ.test(l) && !/<{3,}/.test(l));
      melhor = { ...melhor, texto: [...sem, ...mrz].join("\n") };
    }
  }
  return melhor;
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
    const inicio = Date.now();
    const lerTudo = (async () => {
      const textos: string[] = [];
      for (const img of imagens) {
        // Imagem de dentro de PDF ou Office (tabela colada, página escaneada): também em texto esparso.
        const emBloco = await lerPng(w, img.png);
        const principal =
          img.origem.tipo === "imagem" ? emBloco : melhorEntre(emBloco, await lerEsparso(w, img.png));
        const leitura = opcoes.posicoes
          ? await melhorarComMesmaGeometria(w, principal)
          : await melhorar(w, principal, inicio);
        textos.push(leitura.texto);
        if (opcoes.posicoes)
          lidas.push({
            origem: img.origem,
            largura: img.largura,
            altura: img.altura,
            linhas: (leitura.blocos ?? []).flatMap((b) =>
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

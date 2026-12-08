import { zipSync } from "fflate";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import sharp, { type Sharp } from "sharp";
import {
  canaisDe,
  imagensDaPagina,
  type Caixa,
  type ImagemLida,
  type OrigemDaImagem,
} from "@/server/arquivos/ocr";
import { descompactarZip } from "@/server/arquivos/zip-seguro";
import { acharParecidos, criarBuscador, normalizar, type Parecido, type Termo } from "./termos";

/**
 * Anonimização de imagens e PDFs escaneados (ADR-0029, adendo de 2026-12-08,
 * opção C): o OCR lê cada palavra com a posição; os nomes de clientes (e os
 * trechos parecidos que a pessoa aprovar) recebem uma tarja branca com o
 * código do cliente, pintada nos próprios pixels da imagem. A imagem original
 * sai do arquivo (no PDF, o objeto da imagem é trocado; no Word/PowerPoint,
 * o arquivo da imagem dentro do pacote). O OCR erra letras, por isso a
 * versão espera a conferência de quem enviou.
 *
 * Nada aqui registra texto em log.
 */

/** Tarja proposta: caixas (uma por linha do nome) na escala da imagem preparada. */
export type TarjaProposta = {
  /** Índice em `PropostaDeImagens.imagens`. */
  imagem: number;
  caixas: Caixa[];
  codigo: string;
  /** Trecho parecido (só entra se a pessoa aprovar); null para nome exato. */
  parecido: string | null;
};

export type PropostaDeImagens = {
  imagens: { origem: OrigemDaImagem; largura: number; altura: number }[];
  tarjas: TarjaProposta[];
  /** Nomes exatos achados nas imagens, por código. */
  porCodigo: Record<string, number>;
  parecidos: Parecido[];
};

type Faixa = { inicio: number; fim: number; linha: number; caixa: Caixa };

/** Texto da imagem (palavras separadas por espaço, linhas por quebra) com a faixa de cada palavra. */
function textoComFaixas(img: ImagemLida) {
  let texto = "";
  const faixas: Faixa[] = [];
  img.linhas.forEach((linha, l) => {
    if (texto) texto += "\n";
    linha.forEach((p, i) => {
      if (i) texto += " ";
      faixas.push({ inicio: texto.length, fim: texto.length + p.texto.length, linha: l, caixa: p.caixa });
      texto += p.texto;
    });
  });
  return { texto, faixas };
}

/** Caixas que cobrem o trecho [inicio, fim): uma por linha, juntando as palavras. */
function caixasDoTrecho(faixas: Faixa[], inicio: number, fim: number): Caixa[] {
  const porLinha = new Map<number, Caixa>();
  for (const f of faixas) {
    if (f.fim <= inicio || f.inicio >= fim) continue;
    const c = porLinha.get(f.linha);
    porLinha.set(
      f.linha,
      c
        ? [
            Math.min(c[0], f.caixa[0]),
            Math.min(c[1], f.caixa[1]),
            Math.max(c[2], f.caixa[2]),
            Math.max(c[3], f.caixa[3]),
          ]
        : [...f.caixa],
    );
  }
  return [...porLinha.values()];
}

/** Monta a proposta de tarjas a partir das imagens lidas e dos termos da anonimização do negócio. */
export function proporTarjas(imagens: ImagemLida[], termos: Termo[]): PropostaDeImagens {
  const b = criarBuscador(termos);
  const tarjas: TarjaProposta[] = [];
  const porCodigo: Record<string, number> = {};
  const parecidos = new Map<string, Parecido>();
  imagens.forEach((img, i) => {
    const { texto, faixas } = textoComFaixas(img);
    if (!texto) return;
    for (const o of b.ocorrencias(texto)) {
      const caixas = caixasDoTrecho(faixas, o.inicio, o.fim);
      if (!caixas.length) continue;
      tarjas.push({ imagem: i, caixas, codigo: o.codigo, parecido: null });
      porCodigo[o.codigo] = (porCodigo[o.codigo] ?? 0) + 1;
    }
    for (const p of acharParecidos(texto, termos)) {
      const chave = normalizar(p.trecho);
      // Todas as ocorrências do trecho (com qualquer caixa ou acento) recebem a tarja, se aprovado.
      for (const o of criarBuscador([{ termo: p.trecho, codigo: p.codigo }]).ocorrencias(texto)) {
        const caixas = caixasDoTrecho(faixas, o.inicio, o.fim);
        if (caixas.length) tarjas.push({ imagem: i, caixas, codigo: p.codigo, parecido: chave });
      }
      const atual = parecidos.get(chave);
      if (!atual) parecidos.set(chave, { ...p });
      else {
        atual.ocorrencias += p.ocorrencias;
        if (p.semelhanca > atual.semelhanca) atual.semelhanca = p.semelhanca;
      }
    }
  });
  return {
    imagens: imagens.map(({ origem, largura, altura }) => ({ origem, largura, altura })),
    tarjas,
    porCodigo,
    parecidos: [...parecidos.values()].sort(
      (x, y) => y.semelhanca - x.semelhanca || y.ocorrencias - x.ocorrencias,
    ),
  };
}

/** Tarjas que serão aplicadas: nomes exatos e os parecidos aprovados (trechos em qualquer forma). */
export function tarjasEscolhidas(proposta: PropostaDeImagens, aprovados: Iterable<string>): TarjaProposta[] {
  const ok = new Set([...aprovados].map(normalizar));
  return proposta.tarjas.filter((t) => t.parecido === null || ok.has(t.parecido));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Desenho das tarjas (SVG do tamanho da imagem), com folga em volta de cada caixa. */
function svgDasTarjas(largura: number, altura: number, escala: number, tarjas: TarjaProposta[]): Buffer {
  const partes: string[] = [];
  for (const t of tarjas) {
    t.caixas.forEach((c, i) => {
      const alturaCaixa = (c[3] - c[1]) * escala;
      const folga = Math.max(2, Math.round(alturaCaixa * 0.2));
      const x = Math.max(0, Math.floor(c[0] * escala) - folga);
      const y = Math.max(0, Math.floor(c[1] * escala) - folga);
      const w = Math.min(largura - x, Math.ceil((c[2] - c[0]) * escala) + 2 * folga);
      const h = Math.min(altura - y, Math.ceil(alturaCaixa) + 2 * folga);
      partes.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#000000" stroke-width="1"/>`,
      );
      // O código vai na primeira caixa (nome quebrado em duas linhas: as outras ficam só brancas).
      const tamanho = Math.min(h * 0.7, w / (t.codigo.length * 0.62));
      if (i === 0 && tamanho >= 6)
        partes.push(
          `<text x="${x + w / 2}" y="${y + h / 2}" font-size="${tamanho.toFixed(1)}" font-family="DejaVu Sans, Arial, Helvetica, sans-serif" fill="#000000" text-anchor="middle" dominant-baseline="central">${esc(t.codigo)}</text>`,
        );
    });
  }
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}">${partes.join("")}</svg>`,
  );
}

type Formato = "png" | "jpeg" | "webp" | "tiff" | "gif";

/**
 * Pinta as tarjas na imagem (na orientação em que foi lida) e devolve no formato pedido.
 * `larguraLida` é a largura da imagem preparada para o OCR (as caixas estão nessa escala).
 */
async function tarjarImagem(
  entrada: Sharp,
  larguraLida: number,
  tarjas: TarjaProposta[],
  formato: Formato,
): Promise<Buffer> {
  const { data, info } = await entrada.rotate().raw().toBuffer({ resolveWithObject: true });
  const escala = info.width / larguraLida;
  const base = sharp(data, {
    raw: { width: info.width, height: info.height, channels: info.channels },
  }).composite([{ input: svgDasTarjas(info.width, info.height, escala, tarjas), top: 0, left: 0 }]);
  if (formato === "jpeg") return base.flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
  return base.toFormat(formato).toBuffer();
}

const formatoDoTipo = (tipo: string): Formato | null =>
  tipo === "image/png" ? "png" : tipo === "image/jpeg" ? "jpeg" : tipo === "image/webp" ? "webp" : null;

const formatoDoNome = (nome: string): Formato | null => {
  const ext = nome.split(".").pop()?.toLowerCase();
  if (ext === "png" || ext === "webp" || ext === "gif") return ext;
  if (ext === "jpg" || ext === "jpeg") return "jpeg";
  if (ext === "tif" || ext === "tiff") return "tiff";
  return null;
};

export type ResultadoDasTarjas =
  { conteudo: Uint8Array; aplicadas: number } | { erro: "imagem_nao_localizada" | "arquivo_invalido" };

/**
 * Aplica as tarjas escolhidas no arquivo (imagem, PDF ou DOCX/PPTX). Sem tarjas,
 * devolve o próprio conteúdo. Se não achar com segurança a imagem de onde veio
 * uma tarja, recusa (melhor que entregar um arquivo que parece anonimizado e não está).
 */
export async function aplicarTarjas(
  conteudo: Uint8Array,
  tipo: string,
  proposta: PropostaDeImagens,
  tarjas: TarjaProposta[],
): Promise<ResultadoDasTarjas> {
  if (!tarjas.length) return { conteudo, aplicadas: 0 };
  const porImagem = new Map<number, TarjaProposta[]>();
  for (const t of tarjas) porImagem.set(t.imagem, [...(porImagem.get(t.imagem) ?? []), t]);
  try {
    const formatoDaImagem = formatoDoTipo(tipo);
    if (formatoDaImagem) {
      const lista = porImagem.get(0);
      const img = proposta.imagens[0];
      if (!lista || !img || img.origem.tipo !== "imagem") return { erro: "imagem_nao_localizada" };
      const saida = await tarjarImagem(sharp(conteudo), img.largura, lista, formatoDaImagem);
      return { conteudo: new Uint8Array(saida), aplicadas: tarjas.length };
    }
    if (tipo === "application/pdf") return await tarjarPdf(conteudo, proposta, porImagem, tarjas.length);
    if (/wordprocessingml|presentationml/.test(tipo)) {
      const arquivos = descompactarZip(conteudo);
      for (const [i, lista] of porImagem) {
        const img = proposta.imagens[i];
        if (img?.origem.tipo !== "office" || !arquivos[img.origem.nome])
          return { erro: "imagem_nao_localizada" };
        const formato = formatoDoNome(img.origem.nome);
        if (!formato) return { erro: "imagem_nao_localizada" };
        arquivos[img.origem.nome] = new Uint8Array(
          await tarjarImagem(sharp(arquivos[img.origem.nome]), img.largura, lista, formato),
        );
      }
      // O [Content_Types].xml continua valendo: cada imagem mantém o formato e o nome.
      return { conteudo: zipSync(arquivos), aplicadas: tarjas.length };
    }
    return { erro: "imagem_nao_localizada" };
  } catch {
    // Sem detalhes: mensagens de bibliotecas podem citar trechos do arquivo.
    return { erro: "arquivo_invalido" };
  }
}

/**
 * PDF: pinta as tarjas na imagem decodificada e troca o objeto da imagem por
 * um JPEG novo em todas as páginas que o usam; o objeto antigo (e a máscara
 * dele) sai do arquivo.
 */
async function tarjarPdf(
  conteudo: Uint8Array,
  proposta: PropostaDeImagens,
  porImagem: Map<number, TarjaProposta[]>,
  total: number,
): Promise<ResultadoDasTarjas> {
  const { getDocumentProxy } = await import("unpdf");
  const leitor = await getDocumentProxy(new Uint8Array(conteudo));
  const doc = await PDFDocument.load(conteudo, { updateMetadata: false });
  const paginas = doc.getPages();

  type Lugar = { dic: PDFDict; nome: PDFName };
  /** Todos os lugares (recursos das páginas e de formulários) que apontam para imagens. */
  const lugaresDe = (
    recursos: unknown,
    vistos: Set<string>,
    saida: Map<string, { ref: PDFRef; lugares: Lugar[]; w: number; h: number }>,
  ) => {
    if (!(recursos instanceof PDFDict)) return;
    const xo = recursos.lookup(PDFName.of("XObject"));
    if (!(xo instanceof PDFDict)) return;
    for (const [nome, valor] of xo.entries()) {
      if (!(valor instanceof PDFRef)) continue;
      const obj = doc.context.lookup(valor);
      if (!(obj instanceof PDFRawStream)) continue;
      const sub = obj.dict.get(PDFName.of("Subtype"));
      const chave = valor.toString();
      if (sub === PDFName.of("Image")) {
        const w = Number(obj.dict.lookup(PDFName.of("Width"))?.toString());
        const h = Number(obj.dict.lookup(PDFName.of("Height"))?.toString());
        const atual = saida.get(chave) ?? { ref: valor, lugares: [], w, h };
        atual.lugares.push({ dic: xo, nome });
        saida.set(chave, atual);
      } else if (sub === PDFName.of("Form") && !vistos.has(chave)) {
        vistos.add(chave);
        lugaresDe(obj.dict.lookup(PDFName.of("Resources")), vistos, saida);
      }
    }
  };
  const imagensDaPaginaPdf = (indice: number) => {
    const saida = new Map<string, { ref: PDFRef; lugares: Lugar[]; w: number; h: number }>();
    lugaresDe(paginas[indice]?.node.Resources(), new Set(), saida);
    return saida;
  };
  const todasAsImagens = () => {
    const saida = new Map<string, { ref: PDFRef; lugares: Lugar[]; w: number; h: number }>();
    for (let i = 0; i < paginas.length; i++) lugaresDe(paginas[i].node.Resources(), new Set(), saida);
    return saida;
  };

  for (const [i, lista] of porImagem) {
    const img = proposta.imagens[i];
    if (img?.origem.tipo !== "pdf") return { erro: "imagem_nao_localizada" };
    const { pagina, ordem, largura, altura } = img.origem;
    // A imagem decodificada (a mesma que o OCR leu).
    const lida = (await imagensDaPagina(leitor, pagina)).find((x) => x.ordem === ordem);
    if (!lida || lida.width !== largura || lida.height !== altura) return { erro: "imagem_nao_localizada" };
    // O objeto no arquivo: precisa ser um só com esse tamanho na página (senão é ambíguo).
    const candidatos = [...imagensDaPaginaPdf(pagina - 1).values()].filter(
      (x) => x.w === largura && x.h === altura,
    );
    if (candidatos.length !== 1) return { erro: "imagem_nao_localizada" };
    const antiga = candidatos[0].ref;
    const c = canaisDe(lida);
    if (!c) return { erro: "imagem_nao_localizada" };
    const jpeg = await tarjarImagem(
      sharp(Buffer.from(lida.data.buffer, lida.data.byteOffset, lida.data.byteLength), {
        raw: { width: lida.width, height: lida.height, channels: c },
      }),
      img.largura,
      lista,
      "jpeg",
    );
    const nova = await doc.embedJpg(jpeg);
    // Troca em todos os lugares do documento que usam a imagem antiga.
    const usos = todasAsImagens().get(antiga.toString());
    for (const l of usos?.lugares ?? []) l.dic.set(l.nome, nova.ref);
    const antigaObj = doc.context.lookup(antiga);
    const mascara = antigaObj instanceof PDFRawStream ? antigaObj.dict.get(PDFName.of("SMask")) : undefined;
    doc.context.delete(antiga);
    if (mascara instanceof PDFRef) doc.context.delete(mascara);
  }
  const salvo = await doc.save({ useObjectStreams: false });
  return { conteudo: new Uint8Array(salvo), aplicadas: total };
}

import path from "node:path";

/**
 * Embeddings locais para a busca por assunto (ADR-0031). Um modelo
 * multilíngue (multilingual-e5-base, 768 dimensões, quantizado; trocado do
 * e5-small em 2026-12-08, que acertava menos)
 * roda no próprio servidor via Transformers.js (ONNX, CPU): nenhum texto
 * sai da aplicação. O modelo é baixado uma vez para a pasta de cache
 * (`MODELOS_CACHE`, padrão `.cache/modelos`, fora do git), com revisão fixada,
 * e carregado sob demanda (uma única vez por processo).
 * Nunca registra o texto em log.
 */

export const MODELO_DE_EMBEDDINGS = "Xenova/multilingual-e5-base";
/** Commit do modelo no Hugging Face (versão fixada). */
export const REVISAO_DO_MODELO = "1ec9243030a27d1a115d5c340572074c125b58b2";
export const DIMENSOES = 768;
/** Trechos calculados por vez (limita a memória). */
const LOTE = 8;

export type Gerador = (textos: string[]) => Promise<number[][]>;

let gerador: Gerador | null = null;
let carregando: Promise<Gerador> | null = null;

/** Troca o gerador (testes injetam um falso; `null` volta ao modelo real). */
export function definirGeradorDeEmbeddings(g: Gerador | null): void {
  gerador = g;
  carregando = null;
}

async function carregarModelo(): Promise<Gerador> {
  const { env, pipeline } = await import("@huggingface/transformers");
  env.cacheDir = process.env.MODELOS_CACHE || path.join(process.cwd(), ".cache", "modelos");
  const extrator = await pipeline("feature-extraction", MODELO_DE_EMBEDDINGS, {
    dtype: "q8",
    revision: REVISAO_DO_MODELO,
  });
  return async (textos) => {
    const saida: number[][] = [];
    for (let i = 0; i < textos.length; i += LOTE) {
      const t = await extrator(textos.slice(i, i + LOTE), { pooling: "mean", normalize: true });
      saida.push(...(t.tolist() as number[][]));
    }
    return saida;
  };
}

async function obterGerador(): Promise<Gerador> {
  if (gerador) return gerador;
  carregando ??= carregarModelo().then((g) => (gerador = g));
  try {
    return await carregando;
  } catch (e) {
    carregando = null;
    throw e;
  }
}

/** Vetores de trechos de documento (prefixo "passage: " exigido pelo modelo e5). */
export async function vetoresDeTrechos(trechos: string[]): Promise<number[][]> {
  if (!trechos.length) return [];
  const g = await obterGerador();
  return g(trechos.map((t) => `passage: ${t}`));
}

/** Vetor de uma pergunta (prefixo "query: "). */
export async function vetorDaPergunta(pergunta: string): Promise<number[]> {
  const g = await obterGerador();
  return (await g([`query: ${pergunta}`]))[0];
}

/**
 * Divide o texto em trechos de ~500–800 caracteres com sobreposição,
 * cortando de preferência em fim de parágrafo ou de frase.
 */
export function dividirEmTrechos(texto: string, alvo = 650, maximo = 800, sobreposicao = 100): string[] {
  const limpo = texto.replace(/\s+/g, " ").trim();
  if (!limpo) return [];
  if (limpo.length <= maximo) return [limpo];
  const trechos: string[] = [];
  let inicio = 0;
  while (inicio < limpo.length) {
    let fim = Math.min(inicio + maximo, limpo.length);
    if (fim < limpo.length) {
      const janela = limpo.slice(inicio + alvo - 150, fim);
      const corte = Math.max(janela.lastIndexOf(". "), janela.lastIndexOf("; "), janela.lastIndexOf("? "));
      if (corte >= 0) fim = inicio + alvo - 150 + corte + 1;
      else {
        const espaco = limpo.lastIndexOf(" ", fim);
        if (espaco > inicio + alvo - 150) fim = espaco;
      }
    }
    const t = limpo.slice(inicio, fim).trim();
    if (t) trechos.push(t);
    if (fim >= limpo.length) break;
    inicio = Math.max(fim - sobreposicao, inicio + 1);
    const prox = limpo.indexOf(" ", inicio);
    if (prox >= 0 && prox < fim) inicio = prox + 1;
  }
  return trechos;
}

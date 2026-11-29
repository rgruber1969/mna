import type { Buscador, Ocorrencia } from "./termos";

/**
 * CSV e TXT: lê em UTF-8 (ou Windows-1252, comum no Excel brasileiro),
 * substitui e grava de volta na mesma codificação (com o BOM, se havia).
 */

const BOM = [0xef, 0xbb, 0xbf];

/** Windows-1252 → byte (o que difere do Latin-1 fica na faixa 0x80–0x9F). */
const CP1252 = (() => {
  const mapa = new Map<string, number>();
  const decodificador = new TextDecoder("windows-1252");
  for (let b = 0; b < 256; b++) mapa.set(decodificador.decode(new Uint8Array([b])), b);
  return mapa;
})();

export function lerTexto(conteudo: Uint8Array): {
  texto: string;
  codificacao: "utf-8" | "windows-1252";
  bom: boolean;
} {
  const bom = BOM.every((b, i) => conteudo[i] === b);
  const corpo = bom ? conteudo.subarray(3) : conteudo;
  try {
    return { texto: new TextDecoder("utf-8", { fatal: true }).decode(corpo), codificacao: "utf-8", bom };
  } catch {
    return { texto: new TextDecoder("windows-1252").decode(corpo), codificacao: "windows-1252", bom };
  }
}

function gravarTexto(texto: string, codificacao: "utf-8" | "windows-1252", bom: boolean): Uint8Array {
  if (codificacao === "utf-8") {
    const corpo = new TextEncoder().encode(texto);
    return bom ? new Uint8Array([...BOM, ...corpo]) : corpo;
  }
  return new Uint8Array([...texto].map((c) => CP1252.get(c) ?? 0x3f));
}

export function anonimizarTexto(
  conteudo: Uint8Array,
  b: Buscador,
): { conteudo: Uint8Array; ocorrencias: Ocorrencia[] } {
  const { texto, codificacao, bom } = lerTexto(conteudo);
  const r = b.substituir(texto);
  return { conteudo: gravarTexto(r.texto, codificacao, bom), ocorrencias: r.ocorrencias };
}

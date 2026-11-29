import { textoDoDocumento } from "@/server/services/texto-de-documento";
import { anonimizarOoxml, restantesNoOoxml, textoDoOoxml } from "./ooxml";
import { anonimizarPdf } from "./pdf";
import { acharParecidos, criarBuscador, type Parecido, type Termo } from "./termos";
import { anonimizarTexto, lerTexto } from "./texto";

/**
 * Anonimização de um arquivo: escolhe o tratamento pelo tipo real, troca os
 * nomes pelos códigos e confere o resultado lendo o arquivo novo de outra
 * forma (para PDF, com o leitor usado na busca). Se algum nome sobrar, recusa
 * em vez de entregar um arquivo que parece anonimizado e não está.
 */

export type TipoSuportado = "texto" | "office" | "pdf";

export function tipoSuportado(tipo: string | null): TipoSuportado | null {
  if (!tipo) return null;
  if (tipo === "text/csv" || tipo === "text/plain") return "texto";
  if (/openxmlformats-officedocument\.(wordprocessingml|spreadsheetml|presentationml)/.test(tipo))
    return "office";
  if (tipo === "application/pdf") return "pdf";
  return null;
}

/** Texto do arquivo para procurar nomes (exatos e parecidos). */
export async function textoParaAnalise(conteudo: Uint8Array, tipo: string): Promise<string> {
  const t = tipoSuportado(tipo);
  if (t === "texto") return lerTexto(conteudo).texto;
  if (t === "office") return textoDoOoxml(conteudo);
  if (t === "pdf") return (await textoDoDocumento(conteudo, tipo)) ?? "";
  return "";
}

export type Analise = {
  suportado: boolean;
  /** Ocorrências exatas por código. */
  porCodigo: Map<string, number>;
  parecidos: Parecido[];
};

export async function analisarArquivo(conteudo: Uint8Array, tipo: string, termos: Termo[]): Promise<Analise> {
  if (!tipoSuportado(tipo)) return { suportado: false, porCodigo: new Map(), parecidos: [] };
  const texto = await textoParaAnalise(conteudo, tipo);
  const b = criarBuscador(termos);
  const porCodigo = new Map<string, number>();
  for (const o of b.ocorrencias(texto)) porCodigo.set(o.codigo, (porCodigo.get(o.codigo) ?? 0) + 1);
  return { suportado: true, porCodigo, parecidos: acharParecidos(texto, termos) };
}

export type ResultadoDaAnonimizacao =
  | { conteudo: Uint8Array; porCodigo: Map<string, number>; avisos: string[] }
  | { erro: "formato" | "arquivo_invalido" | "pdf_protegido" | "sobrou_nome" };

export async function anonimizarArquivo(
  conteudo: Uint8Array,
  tipo: string,
  termos: Termo[],
): Promise<ResultadoDaAnonimizacao> {
  const b = criarBuscador(termos);
  const t = tipoSuportado(tipo);
  if (t === "texto") {
    const r = anonimizarTexto(conteudo, b);
    const porCodigo = new Map<string, number>();
    for (const o of r.ocorrencias) porCodigo.set(o.codigo, (porCodigo.get(o.codigo) ?? 0) + 1);
    if (b.contem(lerTexto(r.conteudo).texto)) return { erro: "sobrou_nome" };
    return { conteudo: r.conteudo, porCodigo, avisos: [] };
  }
  if (t === "office") {
    const r = anonimizarOoxml(conteudo, b);
    if ("erro" in r) return r;
    if (restantesNoOoxml(r.conteudo, b) > 0) return { erro: "sobrou_nome" };
    return { conteudo: r.conteudo, porCodigo: r.contagem, avisos: r.avisos };
  }
  if (t === "pdf") {
    const r = anonimizarPdf(conteudo, b);
    if ("erro" in r) return r;
    // Conferência independente: o leitor da busca não pode achar nenhum nome.
    const texto = (await textoDoDocumento(r.conteudo, tipo)) ?? "";
    if (b.contem(texto)) return { erro: "sobrou_nome" };
    const original = (await textoDoDocumento(conteudo, tipo)) ?? "";
    if (original.trim() && !texto.trim()) return { erro: "arquivo_invalido" };
    return { conteudo: r.conteudo, porCodigo: r.contagem, avisos: r.avisos };
  }
  return { erro: "formato" };
}

export { acharParecidos, criarBuscador, type Parecido, type Termo };

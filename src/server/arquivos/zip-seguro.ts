import { unzipSync, type UnzipFileInfo } from "fflate";

/**
 * Descompactação de ZIP (DOCX, XLSX, PPTX) enviado por usuário, com limite
 * contra "zip bomb" (revisão de segurança 2026-12, A3).
 *
 * O fflate descompacta cada entrada num espaço do tamanho declarado no
 * diretório central (`originalSize`) e não passa dele; por isso conferir os
 * tamanhos declarados ANTES de descompactar basta para limitar a memória.
 * A partir do fflate 0.8.3 o ZIP64 malformado não trava mais o processo.
 */

/** Soma máxima descompactada das entradas lidas. */
export const LIMITE_DESCOMPACTADO = 200 * 1024 * 1024;
/** Proporção máxima descompactado ÷ compactado, conferida a partir de 10 MB descompactados. */
export const PROPORCAO_MAXIMA = 100;
const PISO_DA_PROPORCAO = 10 * 1024 * 1024;
/** Número máximo de entradas no pacote (lidas ou não). */
export const MAXIMO_DE_ENTRADAS = 10_000;

export class ErroZipGrande extends Error {
  constructor() {
    super("zip_grande_demais");
    this.name = "ErroZipGrande";
  }
}

type Limites = { limite?: number; proporcao?: number };
type Opcoes = Limites & { filter?: (f: UnzipFileInfo) => boolean };

/** Lê só o diretório central (o filtro devolve sempre falso: nada é descompactado). */
function conferir(conteudo: Uint8Array, escolher: (f: UnzipFileInfo) => boolean, l: Limites): void {
  const limite = l.limite ?? LIMITE_DESCOMPACTADO;
  let total = 0;
  let entradas = 0;
  unzipSync(conteudo, {
    filter: (f) => {
      if (++entradas > MAXIMO_DE_ENTRADAS) throw new ErroZipGrande();
      if (!escolher(f)) return false;
      if (!(f.originalSize >= 0) || f.originalSize > limite) throw new ErroZipGrande();
      total += f.originalSize;
      if (total > limite) throw new ErroZipGrande();
      return false;
    },
  });
  if (total > PISO_DA_PROPORCAO && total / Math.max(conteudo.length, 1) > (l.proporcao ?? PROPORCAO_MAXIMA))
    throw new ErroZipGrande();
}

/** Igual a `unzipSync`, mas recusa (ErroZipGrande) o pacote que descompacta demais. */
export function descompactarZip(conteudo: Uint8Array, opcoes: Opcoes = {}): Record<string, Uint8Array> {
  const filtro = opcoes.filter;
  conferir(conteudo, filtro ?? (() => true), opcoes);
  return unzipSync(conteudo, filtro ? { filter: filtro } : undefined);
}

/** Só confere os limites (para bibliotecas que abrem o ZIP por conta própria, como o PizZip). */
export function conferirZip(conteudo: Uint8Array, limites: Limites = {}): void {
  conferir(conteudo, () => true, limites);
}

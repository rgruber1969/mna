import { extractText, getDocumentProxy } from "unpdf";
import { cnpjValido, cpfValido, soDigitos } from "@/config/documentos";

/**
 * Leitor de documentos (ADR-0021). Módulo único: a implementação local lê a
 * camada de texto do PDF no próprio servidor e encontra CNPJs e CPFs
 * válidos; uma implementação por IA pode entrar depois com a mesma saída.
 * Nada aqui sai do servidor nem vai para logs.
 */

export type CpfNoTexto = { cpf: string; nomeProximo: string | null };

export type Leitura = {
  /** O PDF tinha texto? (escaneado = false) */
  temTexto: boolean;
  cnpjs: string[];
  cpfs: CpfNoTexto[];
  /** Palpite do tipo de documento, para o anexo. */
  categoriaSugerida: "cartao-cnpj" | "contrato-social" | "outro";
};

/** Texto do PDF (todas as páginas). Vazio se não houver camada de texto ou o arquivo for inválido. */
export async function textoDoPdf(conteudo: Uint8Array): Promise<string> {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(conteudo));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  } catch {
    return "";
  }
}

/** Remove acentos, deixa em maiúsculas e um espaço só (para comparar nomes). */
export function normalizarNome(nome: string): string {
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}

// Separadores com espaço opcional ao redor: o OCR costuma ler "123. 456.789-09".
const PONTO = String.raw`(?:\s?\.\s?)?`;
const CNPJ = new RegExp(
  String.raw`\b\d{2}${PONTO}\d{3}${PONTO}\d{3}(?:\s?\/\s?)?\d{4}(?:\s?-\s?)?\d{2}\b`,
  "g",
);
const CPF = new RegExp(String.raw`(?<![\d./])\d{3}${PONTO}\d{3}${PONTO}\d{3}(?:\s?-\s?)?\d{2}(?![\d/])`, "g");
/** Sequência de palavras em maiúsculas (nome como aparece em contratos), com DE/DA/DOS. */
const NOME_EM_MAIUSCULAS = /\b[A-ZÀ-Ý]{2,}(?:[ \t]+(?:D[AEO]S?|E|[A-ZÀ-Ý]{2,}))+\b/g; // numa linha só
/** Palavras comuns em maiúsculas que não são nomes de pessoas. */
const NAO_E_NOME =
  /\b(LTDA|S\.?A|EIRELI|ME|EPP|CPF|CNPJ|RG|CONTRATO|SOCIAL|CL[AÁ]USULA|REP[UÚ]BLICA|FEDERATIVA|BRASIL|RECEITA|FEDERAL|MINIST[EÉ]RIO|COMPROVANTE|INSCRI[CÇ][AÃ]O|CADASTRAL|JUNTA|COMERCIAL)\b/;

/** Rótulos de formulário (ex.: "NOME", "CPF / CNPJ" em documento lido por OCR) colados ao nome. */
const ROTULO = /^(NOME|CPF|CNPJ|RG|TITULAR|PROPRIET[AÁ]RIO|E|DE|DA|DO|DAS|DOS)$/;
function semRotulosNasPontas(trecho: string): string {
  const p = trecho.trim().split(/\s+/);
  while (p.length && ROTULO.test(p[0])) p.shift();
  while (p.length && ROTULO.test(p[p.length - 1])) p.pop();
  return p.join(" ");
}

/** Sobras do OCR (ex.: "*****" lido como letras) não são nomes: toda palavra tem vogal e nenhuma letra 3 vezes seguidas. */
const pareceNome = (nome: string): boolean =>
  nome.split(/\s+/).every((p) => /[AEIOUÁÉÍÓÚÂÊÔÃÕÀY]/.test(p) && !/(\p{L})\1\1/u.test(p));

/** Nome mais próximo antes do CPF (padrão de contratos: "FULANO DE TAL, brasileiro, …, CPF nº …"). */
function nomeAntes(texto: string, posicao: number): string | null {
  const janela = texto.slice(Math.max(0, posicao - 400), posicao);
  const candidatos = [...janela.matchAll(NOME_EM_MAIUSCULAS)]
    .map((m) => ({
      nome: semRotulosNasPontas(m[0]),
      rotulado: /^NOME\b/.test(m[0]) || /\bNOME[^\p{L}\d]*$/u.test(janela.slice(0, m.index)),
    }))
    .filter(({ nome }) => nome.split(/\s+/).length >= 2 && !NAO_E_NOME.test(nome) && pareceNome(nome));
  // Formulário (ex.: documento de veículo lido por OCR): o que vem logo após "NOME" ganha.
  return (candidatos.filter((c) => c.rotulado).at(-1) ?? candidatos.at(-1))?.nome ?? null;
}

/** Encontra CNPJs e CPFs válidos (dígitos verificadores) no texto, sem repetir. */
export function encontrarDocumentos(texto: string): Omit<Leitura, "temTexto"> {
  const cnpjs = [...new Set([...texto.matchAll(CNPJ)].map((m) => soDigitos(m[0])))].filter(cnpjValido);
  const cpfs = new Map<string, CpfNoTexto>();
  for (const m of texto.matchAll(CPF)) {
    const cpf = soDigitos(m[0]);
    if (!cpfValido(cpf) || cpfs.has(cpf)) continue;
    cpfs.set(cpf, { cpf, nomeProximo: nomeAntes(texto, m.index ?? 0) });
  }
  const t = normalizarNome(texto);
  const categoriaSugerida = t.includes("COMPROVANTE DE INSCRICAO E DE SITUACAO CADASTRAL")
    ? "cartao-cnpj"
    : t.includes("CONTRATO SOCIAL") || t.includes("ALTERACAO CONTRATUAL")
      ? "contrato-social"
      : "outro";
  return { cnpjs, cpfs: [...cpfs.values()], categoriaSugerida };
}

/** Procura CNPJs e CPFs num texto já extraído (PDF ou DOCX). */
export function lerTexto(texto: string): Leitura {
  return { temTexto: texto.trim().length > 0, ...encontrarDocumentos(texto) };
}

/** Lê um PDF e devolve o que encontrou. */
export async function lerDocumento(conteudo: Uint8Array): Promise<Leitura> {
  return lerTexto(await textoDoPdf(conteudo));
}

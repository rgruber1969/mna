/**
 * Números por extenso em português do Brasil (módulo único): inteiros,
 * valores em reais com centavos e percentuais. Usado nos templates de
 * documentos (ADR-0027), onde contratos e cartas repetem os valores por
 * extenso. Funções puras, sem dependências.
 *
 * Regras: "cem" sozinho e "cento" com resto; "mil" sem "um"; milhão,
 * bilhão e trilhão no singular só para 1; "e" antes do último grupo quando
 * ele é menor que 100 ou centena redonda ("mil e quinhentos", "oito milhões
 * e quinhentos mil"); "de reais" depois de milhão/bilhão redondos ("um
 * milhão de reais"); "um real" e "um centavo" no singular.
 */

const UNIDADES = [
  "zero",
  "um",
  "dois",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
  "dez",
  "onze",
  "doze",
  "treze",
  "quatorze",
  "quinze",
  "dezesseis",
  "dezessete",
  "dezoito",
  "dezenove",
];
const DEZENAS = [
  "",
  "",
  "vinte",
  "trinta",
  "quarenta",
  "cinquenta",
  "sessenta",
  "setenta",
  "oitenta",
  "noventa",
];
const CENTENAS = [
  "",
  "cento",
  "duzentos",
  "trezentos",
  "quatrocentos",
  "quinhentos",
  "seiscentos",
  "setecentos",
  "oitocentos",
  "novecentos",
];
const ESCALAS: [string, string][] = [
  ["", ""],
  ["mil", "mil"],
  ["milhão", "milhões"],
  ["bilhão", "bilhões"],
  ["trilhão", "trilhões"],
];

/** 1 a 999. */
function grupo(n: number): string {
  if (n === 100) return "cem";
  const partes: string[] = [];
  const c = Math.floor(n / 100);
  const resto = n % 100;
  if (c) partes.push(CENTENAS[c]);
  if (resto) {
    if (resto < 20) partes.push(UNIDADES[resto]);
    else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u ? `${DEZENAS[d]} e ${UNIDADES[u]}` : DEZENAS[d]);
    }
  }
  return partes.join(" e ");
}

/** Inteiro por extenso (até trilhões; números maiores voltam em algarismos). */
export function inteiroPorExtenso(valor: number): string {
  let n = Math.trunc(valor);
  if (n < 0) return `menos ${inteiroPorExtenso(-n)}`;
  if (n === 0) return "zero";
  if (!Number.isSafeInteger(n)) return String(valor);
  const grupos: number[] = [];
  while (n > 0) {
    grupos.push(n % 1000);
    n = Math.floor(n / 1000);
  }
  if (grupos.length > ESCALAS.length) return String(valor);
  const partes: { texto: string; valor: number }[] = [];
  for (let i = grupos.length - 1; i >= 0; i--) {
    const g = grupos[i];
    if (!g) continue;
    const [singular, plural] = ESCALAS[i];
    const texto =
      i === 0
        ? grupo(g)
        : i === 1
          ? g === 1
            ? "mil"
            : `${grupo(g)} mil`
          : `${grupo(g)} ${g === 1 ? singular : plural}`;
    partes.push({ texto, valor: g });
  }
  return partes
    .map((p, i) => {
      if (i === 0) return p.texto;
      const ultimo = i === partes.length - 1;
      return `${ultimo && (p.valor < 100 || p.valor % 100 === 0) ? " e " : " "}${p.texto}`;
    })
    .join("");
}

/** Converte "8500000.00", "8.500.000,00" ou número em centavos inteiros. */
function emCentavos(valor: number | string): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? Math.round(valor * 100) : null;
  let s = valor.replace(/[R$\s ]/g, "");
  if (!s) return null;
  // Formato brasileiro (vírgula decimal) ou do banco (ponto decimal).
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const [inteiro, decimal = ""] = s.split(".");
  const centavos = (decimal + "00").slice(0, 2);
  const negativo = inteiro.startsWith("-");
  const total = Number(inteiro.replace("-", "")) * 100 + Number(centavos);
  return negativo ? -total : total;
}

/** Valor em reais por extenso: "oito milhões e quinhentos mil reais", "um real e um centavo". */
export function reaisPorExtenso(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  const c = emCentavos(valor);
  if (c === null) return "";
  if (c < 0) return `menos ${reaisPorExtenso(-c / 100)}`;
  const reais = Math.floor(c / 100);
  const centavos = c % 100;
  const partes: string[] = [];
  if (reais > 0) {
    const texto = inteiroPorExtenso(reais);
    // "um milhão de reais", "dois bilhões de reais" (milhão e acima redondos).
    const de = reais >= 1_000_000 && reais % 1_000_000 === 0 ? " de" : "";
    partes.push(`${texto}${de} ${reais === 1 ? "real" : "reais"}`);
  }
  if (centavos) partes.push(`${inteiroPorExtenso(centavos)} ${centavos === 1 ? "centavo" : "centavos"}`);
  return partes.length ? partes.join(" e ") : "zero real";
}

/** Valor em reais formatado: "R$ 8.500.000,00" (espaço comum, para casar com o texto dos modelos). */
export function formatarReais(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "";
  const c = emCentavos(valor);
  if (c === null) return "";
  return (Number(c) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");
}

/** Percentual com 2 casas: "100,00%". */
export function formatarPercentual(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  return `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

/** Percentual por extenso (2 casas, zeros finais omitidos): "cem por cento", "doze vírgula cinco por cento". */
export function percentualPorExtenso(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "";
  const [inteiro, decimal = ""] = Math.abs(n).toFixed(2).split(".");
  const casas = decimal.replace(/0+$/, "");
  let texto = inteiroPorExtenso(Number(inteiro));
  if (casas) {
    const zeros = casas.match(/^0*/)![0].length;
    texto += ` vírgula ${"zero ".repeat(zeros)}${inteiroPorExtenso(Number(casas.slice(zeros)))}`;
  }
  return `${n < 0 ? "menos " : ""}${texto} por cento`;
}

/** Lista em português: "A", "A e B", "A, B e C". */
export function unirComE(itens: string[], separador = ", "): string {
  const xs = itens.filter(Boolean);
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(separador)} e ${xs[xs.length - 1]}`;
}

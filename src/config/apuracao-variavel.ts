/** Cálculo puro da apuração mensal dos honorários variáveis (usado no servidor e na prévia da tela). */

export type RegraVariavel = {
  variavelCriterio: "horas" | "percentual" | "outro" | null;
  variavelValorHora: string | null;
  variavelPercentual: string | null;
  variavelTeto: string | null;
};

export type ResultadoDaApuracao = {
  /** Valor pela regra do contrato, antes do limite mensal. */
  calculado: number;
  /** Valor devido: o calculado limitado ao teto mensal (se houver). */
  final: number;
  tetoAplicado: boolean;
};

const centavos = (v: number) => Math.round(v * 100) / 100;

/**
 * Regra do contrato (interpretação mais simples, dominio.md):
 * - horas: horas lançadas × valor-hora;
 * - percentual: base do mês × percentual;
 * - outro: o valor apurado é lançado diretamente (em `base`).
 * O limite mensal, quando existe, corta o resultado. Nunca negativo.
 * Devolve null se faltar dado para a regra.
 */
export function valorDaApuracao(
  regra: RegraVariavel,
  lancado: { horas: number | null; base: number | null },
): ResultadoDaApuracao | null {
  let bruto: number;
  if (regra.variavelCriterio === "horas") {
    if (lancado.horas === null || regra.variavelValorHora === null) return null;
    bruto = lancado.horas * Number(regra.variavelValorHora);
  } else if (regra.variavelCriterio === "percentual") {
    if (lancado.base === null || regra.variavelPercentual === null) return null;
    bruto = (lancado.base * Number(regra.variavelPercentual)) / 100;
  } else if (regra.variavelCriterio === "outro") {
    if (lancado.base === null) return null;
    bruto = lancado.base;
  } else return null;
  const calculado = centavos(Math.max(0, bruto));
  const teto = regra.variavelTeto === null ? null : Number(regra.variavelTeto);
  const tetoAplicado = teto !== null && calculado > teto;
  return { calculado, final: tetoAplicado ? centavos(teto) : calculado, tetoAplicado };
}

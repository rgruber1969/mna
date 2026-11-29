import { exigirTenant, type Acesso } from "./acesso";

/**
 * Dados de mercado para o valuation (decisão de 2026-11-29, backlog
 * "Decisões tomadas"): módulo único, hoje com o Banco Central (SGS, API
 * pública e gratuita); um provedor pago entra aqui depois, sem mudar as telas.
 * Só dados de mercado saem e entram: nenhum dado de cliente vai ao provedor.
 * Resultado guardado 24 h na memória do servidor.
 */

export type TaxaDeMercado = { valor: number; data: string; fonte: string; serie: string };

const SERIE_SELIC_META = "432";
const UM_DIA = 24 * 60 * 60 * 1000;
let guardada: { taxa: TaxaDeMercado; em: number } | null = null;

/** Converte "dd/mm/aaaa" em "aaaa-mm-dd". */
const iso = (d: string) => d.split("/").reverse().join("-");

/** Taxa livre de risco sugerida: Selic meta (% a.a.) do Banco Central. */
export async function taxaLivreDeRisco(
  acesso: Acesso | null,
  buscar: typeof fetch = fetch,
): Promise<TaxaDeMercado | { erro: string }> {
  exigirTenant(acesso);
  if (guardada && Date.now() - guardada.em < UM_DIA) return guardada.taxa;
  try {
    const r = await buscar(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${SERIE_SELIC_META}/dados/ultimos/1?formato=json`,
      { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } },
    );
    if (!r.ok) return { erro: "valuation.erros.mercadoForaDoAr" };
    const [ultimo] = (await r.json()) as { data: string; valor: string }[];
    const valor = Number(ultimo?.valor);
    if (!ultimo || !Number.isFinite(valor)) return { erro: "valuation.erros.mercadoForaDoAr" };
    const taxa = {
      valor,
      data: iso(ultimo.data),
      fonte: "Banco Central do Brasil (SGS)",
      serie: SERIE_SELIC_META,
    };
    guardada = { taxa, em: Date.now() };
    return taxa;
  } catch {
    return { erro: "valuation.erros.mercadoForaDoAr" };
  }
}

/** Só para os testes: esquece o valor guardado. */
export function esquecerDadosDeMercado() {
  guardada = null;
}

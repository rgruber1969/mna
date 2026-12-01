/**
 * Preços da IA externa por modelo, em dólares por milhão de tokens
 * (decisão menor "Consumo da IA", 2026-12-01). Servem só para o **custo
 * estimado** mostrado no ícone de consumo; a conta oficial é a do provedor.
 *
 * Fonte: tabela de preços da Anthropic (API própria, sem nuvem de terceiros),
 * consultada em `CONSULTADO_EM`. Escrita no cache = gravação de 5 minutos
 * (1,25 × a entrada). Ao mudar o modelo (`IA_MODELO`) ou os preços, atualize
 * esta tabela e a data.
 */

export const CONSULTADO_EM = "2026-12-01";

export type PrecoDoModelo = {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number;
};

export const PRECOS_DA_IA: Record<string, PrecoDoModelo> = {
  "claude-opus-5-5": { entrada: 4, saida: 20, cacheLeitura: 0.2, cacheEscrita: 5 },
  "claude-opus-5": { entrada: 5, saida: 25, cacheLeitura: 0.5, cacheEscrita: 6.25 },
  "claude-opus-4-8": { entrada: 5, saida: 25, cacheLeitura: 0.5, cacheEscrita: 6.25 },
  "claude-sonnet-5-5": { entrada: 2, saida: 10, cacheLeitura: 0.1, cacheEscrita: 2.5 },
  "claude-sonnet-5": { entrada: 2, saida: 10, cacheLeitura: 0.2, cacheEscrita: 2.5 },
  "claude-haiku-5-5": { entrada: 0.1, saida: 0.5, cacheLeitura: 0.01, cacheEscrita: 0.125 },
};

export type Tokens = {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number;
};

/** Custo estimado em dólares; modelo fora da tabela → null (a tela mostra "sem preço"). */
export function custoEstimado(modelo: string, t: Tokens): number | null {
  const p = PRECOS_DA_IA[modelo];
  if (!p) return null;
  return (
    (t.entrada * p.entrada +
      t.saida * p.saida +
      t.cacheLeitura * p.cacheLeitura +
      t.cacheEscrita * p.cacheEscrita) /
    1_000_000
  );
}

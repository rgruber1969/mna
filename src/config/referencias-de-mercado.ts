import type { WaccComponentes } from "./valuation";

/**
 * Tabela de referência de beta e prêmios mantida pela RGRUBER no console
 * (backlog, "Decisões tomadas", WACC). Tipos e a conta da sugestão ficam aqui
 * (sem banco) para servirem à tela e aos serviços.
 */

export const TIPOS_DE_REFERENCIA = ["beta", "premioDeMercado", "riscoPais", "premioEspecifico"] as const;
export type TipoDeReferencia = (typeof TIPOS_DE_REFERENCIA)[number];
export type TipoDePremio = Exclude<TipoDeReferencia, "beta">;
export const TIPOS_DE_PREMIO: TipoDePremio[] = ["premioDeMercado", "riscoPais", "premioEspecifico"];

export type ReferenciaDeMercado = {
  id: string;
  tipo: TipoDeReferencia;
  /** Setor (só no beta). */
  setor: string | null;
  /** Beta (número) ou prêmio (% a.a.). */
  valor: number;
  /** Data a que o número se refere (aaaa-mm-dd). */
  data: string;
  fonte: string;
  /** Valor de exemplo, ainda sem fonte real. */
  exemplo: boolean;
};

export type SugestoesDoWacc = {
  /** Beta desalavancado por setor. */
  betas: ReferenciaDeMercado[];
  /** Prêmios (um de cada tipo), quando cadastrados. */
  premios: Partial<Record<TipoDePremio, ReferenciaDeMercado>>;
};

/**
 * Componentes do WACC sugeridos pela tabela: o beta do setor escolhido e os
 * prêmios cadastrados. Só traz o que existe; o resto do WACC fica como está
 * (quem monta pode mudar qualquer número depois).
 */
export function sugestaoParaOWacc(
  sugestoes: SugestoesDoWacc,
  betaId: string | null,
): Partial<Pick<WaccComponentes, "beta" | TipoDePremio>> {
  const beta = sugestoes.betas.find((b) => b.id === betaId);
  return {
    ...(beta ? { beta: beta.valor } : {}),
    ...Object.fromEntries(
      TIPOS_DE_PREMIO.flatMap((p) => (sugestoes.premios[p] ? [[p, sugestoes.premios[p]!.valor]] : [])),
    ),
  };
}

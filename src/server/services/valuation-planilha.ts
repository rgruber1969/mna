import { lerNumero } from "@/config/ofertas";
import type { DadosDoValuation } from "@/config/valuation";
import { lerPlanilha } from "@/server/arquivos/planilha-leitura";
import { planilhaComAbas } from "@/server/arquivos/planilha-simples";

/**
 * Planilha-modelo do valuation (V2): abas DRE, Projeção e Premissas. O modelo
 * sai com os números atuais; ao importar, os números lidos preenchem o editor
 * (quem monta confere e salva). Valores em reais; taxas em %.
 */

/** Premissas da aba "Premissas": rótulo na planilha → campo. */
const PREMISSAS = [
  ["Dívida líquida (R$)", "dividaLiquida"],
  ["Contingências (R$)", "contingencias"],
  ["Ajuste de capital de giro (R$)", "ajusteCapitalDeGiro"],
  ["Receita recorrente anual - ARR (R$)", "receitaRecorrenteAnual"],
  ["Patrimônio líquido ajustado (R$)", "patrimonioLiquidoAjustado"],
  ["WACC digitado (%)", "wacc"],
  ["Crescimento na perpetuidade (%)", "crescimentoPerpetuo"],
  ["Conversão do EBITDA em caixa (0 a 1)", "conversaoDeCaixa"],
  ["Múltiplo EV/EBITDA", "evEbitda"],
  ["Múltiplo EV/Receita", "evReceita"],
  ["Múltiplo EV/ARR", "evArr"],
  ["Regra de bolso (múltiplo do ARR)", "regraDeBolso"],
] as const;
type CampoPremissa = (typeof PREMISSAS)[number][1];

const valorDe = (d: DadosDoValuation, c: CampoPremissa): number =>
  c === "evEbitda" || c === "evReceita" || c === "evArr"
    ? d.multiplos[c]
    : ((d[c] as number | undefined) ?? 0);

export function planilhaModeloDoValuation(d: DadosDoValuation): Uint8Array {
  return planilhaComAbas([
    {
      nome: "DRE",
      linhas: [
        ["Ano", "Receita (R$)", "EBITDA (R$)", "Lucro líquido (R$)"],
        ...d.dre.map((x) => [String(x.ano), String(x.receita), String(x.ebitda), String(x.lucroLiquido)]),
      ],
    },
    {
      nome: "Projeção",
      linhas: [
        ["Ano", "Crescimento da receita (%)", "Margem EBITDA (%)"],
        ...d.projecao.map((x) => [String(x.ano), String(x.crescimento), String(x.margemEbitda)]),
      ],
    },
    {
      nome: "Premissas",
      linhas: [["Campo", "Valor"], ...PREMISSAS.map(([r, c]) => [r, String(valorDe(d, c))])],
    },
  ]);
}

const n = (v: string | undefined) => {
  const x = Number(lerNumero(v ?? "") ?? NaN);
  return Number.isFinite(x) ? x : null;
};
const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export type ImportacaoDoValuation =
  | {
      dre: DadosDoValuation["dre"];
      projecao: DadosDoValuation["projecao"];
      premissas: Partial<Record<CampoPremissa, number>>;
    }
  | { erro: string };

/** Lê a planilha (mesmo formato do modelo; abas achadas pelo nome, sem acento e sem maiúsculas). */
export function lerPlanilhaDoValuation(conteudo: Uint8Array): ImportacaoDoValuation {
  const abas = lerPlanilha(conteudo);
  if (!abas.length) return { erro: "valuation.erros.planilha" };
  const aba = (nome: string) => abas.find((x) => normal(x.nome).startsWith(nome))?.linhas.slice(1) ?? [];
  const dre = aba("dre")
    .map((l) => ({ ano: n(l[0]), receita: n(l[1]), ebitda: n(l[2]), lucroLiquido: n(l[3]) }))
    .filter((x) => x.ano !== null)
    .slice(0, 3)
    .map((x) => ({
      ano: x.ano!,
      receita: x.receita ?? 0,
      ebitda: x.ebitda ?? 0,
      lucroLiquido: x.lucroLiquido ?? 0,
    }));
  const projecao = aba("projec")
    .map((l) => ({ ano: n(l[0]), crescimento: n(l[1]), margemEbitda: n(l[2]) }))
    .filter((x) => x.ano !== null)
    .slice(0, 10)
    .map((x) => ({ ano: x.ano!, crescimento: x.crescimento ?? 0, margemEbitda: x.margemEbitda ?? 0 }));
  const premissas: Partial<Record<CampoPremissa, number>> = {};
  for (const l of aba("premissa")) {
    const achada = PREMISSAS.find(([r]) => normal(r) === normal(l[0] ?? ""));
    const valor = n(l[1]);
    if (achada && valor !== null) premissas[achada[1]] = valor;
  }
  if (dre.length !== 3) return { erro: "valuation.erros.planilhaDre" };
  if (!projecao.length) return { erro: "valuation.erros.planilhaProjecao" };
  return { dre, projecao, premissas };
}

/** Aplica o que foi lido sobre os números atuais (sem gravar). */
export function aplicarImportacao(
  d: DadosDoValuation,
  i: Exclude<ImportacaoDoValuation, { erro: string }>,
): DadosDoValuation {
  const p = i.premissas;
  return {
    ...d,
    dre: i.dre,
    projecao: i.projecao,
    dividaLiquida: p.dividaLiquida ?? d.dividaLiquida,
    contingencias: p.contingencias ?? d.contingencias,
    ajusteCapitalDeGiro: p.ajusteCapitalDeGiro ?? d.ajusteCapitalDeGiro,
    receitaRecorrenteAnual: p.receitaRecorrenteAnual ?? d.receitaRecorrenteAnual,
    patrimonioLiquidoAjustado: p.patrimonioLiquidoAjustado ?? d.patrimonioLiquidoAjustado,
    wacc: p.wacc ?? d.wacc,
    crescimentoPerpetuo: p.crescimentoPerpetuo ?? d.crescimentoPerpetuo,
    conversaoDeCaixa: p.conversaoDeCaixa ?? d.conversaoDeCaixa,
    regraDeBolso: p.regraDeBolso ?? d.regraDeBolso,
    multiplos: {
      evEbitda: p.evEbitda ?? d.multiplos.evEbitda,
      evReceita: p.evReceita ?? d.multiplos.evReceita,
      evArr: p.evArr ?? d.multiplos.evArr,
    },
  };
}

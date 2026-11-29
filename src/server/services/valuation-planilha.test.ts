import { describe, expect, it } from "vitest";
import { valuationEmBranco, VALUATION_DE_EXEMPLO } from "@/config/valuation";
import { planilhaComAbas } from "@/server/arquivos/planilha-simples";
import { aplicarImportacao, lerPlanilhaDoValuation, planilhaModeloDoValuation } from "./valuation-planilha";

describe("planilha-modelo do valuation", () => {
  it("o modelo gerado volta igual ao ser lido (DRE, projeção e premissas)", () => {
    const r = lerPlanilhaDoValuation(planilhaModeloDoValuation(VALUATION_DE_EXEMPLO));
    if ("erro" in r) throw new Error(r.erro);
    expect(r.dre).toEqual(VALUATION_DE_EXEMPLO.dre);
    expect(r.projecao).toEqual(VALUATION_DE_EXEMPLO.projecao);
    const aplicado = aplicarImportacao(valuationEmBranco("X", "Y", 2025), r);
    expect(aplicado.dividaLiquida).toBe(VALUATION_DE_EXEMPLO.dividaLiquida);
    expect(aplicado.multiplos).toEqual(VALUATION_DE_EXEMPLO.multiplos);
  });

  it("aceita números no formato brasileiro e recusa DRE incompleta", () => {
    const xlsx = planilhaComAbas([
      {
        nome: "dre",
        linhas: [
          ["Ano"],
          ["2023", "1.000.000,50", "200.000", "100"],
          ["2024", "2", "1", "0"],
          ["2025", "3", "1", "0"],
        ],
      },
      { nome: "Projecao", linhas: [["Ano"], ["2026", "10,5", "20"]] },
    ]);
    const r = lerPlanilhaDoValuation(xlsx);
    if ("erro" in r) throw new Error(r.erro);
    expect(r.dre[0].receita).toBe(1000000.5);
    expect(r.projecao[0].crescimento).toBe(10.5);
    const incompleta = planilhaComAbas([{ nome: "DRE", linhas: [["Ano"], ["2025", "1", "1", "1"]] }]);
    expect(lerPlanilhaDoValuation(incompleta)).toEqual({ erro: "valuation.erros.planilhaDre" });
  });
});

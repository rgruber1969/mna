import { describe, expect, it } from "vitest";
import {
  METODOS,
  VALUATION_DE_EXEMPLO,
  evPorFluxoDeCaixa,
  ponderar,
  resultadoDoValuation,
  custoDoCapitalProprio,
  ponteDoValuation,
  valuationEmBranco,
  visaoDoComprador,
  waccEfetivo,
} from "./valuation";

describe("valuation de demonstração (item 18)", () => {
  const v = VALUATION_DE_EXEMPLO;
  const r = resultadoDoValuation(v);

  it("pesos somam 100% e o ponderado fica entre o menor e o maior método", () => {
    expect(r.somaDosPesos).toBe(100);
    const valores = METODOS.map((m) => r.valores[m]);
    expect(r.ponderado).toBeGreaterThan(Math.min(...valores));
    expect(r.ponderado).toBeLessThan(Math.max(...valores));
    expect(
      ponderar(r.valores, { dcf: 100, multiplos: 0, transacoes: 0, patrimonial: 0, regraDeBolso: 0 }),
    ).toBe(r.valores.dcf);
  });

  it("números fictícios coerentes: ponderado dentro da faixa mínimo–máximo", () => {
    expect(r.ponderado).toBeGreaterThan(v.faixa.minimo);
    expect(r.ponderado).toBeLessThan(v.faixa.maximo);
  });

  it("cenários em ordem e sensibilidade cai com WACC maior e sobe com crescimento maior", () => {
    expect(r.cenarios.pessimista).toBeLessThan(r.cenarios.base);
    expect(r.cenarios.base).toBeCloseTo(r.ponderado, 6);
    expect(r.cenarios.otimista).toBeGreaterThan(r.cenarios.base);
    const s = r.sensibilidade.valores;
    expect(s[0][2]).toBeGreaterThan(s[4][2]);
    expect(s[2][4]).toBeGreaterThan(s[2][0]);
    expect(s[2][2]).toBeCloseTo(evPorFluxoDeCaixa(v) - v.dividaLiquida - v.contingencias, 6);
  });

  it("rateio entre vendedoras soma o ponderado", () => {
    expect(r.rateio.reduce((s, x) => s + x.valor, 0)).toBeCloseTo(r.ponderado, 6);
    expect(r.rateio.map((x) => x.percentual)).toEqual([70, 30]);
  });
});

describe("valuation: WACC por componentes, ponte e visão do comprador (V2)", () => {
  const base = VALUATION_DE_EXEMPLO;
  it("WACC pelos componentes: Ke = rf + β·prêmio + país + específico; Kd depois do IR", () => {
    const c = {
      usar: true,
      taxaLivreDeRisco: 6,
      beta: 1.2,
      premioDeMercado: 5,
      riscoPais: 2.5,
      premioEspecifico: 1.5,
      custoDaDivida: 12,
      aliquota: 34,
      pesoDaDivida: 30,
    };
    expect(custoDoCapitalProprio(c)).toBeCloseTo(16, 6);
    // 16 × 0,7 + 12 × 0,66 × 0,3 = 11,2 + 2,376 = 13,576 → 13,58
    expect(waccEfetivo({ ...base, waccComponentes: c })).toBe(13.58);
    expect(waccEfetivo({ ...base, waccComponentes: { ...c, usar: false } })).toBe(base.wacc);
  });
  it("ponte: EV − dívida líquida − contingências + capital de giro = equity do fluxo de caixa", () => {
    const v = { ...base, ajusteCapitalDeGiro: 500_000 };
    const p = ponteDoValuation(v);
    expect(p.equity).toBeCloseTo(p.ev - v.dividaLiquida - v.contingencias + 500_000, 2);
    expect(resultadoDoValuation(v).valores.dcf).toBeCloseTo(p.equity, 2);
  });
  it("comprador: valor para ele soma o valor presente das sinergias e tira a integração", () => {
    expect(visaoDoComprador(base, 1000)).toBeNull();
    const v = {
      ...base,
      comprador: {
        ativo: true,
        sinergiasAnuais: 100,
        anosDeSinergia: 1,
        custosDeIntegracao: 50,
        tirAlvo: 25,
        prazoDeRetorno: 5,
        capitalProprio: 60,
        custoDoFinanciamento: 10,
      },
    };
    const c = visaoDoComprador(v, 1000)!;
    expect(c.vpSinergias).toBeCloseTo(80, 6);
    expect(c.valorParaOComprador).toBeCloseTo(1030, 6);
    expect(c.divida).toBeCloseTo(400, 6);
    expect(c.jurosAnuais).toBeCloseTo(40, 6);
  });
  it("valuation em branco tem 3 anos de DRE, 5 de projeção e pesos somando 100", () => {
    const v = valuationEmBranco("Teste", "Empresa", 2026);
    expect(v.dre.map((x) => x.ano)).toEqual([2024, 2025, 2026]);
    expect(v.projecao).toHaveLength(5);
    expect(Object.values(v.pesos).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

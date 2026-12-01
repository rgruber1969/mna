import { describe, expect, it } from "vitest";
import {
  ABAS_DE_PREENCHIMENTO,
  METODOS,
  PESOS_PADRAO,
  metodosNoComparativo,
  multiploDasTransacoes,
  pesosEfetivos,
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
    const valores = METODOS.map((m) => r.valores[m] as number);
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

describe("pesos padrão e comparativo (decisão de 2026-11-30)", () => {
  it("métodos na ordem: fluxo de caixa, múltiplos, transações, patrimonial, regra de bolso", () => {
    expect(METODOS).toEqual(["dcf", "multiplos", "transacoes", "patrimonial", "regraDeBolso"]);
  });

  it("valuation novo: 40% fluxo de caixa, 30% múltiplos, 30% transações; os 2 últimos zerados", () => {
    expect(PESOS_PADRAO).toEqual({ dcf: 40, multiplos: 30, transacoes: 30, patrimonial: 0, regraDeBolso: 0 });
    expect(valuationEmBranco("T", "E", 2026).pesos).toEqual(PESOS_PADRAO);
    // Cópia: mudar o valuation não muda o padrão.
    valuationEmBranco("T", "E", 2026).pesos.dcf = 1;
    expect(PESOS_PADRAO.dcf).toBe(40);
  });

  it("métodos com peso 0 ficam fora do comparativo, também nos valuations já gravados", () => {
    const novo = { ...VALUATION_DE_EXEMPLO, pesos: { ...PESOS_PADRAO } };
    expect(resultadoDoValuation(novo).metodosNoComparativo).toEqual(["dcf", "multiplos", "transacoes"]);
    // Valuation gravado com os pesos antigos mantém os seus (todos com peso aparecem).
    expect(resultadoDoValuation(VALUATION_DE_EXEMPLO).metodosNoComparativo).toEqual([...METODOS]);
    expect(
      metodosNoComparativo({ dcf: 50, multiplos: 0, transacoes: 0, patrimonial: 0, regraDeBolso: 50 }),
    ).toEqual(["dcf", "regraDeBolso"]);
  });

  it("abas de preenchimento: dados gerais e depois os métodos na ordem, começando pelo fluxo de caixa", () => {
    const i = ABAS_DE_PREENCHIMENTO.indexOf("dcf");
    expect(ABAS_DE_PREENCHIMENTO[0]).toBe("dados");
    expect(ABAS_DE_PREENCHIMENTO.slice(i, i + METODOS.length)).toEqual([...METODOS]);
    expect(i).toBe(1);
    expect(new Set(ABAS_DE_PREENCHIMENTO).size).toBe(ABAS_DE_PREENCHIMENTO.length);
  });
});

describe("método sem dados não gera NaN (2026-12-01)", () => {
  const semTransacoes = { ...VALUATION_DE_EXEMPLO, transacoes: [], pesos: { ...PESOS_PADRAO } };
  const r = resultadoDoValuation(semTransacoes);

  it("transações comparáveis sem transações: valor ausente (null), nunca NaN", () => {
    expect(multiploDasTransacoes(semTransacoes)).toBeNull();
    expect(r.valores.transacoes).toBeNull();
    expect(r.semDados).toEqual(["transacoes"]);
    // Continua no comparativo (tem peso), marcado como sem dados.
    expect(r.metodosNoComparativo).toContain("transacoes");
  });

  it("transação com múltiplo zerado não conta na mediana", () => {
    const v = { ...semTransacoes, transacoes: [{ alvo: "X", ano: 2025, evEbitda: 0 }] };
    expect(multiploDasTransacoes(v)).toBeNull();
    const w = { ...v, transacoes: [...v.transacoes, { alvo: "Y", ano: 2025, evEbitda: 8 }] };
    expect(multiploDasTransacoes(w)).toEqual({ n: 1, mediana: 8 });
  });

  it("ponderado e cenários: método sem dados fica fora e o peso vai para os demais, na proporção", () => {
    expect(Number.isFinite(r.ponderado)).toBe(true);
    expect(r.pesosEfetivos.transacoes).toBe(0);
    expect(r.pesosEfetivos.dcf).toBeCloseTo((40 / 70) * 100, 6);
    expect(r.pesosEfetivos.multiplos).toBeCloseTo((30 / 70) * 100, 6);
    expect(r.ponderado).toBeCloseTo((r.valores.dcf! * 40) / 70 + (r.valores.multiplos! * 30) / 70, 2);
    for (const c of Object.values(r.cenarios)) expect(Number.isFinite(c)).toBe(true);
  });

  it("com todos os métodos com dados, os pesos digitados valem como antes", () => {
    const completo = resultadoDoValuation(VALUATION_DE_EXEMPLO);
    expect(completo.semDados).toEqual([]);
    expect(completo.pesosEfetivos).toEqual(VALUATION_DE_EXEMPLO.pesos);
  });

  it("valuation em branco (sem múltiplos nem transações): nada vira NaN", () => {
    const branco = resultadoDoValuation(valuationEmBranco("T", "E", 2026));
    expect(branco.valores.multiplos).toBeNull();
    expect(branco.valores.transacoes).toBeNull();
    expect(branco.semDados).toEqual(["multiplos", "transacoes"]);
    expect(Number.isFinite(branco.ponderado)).toBe(true);
  });

  it("nenhum método com dados e peso: pesos efetivos zerados e ponderado 0", () => {
    const valores = { dcf: null, multiplos: null, transacoes: null, patrimonial: 10, regraDeBolso: null };
    const pesos = { dcf: 50, multiplos: 50, transacoes: 0, patrimonial: 0, regraDeBolso: 0 };
    expect(Object.values(pesosEfetivos(valores, pesos)).every((p) => p === 0)).toBe(true);
    expect(ponderar(valores, pesos)).toBe(0);
  });
});

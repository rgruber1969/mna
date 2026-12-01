/**
 * Contas do valuation (dominio.md, "Valuation"): 5 métodos, ponderação,
 * cenários, sensibilidade, faixa mínimo–máximo, rateio entre vendedoras,
 * WACC por componentes, ponte do valor da firma (EV) ao das ações (equity) e
 * visão do comprador. Valem para os valuations reais e para o exemplo
 * fictício (VALUATION_DE_EXEMPLO). Valores em reais; taxas em %.
 */

export const METODOS = ["dcf", "multiplos", "transacoes", "patrimonial", "regraDeBolso"] as const;
export type Metodo = (typeof METODOS)[number];
export const CENARIOS = ["pessimista", "base", "otimista"] as const;
export type Cenario = (typeof CENARIOS)[number];

/**
 * Pesos de um valuation novo (decisão de 2026-11-30): fluxo de caixa
 * descontado 40%, múltiplos e transações comparáveis 30% cada; patrimonial e
 * regra de bolso zerados (quem monta pode ligá-los). Valuations já gravados
 * mantêm os pesos que têm.
 */
export const PESOS_PADRAO: Record<Metodo, number> = {
  dcf: 40,
  multiplos: 30,
  transacoes: 30,
  patrimonial: 0,
  regraDeBolso: 0,
};

/**
 * Métodos do comparativo (tela, gráfico, PDF e Excel): só os com peso maior
 * que zero, na ordem dos métodos. Vale também para os valuations já gravados.
 */
export function metodosNoComparativo(pesos: Record<Metodo, number>): Metodo[] {
  return METODOS.filter((m) => (pesos[m] ?? 0) > 0);
}

/**
 * Abas de preenchimento do valuation: dados gerais, uma por método (na ordem
 * dos métodos, começando pelo fluxo de caixa descontado) e depois ponte,
 * pesos, faixa, rateio e visão do comprador.
 */
export const ABAS_DE_PREENCHIMENTO = [
  "dados",
  ...METODOS,
  "ajustes",
  "pesos",
  "faixa",
  "vendedoras",
  "visaoDoComprador",
] as const;
export type AbaDePreenchimento = (typeof ABAS_DE_PREENCHIMENTO)[number];

export type DadosDoValuation = {
  titulo: string;
  empresa: string;
  dataBase: string;
  versao: number;
  /** DRE de 3 anos (histórico). */
  dre: { ano: number; receita: number; ebitda: number; lucroLiquido: number }[];
  /** Projeção de 5 anos: crescimento da receita e margem EBITDA (cenário base). */
  projecao: { ano: number; crescimento: number; margemEbitda: number }[];
  /** Fluxo de caixa livre como fração do EBITDA (depois de impostos, capex e capital de giro). */
  conversaoDeCaixa: number;
  wacc: number;
  crescimentoPerpetuo: number;
  dividaLiquida: number;
  contingencias: number;
  regimeTributario: string;
  receitaRecorrenteAnual: number;
  patrimonioLiquidoAjustado: number;
  multiplos: { evEbitda: number; evReceita: number; evArr: number };
  transacoes: { alvo: string; ano: number; evEbitda: number }[];
  /** Regra de bolso do setor: múltiplo da receita recorrente anual. */
  regraDeBolso: number;
  /** Pesos por método (soma 100). */
  pesos: Record<Metodo, number>;
  /** Variação dos cenários sobre o base (pontos percentuais). */
  cenarios: Record<Cenario, { crescimento: number; margem: number }>;
  faixa: { minimo: number; maximo: number };
  tese: { setor: string; ebitda: string; faturamento: string; fontes: string[] };
  vendedoras: { nome: string; percentual: number }[];
  criterioRateio: string;
  /**
   * Ajuste de capital de giro na ponte EV → equity: capital de giro real menos o
   * normal do negócio (positivo soma ao equity; negativo desconta). V2.
   */
  ajusteCapitalDeGiro?: number;
  /** WACC calculado pelos componentes (CAPM), em vez do digitado. V2. */
  waccComponentes?: WaccComponentes;
  /** Campos do lado comprador (sinergias, integração, retorno e financiamento). V2. */
  comprador?: CamposDoComprador;
};

export type WaccComponentes = {
  usar: boolean;
  /** Taxa livre de risco (ex.: título público de longo prazo), %. */
  taxaLivreDeRisco: number;
  beta: number;
  /** Prêmio de risco de mercado, %. */
  premioDeMercado: number;
  /** Risco país, %. */
  riscoPais: number;
  /** Prêmio por tamanho/específico da empresa, %. */
  premioEspecifico: number;
  /** Custo da dívida antes do imposto, %. */
  custoDaDivida: number;
  /** Alíquota de IR e CSLL sobre a dívida, %. */
  aliquota: number;
  /** Participação da dívida na estrutura de capital, %. */
  pesoDaDivida: number;
};

export type CamposDoComprador = {
  ativo: boolean;
  /** Sinergias anuais esperadas (antes de impostos), R$. */
  sinergiasAnuais: number;
  /** Por quantos anos as sinergias contam. */
  anosDeSinergia: number;
  /** Custos de integração (uma vez), R$. */
  custosDeIntegracao: number;
  /** Retorno exigido pelo comprador (TIR-alvo), %. */
  tirAlvo: number;
  /** Prazo de retorno desejado, anos. */
  prazoDeRetorno: number;
  /** Parte do preço paga com capital próprio, % (o resto com dívida). */
  capitalProprio: number;
  /** Custo da dívida do financiamento da compra, %. */
  custoDoFinanciamento: number;
};

export const VALUATION_DE_EXEMPLO: DadosDoValuation = {
  titulo: "Valuation de demonstração",
  empresa: "Empresa Exemplo Software Ltda (fictícia)",
  dataBase: "2026-09-30",
  versao: 2,
  dre: [
    { ano: 2023, receita: 42_000_000, ebitda: 7_100_000, lucroLiquido: 3_900_000 },
    { ano: 2024, receita: 49_500_000, ebitda: 8_900_000, lucroLiquido: 4_800_000 },
    { ano: 2025, receita: 57_800_000, ebitda: 10_800_000, lucroLiquido: 6_000_000 },
  ],
  projecao: [
    { ano: 2026, crescimento: 15, margemEbitda: 19 },
    { ano: 2027, crescimento: 13, margemEbitda: 20 },
    { ano: 2028, crescimento: 11, margemEbitda: 21 },
    { ano: 2029, crescimento: 9, margemEbitda: 21.5 },
    { ano: 2030, crescimento: 7, margemEbitda: 22 },
  ],
  conversaoDeCaixa: 0.55,
  wacc: 14.5,
  crescimentoPerpetuo: 4,
  dividaLiquida: 6_500_000,
  contingencias: 1_200_000,
  regimeTributario: "Lucro real",
  receitaRecorrenteAnual: 41_000_000,
  patrimonioLiquidoAjustado: 24_000_000,
  multiplos: { evEbitda: 7.5, evReceita: 1.5, evArr: 2.2 },
  transacoes: [
    { alvo: "Transação A (fictícia)", ano: 2024, evEbitda: 8.2 },
    { alvo: "Transação B (fictícia)", ano: 2025, evEbitda: 6.9 },
    { alvo: "Transação C (fictícia)", ano: 2025, evEbitda: 7.8 },
    { alvo: "Transação D (fictícia)", ano: 2026, evEbitda: 9.1 },
  ],
  regraDeBolso: 1.8,
  pesos: { dcf: 35, multiplos: 25, transacoes: 20, patrimonial: 5, regraDeBolso: 15 },
  cenarios: {
    pessimista: { crescimento: -4, margem: -2 },
    base: { crescimento: 0, margem: 0 },
    otimista: { crescimento: 3, margem: 1.5 },
  },
  faixa: { minimo: 62_000_000, maximo: 85_000_000 },
  tese: {
    setor: "Software de gestão B2B (SaaS)",
    ebitda: "6x a 9x o EBITDA",
    faturamento: "1,2x a 2,0x a receita recorrente anual",
    fontes: ["Relatório setorial de exemplo (fictício)", "Base de transações de exemplo (fictícia)"],
  },
  vendedoras: [
    { nome: "Vendedora A (fictícia)", percentual: 70 },
    { nome: "Vendedora B (fictícia)", percentual: 30 },
  ],
  criterioRateio: "faturamento de cada empresa sobre o do grupo em 2025",
};

const mediana = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Mediana dos múltiplos EV/EBITDA das transações comparáveis, só com as de
 * múltiplo preenchido (maior que zero). Sem nenhuma, null: o método fica "sem
 * dados" (2026-12-01; antes a mediana de uma lista vazia virava NaN).
 */
export function multiploDasTransacoes(v: DadosDoValuation): { n: number; mediana: number } | null {
  const validos = v.transacoes.map((t) => t.evEbitda).filter((x) => Number.isFinite(x) && x > 0);
  return validos.length ? { n: validos.length, mediana: mediana(validos) } : null;
}

/** Custo do capital próprio (CAPM + risco país + prêmio específico), %. */
export function custoDoCapitalProprio(c: WaccComponentes): number {
  return c.taxaLivreDeRisco + c.beta * c.premioDeMercado + c.riscoPais + c.premioEspecifico;
}

/** WACC usado nas contas: o calculado pelos componentes (se marcado) ou o digitado, %. */
export function waccEfetivo(v: DadosDoValuation): number {
  const c = v.waccComponentes;
  if (!c?.usar) return v.wacc;
  const d = c.pesoDaDivida / 100;
  const kd = c.custoDaDivida * (1 - c.aliquota / 100);
  return Math.round((custoDoCapitalProprio(c) * (1 - d) + kd * d) * 100) / 100;
}

/** O que separa o valor da firma (EV) do valor das ações (equity). */
export function descontosDoEquity(v: DadosDoValuation): number {
  return v.dividaLiquida + v.contingencias - (v.ajusteCapitalDeGiro ?? 0);
}

/** Fluxo de caixa descontado: valor da firma (EV) pela projeção, WACC e perpetuidade. */
export function evPorFluxoDeCaixa(
  v: DadosDoValuation,
  ajuste: { crescimento: number; margem: number } = { crescimento: 0, margem: 0 },
  wacc = waccEfetivo(v),
  g = v.crescimentoPerpetuo,
): number {
  const w = wacc / 100;
  let receita = v.dre[v.dre.length - 1].receita;
  let ev = 0;
  let ultimoFluxo = 0;
  v.projecao.forEach((p, i) => {
    receita *= 1 + (p.crescimento + ajuste.crescimento) / 100;
    ultimoFluxo = receita * ((p.margemEbitda + ajuste.margem) / 100) * v.conversaoDeCaixa;
    ev += ultimoFluxo / (1 + w) ** (i + 1);
  });
  const perpetuidade = (ultimoFluxo * (1 + g / 100)) / (w - g / 100);
  return ev + perpetuidade / (1 + w) ** v.projecao.length;
}

/** Valor do método: null quando não há dados para calcular (o método fica "sem dados"). */
export type ValoresPorMetodo = Record<Metodo, number | null>;

const finito = (n: number) => (Number.isFinite(n) ? n : null);

/**
 * Valor do equity por método (EV menos dívida líquida e contingências;
 * patrimonial direto). Sem dados (null): transações comparáveis sem nenhuma
 * transação com múltiplo, múltiplos de mercado com os três múltiplos zerados,
 * regra de bolso com múltiplo zerado e qualquer conta que não dê um número
 * (ex.: WACC igual ao crescimento na perpetuidade).
 */
export function valoresPorMetodo(
  v: DadosDoValuation,
  ajuste: { crescimento: number; margem: number } = { crescimento: 0, margem: 0 },
): ValoresPorMetodo {
  const ultimo = v.dre[v.dre.length - 1];
  // Os cenários (ajuste de crescimento e margem) só mudam o fluxo de caixa descontado.
  const descontos = descontosDoEquity(v);
  const { evEbitda, evReceita, evArr } = v.multiplos;
  const evMultiplos =
    (evEbitda * ultimo.ebitda + evReceita * ultimo.receita + evArr * v.receitaRecorrenteAnual) / 3;
  const transacoes = multiploDasTransacoes(v);
  return {
    dcf: finito(evPorFluxoDeCaixa(v, ajuste) - descontos),
    multiplos: evEbitda || evReceita || evArr ? finito(evMultiplos - descontos) : null,
    transacoes: transacoes ? finito(transacoes.mediana * ultimo.ebitda - descontos) : null,
    patrimonial: finito(v.patrimonioLiquidoAjustado),
    regraDeBolso: v.regraDeBolso ? finito(v.regraDeBolso * v.receitaRecorrenteAnual - descontos) : null,
  };
}

/**
 * Pesos usados no ponderado (regra de 2026-12-01): método com peso e sem
 * dados fica fora, e o peso dele é redistribuído entre os métodos com dados,
 * na proporção dos pesos de cada um (ex.: 40/30/30 com transações sem dados
 * vira 57,1/42,9/0). Com todos os métodos com dados, são os pesos digitados.
 * Nenhum método com peso e dados: tudo zero (ponderado 0, nunca NaN).
 */
export function pesosEfetivos(
  valores: ValoresPorMetodo,
  pesos: Record<Metodo, number>,
): Record<Metodo, number> {
  const algumSemDados = METODOS.some((m) => pesos[m] > 0 && valores[m] === null);
  if (!algumSemDados) return { ...pesos };
  const comDados = METODOS.reduce((s, m) => s + (valores[m] === null ? 0 : pesos[m]), 0);
  return Object.fromEntries(
    METODOS.map((m) => [m, valores[m] === null || comDados <= 0 ? 0 : (pesos[m] / comDados) * 100]),
  ) as Record<Metodo, number>;
}

/** Valor ponderado pelos pesos efetivos (sem dados fica fora; nunca NaN). */
export function ponderar(valores: ValoresPorMetodo, pesos: Record<Metodo, number>): number {
  const efetivos = pesosEfetivos(valores, pesos);
  return METODOS.reduce((soma, m) => soma + ((valores[m] ?? 0) * efetivos[m]) / 100, 0);
}

export type ResultadoDoValuation = {
  valores: ValoresPorMetodo;
  /** Métodos com peso maior que zero (os que aparecem no comparativo). */
  metodosNoComparativo: Metodo[];
  /** Métodos com peso mas sem dados para calcular: ficam fora do ponderado. */
  semDados: Metodo[];
  /** Pesos usados no ponderado (os digitados, redistribuídos se algum método está sem dados). */
  pesosEfetivos: Record<Metodo, number>;
  ponderado: number;
  somaDosPesos: number;
  cenarios: Record<Cenario, number>;
  /** Equity pelo DCF para WACC (linhas) × crescimento na perpetuidade (colunas). */
  sensibilidade: { waccs: number[]; crescimentos: number[]; valores: number[][] };
  rateio: { nome: string; percentual: number; valor: number }[];
};

export function resultadoDoValuation(v: DadosDoValuation): ResultadoDoValuation {
  const valores = valoresPorMetodo(v);
  const ponderado = ponderar(valores, v.pesos);
  const cenarios = Object.fromEntries(
    CENARIOS.map((c) => [c, ponderar(valoresPorMetodo(v, v.cenarios[c]), v.pesos)]),
  ) as Record<Cenario, number>;
  const waccs = [-1, -0.5, 0, 0.5, 1].map((d) => waccEfetivo(v) + d);
  const crescimentos = [-1, -0.5, 0, 0.5, 1].map((d) => v.crescimentoPerpetuo + d);
  const descontos = descontosDoEquity(v);
  return {
    valores,
    metodosNoComparativo: metodosNoComparativo(v.pesos),
    semDados: metodosNoComparativo(v.pesos).filter((m) => valores[m] === null),
    pesosEfetivos: pesosEfetivos(valores, v.pesos),
    ponderado,
    somaDosPesos: METODOS.reduce((s, m) => s + v.pesos[m], 0),
    cenarios,
    sensibilidade: {
      waccs,
      crescimentos,
      valores: waccs.map((w) => crescimentos.map((g) => evPorFluxoDeCaixa(v, undefined, w, g) - descontos)),
    },
    rateio: v.vendedoras.map((x) => ({ ...x, valor: (ponderado * x.percentual) / 100 })),
  };
}

/** Receita e EBITDA projetados ano a ano (cenário base), para a tabela de premissas. */
export function projecaoDoValuation(v: DadosDoValuation) {
  return v.projecao.reduce<
    { ano: number; crescimento: number; margemEbitda: number; receita: number; ebitda: number }[]
  >((lista, p) => {
    const anterior = lista.length ? lista[lista.length - 1].receita : v.dre[v.dre.length - 1].receita;
    const receita = anterior * (1 + p.crescimento / 100);
    return [...lista, { ...p, receita, ebitda: (receita * p.margemEbitda) / 100 }];
  }, []);
}

/** Ponte do valor da firma (EV, pelo fluxo de caixa descontado) ao valor das ações. */
export function ponteDoValuation(v: DadosDoValuation) {
  const ev = evPorFluxoDeCaixa(v);
  const capitalDeGiro = v.ajusteCapitalDeGiro ?? 0;
  return {
    ev,
    dividaLiquida: -v.dividaLiquida,
    contingencias: -v.contingencias,
    capitalDeGiro,
    equity: ev - v.dividaLiquida - v.contingencias + capitalDeGiro,
  };
}

/**
 * Visão do comprador: quanto vale para ele (equity + valor presente das
 * sinergias à TIR-alvo − custos de integração), o teto pelo retorno exigido e o
 * financiamento da compra pelo preço de referência (o ponderado).
 */
export function visaoDoComprador(v: DadosDoValuation, ponderado: number) {
  const c = v.comprador;
  if (!c?.ativo) return null;
  const taxa = c.tirAlvo / 100;
  let vpSinergias = 0;
  for (let ano = 1; ano <= c.anosDeSinergia; ano++) vpSinergias += c.sinergiasAnuais / (1 + taxa) ** ano;
  const valorParaOComprador = ponderado + vpSinergias - c.custosDeIntegracao;
  const divida = (ponderado * (100 - c.capitalProprio)) / 100;
  const jurosAnuais = (divida * c.custoDoFinanciamento) / 100;
  // Retorno anual do investimento: EBITDA do último ano + sinergias sobre o preço.
  const ultimo = v.dre[v.dre.length - 1];
  const retornoAnual = ultimo ? ultimo.ebitda * v.conversaoDeCaixa + c.sinergiasAnuais - jurosAnuais : 0;
  const capital = ponderado - divida;
  return {
    vpSinergias,
    custosDeIntegracao: c.custosDeIntegracao,
    valorParaOComprador,
    capitalProprio: capital,
    divida,
    jurosAnuais,
    /** Anos para o caixa anual (com sinergias e juros) devolver o capital próprio. */
    paybackAnos: retornoAnual > 0 ? capital / retornoAnual : null,
    atendePrazo: retornoAnual > 0 ? capital / retornoAnual <= c.prazoDeRetorno : false,
  };
}

/** Valuation novo, em branco, para ser preenchido (mesmos campos para os dois lados). */
export function valuationEmBranco(titulo: string, empresa: string, anoBase: number): DadosDoValuation {
  return {
    titulo,
    empresa,
    dataBase: `${anoBase}-12-31`,
    versao: 0,
    dre: [anoBase - 2, anoBase - 1, anoBase].map((ano) => ({ ano, receita: 0, ebitda: 0, lucroLiquido: 0 })),
    projecao: [1, 2, 3, 4, 5].map((i) => ({ ano: anoBase + i, crescimento: 0, margemEbitda: 0 })),
    conversaoDeCaixa: 0.5,
    wacc: 15,
    crescimentoPerpetuo: 3,
    dividaLiquida: 0,
    contingencias: 0,
    regimeTributario: "",
    receitaRecorrenteAnual: 0,
    patrimonioLiquidoAjustado: 0,
    multiplos: { evEbitda: 0, evReceita: 0, evArr: 0 },
    transacoes: [],
    regraDeBolso: 0,
    pesos: { ...PESOS_PADRAO },
    cenarios: {
      pessimista: { crescimento: -3, margem: -2 },
      base: { crescimento: 0, margem: 0 },
      otimista: { crescimento: 3, margem: 2 },
    },
    faixa: { minimo: 0, maximo: 0 },
    tese: { setor: "", ebitda: "", faturamento: "", fontes: [] },
    vendedoras: [],
    criterioRateio: "",
    ajusteCapitalDeGiro: 0,
    waccComponentes: {
      usar: false,
      taxaLivreDeRisco: 0,
      beta: 1,
      premioDeMercado: 0,
      riscoPais: 0,
      premioEspecifico: 0,
      custoDaDivida: 0,
      aliquota: 34,
      pesoDaDivida: 0,
    },
    comprador: {
      ativo: false,
      sinergiasAnuais: 0,
      anosDeSinergia: 5,
      custosDeIntegracao: 0,
      tirAlvo: 20,
      prazoDeRetorno: 5,
      capitalProprio: 100,
      custoDoFinanciamento: 0,
    },
  };
}

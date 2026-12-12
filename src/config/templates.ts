/**
 * Catálogo fechado das tags dos templates de documentos (ADR-0027), por
 * destino. Tags simples no formato `{{grupo.campo}}`; listas por repetição
 * (`{{#vendedoras}}{{nome}} – {{cnpj}}{{/vendedoras}}`). Cada tag tem um
 * assunto (agrupa a ajuda da tela). A descrição e o exemplo ficam nas
 * mensagens (`templates.catalogo.<chave>`, com "_" no lugar de "."). Usado
 * no servidor (preenchimento e conferência) e na tela (ajuda e revisão).
 *
 * Dados pessoais: nome, cargo e e-mail de pessoas entram; RG nunca. CPF nos
 * destinos Contrato, Negócio e Oferta (ADR-0007, adendos de 2026-12-02 e
 * 2026-12-12): listas de pessoas (representantes, sócios, signatários),
 * preenchidas só para quem vê dado sensível; os materiais para as compradoras
 * nunca têm tag de CPF.
 */

/**
 * Destinos (tipos) de template: onde o template é aplicado (adendo de
 * 2026-11-30). Lugar único da lista: o catálogo de tags, a tela de
 * templates, o "Gerar documento" de cada tela e a validação usam esta lista.
 */
export const MATERIAIS_DE_TEMPLATE = [
  "ebook_teaser",
  "onepager_teaser",
  "ebook_completo",
  "onepager_completo",
] as const;
export const ALVOS_DE_TEMPLATE = ["negocio", "oferta", "contrato", ...MATERIAIS_DE_TEMPLATE] as const;
export type AlvoDoTemplate = (typeof ALVOS_DE_TEMPLATE)[number];
export type MaterialDeTemplate = (typeof MATERIAIS_DE_TEMPLATE)[number];
export const ehMaterial = (alvo: string): alvo is MaterialDeTemplate =>
  (MATERIAIS_DE_TEMPLATE as readonly string[]).includes(alvo);
export const ehTeaser = (alvo: string) => alvo.endsWith("_teaser");

/** Natureza do valor (orienta a revisão no modo genérico: CNPJ, data, valor em R$). */
export type TipoDaTag = "texto" | "numero" | "data" | "valor" | "cnpj" | "cpf";

/**
 * Destinos que aceitam tag de CPF (ADR-0007, adendo de 2026-12-12): Contrato,
 * Negócio e Oferta. Os materiais para as compradoras (teaser, OnePager e
 * e-book) não aceitam.
 */
export const ALVOS_COM_CPF = ["contrato", "negocio", "oferta"] as const;
export const aceitaCpf = (alvo: string) => (ALVOS_COM_CPF as readonly string[]).includes(alvo);
/** Campo de CPF numa tag (`cpf`, `pessoa.cpf` ou item de lista `lista.0.cpf`). */
export const ehCampoDeCpf = (campo: string) => campo === "cpf" || campo.endsWith(".cpf");
/** Código de tag que é de CPF (`{{lista.0.cpf}}` ou `{{#lista}}{{cpf}}{{/lista}}`). */
export const ehCodigoDeCpf = (codigo: string) => /(?:\{\{|\.)cpf\}\}/.test(codigo);
/**
 * Escolha "Apagar o trecho" na revisão (CPF ou RG achado no arquivo): o
 * servidor troca o trecho pelo texto neutro das mensagens. Não é tag.
 */
export const APAGAR_TRECHO = "__apagar__";
/** O modelo tem alguma tag de CPF (simples, de item de lista ou campo dentro de repetição)? */
export const temTagDeCpf = (tags: { simples: string[]; listas: Record<string, string[]> }) =>
  tags.simples.some(ehCampoDeCpf) || Object.values(tags.listas).some((fs) => fs.some(ehCampoDeCpf));

/** Assuntos da ajuda, na ordem em que aparecem. */
export const ASSUNTOS = [
  "material",
  "oferta",
  "negocio",
  "contrato",
  "compradora",
  "vendedoras",
  "preco",
  "prazos",
  "partes",
  "escritorio",
  "datas",
] as const;
export type AssuntoDaTag = (typeof ASSUNTOS)[number];

export type TagDoCatalogo = { tag: string; tipo: TipoDaTag; assunto: AssuntoDaTag };
export type CampoDeLista = { tag: string; tipo: TipoDaTag };
export type ListaDoCatalogo = { lista: string; assunto: AssuntoDaTag; campos: CampoDeLista[] };

/** Tags de um grupo com o mesmo assunto: `["campo", tipo]`. */
const grupo = (prefixo: string, assunto: AssuntoDaTag, campos: [string, TipoDaTag][]): TagDoCatalogo[] =>
  campos.map(([campo, tipo]) => ({ tag: `${prefixo}.${campo}`, tipo, assunto }));
const lista = (nome: string, assunto: AssuntoDaTag, campos: [string, TipoDaTag][]): ListaDoCatalogo => ({
  lista: nome,
  assunto,
  campos: campos.map(([tag, tipo]) => ({ tag, tipo })),
});

/** Endereço de uma empresa (campos e a linha completa). */
const ENDERECO: [string, TipoDaTag][] = [
  ["logradouro", "texto"],
  ["numero", "texto"],
  ["complemento", "texto"],
  ["bairro", "texto"],
  ["cidade", "texto"],
  ["uf", "texto"],
  ["estado", "texto"],
  ["cep", "texto"],
  ["cidadeUf", "texto"],
  ["endereco", "texto"],
];
const EMPRESA: [string, TipoDaTag][] = [
  ["razaoSocial", "texto"],
  ["nomeFantasia", "texto"],
  ["cnpj", "cnpj"],
  ...ENDERECO,
];
const EMPRESA_NA_LISTA: [string, TipoDaTag][] = [
  ["nome", "texto"],
  ["nomeFantasia", "texto"],
  ["cnpj", "cnpj"],
  ...ENDERECO,
];
const PESSOA: [string, TipoDaTag][] = [
  ["nome", "texto"],
  ["cargo", "texto"],
  ["email", "texto"],
  ["empresa", "texto"],
  // Endereço da pessoa (dado pessoal comum; dados-pessoais.md), só com "Empresas × ver".
  ...ENDERECO,
];
/** Pessoa com CPF: destinos Contrato, Negócio e Oferta (ADR-0007, adendo de 2026-12-12). */
const PESSOA_COM_CPF: [string, TipoDaTag][] = [...PESSOA, ["cpf", "cpf"]];
/** Valor em reais e por extenso. */
const reais = (campo: string): [string, TipoDaTag][] => [
  [campo, "valor"],
  [`${campo}Extenso`, "texto"],
];
const percentual = (campo: string): [string, TipoDaTag][] => [
  [campo, "texto"],
  [`${campo}Extenso`, "texto"],
];

/** Prazo em número: o número, o extenso ("noventa") e o texto da carta ("90 (noventa) dias"). */
const prazo = (campo: string): [string, TipoDaTag][] => [
  [campo, "numero"],
  [`${campo}Extenso`, "texto"],
  [`${campo}Texto`, "texto"],
];

/** Termos da carta (2026-11-30), nas condições da oferta. */
const TERMOS: TagDoCatalogo[] = [
  ...grupo("condicoes", "prazos", [
    ...prazo("negociacaoDias"),
    ...prazo("renovacaoDias"),
    ["dataAlvo", "data"],
    ["dataAlvoExtenso", "texto"],
    ...prazo("validadeDias"),
    ["prazoClosing", "texto"],
    ...prazo("exclusividadeDias"),
    ...prazo("confidencialidadeAnos"),
    ["naoConcorrenciaPrazo", "texto"],
    ["naoConcorrenciaLimite", "texto"],
    ["retencaoPrazo", "texto"],
    ...prazo("retencaoMeses"),
    ...prazo("earnoutMeses"),
    ["earnoutApuracao", "texto"],
  ]),
  ...grupo("condicoes", "preco", [
    ["exclusividadeMulta", "valor"],
    ["exclusividadeMultaExtenso", "texto"],
    ["exclusividadeMultaPercentual", "texto"],
    ["exclusividadeMultaPercentualExtenso", "texto"],
    ["naoConcorrenciaMulta", "valor"],
    ["naoConcorrenciaMultaExtenso", "texto"],
    ["naoConcorrenciaMultaPercentual", "texto"],
    ["naoConcorrenciaMultaPercentualExtenso", "texto"],
  ]),
  ...grupo("condicoes", "partes", [
    ["apelidoVendedoras", "texto"],
    ["apelidoCompradora", "texto"],
  ]),
];

const datas: TagDoCatalogo[] = grupo("data", "datas", [
  ["hoje", "data"],
  ["hojeExtenso", "data"],
  ["localEData", "texto"],
]);

export const CATALOGO: Record<AlvoDoTemplate, { tags: TagDoCatalogo[]; listas: ListaDoCatalogo[] }> = {
  negocio: {
    tags: [
      ...grupo("negocio", "negocio", [
        ["numero", "numero"],
        ["codinome", "texto"],
        ["nome", "texto"],
        ["nomeInterno", "texto"],
        ["descricao", "texto"],
        ["tipo", "texto"],
        ["situacao", "texto"],
        ["etapaAtual", "texto"],
        ["grupo", "texto"],
        ...reais("valorEstimado"),
        ...percentual("percentual"),
      ]),
      ...grupo("compradora", "compradora", EMPRESA),
      ...grupo("negocio", "compradora", [["compradoras", "texto"]]),
      ...grupo("vendedora", "vendedoras", EMPRESA),
      ...grupo("negocio", "vendedoras", [
        ["vendedoras", "texto"],
        ["vendedorasNomes", "texto"],
        ["vendedorasComCnpj", "texto"],
        ["destinatarios", "texto"],
      ]),
      ...grupo("condicoes", "preco", [
        ["compradora", "texto"],
        ["instrumento", "texto"],
        ["data", "data"],
        ["validade", "data"],
        ...reais("valuation"),
        ...reais("equity"),
        ...reais("vista"),
        ...percentual("vistaPercentual"),
        ["quantidadeParcelas", "numero"],
        ...reais("parcelado"),
        ...percentual("parceladoPercentual"),
        ["correcao", "texto"],
        ["retencao", "texto"],
        ...reais("retencaoValor"),
        ["earnout", "texto"],
        ...reais("earnoutValor"),
        ...percentual("earnoutPercentual"),
        ["condicoesPrecedentes", "texto"],
        ["garantiasCompradora", "texto"],
        ["garantiasVendedora", "texto"],
        ["transicao", "texto"],
        ["exclusividade", "texto"],
        ["naoConcorrencia", "texto"],
        ["observacoes", "texto"],
      ]),
      ...TERMOS,
      ...grupo("valuation", "preco", [
        ["titulo", "texto"],
        ...reais("ponderado"),
        ...reais("minimo"),
        ...reais("maximo"),
      ]),
      ...grupo("negocio", "prazos", [
        ["dataInicio", "data"],
        ["previsaoFechamento", "data"],
      ]),
      ...grupo("prazos", "prazos", [
        ["exclusividadeCompradora", "texto"],
        ["exclusividadeInicio", "data"],
        ["exclusividadeFim", "data"],
        ["exclusividadeDias", "numero"],
        ["exclusividadeDiasExtenso", "texto"],
        ["prazoEstimado", "data"],
      ]),
      ...grupo("escritorio", "escritorio", [
        ["nome", "texto"],
        ["cidade", "texto"],
        ["uf", "texto"],
        ["cidadeUf", "texto"],
      ]),
      ...datas,
    ],
    listas: [
      lista("compradoras", "compradora", EMPRESA_NA_LISTA),
      lista("vendedoras", "vendedoras", EMPRESA_NA_LISTA),
      // Pessoas com CPF, preenchido só para quem vê dado sensível (ADR-0007, adendo de 2026-12-12).
      lista("socios", "vendedoras", PESSOA_COM_CPF),
      // Sócios e representantes da compradora escolhida (ou a da oferta), 2026-12-12.
      lista("sociosCompradora", "compradora", PESSOA_COM_CPF),
      lista("parcelas", "preco", [
        ["numero", "numero"],
        ...reais("valor"),
        ...percentual("percentual"),
        ["prazo", "texto"],
        ["meses", "numero"],
        ["data", "data"],
      ]),
      lista("signatariosVendedor", "partes", [...PESSOA_COM_CPF, ["perfil", "texto"]]),
      lista("signatariosComprador", "partes", [...PESSOA_COM_CPF, ["perfil", "texto"]]),
      lista("assessores", "partes", [
        ["nome", "texto"],
        ["papel", "texto"],
        ["lado", "texto"],
        ["cnpj", "cnpj"],
      ]),
      lista("contratos", "negocio", [
        ["titulo", "texto"],
        ["tipo", "texto"],
        ["vigencia", "texto"],
      ]),
      lista("testemunhas", "partes", [
        ["nome", "texto"],
        ["email", "texto"],
      ]),
      lista("coordenadores", "escritorio", [
        ["nome", "texto"],
        ["email", "texto"],
      ]),
    ],
  },
  // Preenchidos abaixo (dependem do catálogo do negócio).
  oferta: { tags: [], listas: [] },
  ebook_teaser: { tags: [], listas: [] },
  onepager_teaser: { tags: [], listas: [] },
  ebook_completo: { tags: [], listas: [] },
  onepager_completo: { tags: [], listas: [] },
  contrato: {
    tags: [
      ...grupo("contrato", "contrato", [
        ["titulo", "texto"],
        ["tipo", "texto"],
        ["objeto", "texto"],
        ["negocio", "texto"],
        ["formaPagamento", "texto"],
      ]),
      ...grupo("contrato", "preco", [
        ...reais("honorarioFixo"),
        ["periodicidade", "texto"],
        ...percentual("successFeePercentual"),
        ...reais("successFeeMinimo"),
        ["successFee", "texto"],
        // Honorários variáveis (por horas, percentual ou outro critério), só se o contrato os tiver.
        ...reais("valorHora"),
        ...percentual("variavelPercentual"),
        ["variavelBase", "texto"],
        ...reais("variavelTeto"),
      ]),
      ...grupo("contrato", "prazos", [
        ["inicio", "data"],
        ["fim", "data"],
        ["vigencia", "texto"],
        ["dataAssinatura", "data"],
        ["exclusividadeAte", "data"],
      ]),
      ...grupo("contrato", "partes", [
        ["contratantes", "texto"],
        ["contratadas", "texto"],
        ["contratantesNomes", "texto"],
        ["contratantesComCnpj", "texto"],
      ]),
      ...grupo("escritorio", "escritorio", [
        ["nome", "texto"],
        ["cidade", "texto"],
        ["uf", "texto"],
        ["cidadeUf", "texto"],
      ]),
      ...datas,
    ],
    listas: [
      lista("contratantes", "partes", EMPRESA_NA_LISTA),
      lista("contratadas", "partes", EMPRESA_NA_LISTA),
      // Sócios e representantes de cada parte, com CPF (preenchido só com a permissão).
      lista("representantesContratantes", "partes", PESSOA_COM_CPF),
      lista("representantesContratadas", "partes", PESSOA_COM_CPF),
    ],
  },
};

export type CatalogoDoDestino = { tags: TagDoCatalogo[]; listas: ListaDoCatalogo[] };
/** Catálogo por destino. */
export const catalogoDe = (alvo: AlvoDoTemplate): CatalogoDoDestino =>
  (CATALOGO as Record<string, CatalogoDoDestino>)[alvo];

/** Chave das mensagens de uma tag (`negocio.codinome` → `negocio_codinome`; campo de lista → `vendedoras_nome`). */
export const chaveDaTag = (tag: string, lista?: string) =>
  lista ? `${lista}_${tag}` : tag.replace(/\./g, "_");

/** Texto de uma tag simples. */
export const codigoDaTag = (tag: string) => `{{${tag}}}`;
/** Texto de um campo de lista, já com a repetição (um item depois do outro). */
export const codigoDoCampo = (lista: string, campo: string) => `{{#${lista}}}{{${campo}}}{{/${lista}}}`;

export type OpcaoDeTag = { codigo: string; tipo: TipoDaTag; chave: string; assunto: AssuntoDaTag };

/** Tudo o que pode substituir um valor na revisão (tags simples e campos de lista). */
export function opcoesDeTag(alvo: AlvoDoTemplate): OpcaoDeTag[] {
  const c = CATALOGO[alvo];
  return [
    ...c.tags.map((t) => ({
      codigo: codigoDaTag(t.tag),
      tipo: t.tipo,
      chave: chaveDaTag(t.tag),
      assunto: t.assunto,
    })),
    ...c.listas.flatMap((l) =>
      l.campos.map((f) => ({
        codigo: codigoDoCampo(l.lista, f.tag),
        tipo: f.tipo,
        chave: chaveDaTag(f.tag, l.lista),
        assunto: l.assunto,
      })),
    ),
  ];
}

// --- Campos livres (adendo de 2026-11-29 ao ADR-0027) ------------------------------------------

/**
 * Campo livre: valor que não existe no banco (prazo de negociação, multa,
 * validade da carta...). A tag é `{{livre.nome}}`; quem gera informa o valor
 * (o exemplo vem pré-preenchido). Tipo "valor" também gera `{{livre.nomeExtenso}}`
 * e "percentual" também `{{livre.nomeExtenso}}`.
 */
export const TIPOS_DE_CAMPO_LIVRE = ["texto", "valor", "percentual", "data", "prazo"] as const;
export type TipoDeCampoLivre = (typeof TIPOS_DE_CAMPO_LIVRE)[number];
export type CampoLivre = { nome: string; rotulo: string; exemplo: string; tipo: TipoDeCampoLivre };

export const nomeLivreValido = (nome: string) =>
  /^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(nome) && !/Extenso$/.test(nome);
export const codigoLivre = (nome: string, extenso = false) => `{{livre.${nome}${extenso ? "Extenso" : ""}}}`;
export const comExtenso = (tipo: TipoDeCampoLivre) => tipo === "valor" || tipo === "percentual";

/** Maior índice aceito nas tags de item de lista (`{{signatariosVendedor.0.nome}}`). */
export const MAXIMO_DE_ITENS = 20;

/**
 * Código aceito no modelo do destino: tag do catálogo, campo de lista com
 * repetição, item de lista por posição (`{{parcelas.0.valor}}`) ou campo livre
 * declarado no template.
 */
export function codigoValido(alvo: AlvoDoTemplate, codigo: string, livres: CampoLivre[] = []): boolean {
  if (opcoesDeTag(alvo).some((o) => o.codigo === codigo)) return true;
  const item = /^\{\{(\w+)\.(\d{1,2})\.(\w+)\}\}$/.exec(codigo);
  if (item) {
    const l = CATALOGO[alvo].listas.find((x) => x.lista === item[1]);
    return Boolean(l && Number(item[2]) < MAXIMO_DE_ITENS && l.campos.some((c) => c.tag === item[3]));
  }
  const livre = /^\{\{livre\.(\w+?)(Extenso)?\}\}$/.exec(codigo);
  if (livre) {
    const c = livres.find((x) => x.nome === livre[1]);
    return Boolean(c && (!livre[2] || comExtenso(c.tipo)));
  }
  return false;
}

// Destino "oferta" (adendo de 2026-11-30): as tags do negócio, com as condições, a compradora e as
// parcelas daquela oferta, e a identificação da oferta.
CATALOGO.oferta = {
  tags: [
    ...grupo("oferta", "oferta", [
      ["rodada", "numero"],
      ["data", "data"],
      ["dataExtenso", "texto"],
      ["instrumento", "texto"],
      ["compradora", "texto"],
    ]),
    ...CATALOGO.negocio.tags,
  ],
  listas: CATALOGO.negocio.listas,
};

/**
 * Tags que revelam a vendedora: fora dos teasers (regra do teaser: o nome
 * real da vendedora não aparece). Na revisão de um template de teaser elas
 * são recusadas, e ao gerar ficam vazias.
 */
export const TAGS_QUE_REVELAM_A_VENDEDORA = new Set([
  "negocio.nomeInterno",
  "negocio.descricao",
  "negocio.grupo",
  "negocio.vendedoras",
  "negocio.vendedorasNomes",
  "negocio.vendedorasComCnpj",
  "negocio.destinatarios",
  "condicoes.apelidoVendedoras",
]);
export const LISTAS_QUE_REVELAM_A_VENDEDORA = new Set(["vendedoras", "socios", "signatariosVendedor"]);
/** Listas que não vão aos materiais (enviados a todas as compradoras): os sócios da compradora escolhida. */
export const LISTAS_SO_DO_NEGOCIO = new Set(["sociosCompradora"]);
const revelaVendedora = (tag: string) =>
  tag.startsWith("vendedora.") || TAGS_QUE_REVELAM_A_VENDEDORA.has(tag);

// Materiais de apresentação (e-book e OnePager, teaser e completo): as tags do negócio que o lado
// vendedor vê e as do material; o teaser sem as que revelam a vendedora; nenhum com CPF (vão às
// compradoras; ADR-0007, adendo de 2026-12-12).
for (const material of MATERIAIS_DE_TEMPLATE) {
  const teaser = ehTeaser(material);
  CATALOGO[material] = {
    tags: [
      ...grupo("material", "material", [
        ["nome", "texto"],
        ["versao", "numero"],
        ["identidade", "texto"],
        ["codinome", "texto"],
        ["incluiValuation", "texto"],
      ]),
      ...CATALOGO.negocio.tags.filter((t) => !teaser || !revelaVendedora(t.tag)),
    ],
    listas: CATALOGO.negocio.listas
      .filter((l) => !LISTAS_SO_DO_NEGOCIO.has(l.lista))
      .filter((l) => !teaser || !LISTAS_QUE_REVELAM_A_VENDEDORA.has(l.lista))
      .map((l) => ({ ...l, campos: l.campos.filter((f) => f.tipo !== "cpf") })),
  };
}

/** Quantas posições de cada lista a revisão oferece para trocar um CPF (`{{socios.0.cpf}}`...). */
export const POSICOES_DE_CPF_NA_REVISAO = 5;

/**
 * Tags de CPF do destino para a revisão de um CPF achado: cada lista com CPF
 * por posição (`{{socios.0.cpf}}`) e na forma de repetição. Vazio nos
 * destinos que não aceitam CPF (lá só existe "apagar").
 */
export function opcoesDeCpf(alvo: AlvoDoTemplate, posicoes = POSICOES_DE_CPF_NA_REVISAO): string[] {
  if (!aceitaCpf(alvo)) return [];
  return CATALOGO[alvo].listas
    .filter((l) => l.campos.some((f) => f.tipo === "cpf"))
    .flatMap((l) => [
      ...Array.from({ length: Math.min(posicoes, MAXIMO_DE_ITENS) }, (_, i) => `{{${l.lista}.${i}.cpf}}`),
      codigoDoCampo(l.lista, "cpf"),
    ]);
}

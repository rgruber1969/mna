/**
 * Catálogo fechado das tags dos templates de documentos (ADR-0027), por
 * destino. Tags simples no formato `{{grupo.campo}}`; listas por repetição
 * (`{{#vendedoras}}{{nome}} – {{cnpj}}{{/vendedoras}}`). A descrição e o
 * exemplo de cada tag ficam nas mensagens (`templates.catalogo.<chave>`,
 * com "_" no lugar de "."). Usado no servidor (preenchimento e conferência)
 * e na tela (ajuda e escolha das tags na revisão).
 */

export const ALVOS_DE_TEMPLATE = ["negocio", "contrato"] as const;
export type AlvoDoTemplate = (typeof ALVOS_DE_TEMPLATE)[number];

/** Natureza do valor (orienta a revisão no modo genérico: CNPJ, data, valor em R$). */
export type TipoDaTag = "texto" | "numero" | "data" | "valor" | "cnpj";

export type TagDoCatalogo = { tag: string; tipo: TipoDaTag };
export type ListaDoCatalogo = { lista: string; campos: TagDoCatalogo[] };

const partes = (lista: string): ListaDoCatalogo => ({
  lista,
  campos: [
    { tag: "nome", tipo: "texto" },
    { tag: "cnpj", tipo: "cnpj" },
  ],
});

const comuns: TagDoCatalogo[] = [
  { tag: "escritorio.nome", tipo: "texto" },
  { tag: "data.hoje", tipo: "data" },
  { tag: "data.hojeExtenso", tipo: "data" },
];

export const CATALOGO: Record<AlvoDoTemplate, { tags: TagDoCatalogo[]; listas: ListaDoCatalogo[] }> = {
  negocio: {
    tags: [
      { tag: "negocio.numero", tipo: "numero" },
      { tag: "negocio.codinome", tipo: "texto" },
      { tag: "negocio.nome", tipo: "texto" },
      { tag: "negocio.tipo", tipo: "texto" },
      { tag: "negocio.valorEstimado", tipo: "valor" },
      { tag: "negocio.previsaoFechamento", tipo: "data" },
      { tag: "negocio.dataInicio", tipo: "data" },
      { tag: "negocio.vendedoras", tipo: "texto" },
      { tag: "negocio.compradoras", tipo: "texto" },
      ...comuns,
    ],
    listas: [partes("vendedoras"), partes("compradoras")],
  },
  contrato: {
    tags: [
      { tag: "contrato.titulo", tipo: "texto" },
      { tag: "contrato.tipo", tipo: "texto" },
      { tag: "contrato.objeto", tipo: "texto" },
      { tag: "contrato.negocio", tipo: "texto" },
      { tag: "contrato.inicio", tipo: "data" },
      { tag: "contrato.fim", tipo: "data" },
      { tag: "contrato.vigencia", tipo: "texto" },
      { tag: "contrato.dataAssinatura", tipo: "data" },
      { tag: "contrato.honorarioFixo", tipo: "valor" },
      { tag: "contrato.successFeePercentual", tipo: "texto" },
      { tag: "contrato.successFeeMinimo", tipo: "valor" },
      { tag: "contrato.successFee", tipo: "texto" },
      { tag: "contrato.contratantes", tipo: "texto" },
      { tag: "contrato.contratadas", tipo: "texto" },
      ...comuns,
    ],
    listas: [partes("contratantes"), partes("contratadas")],
  },
};

/** Chave das mensagens de uma tag (`negocio.codinome` → `negocio_codinome`; campo de lista → `vendedoras_nome`). */
export const chaveDaTag = (tag: string, lista?: string) =>
  lista ? `${lista}_${tag}` : tag.replace(/\./g, "_");

/** Texto de uma tag simples. */
export const codigoDaTag = (tag: string) => `{{${tag}}}`;
/** Texto de um campo de lista, já com a repetição (um item depois do outro). */
export const codigoDoCampo = (lista: string, campo: string) => `{{#${lista}}}{{${campo}}}{{/${lista}}}`;

export type OpcaoDeTag = { codigo: string; tipo: TipoDaTag; chave: string };

/** Tudo o que pode substituir um valor na revisão (tags simples e campos de lista). */
export function opcoesDeTag(alvo: AlvoDoTemplate): OpcaoDeTag[] {
  const c = CATALOGO[alvo];
  return [
    ...c.tags.map((t) => ({ codigo: codigoDaTag(t.tag), tipo: t.tipo, chave: chaveDaTag(t.tag) })),
    ...c.listas.flatMap((l) =>
      l.campos.map((f) => ({
        codigo: codigoDoCampo(l.lista, f.tag),
        tipo: f.tipo,
        chave: chaveDaTag(f.tag, l.lista),
      })),
    ),
  ];
}

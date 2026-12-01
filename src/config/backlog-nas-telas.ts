/**
 * Itens do backlog (docs/projeto/backlog-futuro.md) mostrados nas telas a
 * que se referem, pelo ícone "Próximas versões" ao lado da ajuda. Lista
 * única: ao concluir um item, tire-o daqui e do backlog no mesmo commit.
 * Textos em src/i18n/mensagens/pt-BR/backlog.json (backlog.itens.<chave>).
 */

export type VersaoDoBacklog = "cliente" | "futura";

export const BACKLOG_NAS_TELAS = {
  valuation: [
    { chave: "betaPorEscritorio", versao: "cliente" },
    { chave: "provedorDeMercado", versao: "futura" },
    { chave: "integracaoContabil", versao: "futura" },
  ],
  assinatura: [
    { chave: "zapsignProducao", versao: "cliente" },
    { chave: "assinaturaAutomatica", versao: "cliente" },
    { chave: "govbr", versao: "futura" },
    { chave: "pdfAssinadoNoDataRoom", versao: "futura" },
  ],
  anonimizacao: [
    { chave: "ocr", versao: "cliente" },
    { chave: "anonimizacaoTitular", versao: "cliente" },
  ],
  templates: [
    { chave: "cpfEmContratos", versao: "cliente" },
    { chave: "origemDeTemplate", versao: "cliente" },
  ],
  ofertas: [{ chave: "cartaPelaApi", versao: "futura" }],
  identidade: [
    { chave: "emailDominioProprio", versao: "futura" },
    { chave: "dominioProprio", versao: "futura" },
  ],
  usuarios: [
    { chave: "confirmarComPasskey", versao: "cliente" },
    { chave: "doisFatoresEntreEscritorios", versao: "futura" },
    { chave: "modelosDePerfis", versao: "futura" },
  ],
  apisEIa: [
    { chave: "integracoesExternas", versao: "cliente" },
    { chave: "iaEtapa2", versao: "cliente" },
  ],
} as const satisfies Record<string, readonly { chave: string; versao: VersaoDoBacklog }[]>;

export type TelaDoBacklog = keyof typeof BACKLOG_NAS_TELAS;

import { produto } from "@/config/produto";
import type { Tradutor } from "@/i18n/servidor";
import type { ConteudoDoEmail } from "./modelo";

/**
 * Catálogo único dos e-mails que o sistema envia. Cada tipo tem uma função
 * `montar` (assunto, saudação, parágrafos, botão e rodapé, já traduzidos),
 * usada tanto no envio real quanto na prévia: a prévia nunca difere do que
 * sai. Os dados de exemplo (só fictícios, @exemplo.test) alimentam a aba
 * Configurações → E-mails, onde o administrador vê todos os modelos.
 *
 * `origem`: "pessoa" = alguém do escritório dispara e pode ver a prévia
 * antes; "sistema" = automático (pedido de login, prazos, resumos).
 */
export type ConteudoMontado = Omit<ConteudoDoEmail, "para" | "marca">;

type Definicao<P> = {
  origem: "pessoa" | "sistema";
  montar: (t: Tradutor, p: P) => ConteudoMontado;
  exemplo: (t: Tradutor) => P;
};
const definir = <P>(d: Definicao<P>) => d;

const URL_DE_EXEMPLO = "https://exemplo.localhost:3000/";
const NOME = "Maria Exemplo";
const NEGOCIO = "N-0001 Projeto Exemplo";
const comLink = (t: Tradutor, texto: string, url: string) => ({
  link: { texto, url },
  linkAlternativo: t("emails.linkAlternativo"),
});

// --- Conta e acesso --------------------------------------------------------------------------

const convite = definir({
  origem: "pessoa",
  montar: (t, p: { nome: string; onde: string; url: string }) => ({
    assunto: t("emails.convite.assunto", { onde: p.onde }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [
      t("emails.convite.paragrafo1", { onde: p.onde, produto: produto.nome }),
      t("emails.convite.paragrafo2"),
    ],
    ...comLink(t, t("emails.convite.botao"), p.url),
    rodape: t("emails.convite.rodape"),
  }),
  exemplo: () => ({ nome: NOME, onde: "Escritório Exemplo", url: `${URL_DE_EXEMPLO}convite/…` }),
});

const linkDeAcesso = definir({
  origem: "sistema",
  montar: (t, p: { nome: string; url: string }) => ({
    assunto: t("emails.linkDeAcesso.assunto", { produto: produto.nome }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [t("emails.linkDeAcesso.paragrafo")],
    ...comLink(t, t("emails.linkDeAcesso.botao"), p.url),
    rodape: t("emails.linkDeAcesso.rodape"),
  }),
  exemplo: () => ({ nome: NOME, url: `${URL_DE_EXEMPLO}link/…` }),
});

const redefinirSenha = definir({
  origem: "sistema",
  montar: (t, p: { nome: string; url: string }) => ({
    assunto: t("emails.redefinirSenha.assunto", { produto: produto.nome }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [t("emails.redefinirSenha.paragrafo")],
    ...comLink(t, t("emails.redefinirSenha.botao"), p.url),
    rodape: t("emails.redefinirSenha.rodape"),
  }),
  exemplo: () => ({ nome: NOME, url: `${URL_DE_EXEMPLO}redefinir-senha/…` }),
});

const senhaAlterada = definir({
  origem: "sistema",
  montar: (t, p: { nome: string }) => ({
    assunto: t("emails.senhaAlterada.assunto", { produto: produto.nome }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [t("emails.senhaAlterada.paragrafo")],
    rodape: t("emails.senhaAlterada.rodape"),
  }),
  exemplo: () => ({ nome: NOME }),
});

const mudancaNosFatores = definir({
  origem: "sistema",
  montar: (t, p: { nome: string; oQue: string; onde: string }) => ({
    assunto: t("emails.mudancaNosFatores.assunto", { produto: produto.nome }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [
      t("emails.mudancaNosFatores.descricao", { oQue: p.oQue, onde: p.onde }),
      t("emails.mudancaNosFatores.sessoesEncerradas"),
    ],
    rodape: t("emails.mudancaNosFatores.rodape"),
  }),
  exemplo: (t) => ({
    nome: NOME,
    oQue: t("emails.mudancaNosFatores.motivos.passkeyRemovidaPeloAdministrador"),
    onde: "Escritório Exemplo",
  }),
});

// --- Negócios --------------------------------------------------------------------------------

export type TipoDeAvisoPorEmail =
  | "incluido"
  | "situacao"
  | "exclusividadeInicio"
  | "exclusividadeAviso"
  | "exclusividadeFim"
  | "participacaoVencida"
  | "tarefaPrazo"
  | "mencao"
  | "documentosDisponiveis"
  | "envioExternoAguardando";

type ParametrosDoAviso = { nome: string; negocio: string; url: string } & Record<string, string | number>;

/** Avisos dos negócios: sempre com número + codinome, nunca o nome interno ou a vendedora. */
export function montarAvisoDoNegocio(
  t: Tradutor,
  tipo: TipoDeAvisoPorEmail,
  { nome, url, ...p }: ParametrosDoAviso,
): ConteudoMontado {
  return {
    tipo: `negocio${tipo[0].toUpperCase()}${tipo.slice(1)}`,
    assunto: t(`emails.negocio.${tipo}.assunto`, p),
    saudacao: t("emails.saudacao", { nome }),
    paragrafos: [t(`emails.negocio.${tipo}.paragrafo`, p)],
    ...comLink(t, t("emails.negocio.botao"), url),
  };
}

const EXEMPLOS_DO_AVISO: Record<TipoDeAvisoPorEmail, Record<string, string | number>> = {
  incluido: {},
  situacao: { situacao: "Suspenso" },
  exclusividadeInicio: { fim: "31/01/2027" },
  exclusividadeAviso: { dias: 15, fim: "31/01/2027" },
  exclusividadeFim: { fim: "31/01/2027" },
  participacaoVencida: { pessoa: "João Exemplo" },
  tarefaPrazo: { tarefa: "Enviar balancete", prazo: "amanhã" },
  mencao: { autor: "João Exemplo" },
  documentosDisponiveis: { n: 3 },
  envioExternoAguardando: { autor: "João Exemplo" },
};

const avisoDoNegocio = (tipo: TipoDeAvisoPorEmail, origem: "pessoa" | "sistema") =>
  definir({
    origem,
    montar: (t, p: ParametrosDoAviso) => montarAvisoDoNegocio(t, tipo, p),
    exemplo: () => ({
      nome: NOME,
      negocio: NEGOCIO,
      url: `${URL_DE_EXEMPLO}negocios/…`,
      ...EXEMPLOS_DO_AVISO[tipo],
    }),
  });

// --- Mensagens -------------------------------------------------------------------------------

const avisoDeMensagem = definir({
  origem: "pessoa",
  montar: (t, p: { nome: string; autor: string; negocio: string; conversa: string; url: string }) => ({
    assunto: t("emails.mensagens.aviso.assunto", p),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [t("emails.mensagens.aviso.paragrafo", p)],
    ...comLink(t, t("emails.mensagens.aviso.botao"), p.url),
  }),
  exemplo: (t) => ({
    nome: NOME,
    autor: "João Exemplo",
    negocio: NEGOCIO,
    conversa: t("mensagens.geral"),
    url: `${URL_DE_EXEMPLO}negocios/…`,
  }),
});

const resumoDeMensagens = definir({
  origem: "sistema",
  montar: (t, p: { nome: string; quantidade: number; negocios: number; url: string }) => ({
    assunto: t("emails.mensagens.assunto", { quantidade: p.quantidade, negocios: p.negocios }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [
      t("emails.mensagens.paragrafo", { quantidade: p.quantidade, negocios: p.negocios }),
      t("emails.mensagens.comoDesligar"),
    ],
    ...comLink(t, t("emails.mensagens.botao"), p.url),
  }),
  exemplo: () => ({ nome: NOME, quantidade: 5, negocios: 2, url: `${URL_DE_EXEMPLO}mensagens` }),
});

// --- Contratos -------------------------------------------------------------------------------

const avisoAoFinanceiro = definir({
  origem: "pessoa",
  montar: (t, p: { autor: string; titulo: string; linhas: string[]; url: string }) => ({
    assunto: t("emails.contratos.assunto", { titulo: p.titulo }),
    saudacao: t("emails.contratos.saudacao"),
    paragrafos: [t("emails.contratos.intro", { nome: p.autor }), ...p.linhas],
    ...comLink(t, t("emails.contratos.botao"), p.url),
  }),
  exemplo: (t) => ({
    autor: "João Exemplo",
    titulo: "Contrato de assessoria — Projeto Exemplo",
    linhas: [
      t("emails.contratos.fixo", {
        valor: "R$ 20.000,00",
        periodicidade: t("contratos.periodicidades.mensal"),
      }),
      t("emails.contratos.successFee", { percentual: "3%", minimo: "R$ 500.000,00" }),
    ],
    url: `${URL_DE_EXEMPLO}contratos/…`,
  }),
});

const apuracao = definir({
  origem: "pessoa",
  montar: (
    t,
    p: {
      autor: string;
      titulo: string;
      mes: string;
      valor: string;
      substituiu: boolean;
      teto: { calculado: string; teto: string } | null;
      url: string;
    },
  ) => ({
    assunto: t(p.substituiu ? "emails.apuracao.assuntoAtualizada" : "emails.apuracao.assunto", {
      titulo: p.titulo,
      mes: p.mes,
    }),
    saudacao: t("emails.contratos.saudacao"),
    paragrafos: [
      t("emails.apuracao.intro", { nome: p.autor, titulo: p.titulo, mes: p.mes }),
      t("emails.apuracao.valor", { valor: p.valor }),
      ...(p.teto ? [t("emails.apuracao.teto", p.teto)] : []),
    ],
    ...comLink(t, t("emails.contratos.botao"), p.url),
  }),
  exemplo: () => ({
    autor: "João Exemplo",
    titulo: "Contrato de assessoria — Projeto Exemplo",
    mes: "novembro de 2026",
    valor: "R$ 12.500,00",
    substituiu: false,
    teto: null,
    url: `${URL_DE_EXEMPLO}contratos/…`,
  }),
});

// --- Envio para fora -------------------------------------------------------------------------

const envioParaFora = definir({
  origem: "pessoa",
  montar: (
    t,
    p: { nome: string; escritorio: string; n: number; mensagem: string | null; data: string; url: string },
  ) => ({
    assunto: t("envios.email.assunto", { escritorio: p.escritorio }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [
      t("envios.email.intro", { escritorio: p.escritorio, n: p.n }),
      ...(p.mensagem ? [p.mensagem] : []),
      t("envios.email.codigo"),
      t("envios.email.validade", { data: p.data }),
    ],
    ...comLink(t, t("envios.email.botao"), p.url),
    rodape: t("envios.email.rodape"),
  }),
  exemplo: () => ({
    nome: NOME,
    escritorio: "Escritório Exemplo",
    n: 2,
    mensagem: "Seguem os documentos combinados na reunião.",
    data: "14/12/2026",
    url: `${URL_DE_EXEMPLO}e/…`,
  }),
});

const codigoDoEnvio = definir({
  origem: "sistema",
  montar: (t, p: { nome: string; escritorio: string; codigo: string; minutos: number }) => ({
    assunto: t("envios.codigoEmail.assunto", { codigo: p.codigo }),
    saudacao: t("emails.saudacao", { nome: p.nome }),
    paragrafos: [
      t("envios.codigoEmail.intro", { escritorio: p.escritorio }),
      t("envios.codigoEmail.codigo", { codigo: p.codigo }),
      t("envios.codigoEmail.validade", { minutos: p.minutos }),
    ],
    rodape: t("envios.codigoEmail.rodape"),
  }),
  exemplo: () => ({ nome: NOME, escritorio: "Escritório Exemplo", codigo: "123456", minutos: 10 }),
});

/** Põe o tipo em cada conteúdo montado (introdução e assinatura do tenant, ADR-0032). */
function comTipo<T extends Record<string, { montar: (t: Tradutor, p: never) => ConteudoMontado }>>(c: T): T {
  return Object.fromEntries(
    Object.entries(c).map(([tipo, d]) => [
      tipo,
      { ...d, montar: (t: Tradutor, p: never) => ({ ...d.montar(t, p), tipo }) },
    ]),
  ) as T;
}

/** Todos os e-mails, na ordem em que aparecem na aba Configurações → E-mails. */
export const CATALOGO_DE_EMAILS = comTipo({
  convite,
  linkDeAcesso,
  redefinirSenha,
  senhaAlterada,
  mudancaNosFatores,
  negocioIncluido: avisoDoNegocio("incluido", "pessoa"),
  negocioSituacao: avisoDoNegocio("situacao", "pessoa"),
  negocioMencao: avisoDoNegocio("mencao", "pessoa"),
  negocioExclusividadeInicio: avisoDoNegocio("exclusividadeInicio", "sistema"),
  negocioExclusividadeAviso: avisoDoNegocio("exclusividadeAviso", "sistema"),
  negocioExclusividadeFim: avisoDoNegocio("exclusividadeFim", "sistema"),
  negocioParticipacaoVencida: avisoDoNegocio("participacaoVencida", "sistema"),
  negocioTarefaPrazo: avisoDoNegocio("tarefaPrazo", "sistema"),
  negocioDocumentosDisponiveis: avisoDoNegocio("documentosDisponiveis", "sistema"),
  negocioEnvioExternoAguardando: avisoDoNegocio("envioExternoAguardando", "pessoa"),
  avisoDeMensagem,
  resumoDeMensagens,
  avisoAoFinanceiro,
  apuracao,
  envioParaFora,
  codigoDoEnvio,
});

export type TipoDeEmail = keyof typeof CATALOGO_DE_EMAILS;
export const TIPOS_DE_EMAIL = Object.keys(CATALOGO_DE_EMAILS) as TipoDeEmail[];

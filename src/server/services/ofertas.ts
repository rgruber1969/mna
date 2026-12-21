import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { lerNumero, usuarioCabeNaOferta } from "@/config/ofertas";
import type { ErroDeServico } from "@/i18n/servidor";
import {
  chaveDoArquivo,
  gerarLinkDeDownload,
  gerarLinkDeEnvio,
  lerEnvio,
  efetivarEnvio,
  descartarEnvio,
} from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import {
  deal,
  dealEmpresa,
  empresa,
  oferta,
  ofertaAcesso,
  ofertaArquivo,
  papelEmpresa,
  perfil,
  usuario,
  type ParcelaDaOferta,
  type CondicoesDaOferta,
  condicoesDoNegocio,
  documentoVersao,
  type RateioDaOferta,
  type TermosDaOferta,
} from "@/server/db/esquema";
import { exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { verificarArquivo } from "./antivirus";
import {
  contextoDoDataRoom,
  dataRoomDoNegocio,
  TAMANHO_MAXIMO_DOCUMENTO,
  tipoDoDocumento,
} from "./documentos";
import { auditar } from "./empresas";
import { negocioFechado, visaoDoNegocio, empresasDoNegocio } from "./negocios";
import { alterarSituacaoNoFunil } from "./negocios-andamento";
import type { Acao } from "./permissoes/catalogo";
import { pode, registrarAcessoNegado } from "./permissoes/verificador";

/**
 * Ofertas recebidas (item 32; dominio.md, "Ofertas"; O1–O4).
 *
 * - Cada oferta é de uma compradora do negócio; contraproposta é outra
 *   oferta ligada à anterior (rodada 2, 3…), e a lista mostra a evolução.
 * - Registrar uma oferta leva a compradora a "Proposta recebida" no funil,
 *   se ela ainda estava antes disso (prospectada, teaser ou NDA).
 * - Quem vê: matriz "Ofertas" e a lista de acesso de quem registrou
 *   (pré-preenchida com o próprio lado); por perfil, só no grupo de quem
 *   registrou. Do lado comprador, nunca a oferta de outra compradora.
 * - Rateio entre vendedoras (O4): percentuais do negócio, ajustáveis numa
 *   oferta (com o critério registrado). Só para quem vê as vendedoras.
 * - Comparação (O3): só para quem vê todas as ofertas do negócio.
 * - Campos internos do lado vendedor (2026-11-30): a compradora (e quem
 *   trabalha para ela) vê a própria oferta conforme a matriz e a lista de
 *   acesso, mas, na oferta registrada pelo lado vendedor, não recebe as
 *   observações, a lista de acesso nem o rateio entre vendedoras; o rateio
 *   e o critério do negócio são sempre só do lado vendedor.
 */

type Resultado = { ok: true } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;
export const INSTRUMENTOS = ["informal", "term_sheet", "loi", "mou"] as const;

// --- Contexto --------------------------------------------------------------------------------

async function contexto(a: AcessoTenant, dealId: string) {
  if (!uuidValido(dealId)) return null;
  const acoes: Acao[] = ["ver", "criar", "editar", "excluir"];
  const permitidas = new Set<Acao>();
  for (const acao of acoes) if (await pode(a, "ofertas", acao, { dealId })) permitidas.add(acao);
  if (!permitidas.has("ver")) return null;
  const [dr, visao, fechado] = await Promise.all([
    contextoDoDataRoom(a, dealId),
    visaoDoNegocio(a, dealId).then((r) => r.visao),
    negocioFechado(a, dealId),
  ]);
  const vendedor = a.administrador || visao.lados.has("vendedor");
  return {
    pode: (acao: Acao) => a.administrador || permitidas.has(acao),
    perfis: dr.perfisNa(null),
    mesmoGrupo: dr.mesmoGrupo,
    fechado: Boolean(fechado),
    vendedor,
    podeVerVendedora: visao.podeVerVendedora,
    /** Quem registrou é do meu grupo (o lado vendedor, ou a mesma compradora e sua equipe). */
    doMeuGrupo: (usuarioId: string | null) => {
      if (usuarioId === a.usuario.id) return true;
      const deles = usuarioId ? dr.gruposDe.get(usuarioId) : undefined;
      return Boolean(deles && [...deles].some((g) => dr.meusGrupos.has(g)));
    },
    /** Lado comprador: só as compradoras que a pessoa representa ou para quem trabalha. */
    compradoraPermitida: (id: string) => vendedor || visao.minhasCompradoras.has(id),
  };
}
type Ctx = NonNullable<Awaited<ReturnType<typeof contexto>>>;
type Linha = typeof oferta.$inferSelect;
type AcessoDaOferta = { perfilId: string | null; usuarioId: string | null };

function visivel(a: AcessoTenant, ctx: Ctx, o: Linha, acessos: AcessoDaOferta[]) {
  if (!ctx.compradoraPermitida(o.compradoraId)) return false;
  if (a.administrador || o.criadoPor === a.usuario.id) return true;
  if (acessos.some((x) => x.usuarioId === a.usuario.id)) return true;
  return (
    ctx.mesmoGrupo(o.criadoPor) && acessos.some((x) => x.perfilId !== null && ctx.perfis.has(x.perfilId))
  );
}

async function vendedorasDoNegocio(a: AcessoTenant, dealId: string) {
  return comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        empresaId: dealEmpresa.empresaId,
        nome: empresa.razaoSocial,
        percentual: dealEmpresa.percentualRateio,
      })
      .from(dealEmpresa)
      .innerJoin(papelEmpresa, eq(papelEmpresa.id, dealEmpresa.papelId))
      .innerJoin(empresa, eq(empresa.id, dealEmpresa.empresaId))
      .where(and(eq(dealEmpresa.dealId, dealId), eq(papelEmpresa.padrao, "vendedora")))
      .orderBy(asc(empresa.razaoSocial)),
  );
}

// --- Consulta --------------------------------------------------------------------------------

export type OfertaNaTela = {
  id: string;
  compradoraId: string;
  compradora: string;
  anteriorId: string | null;
  rodada: number;
  data: string;
  instrumento: (typeof INSTRUMENTOS)[number];
  enterpriseValue: string | null;
  equityValue: string | null;
  parcelaVista: string | null;
  parcelas: ParcelaDaOferta[];
  earnout: string | null;
  earnoutValor: string | null;
  retencao: string | null;
  retencaoValor: string | null;
  condicoesPrecedentes: string | null;
  validade: string | null;
  garantiasCompradora: string | null;
  garantiasVendedora: string | null;
  correcaoParcelas: string | null;
  condicoesTransicao: string | null;
  exclusividade: string | null;
  naoConcorrencia: string | null;
  observacoes: string | null;
  /** Termos da carta (prazos, multas, validade, apelidos, testemunhas). */
  termos: TermosDaOferta;
  /** Rateio efetivo (o da oferta ou o do negócio); vazio para quem não vê as vendedoras. */
  rateio: { empresaId: string; nome: string; percentual: string }[];
  rateioProprio: boolean;
  criterioRateio: string | null;
  acesso: string[];
  acessoIds: { perfis: string[]; usuarios: string[] };
  arquivos: { id: string; nomeArquivo: string; tamanho: number; situacao: string }[];
  criadoPor: string | null;
  criadoEm: string;
  podeEditar: boolean;
  podeExcluir: boolean;
  /** Oferta escolhida pelo lado vendedor (vira as Condições da oferta do negócio). */
  aceita: boolean;
  /**
   * Lado comprador vendo oferta registrada pelo lado vendedor: observações,
   * lista de acesso e rateio vêm vazios (e são preservados ao editar).
   */
  internoOculto: boolean;
};

export type OfertasDoNegocio = {
  ofertas: OfertaNaTela[];
  /** A pessoa vê todas as ofertas do negócio (pode comparar, O3). */
  completa: boolean;
  podeCriar: boolean;
  podeEditarRateio: boolean;
  rateioDoNegocio: { empresaId: string; nome: string; percentual: string | null }[] | null;
  criterioDoNegocio: string | null;
  /** Previsão de fechamento do negócio: base das parcelas em "meses após o closing". */
  previsaoFechamento: string | null;
  /** Lado vendedor com "Ofertas × editar": pode escolher a oferta. */
  podeAceitar: boolean;
  /** A pessoa é do lado vendedor (ou administradora): vê os campos internos. */
  ladoVendedor: boolean;
};

export async function ofertasDoNegocio(
  acesso: Acesso | null,
  dealId: string,
): Promise<OfertasDoNegocio | null> {
  const a = exigirTenant(acesso);
  const ctx = await contexto(a, dealId);
  if (!ctx) return null;
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ o: oferta, compradora: empresa.razaoSocial, autor: usuario.name })
      .from(oferta)
      .innerJoin(empresa, eq(empresa.id, oferta.compradoraId))
      .leftJoin(usuario, eq(usuario.id, oferta.criadoPor))
      .where(eq(oferta.dealId, dealId))
      .orderBy(desc(oferta.data), desc(oferta.criadoEm)),
  );
  const ids = linhas.map((l) => l.o.id);
  const [acessos, arquivos, vendedoras, [d]] = await Promise.all([
    ids.length
      ? comTenant(a.tenant.id, (tx) =>
          tx
            .select({
              ofertaId: ofertaAcesso.ofertaId,
              perfilId: ofertaAcesso.perfilId,
              usuarioId: ofertaAcesso.usuarioId,
              perfil: perfil.nome,
              usuario: usuario.name,
            })
            .from(ofertaAcesso)
            .leftJoin(perfil, eq(perfil.id, ofertaAcesso.perfilId))
            .leftJoin(usuario, eq(usuario.id, ofertaAcesso.usuarioId))
            .where(inArray(ofertaAcesso.ofertaId, ids)),
        )
      : [],
    ids.length
      ? comTenant(a.tenant.id, (tx) =>
          tx
            .select({
              id: ofertaArquivo.id,
              ofertaId: ofertaArquivo.ofertaId,
              nomeArquivo: ofertaArquivo.nomeArquivo,
              tamanho: ofertaArquivo.tamanho,
              situacao: ofertaArquivo.situacao,
            })
            .from(ofertaArquivo)
            .where(inArray(ofertaArquivo.ofertaId, ids))
            .orderBy(asc(ofertaArquivo.criadoEm)),
        )
      : [],
    vendedorasDoNegocio(a, dealId),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ criterio: deal.criterioRateio, previsao: deal.previsaoFechamento })
        .from(deal)
        .where(eq(deal.id, dealId)),
    ),
  ]);
  const nomeVendedora = new Map(vendedoras.map((v) => [v.empresaId, v.nome]));
  const rateioDoNegocio = vendedoras
    .filter((v) => v.percentual !== null)
    .map((v) => ({ empresaId: v.empresaId, percentual: v.percentual! }));
  const visiveis = linhas.filter((l) =>
    visivel(
      a,
      ctx,
      l.o,
      acessos.filter((x) => x.ofertaId === l.o.id),
    ),
  );
  const ofertas: OfertaNaTela[] = visiveis.map(({ o, compradora, autor }) => {
    const meus = acessos.filter((x) => x.ofertaId === o.id);
    const efetivo: RateioDaOferta[] = o.rateio.length ? o.rateio : rateioDoNegocio;
    const dono = a.administrador || o.criadoPor === a.usuario.id;
    // Lado comprador: nada do que o lado vendedor anotou; rateio só o que a própria equipe registrou.
    const oculto = !ctx.vendedor && !ctx.doMeuGrupo(o.criadoPor);
    const veRateio = ctx.podeVerVendedora && (ctx.vendedor || (!oculto && o.rateio.length > 0));
    return {
      id: o.id,
      compradoraId: o.compradoraId,
      compradora,
      anteriorId: o.anteriorId,
      rodada: o.rodada,
      data: o.data,
      instrumento: o.instrumento,
      enterpriseValue: o.enterpriseValue,
      equityValue: o.equityValue,
      parcelaVista: o.parcelaVista,
      parcelas: o.parcelas,
      earnout: o.earnout,
      earnoutValor: o.earnoutValor,
      retencao: o.retencao,
      retencaoValor: o.retencaoValor,
      condicoesPrecedentes: o.condicoesPrecedentes,
      validade: o.validade,
      garantiasCompradora: o.garantiasCompradora,
      garantiasVendedora: o.garantiasVendedora,
      correcaoParcelas: o.correcaoParcelas,
      condicoesTransicao: o.condicoesTransicao,
      exclusividade: o.exclusividade,
      naoConcorrencia: o.naoConcorrencia,
      observacoes: oculto ? null : o.observacoes,
      termos: o.termos ?? {},
      rateio: veRateio ? efetivo.map((r) => ({ ...r, nome: nomeVendedora.get(r.empresaId) ?? "—" })) : [],
      rateioProprio: veRateio && o.rateio.length > 0,
      criterioRateio: veRateio ? (o.rateio.length ? o.criterioRateio : (d?.criterio ?? null)) : null,
      acesso: oculto ? [] : meus.map((x) => x.perfil ?? x.usuario ?? "—"),
      acessoIds: {
        perfis: oculto ? [] : meus.flatMap((x) => (x.perfilId ? [x.perfilId] : [])),
        usuarios: oculto ? [] : meus.flatMap((x) => (x.usuarioId ? [x.usuarioId] : [])),
      },
      arquivos: arquivos.filter((x) => x.ofertaId === o.id && x.situacao !== "enviando"),
      criadoPor: autor,
      criadoEm: o.criadoEm.toISOString(),
      podeEditar: !ctx.fechado && (dono || ctx.pode("editar")),
      podeExcluir: !ctx.fechado && (dono || ctx.pode("excluir")),
      aceita: o.aceitaEm !== null,
      internoOculto: oculto,
    };
  });
  return {
    ofertas,
    // Do lado comprador, conta só as ofertas da própria compradora (não revela que outras existem).
    completa: visiveis.length === linhas.filter((l) => ctx.compradoraPermitida(l.o.compradoraId)).length,
    podeCriar: !ctx.fechado && ctx.pode("criar"),
    podeEditarRateio: !ctx.fechado && ctx.vendedor && ctx.pode("editar"),
    rateioDoNegocio:
      ctx.podeVerVendedora && ctx.vendedor
        ? vendedoras.map((v) => ({ empresaId: v.empresaId, nome: v.nome, percentual: v.percentual }))
        : null,
    criterioDoNegocio: ctx.podeVerVendedora && ctx.vendedor ? (d?.criterio ?? null) : null,
    previsaoFechamento: d?.previsao ?? null,
    podeAceitar: !ctx.fechado && ctx.vendedor && ctx.pode("editar"),
    ladoVendedor: ctx.vendedor,
  };
}

// --- Opções do formulário --------------------------------------------------------------------

export type OpcoesDaOferta = {
  compradoras: { id: string; nome: string }[];
  vendedoras: { id: string; nome: string }[];
  perfis: { id: string; nome: string }[];
  /** grupos: "vendedor" ou `c:<compradora>`; a oferta só pode ir a esses dois lados. */
  usuarios: { id: string; nome: string; grupos: string[] }[];
  meuLado: string[];
};

export async function opcoesDaOferta(acesso: Acesso | null, dealId: string): Promise<OpcoesDaOferta | null> {
  const a = exigirTenant(acesso);
  const ctx = await contexto(a, dealId);
  if (!ctx || !ctx.pode("criar")) return null;
  const [compradoras, vendedoras, dr] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ id: empresa.id, nome: empresa.razaoSocial })
        .from(dealEmpresa)
        .innerJoin(papelEmpresa, eq(papelEmpresa.id, dealEmpresa.papelId))
        .innerJoin(empresa, eq(empresa.id, dealEmpresa.empresaId))
        .where(and(eq(dealEmpresa.dealId, dealId), eq(papelEmpresa.padrao, "compradora")))
        .orderBy(asc(empresa.razaoSocial)),
    ),
    vendedorasDoNegocio(a, dealId),
    dataRoomDoNegocio(a, dealId),
  ]);
  return {
    compradoras: compradoras.filter((c) => ctx.compradoraPermitida(c.id)),
    vendedoras: ctx.podeVerVendedora ? vendedoras.map((v) => ({ id: v.empresaId, nome: v.nome })) : [],
    perfis: dr?.opcoesDeAcesso.perfis ?? [],
    usuarios: (dr?.opcoesDeAcesso.usuarios ?? []).map((u) => ({ id: u.id, nome: u.nome, grupos: u.grupos })),
    meuLado: dr?.meuLado ?? [],
  };
}

// --- Gravação --------------------------------------------------------------------------------

const data = z
  .string()
  .trim()
  .transform((v) => v || null)
  .refine(
    (v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))),
    "ofertas.erros.dataInvalida",
  );
const decimal = (maximo: number, erro: string) =>
  z
    .string()
    .trim()
    .transform((v) => lerNumero(v))
    .refine((v) => v === null || (/^\d+(\.\d{1,4})?$/.test(v) && Number(v) <= maximo), erro);
const valor = () => decimal(1e15, "ofertas.erros.valorInvalido").prefault("");
const texto = (max = 3000) => z.string().trim().max(max).default("");

/** Número inteiro opcional ("" ou ausente = vazio). */
const inteiro = (maximo: number) =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === null || String(v).trim() === "") return null;
      const n = Number(String(v).trim());
      if (!Number.isInteger(n) || n < 0 || n > maximo) {
        ctx.addIssue({ code: "custom", message: "ofertas.erros.numeroInvalido" });
        return z.NEVER;
      }
      return n;
    });
const percentual = () => decimal(100, "ofertas.erros.percentualInvalido").prefault("");

/** Termos da carta além dos valores (2026-11-30). */
const DadosTermos = z
  .object({
    exclusividadeDias: inteiro(3650),
    exclusividadeMulta: valor(),
    exclusividadeMultaPercentual: percentual(),
    naoConcorrenciaPrazo: texto(200),
    naoConcorrenciaLimite: texto(200),
    naoConcorrenciaMulta: valor(),
    naoConcorrenciaMultaPercentual: percentual(),
    confidencialidadeAnos: inteiro(100),
    negociacaoDias: inteiro(3650),
    renovacaoDias: inteiro(3650),
    dataAlvo: data.prefault(""),
    validadeDias: inteiro(3650),
    prazoClosing: texto(200),
    retencaoPrazo: texto(300),
    retencaoMeses: inteiro(600),
    earnoutMeses: inteiro(600),
    earnoutApuracao: texto(300),
    apelidoVendedoras: texto(100),
    apelidoCompradora: texto(100),
    testemunhas: z
      .array(
        z.object({
          nome: z.string().trim().min(2, "ofertas.erros.testemunha").max(150, "ofertas.erros.testemunha"),
          email: z
            .string()
            .trim()
            .max(200)
            .default("")
            .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "ofertas.erros.emailInvalido"),
        }),
      )
      .max(10)
      .default([]),
  })
  .prefault({});

/** Termos validados no formato gravado (texto vazio vira vazio de verdade). */
export function termosParaGravar(t: z.output<typeof DadosTermos>): TermosDaOferta {
  const saida: TermosDaOferta = {};
  for (const [k, v] of Object.entries(t)) {
    if (k === "testemunhas") continue;
    if (v !== null && v !== "") (saida as Record<string, unknown>)[k] = v;
  }
  if (t.testemunhas.length)
    saida.testemunhas = t.testemunhas.map((x) => ({ nome: x.nome, email: x.email || null }));
  return saida;
}

const DadosOferta = z.object({
  compradoraId: z.string(),
  anteriorId: z.string().default(""),
  data: data.prefault(""),
  instrumento: z.enum(INSTRUMENTOS, "ofertas.erros.instrumentoInvalido"),
  enterpriseValue: valor(),
  equityValue: valor(),
  parcelaVista: valor(),
  parcelas: z
    .array(
      z.object({
        valor: decimal(1e15, "ofertas.erros.valorInvalido"),
        data: data.prefault(""),
        /** Meses após o closing (no lugar da data fixa). */
        meses: z.coerce
          .number()
          .int("ofertas.erros.mesesInvalidos")
          .min(1, "ofertas.erros.mesesInvalidos")
          .max(600, "ofertas.erros.mesesInvalidos")
          .nullable()
          .optional(),
      }),
    )
    .max(120)
    .default([]),
  earnout: texto(),
  earnoutValor: valor(),
  retencao: texto(),
  retencaoValor: valor(),
  condicoesPrecedentes: texto(),
  validade: data.prefault(""),
  garantiasCompradora: texto(),
  garantiasVendedora: texto(),
  correcaoParcelas: texto(),
  condicoesTransicao: texto(),
  exclusividade: texto(500),
  naoConcorrencia: texto(500),
  observacoes: texto(5000),
  rateio: z
    .array(z.object({ empresaId: z.string(), percentual: decimal(100, "ofertas.erros.percentualInvalido") }))
    .max(50)
    .default([]),
  criterioRateio: texto(500),
  termos: DadosTermos,
  perfis: z.array(z.string()).max(50).default([]),
  usuarios: z.array(z.string()).max(200).default([]),
});
export type DadosOferta = z.input<typeof DadosOferta>;
type Validado = z.output<typeof DadosOferta>;

/** Percentuais somam 100 (com tolerância de arredondamento). */
const somaCem = (lista: { percentual: string | null }[]) =>
  Math.abs(lista.reduce((s, x) => s + Number(x.percentual ?? 0), 0) - 100) < 0.01;

async function validar(
  a: AcessoTenant,
  dealId: string,
  entrada: unknown,
  ignorar?: string,
): Promise<{ d: Validado; rodada: number } | ErroDeServico> {
  const r = DadosOferta.safeParse(entrada);
  if (!r.success) {
    const i = r.error.issues[0];
    return {
      erro: i.message.startsWith("ofertas.") ? i.message : "ofertas.erros.dadosInvalidos",
      campo: String(i.path[0] ?? ""),
    };
  }
  const d = r.data;
  if (!d.data) return { erro: "ofertas.erros.dataObrigatoria", campo: "data" };
  const opcoes = await opcoesDaOferta(a, dealId);
  if (!opcoes) return { erro: "erros.acessoNegado" };
  if (!opcoes.compradoras.some((c) => c.id === d.compradoraId))
    return { erro: "ofertas.erros.compradoraInvalida", campo: "compradoraId" };
  if (d.parcelas.some((p) => !p.valor || (!p.data && !p.meses)))
    return { erro: "ofertas.erros.parcelaIncompleta", campo: "parcelas" };
  const rateio = d.rateio.filter((x) => x.percentual !== null);
  if (rateio.length) {
    const vendedoras = new Set(opcoes.vendedoras.map((v) => v.id));
    if (!rateio.every((x) => vendedoras.has(x.empresaId)) || !somaCem(rateio))
      return { erro: "ofertas.erros.rateioInvalido", campo: "rateio" };
  }
  let rodada = 1;
  if (d.anteriorId) {
    const lista = await ofertasDoNegocio(a, dealId);
    const anterior = lista?.ofertas.find((o) => o.id === d.anteriorId && o.id !== ignorar);
    if (!anterior || anterior.compradoraId !== d.compradoraId)
      return { erro: "ofertas.erros.anteriorInvalida", campo: "anteriorId" };
    rodada = anterior.rodada + 1;
  }
  const perfis = new Set(opcoes.perfis.map((p) => p.id));
  const usuarios = new Set(
    opcoes.usuarios.filter((u) => usuarioCabeNaOferta(u, d.compradoraId)).map((u) => u.id),
  );
  return {
    d: {
      ...d,
      rateio: rateio as { empresaId: string; percentual: string }[],
      perfis: [...new Set(d.perfis)].filter((p) => perfis.has(p)),
      usuarios: [...new Set(d.usuarios)].filter((u) => usuarios.has(u)),
    },
    rodada,
  };
}

const colunas = (d: Validado, rodada: number) => ({
  compradoraId: d.compradoraId,
  anteriorId: d.anteriorId || null,
  rodada,
  data: d.data!,
  instrumento: d.instrumento,
  enterpriseValue: d.enterpriseValue,
  equityValue: d.equityValue,
  parcelaVista: d.parcelaVista,
  parcelas: d.parcelas.map((p) =>
    p.meses ? { valor: p.valor!, data: "", meses: p.meses } : { valor: p.valor!, data: p.data! },
  ),
  earnout: d.earnout || null,
  earnoutValor: d.earnoutValor,
  retencao: d.retencao || null,
  retencaoValor: d.retencaoValor,
  condicoesPrecedentes: d.condicoesPrecedentes || null,
  validade: d.validade,
  garantiasCompradora: d.garantiasCompradora || null,
  garantiasVendedora: d.garantiasVendedora || null,
  correcaoParcelas: d.correcaoParcelas || null,
  condicoesTransicao: d.condicoesTransicao || null,
  exclusividade: d.exclusividade || null,
  naoConcorrencia: d.naoConcorrencia || null,
  observacoes: d.observacoes || null,
  rateio: d.rateio as RateioDaOferta[],
  criterioRateio: d.rateio.length ? d.criterioRateio || null : null,
  termos: termosParaGravar(d.termos),
});

async function gravarAcesso(
  tx: Parameters<Parameters<typeof comTenant>[1]>[0],
  tenantId: string,
  ofertaId: string,
  d: Validado,
) {
  await tx.delete(ofertaAcesso).where(eq(ofertaAcesso.ofertaId, ofertaId));
  const linhas = [
    ...d.perfis.map((perfilId) => ({ tenantId, ofertaId, perfilId })),
    ...d.usuarios.map((usuarioId) => ({ tenantId, ofertaId, usuarioId })),
  ];
  if (linhas.length) await tx.insert(ofertaAcesso).values(linhas);
}

export async function criarOferta(
  acesso: Acesso | null,
  dealId: string,
  entrada: DadosOferta,
): Promise<{ id: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!uuidValido(dealId)) return { erro: "ofertas.erros.naoEncontrada" };
  const fechado = await negocioFechado(a, dealId);
  if (fechado) return fechado;
  const v = await validar(a, dealId, entrada);
  if ("erro" in v) return v;
  const id = randomUUID();
  const mudanca = await comTenant(a.tenant.id, async (tx) => {
    await tx.insert(oferta).values({
      id,
      tenantId: a.tenant.id,
      dealId,
      criadoPor: a.usuario.id,
      ...colunas(v.d, v.rodada),
    });
    await gravarAcesso(tx, a.tenant.id, id, v.d);
    // A compradora passa a "Proposta recebida" se ainda estava antes disso no funil.
    const [linha] = await tx
      .select({ id: dealEmpresa.id, situacao: dealEmpresa.situacaoFunil })
      .from(dealEmpresa)
      .innerJoin(papelEmpresa, eq(papelEmpresa.id, dealEmpresa.papelId))
      .where(
        and(
          eq(dealEmpresa.dealId, dealId),
          eq(dealEmpresa.empresaId, v.d.compradoraId),
          eq(papelEmpresa.padrao, "compradora"),
        ),
      );
    if (linha && ["prospectada", "teaser", "nda"].includes(linha.situacao ?? "")) {
      await tx.update(dealEmpresa).set({ situacaoFunil: "proposta" }).where(eq(dealEmpresa.id, linha.id));
      return { empresaId: v.d.compradoraId, de: linha.situacao ?? "", para: "proposta" };
    }
    return null;
  });
  await auditar(a, "oferta.registrada", "deal", dealId, { ofertaId: id, rodada: v.rodada });
  if (mudanca) await auditar(a, "negocio.funil", "deal", dealId, mudanca);
  return { id };
}

async function linhaVisivel(a: AcessoTenant, id: string) {
  if (!uuidValido(id)) return null;
  const [o] = await comTenant(a.tenant.id, (tx) => tx.select().from(oferta).where(eq(oferta.id, id)));
  if (!o) return null;
  const lista = await ofertasDoNegocio(a, o.dealId);
  const tela = lista?.ofertas.find((x) => x.id === id);
  // Existe, mas a pessoa não vê (ex.: oferta de outra compradora): auditoria registra a tentativa.
  if (!tela) await registrarAcessoNegado(a, "ofertas", "ver", { alvoId: id, dealId: o.dealId });
  return tela ? { o, tela } : null;
}

export async function editarOferta(
  acesso: Acesso | null,
  id: string,
  entrada: DadosOferta,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const v0 = await linhaVisivel(a, id);
  if (!v0) return { erro: "ofertas.erros.naoEncontrada" };
  if (!v0.tela.podeEditar) return { erro: "erros.acessoNegado" };
  const v = await validar(a, v0.o.dealId, entrada, id);
  if ("erro" in v) return v;
  if (v.d.anteriorId === id) return { erro: "ofertas.erros.anteriorInvalida", campo: "anteriorId" };
  // Lado comprador editando oferta do lado vendedor: mantém observações, rateio e lista de acesso.
  const oculto = v0.tela.internoOculto;
  const novas = colunas(v.d, v.rodada);
  await comTenant(a.tenant.id, async (tx) => {
    await tx
      .update(oferta)
      .set(
        oculto
          ? {
              ...novas,
              observacoes: v0.o.observacoes,
              rateio: v0.o.rateio,
              criterioRateio: v0.o.criterioRateio,
            }
          : novas,
      )
      .where(eq(oferta.id, id));
    if (!oculto) await gravarAcesso(tx, a.tenant.id, id, v.d);
  });
  await auditar(a, "oferta.editada", "deal", v0.o.dealId, { ofertaId: id });
  return { ok: true };
}

export async function excluirOferta(acesso: Acesso | null, id: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const v = await linhaVisivel(a, id);
  if (!v) return { erro: "ofertas.erros.naoEncontrada" };
  if (!v.tela.podeExcluir) return { erro: "erros.acessoNegado" };
  await comTenant(a.tenant.id, (tx) => tx.delete(oferta).where(eq(oferta.id, id)));
  await auditar(a, "oferta.excluida", "deal", v.o.dealId, { ofertaId: id });
  return { ok: true };
}

/** Percentuais das vendedoras no negócio e o critério (O4); só o lado vendedor com "Ofertas × editar". */
export async function salvarRateioDoNegocio(
  acesso: Acesso | null,
  dealId: string,
  dados: { percentuais: { empresaId: string; percentual: string }[]; criterio: string },
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const lista = await ofertasDoNegocio(a, dealId);
  if (!lista) return { erro: "ofertas.erros.naoEncontrada" };
  if (!lista.podeEditarRateio || !lista.rateioDoNegocio) return { erro: "erros.acessoNegado" };
  const conv = decimal(100, "ofertas.erros.percentualInvalido");
  const percentuais: { empresaId: string; percentual: string | null }[] = [];
  for (const p of dados.percentuais) {
    const r = conv.safeParse(p.percentual ?? "");
    if (!r.success) return { erro: "ofertas.erros.percentualInvalido" };
    percentuais.push({ empresaId: p.empresaId, percentual: r.data });
  }
  const ids = new Set(lista.rateioDoNegocio.map((v) => v.empresaId));
  if (!percentuais.every((p) => ids.has(p.empresaId))) return { erro: "ofertas.erros.rateioInvalido" };
  const preenchidos = percentuais.filter((p) => p.percentual !== null);
  if (preenchidos.length && !somaCem(preenchidos)) return { erro: "ofertas.erros.rateioInvalido" };
  await comTenant(a.tenant.id, async (tx) => {
    for (const p of percentuais)
      await tx
        .update(dealEmpresa)
        .set({ percentualRateio: p.percentual })
        .where(and(eq(dealEmpresa.dealId, dealId), eq(dealEmpresa.empresaId, p.empresaId)));
    await tx
      .update(deal)
      .set({
        criterioRateio:
          String(dados.criterio ?? "")
            .trim()
            .slice(0, 500) || null,
      })
      .where(eq(deal.id, dealId));
  });
  await auditar(a, "oferta.rateio_do_negocio", "deal", dealId);
  return { ok: true };
}

// --- Arquivos --------------------------------------------------------------------------------

export async function iniciarArquivoDaOferta(
  acesso: Acesso | null,
  ofertaId: string,
  dados: { nomeArquivo: string; tamanho: number },
): Promise<{ arquivoId: string; url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const v = await linhaVisivel(a, ofertaId);
  if (!v) return { erro: "ofertas.erros.naoEncontrada" };
  if (!v.tela.podeEditar) return { erro: "erros.acessoNegado" };
  const nome = String(dados.nomeArquivo ?? "")
    .trim()
    .slice(0, 200);
  if (!nome || !Number.isInteger(dados.tamanho) || dados.tamanho <= 0)
    return { erro: "documentos.erros.envioIncompleto" };
  if (dados.tamanho > TAMANHO_MAXIMO_DOCUMENTO) return { erro: "documentos.erros.grande" };
  const id = randomUUID();
  const chave = chaveDoArquivo(a.tenant.id, "ofertas", ofertaId, id);
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(ofertaArquivo).values({
      id,
      tenantId: a.tenant.id,
      ofertaId,
      nomeArquivo: nome,
      tamanho: dados.tamanho,
      chave,
      enviadoPor: a.usuario.id,
    }),
  );
  return { arquivoId: id, url: await gerarLinkDeEnvio(chave, "application/octet-stream") };
}

export async function concluirArquivoDaOferta(acesso: Acesso | null, arquivoId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  if (!uuidValido(arquivoId)) return { erro: "ofertas.erros.naoEncontrada" };
  const [x] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select()
      .from(ofertaArquivo)
      .where(and(eq(ofertaArquivo.id, arquivoId), eq(ofertaArquivo.enviadoPor, a.usuario.id))),
  );
  if (!x || x.situacao !== "enviando") return { erro: "ofertas.erros.naoEncontrada" };
  // A2: lê o envio da chave temporária; só os bytes verificados vão para a chave final.
  const conteudo = await lerEnvio(x.chave);
  const recusar = async (erro: string, bloquear = false) => {
    await descartarEnvio(x.chave);
    await comTenant(a.tenant.id, (tx) =>
      bloquear
        ? tx.update(ofertaArquivo).set({ situacao: "bloqueado" }).where(eq(ofertaArquivo.id, arquivoId))
        : tx.delete(ofertaArquivo).where(eq(ofertaArquivo.id, arquivoId)),
    );
    return { erro };
  };
  if (!conteudo || conteudo.length !== x.tamanho) return recusar("documentos.erros.envioIncompleto");
  const tipo = tipoDoDocumento(conteudo, x.nomeArquivo);
  if (!tipo) return recusar("documentos.erros.formato");
  if ((await verificarArquivo(conteudo)) === "bloqueado") return recusar("documentos.erros.bloqueado", true);
  await efetivarEnvio(x.chave, conteudo, tipo);
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(ofertaArquivo)
      .set({ situacao: "disponivel", tipoDeConteudo: tipo })
      .where(eq(ofertaArquivo.id, arquivoId)),
  );
  return { ok: true };
}

export async function linkDoArquivoDaOferta(
  acesso: Acesso | null,
  arquivoId: string,
): Promise<{ url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!uuidValido(arquivoId)) return { erro: "ofertas.erros.naoEncontrada" };
  const [x] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(ofertaArquivo).where(eq(ofertaArquivo.id, arquivoId)),
  );
  if (!x || x.situacao !== "disponivel") return { erro: "ofertas.erros.naoEncontrada" };
  const v = await linhaVisivel(a, x.ofertaId);
  if (!v) return { erro: "ofertas.erros.naoEncontrada" };
  await auditar(a, "oferta.arquivo_baixado", "deal", v.o.dealId, { ofertaId: x.ofertaId, arquivoId });
  return { url: await gerarLinkDeDownload(x.chave, x.nomeArquivo) };
}

// --- Oferta escolhida e Condições da oferta (pedido de 2026-11-23) ------------------------------

const paraCondicoes = (t: OfertaNaTela, rateio: RateioDaOferta[]): CondicoesDaOferta => ({
  compradoraId: t.compradoraId,
  compradora: t.compradora,
  instrumento: t.instrumento,
  data: t.data,
  enterpriseValue: t.enterpriseValue,
  equityValue: t.equityValue,
  parcelaVista: t.parcelaVista,
  parcelas: t.parcelas,
  earnout: t.earnout,
  earnoutValor: t.earnoutValor,
  retencao: t.retencao,
  retencaoValor: t.retencaoValor,
  condicoesPrecedentes: t.condicoesPrecedentes,
  garantiasCompradora: t.garantiasCompradora,
  garantiasVendedora: t.garantiasVendedora,
  correcaoParcelas: t.correcaoParcelas,
  condicoesTransicao: t.condicoesTransicao,
  exclusividade: t.exclusividade,
  naoConcorrencia: t.naoConcorrencia,
  observacoes: t.observacoes,
  rateio,
  criterioRateio: t.criterioRateio,
  termos: t.termos,
});

/**
 * Escolhe a oferta (lado vendedor com "Ofertas × editar"): ela fica marcada
 * como aceita (só uma por negócio), os atributos dela viram as Condições da
 * oferta do negócio (uma cópia ajustável e a original congelada) e a
 * compradora vai a "Escolhida" no funil, se a pessoa puder mexer no funil.
 * Escolher outra oferta troca as condições (a original passa a ser a nova).
 */
export async function aceitarOferta(
  acesso: Acesso | null,
  id: string,
): Promise<{ ok: true; funil: boolean } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const v = await linhaVisivel(a, id);
  if (!v) return { erro: "ofertas.erros.naoEncontrada" };
  const lista = await ofertasDoNegocio(a, v.o.dealId);
  if (!lista?.podeAceitar) return { erro: "erros.acessoNegado" };
  const rateio: RateioDaOferta[] = v.tela.rateio.map((r) => ({
    empresaId: r.empresaId,
    percentual: r.percentual,
  }));
  const condicoes = paraCondicoes(v.tela, rateio);
  await comTenant(a.tenant.id, async (tx) => {
    await tx
      .update(oferta)
      .set({ aceitaEm: null, aceitaPor: null })
      .where(and(eq(oferta.dealId, v.o.dealId), sql`${oferta.aceitaEm} is not null`));
    await tx.update(oferta).set({ aceitaEm: new Date(), aceitaPor: a.usuario.id }).where(eq(oferta.id, id));
    await tx
      .insert(condicoesDoNegocio)
      .values({
        tenantId: a.tenant.id,
        dealId: v.o.dealId,
        ofertaId: id,
        condicoes,
        original: condicoes,
        escolhidaPor: a.usuario.id,
      })
      .onConflictDoUpdate({
        target: [condicoesDoNegocio.tenantId, condicoesDoNegocio.dealId],
        set: {
          ofertaId: id,
          condicoes,
          original: condicoes,
          escolhidaPor: a.usuario.id,
          escolhidaEm: new Date(),
          atualizadoPor: null,
          atualizadoEm: new Date(),
        },
      });
  });
  await auditar(a, "oferta.aceita", "deal", v.o.dealId, { ofertaId: id, rodada: v.tela.rodada });
  // Funil: a compradora passa a "Escolhida" (sem descartar as outras: isso é decisão à parte).
  const empresas = await empresasDoNegocio(a, v.o.dealId);
  const linha = empresas.find((e) => e.compradora && e.empresaId === v.o.compradoraId);
  let funil = false;
  if (linha && linha.situacaoFunil !== "escolhida") {
    try {
      const r = await alterarSituacaoNoFunil(a, v.o.dealId, {
        dealEmpresaId: linha.id,
        situacao: "escolhida",
      });
      funil = "ok" in r;
    } catch {
      funil = false;
    }
  }
  return { ok: true, funil };
}

export type CondicoesNaTela = {
  ofertaId: string | null;
  /** "Compradora · rodada · data", para o título. */
  origem: string;
  condicoes: CondicoesDaOferta;
  original: CondicoesDaOferta;
  escolhidaEm: string;
  escolhidaPor: string | null;
  atualizadoEm: string;
  alterada: boolean;
  podeEditar: boolean;
  vendedoras: { id: string; nome: string }[];
  previsaoFechamento: string | null;
};

/** Condições da oferta escolhida, para quem vê aquela oferta (null se não há ou não vê). */
export async function condicoesDaOferta(
  acesso: Acesso | null,
  dealId: string,
): Promise<CondicoesNaTela | null> {
  const a = exigirTenant(acesso);
  if (!uuidValido(dealId)) return null;
  const [c] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ c: condicoesDoNegocio, quem: usuario.name })
      .from(condicoesDoNegocio)
      .leftJoin(usuario, eq(usuario.id, condicoesDoNegocio.escolhidaPor))
      .where(eq(condicoesDoNegocio.dealId, dealId)),
  );
  if (!c) return null;
  const lista = await ofertasDoNegocio(a, dealId);
  if (!lista) return null;
  const oferta = c.c.ofertaId ? lista.ofertas.find((o) => o.id === c.c.ofertaId) : null;
  // Quem não vê a oferta escolhida não vê as condições (sigilo entre compradoras).
  if (!oferta && !a.administrador) return null;
  const opcoes = await opcoesDaOferta(a, dealId);
  const br = (d: string) => d.split("-").reverse().join("/");
  // Condições são ajustadas pelo lado vendedor: observações e rateio não vão ao lado comprador.
  const internas = (x: CondicoesDaOferta): CondicoesDaOferta =>
    lista.ladoVendedor
      ? { ...x, rateio: lista.rateioDoNegocio ? x.rateio : [] }
      : { ...x, observacoes: null, rateio: [], criterioRateio: null };
  return {
    ofertaId: c.c.ofertaId,
    origem: `${c.c.original.compradora} · ${oferta ? `R${oferta.rodada} · ` : ""}${br(c.c.original.data)}`,
    condicoes: internas(c.c.condicoes),
    original: internas(c.c.original),
    escolhidaEm: c.c.escolhidaEm.toISOString(),
    escolhidaPor: c.quem,
    atualizadoEm: c.c.atualizadoEm.toISOString(),
    alterada: JSON.stringify(c.c.condicoes) !== JSON.stringify(c.c.original),
    podeEditar: lista.podeAceitar,
    vendedoras: opcoes?.vendedoras ?? [],
    previsaoFechamento: lista.previsaoFechamento,
  };
}

const DadosDasCondicoes = DadosOferta.omit({
  compradoraId: true,
  anteriorId: true,
  data: true,
  validade: true,
  perfis: true,
  usuarios: true,
});
export type DadosDasCondicoes = z.input<typeof DadosDasCondicoes>;

/** Ajusta as Condições da oferta (a original continua como estava na escolha). */
export async function salvarCondicoesDaOferta(
  acesso: Acesso | null,
  dealId: string,
  entrada: DadosDasCondicoes,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const atual = await condicoesDaOferta(a, dealId);
  if (!atual) return { erro: "ofertas.erros.naoEncontrada" };
  if (!atual.podeEditar) return { erro: "erros.acessoNegado" };
  const r = DadosDasCondicoes.safeParse(entrada);
  if (!r.success) {
    const i = r.error.issues[0];
    return {
      erro: i.message.startsWith("ofertas.") ? i.message : "ofertas.erros.dadosInvalidos",
      campo: String(i.path[0] ?? ""),
    };
  }
  const d = r.data;
  if (d.parcelas.some((p) => !p.valor || (!p.data && !p.meses)))
    return { erro: "ofertas.erros.parcelaIncompleta", campo: "parcelas" };
  const rateio = d.rateio.filter((x) => x.percentual !== null) as RateioDaOferta[];
  const vendedoras = new Set(atual.vendedoras.map((v) => v.id));
  if (rateio.length && (!rateio.every((x) => vendedoras.has(x.empresaId)) || !somaCem(rateio)))
    return { erro: "ofertas.erros.rateioInvalido", campo: "rateio" };
  const condicoes: CondicoesDaOferta = {
    ...atual.condicoes,
    instrumento: d.instrumento,
    enterpriseValue: d.enterpriseValue,
    equityValue: d.equityValue,
    parcelaVista: d.parcelaVista,
    parcelas: d.parcelas.map((p) =>
      p.meses ? { valor: p.valor!, data: "", meses: p.meses } : { valor: p.valor!, data: p.data! },
    ),
    earnout: d.earnout || null,
    earnoutValor: d.earnoutValor,
    retencao: d.retencao || null,
    retencaoValor: d.retencaoValor,
    condicoesPrecedentes: d.condicoesPrecedentes || null,
    garantiasCompradora: d.garantiasCompradora || null,
    garantiasVendedora: d.garantiasVendedora || null,
    correcaoParcelas: d.correcaoParcelas || null,
    condicoesTransicao: d.condicoesTransicao || null,
    exclusividade: d.exclusividade || null,
    naoConcorrencia: d.naoConcorrencia || null,
    observacoes: d.observacoes || null,
    rateio,
    criterioRateio: rateio.length ? d.criterioRateio || null : null,
    termos: termosParaGravar(d.termos),
  };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(condicoesDoNegocio)
      .set({ condicoes, atualizadoPor: a.usuario.id, atualizadoEm: new Date() })
      .where(eq(condicoesDoNegocio.dealId, dealId)),
  );
  await auditar(a, "negocio.condicoes_editadas", "deal", dealId);
  return { ok: true };
}
export type { CondicoesDaOferta, TermosDaOferta } from "@/server/db/esquema";

// --- Documento do data room ligado à oferta (2026-11-30) ------------------------------------------

/** Negócio e lista de acesso de uma oferta que a pessoa vê (para gravar documentos com o mesmo sigilo). */
export async function acessoDaOferta(
  acesso: Acesso | null,
  ofertaId: string,
): Promise<{
  dealId: string;
  compradora: string;
  perfis: string[];
  usuarios: string[];
  podeEditar: boolean;
} | null> {
  const a = exigirTenant(acesso);
  const v = await linhaVisivel(a, ofertaId);
  if (!v) return null;
  // Uso interno (o documento herda o sigilo): a lista completa, mesmo quando a pessoa não a vê.
  const lista = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: ofertaAcesso.perfilId, usuarioId: ofertaAcesso.usuarioId })
      .from(ofertaAcesso)
      .where(eq(ofertaAcesso.ofertaId, ofertaId)),
  );
  return {
    dealId: v.o.dealId,
    compradora: v.tela.compradora,
    perfis: lista.flatMap((x) => (x.perfilId ? [x.perfilId] : [])),
    usuarios: lista.flatMap((x) => (x.usuarioId ? [x.usuarioId] : [])),
    podeEditar: v.tela.podeEditar,
  };
}

/**
 * Liga uma versão do data room à oferta como arquivo dela (carta importada
 * ou documento gerado): o arquivo é o mesmo da versão, que já passou pelo
 * antivírus. Auditado.
 */
export async function ligarDocumentoAOferta(
  acesso: Acesso | null,
  ofertaId: string,
  versaoId: string,
): Promise<{ arquivoId: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const v = await linhaVisivel(a, ofertaId);
  if (!v) return { erro: "ofertas.erros.naoEncontrada" };
  if (!uuidValido(versaoId)) return { erro: "documentos.erros.naoEncontrado" };
  const [d] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(documentoVersao).where(eq(documentoVersao.id, versaoId)),
  );
  if (!d || d.situacao !== "disponivel") return { erro: "documentos.erros.naoEncontrado" };
  const id = randomUUID();
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(ofertaArquivo).values({
      id,
      tenantId: a.tenant.id,
      ofertaId,
      nomeArquivo: d.nomeArquivo,
      tamanho: d.tamanho,
      tipoDeConteudo: d.tipoDeConteudo,
      chave: d.chave,
      situacao: "disponivel",
      enviadoPor: a.usuario.id,
      documentoVersaoId: versaoId,
    }),
  );
  await auditar(a, "oferta.documento_ligado", "deal", v.o.dealId, { ofertaId, versaoId });
  return { arquivoId: id };
}

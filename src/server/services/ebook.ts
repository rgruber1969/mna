import { and, asc, desc, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import { z } from "zod";
import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import { estaLigada } from "@/config/funcionalidades";
import { pdfDeTexto } from "@/server/arquivos/pdf-simples";
import { pdfDoMaterial } from "@/server/arquivos/pdf-material";
import { marcaParaEmail } from "./marca";
import { resultadoDoValuation, VALUATION_DE_EXEMPLO } from "@/config/valuation";
import { comTenant } from "@/server/db/cliente";
import { chaveDoArquivo, gravarArquivo } from "@/server/arquivos/armazenamento";
import {
  categoriaDocumento,
  documento,
  documentoOcr,
  documentoVersao,
  vinculoTenant,
  versaoAcesso,
  deal,
  ebookComentario,
  ebookVersao,
  participacaoDeal,
  dealEmpresa,
  papelEmpresa,
  vinculoPessoaEmpresa,
  pessoa,
  usuario,
  tipoOperacao,
  empresa,
  type IdentidadeDoEbook,
  type MaterialDoEbook,
  type SituacaoDoEbook,
} from "@/server/db/esquema";
import { acessoDeOutraPessoa, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { alcadaDeLiberacao } from "./liberacao-ao-comprador";
import { auditar } from "./empresas";
import {
  compradoraDaEmpresa,
  empresasDoNegocio,
  ladoDaParticipacao,
  negocioFechado,
  nomeVisivel,
  visaoDoNegocio,
  type EmpresaNoNegocio,
} from "./negocios";
import { notificar } from "./notificacoes";
import { propostaDeOnePager } from "./resumos";
import { termosDoNegocio } from "./anonimizacoes";
import { iaAtiva, type ChamadaDaIa, type SemIa } from "./assistente-ia";
import { proporOnePagerComIa, type NomesDoNegocio } from "./onepager-ia";
import { concluirEnvio, dataRoomDoNegocio, excluirVersao, iniciarEnvio, linkDeDownload } from "./documentos";
import { AcessoNegado } from "./acesso";
import type { Acao } from "./permissoes/catalogo";
import { pode, registrarAcessoNegado, registrarSeExistir } from "./permissoes/verificador";
import { valuationsDoNegocio } from "./valuations";
import { itensEnviaveis } from "./envios-externos";

/**
 * E-book e OnePager (item 19; dominio.md, "E-book e OnePager"): o fluxo de
 * situações é real (versões numeradas por material, comentários, aprovação e
 * liberação ao comprador, com permissões, auditoria e aviso no sino). Cada
 * versão é uma **versão de documento do data room** (decisão de 2026-11-24),
 * na categoria do material ("E-book teaser" etc.): antivírus, busca, lista de
 * acesso e downloads auditados valem para ela. Sem arquivo enviado
 * (demonstração), a versão recebe um PDF de exemplo montado na hora. Liberar
 * ao comprador dá às pessoas do lado comprador acesso àquela versão no data
 * room; o e-mail ao comprador ainda não é enviado.
 *
 * - Quatro materiais por negócio: e-book teaser e completo, OnePager teaser
 *   e completo.
 * - Situações: em revisão (o advisor criou; a vendedora comenta) → aprovada
 *   (quem tem "aprovar") → disponível ao comprador (quem tem "liberar").
 * - Lado vendedor (e administradores) vê todas as versões; lado comprador só
 *   as disponíveis, e os materiais completos só depois do NDA da sua
 *   compradora (situação no funil NDA, proposta ou escolhida).
 */

export const MATERIAIS: MaterialDoEbook[] = [
  "ebook_teaser",
  "ebook_completo",
  "onepager_teaser",
  "onepager_completo",
];
export const IDENTIDADES: IdentidadeDoEbook[] = ["tenant", "vendedora", "advisor", "combinada"];

type Resultado = { ok: true } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;
const DEPOIS_DO_NDA = new Set(["nda", "proposta", "escolhida"]);
const desligada = { erro: "ebook.erros.funcionalidadeDesligada" } as const;

/** Lado comprador: vê materiais completos se alguma das suas compradoras já assinou o NDA. */
function compradorPassouDoNda(empresas: EmpresaNoNegocio[], compradoras: Set<string>) {
  return empresas.some((e) => compradoras.has(e.empresaId) && DEPOIS_DO_NDA.has(e.situacaoFunil ?? ""));
}

async function contexto(a: AcessoTenant, dealId: string) {
  if (!uuidValido(dealId) || !estaLigada("ebook")) return null;
  const acoes: Acao[] = ["ver", "criar", "excluir", "baixar", "comentar", "aprovar", "liberar"];
  const permitidas = new Set<Acao>();
  for (const acao of acoes) if (await pode(a, "ebook", acao, { dealId })) permitidas.add(acao);
  if (!a.administrador && !permitidas.has("ver")) return null;
  const [{ visao }, empresas, fechado] = await Promise.all([
    visaoDoNegocio(a, dealId),
    empresasDoNegocio(a, dealId),
    negocioFechado(a, dealId),
  ]);
  const vendedor = a.administrador || visao.lados.has("vendedor");
  const completos = vendedor || compradorPassouDoNda(empresas, visao.minhasCompradoras);
  return {
    vendedor,
    empresas,
    fechado: Boolean(fechado),
    /** Ações de quem monta e revisa: só o lado vendedor (e administradores). */
    pode: (acao: Acao) => vendedor && (a.administrador || permitidas.has(acao)),
    /** Lado comprador: só as versões liberadas à sua compradora (2026-12-01). */
    ve: (v: { material: MaterialDoEbook; situacao: SituacaoDoEbook; compradoras: string[] }) =>
      vendedor ||
      (v.situacao === "disponivel" &&
        v.compradoras.some((c) => visao.minhasCompradoras.has(c)) &&
        (completos || v.material.endsWith("_teaser"))),
  };
}
type Ctx = NonNullable<Awaited<ReturnType<typeof contexto>>>;

// --- Consulta --------------------------------------------------------------------------------

export type VersaoDoEbook = {
  id: string;
  material: MaterialDoEbook;
  numero: number;
  situacao: SituacaoDoEbook;
  identidade: IdentidadeDoEbook;
  incluiValuation: boolean;
  observacoes: string | null;
  criadoPor: string | null;
  criadoEm: string;
  aprovadoPor: string | null;
  aprovadoEm: string | null;
  liberadoPor: string | null;
  liberadoEm: string | null;
  /** Lado vendedor: compradoras que podem receber a versão e se já a receberam. */
  compradoras: { id: string; nome: string; liberada: boolean }[];
  comentarios: { id: string; autor: string | null; texto: string; criadoEm: string }[];
  podeComentar: boolean;
  podeAprovar: boolean;
  podeLiberar: boolean;
  /**
   * Liberação com alçada (2026-12-08): "pendente" = aguarda um aprovador (com as compradoras
   * pedidas); "recusada" = o último pedido foi recusado. Só o lado vendedor vê.
   */
  liberacao: { situacao: "pendente" | "recusada"; compradoras: string[]; pedidaPor: string | null } | null;
  /** Tem alçada e pode aprovar ou recusar o pedido pendente. */
  podeDecidirLiberacao: boolean;
  podeExcluir: boolean;
  /** Versão do arquivo no data room (para visualizar na tela); vazio nas versões antigas de demonstração. */
  documentoVersaoId: string | null;
  /**
   * Situação do arquivo no data room: "anonimizacao" = citou clientes de uma
   * anonimização e espera a revisão de quem enviou; "verificando" = antivírus.
   * Só "disponivel" abre e pode ser liberado ao comprador.
   */
  arquivo: string | null;
  dealId: string;
  /** Montada no sistema (tem seções): pode sair em PPTX e em página web. */
  temConteudo: boolean;
  /** Gerada de template em Word: pode editar no navegador (o PDF é gerado de novo). */
  temWord: boolean;
  /** Seções da versão montada (lado vendedor), para editar ou partir dela numa nova versão. */
  conteudo: { secoes: { titulo: string; texto: string }[]; valuationId: string | null } | null;
  /** Pode editar a própria versão (montada, em revisão, sem download por outros). */
  podeEditar: boolean;
  /** Link privado da página web ativo até esta data (lado vendedor). */
  linkAtivoAte: string | null;
  podeCriarLink: boolean;
  /** Liberada e com arquivo no data room: pode ir num envio para fora (documentos × enviar para fora). */
  podeEnviarFora: boolean;
  /** Pode baixar (e visualizar na tela) o PDF: lado vendedor com "baixar"; comprador, o que vê. */
  podeBaixar: boolean;
};

export type EbookDoNegocio = {
  vendedor: boolean;
  podeCriar: boolean;
  /** "Gerar com IA" no OnePager teaser: pode criar, IA ligada no tenant e chave configurada. */
  iaNoOnePager: boolean;
  materiais: { material: MaterialDoEbook; versoes: VersaoDoEbook[] }[];
};

const nomeDe = (id: string | null, nomes: Map<string, string>) => (id ? (nomes.get(id) ?? null) : null);

/** Situação das versões do data room ligadas às versões do material. */
async function situacaoDosArquivos(a: AcessoTenant, ids: (string | null)[]) {
  const validos = ids.filter((x): x is string => Boolean(x));
  if (!validos.length) return new Map<string, string>();
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: documentoVersao.id, situacao: documentoVersao.situacao })
      .from(documentoVersao)
      .where(inArray(documentoVersao.id, validos)),
  );
  return new Map(linhas.map((l) => [l.id, l.situacao]));
}

/** Erro claro quando o arquivo ainda não está disponível no data room. */
async function arquivoIndisponivel(
  a: AcessoTenant,
  documentoVersaoId: string,
): Promise<ErroDeServico | null> {
  const s = (await situacaoDosArquivos(a, [documentoVersaoId])).get(documentoVersaoId);
  if (s === "disponivel") return null;
  if (s === "anonimizacao") return { erro: "ebook.erros.arquivoEmAnonimizacao" };
  if (s === "bloqueado") return { erro: "ebook.erros.arquivoBloqueado" };
  return { erro: "ebook.erros.arquivoEmVerificacao" };
}

/** Compradoras do negócio que podem receber o material (o completo, só depois do NDA). */
function compradorasQuePodemReceber(empresas: EmpresaNoNegocio[], material: MaterialDoEbook) {
  return empresas
    .filter(
      (e) =>
        e.compradora &&
        e.situacaoFunil !== "descartada" &&
        (material.endsWith("_teaser") || DEPOIS_DO_NDA.has(e.situacaoFunil ?? "")),
    )
    .map((e) => e.empresaId);
}

async function nomesDeCompradoras(a: AcessoTenant, empresas: EmpresaNoNegocio[]) {
  const ids = empresas.filter((e) => e.compradora).map((e) => e.empresaId);
  if (!ids.length) return new Map<string, string>();
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        id: empresa.id,
        nome: sql<string>`coalesce(${empresa.nomeFantasia}, ${empresa.razaoSocial})`,
      })
      .from(empresa)
      .where(inArray(empresa.id, ids)),
  );
  return new Map(linhas.map((l) => [l.id, l.nome]));
}

export async function ebookDoNegocio(acesso: Acesso | null, dealId: string): Promise<EbookDoNegocio | null> {
  const a = exigirTenant(acesso);
  const ctx = await contexto(a, dealId);
  if (!ctx) return null;
  const linhas = (
    await comTenant(a.tenant.id, (tx) =>
      tx
        .select()
        .from(ebookVersao)
        .where(eq(ebookVersao.dealId, dealId))
        .orderBy(asc(ebookVersao.material), desc(ebookVersao.numero)),
    )
  ).filter((v) => ctx.ve(v));
  const ids = linhas.map((v) => v.id);
  const arquivos = await situacaoDosArquivos(
    a,
    linhas.map((v) => v.documentoVersaoId),
  );
  const comentarios = ids.length
    ? await comTenant(a.tenant.id, (tx) =>
        tx
          .select()
          .from(ebookComentario)
          .where(inArray(ebookComentario.versaoId, ids))
          .orderBy(asc(ebookComentario.criadoEm)),
      )
    : [];
  const pessoas = [
    ...new Set(
      [
        ...linhas.flatMap((v) => [v.criadoPor, v.aprovadoPor, v.liberadoPor, v.liberacaoPedidaPor]),
        ...comentarios.map((c) => c.autorId),
      ].filter((x): x is string => Boolean(x)),
    ),
  ];
  const nomes = new Map(
    pessoas.length
      ? (
          await comTenant(a.tenant.id, (tx) =>
            tx
              .select({ id: usuario.id, nome: usuario.name })
              .from(usuario)
              .where(inArray(usuario.id, pessoas)),
          )
        ).map((u) => [u.id, u.nome])
      : [],
  );
  const aberto = !ctx.fechado;
  // Lado comprador: quem criou, aprovou e liberou (lado vendedor) aparece como "Lado vendedor".
  const rotulo = ctx.vendedor ? "" : (await tradutor())("documentos.ladoVendedor");
  const quem = (id: string | null) => (ctx.vendedor ? nomeDe(id, nomes) : id ? rotulo : null);
  const nomesDasCompradoras = ctx.vendedor
    ? await nomesDeCompradoras(a, ctx.empresas)
    : new Map<string, string>();
  // Envio para fora (2026-12-02): só o lado vendedor, só versão liberada e com arquivo disponível.
  const enviaveis =
    aberto && ctx.vendedor && linhas.some((v) => v.situacao === "disponivel" && v.documentoVersaoId)
      ? new Set((await itensEnviaveis(a, dealId)).map((i) => i.versaoId))
      : new Set<string>();
  const alcada = ctx.vendedor && aberto ? await alcadaDeLiberacao(a) : null;
  const versoes: VersaoDoEbook[] = linhas.map((v) => ({
    id: v.id,
    material: v.material,
    numero: v.numero,
    situacao: v.situacao,
    identidade: v.identidade,
    incluiValuation: v.incluiValuation,
    observacoes: ctx.vendedor ? v.observacoes : null,
    criadoPor: quem(v.criadoPor),
    criadoEm: v.criadoEm.toISOString(),
    aprovadoPor: quem(v.aprovadoPor),
    aprovadoEm: v.aprovadoEm?.toISOString() ?? null,
    liberadoPor: quem(v.liberadoPor),
    liberadoEm: v.liberadoEm?.toISOString() ?? null,
    compradoras: ctx.vendedor
      ? compradorasQuePodemReceber(ctx.empresas, v.material).map((id) => ({
          id,
          nome: nomesDasCompradoras.get(id) ?? "—",
          liberada: v.compradoras.includes(id),
        }))
      : [],
    // Comentários são da revisão interna (lado vendedor).
    comentarios: ctx.vendedor
      ? comentarios
          .filter((c) => c.versaoId === v.id)
          .map((c) => ({
            id: c.id,
            autor: nomeDe(c.autorId, nomes),
            texto: c.texto,
            criadoEm: c.criadoEm.toISOString(),
          }))
      : [],
    podeComentar: aberto && v.situacao === "em_revisao" && ctx.pode("comentar"),
    podeAprovar: aberto && v.situacao === "em_revisao" && ctx.pode("aprovar"),
    // Liberar (de novo) enquanto houver compradora que pode receber e ainda não recebeu.
    liberacao:
      ctx.vendedor && v.liberacaoSituacao
        ? {
            situacao: v.liberacaoSituacao,
            compradoras: (v.liberacaoPedida ?? []).map((c) => nomesDasCompradoras.get(c) ?? "—"),
            pedidaPor: nomeDe(v.liberacaoPedidaPor, nomes),
          }
        : null,
    podeDecidirLiberacao:
      v.liberacaoSituacao === "pendente" &&
      alcada !== null &&
      (v.liberacaoPedidaPor !== a.usuario.id || alcada === "simples"),
    podeLiberar:
      aberto &&
      v.liberacaoSituacao !== "pendente" &&
      (v.situacao === "aprovada" ||
        (v.situacao === "disponivel" &&
          compradorasQuePodemReceber(ctx.empresas, v.material).some((c) => !v.compradoras.includes(c)))) &&
      ctx.pode("liberar") &&
      (!v.documentoVersaoId || arquivos.get(v.documentoVersaoId) === "disponivel"),
    podeExcluir: aberto && v.situacao === "em_revisao" && ctx.pode("excluir"),
    documentoVersaoId: v.documentoVersaoId,
    dealId: v.dealId,
    arquivo: v.documentoVersaoId ? (arquivos.get(v.documentoVersaoId) ?? null) : null,
    temConteudo: Boolean(v.conteudo),
    temWord: ctx.vendedor && Boolean(v.docxChave),
    conteudo:
      ctx.vendedor && v.conteudo
        ? { secoes: v.conteudo.secoes, valuationId: v.conteudo.valuationId ?? null }
        : null,
    podeEditar: aberto && v.situacao === "em_revisao" && Boolean(v.conteudo) && ctx.pode("criar"),
    linkAtivoAte:
      ctx.vendedor && v.linkExpiraEm && v.linkExpiraEm > new Date() ? v.linkExpiraEm.toISOString() : null,
    podeCriarLink: aberto && v.situacao === "disponivel" && Boolean(v.conteudo) && ctx.pode("liberar"),
    podeEnviarFora: Boolean(v.documentoVersaoId && enviaveis.has(v.documentoVersaoId)),
    podeBaixar: !ctx.vendedor || ctx.pode("baixar"),
  }));
  return {
    vendedor: ctx.vendedor,
    podeCriar: aberto && ctx.pode("criar"),
    iaNoOnePager: aberto && ctx.pode("criar") && (await iaAtiva(a)),
    materiais: MATERIAIS.map((material) => ({
      material,
      versoes: versoes.filter((v) => v.material === material),
    })).filter((m) => ctx.vendedor || m.versoes.length > 0),
  };
}

// --- Fluxo -----------------------------------------------------------------------------------

const DadosVersao = z.object({
  material: z.enum(MATERIAIS as [MaterialDoEbook, ...MaterialDoEbook[]], {
    error: "ebook.erros.materialInvalido",
  }),
  identidade: z
    .enum(IDENTIDADES as [IdentidadeDoEbook, ...IdentidadeDoEbook[]], {
      error: "ebook.erros.identidadeInvalida",
    })
    .default("tenant"),
  incluiValuation: z.boolean().default(false),
  observacoes: z.string().trim().max(2000, "ebook.erros.observacoesLongas").default(""),
  /**
   * Conteúdo montado no sistema (item 7 da V2): seções editáveis e, se marcado
   * "inclui valuation", o valuation do negócio de onde vêm os números.
   */
  conteudo: z
    .object({
      secoes: z
        .array(
          z.object({
            titulo: z.string().trim().min(1, "ebook.erros.secaoSemTitulo").max(120, "ebook.erros.secaoLonga"),
            texto: z.string().max(8000, "ebook.erros.secaoLonga"),
          }),
        )
        .min(1, "ebook.erros.semSecoes")
        .max(30, "ebook.erros.secaoLonga"),
      valuationId: z.string().nullable().optional(),
    })
    .optional(),
  /** Arquivo que o navegador vai enviar (PDF); sem ele, a versão recebe o PDF de exemplo. */
  arquivo: z
    .object({ nomeArquivo: z.string().trim().min(1).max(200), tamanho: z.number().int().positive() })
    .optional(),
});
export type DadosVersaoDoEbook = z.input<typeof DadosVersao>;

/** Documento do material no negócio (o primeiro da categoria), para a nova versão entrar nele. */
async function documentoDoMaterial(a: AcessoTenant, dealId: string, material: MaterialDoEbook) {
  return comTenant(a.tenant.id, async (tx) => {
    const [cat] = await tx
      .select({ id: categoriaDocumento.id })
      .from(categoriaDocumento)
      .where(eq(categoriaDocumento.padrao, material));
    const [doc] = cat
      ? await tx
          .select({ id: documento.id })
          .from(documento)
          .where(and(eq(documento.dealId, dealId), eq(documento.categoriaId, cat.id)))
          .orderBy(asc(documento.criadoEm))
          .limit(1)
      : [];
    return { categoriaId: cat?.id ?? null, documentoId: doc?.id ?? null };
  });
}

/**
 * Nova versão de um material (lado vendedor, "E-book × criar"): número
 * seguinte, em revisão, gravada como nova versão do documento do material no
 * data room (lista de acesso: o lado de quem cria). Com `arquivo`, devolve o
 * link para o navegador enviar o PDF (depois, `concluirVersaoDoEbook`); sem
 * ele, grava o PDF de exemplo e já conclui.
 */
export async function criarVersaoDoEbook(
  acesso: Acesso | null,
  dealId: string,
  dados: DadosVersaoDoEbook,
  /** PDF já pronto (gerado de template e convertido pelo servidor de edição, 2026-11-30). */
  pdfPronto?: { nome: string; conteudo: Uint8Array },
): Promise<{ id: string; numero: number; url?: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("ebook")) return desligada;
  const ctx = await contexto(a, dealId);
  if (!ctx) return { erro: "ebook.erros.naoEncontrado" };
  if (ctx.fechado) return { erro: "ebook.erros.negocioFechado" };
  if (!ctx.pode("criar")) return { erro: "ebook.erros.semPermissao" };
  const p = DadosVersao.safeParse(dados);
  if (!p.success) return { erro: p.error.issues[0].message };
  const d = p.data;
  if (d.arquivo && !d.arquivo.nomeArquivo.toLowerCase().endsWith(".pdf"))
    return { erro: "ebook.erros.soPdf" };
  const [{ ultimo }] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ ultimo: max(ebookVersao.numero) })
      .from(ebookVersao)
      .where(and(eq(ebookVersao.dealId, dealId), eq(ebookVersao.material, d.material))),
  );
  const numero = (ultimo ?? 0) + 1;
  const tr = await tradutor();
  const { categoriaId, documentoId } = await documentoDoMaterial(a, dealId, d.material);
  const exemplo = pdfPronto
    ? pdfPronto
    : d.arquivo
      ? null
      : d.conteudo
        ? await montarPdfDoConteudo(a, { ...d, conteudo: d.conteudo, numero, dealId })
        : await montarPdfDeExemplo(a, { ...d, numero, dealId });
  const dr = await dataRoomDoNegocio(a, dealId).catch(() => null);
  let envio;
  try {
    envio = await iniciarEnvio(a, dealId, {
      documentoId: documentoId ?? undefined,
      titulo: tr(`ebook.materiais.${d.material}`),
      categoriaId: categoriaId ?? undefined,
      nomeArquivo: d.arquivo?.nomeArquivo ?? exemplo!.nome,
      tamanho: d.arquivo?.tamanho ?? exemplo!.conteudo.length,
      comentario: [tr("ebook.versao", { numero }), d.observacoes].filter(Boolean).join(" · "),
      usuarios: dr?.meuLado ?? [],
    });
  } catch (e) {
    if (e instanceof AcessoNegado) return { erro: "ebook.erros.semPermissaoDocumentos" };
    throw e;
  }
  if ("erro" in envio) return envio;
  const criada = await comTenant(a.tenant.id, async (tx) => {
    const [v] = await tx
      .insert(ebookVersao)
      .values({
        tenantId: a.tenant.id,
        dealId,
        material: d.material,
        numero,
        identidade: d.identidade,
        incluiValuation: d.incluiValuation,
        observacoes: d.observacoes || null,
        conteudo:
          d.conteudo && !d.arquivo
            ? { secoes: d.conteudo.secoes, valuationId: d.conteudo.valuationId ?? null }
            : null,
        criadoPor: a.usuario.id,
        documentoVersaoId: envio.versaoId,
      })
      .returning({ id: ebookVersao.id, numero: ebookVersao.numero });
    return v;
  });
  if (exemplo) {
    // Demonstração: o servidor grava o PDF de exemplo e conclui o envio (antivírus, texto para a busca).
    await gravarArquivo(
      chaveDoArquivo(a.tenant.id, "documentos", dealId, envio.versaoId),
      exemplo.conteudo,
      "application/pdf",
    );
    const r = await concluirEnvio(a, envio.versaoId);
    if ("erro" in r) {
      await comTenant(a.tenant.id, (tx) => tx.delete(ebookVersao).where(eq(ebookVersao.id, criada.id)));
      return r;
    }
  }
  await auditar(a, "ebook.versao_criada", "deal", dealId, { material: d.material, numero: criada.numero });
  return exemplo ? criada : { ...criada, url: envio.url };
}

/**
 * Edita a própria versão (2026-11-29): só versão montada no sistema e ainda
 * "Em revisão" (ninguém aprovou nem recebeu). Gera o PDF de novo, envia como
 * nova versão do arquivo no data room (antivírus, anonimização e busca de
 * sempre), aponta a versão do material para ela e remove a anterior quando
 * ninguém mais a baixou. Depois de aprovada ou liberada, só "nova versão".
 */
export async function editarVersaoDoEbook(
  acesso: Acesso | null,
  versaoId: string,
  dados: { conteudo: unknown; observacoes?: string },
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const r = await exigirVersao(a, versaoId, "criar", "em_revisao");
  if ("erro" in r) return r;
  const { v } = r;
  if (!v.conteudo) return { erro: "ebook.erros.semConteudo" };
  const p = DadosVersao.pick({ conteudo: true, observacoes: true }).safeParse({
    conteudo: dados.conteudo,
    observacoes: dados.observacoes ?? v.observacoes ?? "",
  });
  if (!p.success || !p.data.conteudo)
    return { erro: p.success ? "ebook.erros.semSecoes" : p.error.issues[0].message };
  const conteudo = { secoes: p.data.conteudo.secoes, valuationId: p.data.conteudo.valuationId ?? null };
  const pdf = await montarPdfDoConteudo(a, { ...v, conteudo });
  const tr = await tradutor();
  const anterior = v.documentoVersaoId;
  const [doc] = anterior
    ? await comTenant(a.tenant.id, (tx) =>
        tx
          .select({ documentoId: documentoVersao.documentoId })
          .from(documentoVersao)
          .where(eq(documentoVersao.id, anterior)),
      )
    : [];
  const dr = await dataRoomDoNegocio(a, v.dealId).catch(() => null);
  let envio;
  try {
    envio = await iniciarEnvio(a, v.dealId, {
      documentoId: doc?.documentoId,
      titulo: tr(`ebook.materiais.${v.material}`),
      nomeArquivo: pdf.nome,
      tamanho: pdf.conteudo.length,
      comentario: tr("ebook.versaoEditada", { numero: v.numero }),
      usuarios: dr?.meuLado ?? [],
    });
  } catch (e) {
    if (e instanceof AcessoNegado) return { erro: "ebook.erros.semPermissaoDocumentos" };
    throw e;
  }
  if ("erro" in envio) return envio;
  await gravarArquivo(
    chaveDoArquivo(a.tenant.id, "documentos", v.dealId, envio.versaoId),
    pdf.conteudo,
    "application/pdf",
  );
  const fim = await concluirEnvio(a, envio.versaoId);
  if ("erro" in fim) return fim;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(ebookVersao)
      .set({ conteudo, documentoVersaoId: envio.versaoId, observacoes: p.data.observacoes || null })
      .where(eq(ebookVersao.id, versaoId)),
  );
  // A versão anterior do arquivo sai do data room quando ninguém mais a baixou (regra de exclusão de sempre).
  if (anterior) await excluirVersao(a, anterior, true).catch(() => null);
  await auditar(a, "ebook.versao_editada", "deal", v.dealId, { material: v.material, numero: v.numero });
  return { ok: true };
}

/** Depois que o navegador enviou o arquivo: conclui a versão de documento (ou desfaz a versão do e-book). */
export async function concluirVersaoDoEbook(acesso: Acesso | null, versaoId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  if (!uuidValido(versaoId)) return { erro: "ebook.erros.naoEncontrado" };
  const [v] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(ebookVersao).where(eq(ebookVersao.id, versaoId)),
  );
  if (!v || v.criadoPor !== a.usuario.id || !v.documentoVersaoId)
    return { erro: "ebook.erros.naoEncontrado" };
  const r = await concluirEnvio(a, v.documentoVersaoId);
  if ("erro" in r) {
    await comTenant(a.tenant.id, (tx) => tx.delete(ebookVersao).where(eq(ebookVersao.id, versaoId)));
    return r;
  }
  return { ok: true };
}

/** Carrega a versão e o contexto do negócio dela (null se a pessoa não a vê). */
export async function versaoVisivel(a: AcessoTenant, versaoId: string) {
  if (!uuidValido(versaoId)) return null;
  const [v] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(ebookVersao).where(eq(ebookVersao.id, versaoId)),
  );
  if (!v) return null;
  const ctx = await contexto(a, v.dealId);
  if (!ctx || !ctx.ve(v)) return null;
  return { v, ctx };
}

async function exigirVersao(
  a: AcessoTenant,
  versaoId: string,
  acao: Acao,
  situacao: SituacaoDoEbook,
): Promise<{ v: typeof ebookVersao.$inferSelect; ctx: Ctx } | ErroDeServico> {
  if (!estaLigada("ebook")) return desligada;
  const r = await versaoVisivel(a, versaoId);
  if (!r) return { erro: "ebook.erros.naoEncontrado" };
  if (r.ctx.fechado) return { erro: "ebook.erros.negocioFechado" };
  if (!r.ctx.pode(acao)) return { erro: "ebook.erros.semPermissao" };
  if (r.v.situacao !== situacao) return { erro: "ebook.erros.situacaoNaoPermite" };
  return r;
}

/** Comentário da revisão (versão em revisão; "E-book × comentar"). */
export async function comentarVersaoDoEbook(
  acesso: Acesso | null,
  versaoId: string,
  texto: string,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const limpo = texto.trim();
  if (limpo.length < 2) return { erro: "ebook.erros.comentarioVazio" };
  if (limpo.length > 4000) return { erro: "ebook.erros.comentarioLongo" };
  const r = await exigirVersao(a, versaoId, "comentar", "em_revisao");
  if ("erro" in r) return r;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .insert(ebookComentario)
      .values({ tenantId: a.tenant.id, versaoId, autorId: a.usuario.id, texto: limpo }),
  );
  await auditar(a, "ebook.comentado", "deal", r.v.dealId, { material: r.v.material, numero: r.v.numero });
  return { ok: true };
}

/** Aprovação da versão ("E-book × aprovar"; em geral a vendedora). */
export async function aprovarVersaoDoEbook(acesso: Acesso | null, versaoId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const r = await exigirVersao(a, versaoId, "aprovar", "em_revisao");
  if ("erro" in r) return r;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(ebookVersao)
      .set({ situacao: "aprovada", aprovadoPor: a.usuario.id, aprovadoEm: new Date() })
      .where(eq(ebookVersao.id, versaoId)),
  );
  await auditar(a, "ebook.aprovado", "deal", r.v.dealId, { material: r.v.material, numero: r.v.numero });
  return { ok: true };
}

/**
 * "Liberar ao comprador" ("E-book × liberar"), com alçada desde 2026-12-08 (igual aos
 * documentos): abre o pedido com as compradoras escolhidas. Quem tem alçada simples libera na
 * hora (aprovação automática, salvo leitura do arquivo em andamento); os demais esperam um
 * aprovador, avisado no sino. Pedido e decisão vão para a auditoria.
 */
export async function liberarVersaoDoEbook(
  acesso: Acesso | null,
  versaoId: string,
  /** Compradoras escolhidas; sem lista = todas as que podem receber (atalho "todas"). */
  escolhidas?: string[],
): Promise<{ ok: true; avisados: number; pendente?: true } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const atual = await versaoVisivel(a, versaoId);
  // Versão já disponível: liberar de novo a outras compradoras (ou a quem entrou na equipe).
  const r = await exigirVersao(
    a,
    versaoId,
    "liberar",
    atual?.v.situacao === "disponivel" ? "disponivel" : "aprovada",
  );
  if ("erro" in r) return r;
  const { v } = r;
  if (v.liberacaoSituacao === "pendente") return { erro: "ebook.erros.liberacaoPendente" };
  const podem = compradorasQuePodemReceber(r.ctx.empresas, v.material);
  const novas = escolhidas === undefined ? podem : podem.filter((c) => escolhidas.includes(c));
  if (novas.length === 0) return { erro: "ebook.erros.semCompradoras" };
  if (v.documentoVersaoId) {
    const indisponivel = await arquivoIndisponivel(a, v.documentoVersaoId);
    if (indisponivel) return indisponivel;
  }
  const pedido = await comTenant(a.tenant.id, (tx) =>
    tx
      .update(ebookVersao)
      .set({
        liberacaoSituacao: "pendente",
        liberacaoPedida: novas,
        liberacaoPedidaPor: a.usuario.id,
        liberacaoPedidaEm: new Date(),
        liberacaoDecididaPor: null,
        liberacaoDecididaEm: null,
      })
      .where(
        and(
          eq(ebookVersao.id, versaoId),
          sql`(${ebookVersao.liberacaoSituacao} is null or ${ebookVersao.liberacaoSituacao} <> 'pendente')`,
        ),
      )
      .returning({ id: ebookVersao.id }),
  );
  if (!pedido.length) return { erro: "ebook.erros.liberacaoPendente" };
  await auditar(a, "ebook.liberacao_pedida", "deal", v.dealId, {
    material: v.material,
    numero: v.numero,
    compradoras: novas.length,
  });
  // Alçada simples: libera sozinha (se o arquivo ainda está na leitura, fica pendente).
  if ((await alcadaDeLiberacao(a)) === "simples") {
    const d = await decidirLiberacaoDoEbook(a, versaoId, true);
    if ("ok" in d) return d;
  }
  await avisarAprovadoresDoEbook(a, { ...v, liberacaoPedidaPor: a.usuario.id });
  return { ok: true, avisados: 0, pendente: true };
}

/** Avisa no sino os aprovadores (com alçada, lado vendedor ou administradores) que veem o material. */
async function avisarAprovadoresDoEbook(a: AcessoTenant, v: typeof ebookVersao.$inferSelect) {
  const candidatos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        usuarioId: vinculoTenant.usuarioId,
        administrador: vinculoTenant.administrador,
        nome: usuario.name,
        email: usuario.email,
      })
      .from(vinculoTenant)
      .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
      .where(and(eq(vinculoTenant.situacao, "ativo"), isNotNull(vinculoTenant.alcadaLiberacao))),
  );
  const aprovadores: string[] = [];
  for (const c of candidatos) {
    if (c.usuarioId === v.liberacaoPedidaPor) continue;
    const ctx = await contexto(acessoDeOutraPessoa(a.tenant, c), v.dealId).catch(() => null);
    if (ctx?.vendedor) aprovadores.push(c.usuarioId);
  }
  if (!aprovadores.length) return;
  const tr = await tradutor();
  const negocio = await nomeDoNegocio(a, v.dealId);
  await comTenant(a.tenant.id, async (tx) => {
    for (const u of aprovadores)
      await notificar(
        tx,
        a.tenant.id,
        u,
        "ebook_liberacao_pendente",
        { negocio, material: tr(`ebook.materiais.${v.material}`), numero: String(v.numero) },
        `/negocios/${v.dealId}?aba=compradoras`,
      );
  });
}

async function nomeDoNegocio(a: AcessoTenant, dealId: string) {
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ numero: deal.numero, codinome: deal.codinome }).from(deal).where(eq(deal.id, dealId)),
  );
  return n ? nomeVisivel(n.numero, n.codinome) : "";
}

/**
 * Aprova ou recusa o pedido de liberação de um material (2026-12-08). Basta um aprovador com
 * alçada; quem pediu só aprova o próprio pedido com alçada simples. Aprovado, as compradoras
 * pedidas passam a ver a versão e quem trabalha para elas é avisado; quem pediu recebe a decisão.
 */
export async function decidirLiberacaoDoEbook(
  acesso: Acesso | null,
  versaoId: string,
  aprovar: boolean,
): Promise<{ ok: true; avisados: number } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("ebook")) return desligada;
  const r = await versaoVisivel(a, versaoId);
  if (!r || !r.ctx.vendedor) return { erro: "ebook.erros.naoEncontrado" };
  if (r.ctx.fechado) return { erro: "ebook.erros.negocioFechado" };
  const alcada = await alcadaDeLiberacao(a);
  if (!alcada) return { erro: "documentos.erros.liberacao.semPermissao" };
  const { v } = r;
  if (v.liberacaoSituacao !== "pendente") return { erro: "documentos.erros.liberacao.naoPendente" };
  const proprio = v.liberacaoPedidaPor === a.usuario.id;
  if (proprio && alcada !== "simples") return { erro: "documentos.erros.liberacao.quemPediuNaoAprova" };
  if (aprovar && v.documentoVersaoId) {
    const [ocr] = await comTenant(a.tenant.id, (tx) =>
      tx
        .select({ situacao: documentoOcr.situacao })
        .from(documentoOcr)
        .where(eq(documentoOcr.versaoId, v.documentoVersaoId!)),
    );
    if (ocr && (ocr.situacao === "pendente" || ocr.situacao === "processando"))
      return { erro: "documentos.erros.liberacao.ocrEmAndamento" };
    const indisponivel = await arquivoIndisponivel(a, v.documentoVersaoId);
    if (indisponivel) return indisponivel;
  }
  const pedidas = v.liberacaoPedida ?? [];
  const feito = await comTenant(a.tenant.id, (tx) =>
    tx
      .update(ebookVersao)
      .set({
        liberacaoSituacao: aprovar ? null : "recusada",
        liberacaoPedida: null,
        liberacaoDecididaPor: a.usuario.id,
        liberacaoDecididaEm: new Date(),
      })
      .where(and(eq(ebookVersao.id, versaoId), eq(ebookVersao.liberacaoSituacao, "pendente")))
      .returning({ id: ebookVersao.id }),
  );
  if (!feito.length) return { erro: "documentos.erros.liberacao.naoPendente" };
  let avisados = 0;
  if (aprovar) {
    const podem = compradorasQuePodemReceber(r.ctx.empresas, v.material);
    const novas = pedidas.filter((c) => podem.includes(c));
    if (novas.length) avisados = await efetivarLiberacao(a, v, novas);
  }
  await auditar(a, aprovar ? "ebook.liberacao_aprovada" : "ebook.liberacao_recusada", "deal", v.dealId, {
    material: v.material,
    numero: v.numero,
    compradoras: pedidas.length,
    alcada: proprio ? "simples" : "dupla",
  });
  if (v.liberacaoPedidaPor && !proprio) {
    const tr = await tradutor();
    const negocio = await nomeDoNegocio(a, v.dealId);
    await comTenant(a.tenant.id, (tx) =>
      notificar(
        tx,
        a.tenant.id,
        v.liberacaoPedidaPor!,
        aprovar ? "ebook_liberacao_aprovada" : "ebook_liberacao_recusada",
        { negocio, material: tr(`ebook.materiais.${v.material}`), numero: String(v.numero) },
        `/negocios/${v.dealId}?aba=compradoras`,
      ),
    );
  }
  return { ok: true, avisados };
}

/**
 * Deixa a versão disponível às compradoras (já aprovadas) e avisa no sino quem do lado
 * comprador passa a vê-la. O e-mail com o link fica para a versão real (simulado).
 */
async function efetivarLiberacao(
  a: AcessoTenant,
  v: typeof ebookVersao.$inferSelect,
  novas: string[],
): Promise<number> {
  const versaoId = v.id;
  const compradoras = [...new Set([...v.compradoras, ...novas])];
  const empresas = await empresasDoNegocio(a, v.dealId);
  const tr = await tradutor();
  const avisados = await comTenant(a.tenant.id, async (tx) => {
    await tx
      .update(ebookVersao)
      .set({ situacao: "disponivel", liberadoPor: a.usuario.id, liberadoEm: new Date(), compradoras })
      .where(eq(ebookVersao.id, versaoId));
    const [n] = await tx
      .select({ numero: deal.numero, codinome: deal.codinome })
      .from(deal)
      .where(eq(deal.id, v.dealId));
    const participantes = await tx
      .select({
        usuarioId: pessoa.usuarioId,
        empresaId: participacaoDeal.empresaId,
        lado: participacaoDeal.lado,
      })
      .from(participacaoDeal)
      .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
      .where(
        and(
          eq(participacaoDeal.dealId, v.dealId),
          sql`${participacaoDeal.perfilId} is not null`,
          sql`(${participacaoDeal.prazo} is null or ${participacaoDeal.prazo} >= current_date)`,
        ),
      );
    // Só as pessoas das compradoras escolhidas agora (nunca de outra compradora).
    const usuarios = new Set<string>();
    for (const p of participantes) {
      if (!p.usuarioId || ladoDaParticipacao(empresas, p) !== "comprador") continue;
      const compradora = compradoraDaEmpresa(empresas, p.empresaId);
      if (!compradora || !novas.includes(compradora)) continue;
      usuarios.add(p.usuarioId);
    }
    // A versão no data room passa a ser vista por essas pessoas do lado comprador.
    if (v.documentoVersaoId && usuarios.size) {
      const ja = new Set(
        (
          await tx
            .select({ usuarioId: versaoAcesso.usuarioId })
            .from(versaoAcesso)
            .where(eq(versaoAcesso.versaoId, v.documentoVersaoId))
        ).map((x) => x.usuarioId),
      );
      const novos = [...usuarios].filter((u) => !ja.has(u));
      if (novos.length)
        await tx
          .insert(versaoAcesso)
          .values(
            novos.map((usuarioId) => ({ tenantId: a.tenant.id, versaoId: v.documentoVersaoId!, usuarioId })),
          );
      // A liberação do e-book já é a escolha das compradoras por quem tem "E-book × liberar":
      // conta como aprovada para o lado comprador (dupla checagem do data room, 2026-12-07).
      const [dv] = await tx
        .select({ liberacao: documentoVersao.liberacao })
        .from(documentoVersao)
        .where(eq(documentoVersao.id, v.documentoVersaoId));
      const anterior = dv?.liberacao ?? { todos: false, usuarios: [] };
      await tx
        .update(documentoVersao)
        .set({
          liberacao: { todos: anterior.todos, usuarios: [...new Set([...anterior.usuarios, ...usuarios])] },
        })
        .where(eq(documentoVersao.id, v.documentoVersaoId));
    }
    for (const u of usuarios)
      await notificar(
        tx,
        a.tenant.id,
        u,
        "ebook_liberado",
        {
          negocio: n ? nomeVisivel(n.numero, n.codinome) : "",
          material: tr(`ebook.materiais.${v.material}`),
        },
        `/negocios/${v.dealId}?aba=compradoras`,
      );
    return usuarios.size;
  });
  await auditar(a, "ebook.liberado", "deal", v.dealId, {
    material: v.material,
    numero: v.numero,
    avisados,
    compradoras: novas.length,
  });
  return avisados;
}

/** Exclui uma versão ainda em revisão ("E-book × excluir"). */
export async function excluirVersaoDoEbook(acesso: Acesso | null, versaoId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const r = await exigirVersao(a, versaoId, "excluir", "em_revisao");
  if ("erro" in r) return r;
  if (r.v.documentoVersaoId) await excluirVersao(a, r.v.documentoVersaoId, true).catch(() => null);
  await comTenant(a.tenant.id, (tx) => tx.delete(ebookVersao).where(eq(ebookVersao.id, versaoId)));
  await auditar(a, "ebook.excluido", "deal", r.v.dealId, { material: r.v.material, numero: r.v.numero });
  return { ok: true };
}

// --- Conteúdo montado no sistema (item 7 da V2) ---------------------------------------------

export type ModeloDoMaterial = {
  secoes: { titulo: string; texto: string }[];
  /** De onde veio: a última versão montada deste material ou o modelo padrão. */
  origem: "versaoAnterior" | "padrao";
  valuations: { id: string; titulo: string; ponderado: number; faixa: { minimo: number; maximo: number } }[];
  valuationId: string | null;
};

/**
 * Ponto de partida para montar o material: as seções da última versão
 * montada no sistema ou, sem ela, a estrutura padrão (teaser sem estrutura
 * societária; OnePager com sumário, tese e próximos passos) com textos
 * iniciais do negócio. Teaser nunca leva o nome real da vendedora.
 */
export async function modeloDoMaterial(
  acesso: Acesso | null,
  dealId: string,
  material: string,
): Promise<ModeloDoMaterial | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("ebook")) return desligada;
  const ctx = await contexto(a, dealId);
  if (!ctx || !ctx.pode("criar")) return { erro: "ebook.erros.semPermissao" };
  if (!(MATERIAIS as readonly string[]).includes(material)) return { erro: "ebook.erros.materialInvalido" };
  const m = material as MaterialDoEbook;
  const [ultima] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ conteudo: ebookVersao.conteudo })
      .from(ebookVersao)
      .where(
        and(
          eq(ebookVersao.dealId, dealId),
          eq(ebookVersao.material, m),
          sql`${ebookVersao.conteudo} is not null`,
        ),
      )
      .orderBy(desc(ebookVersao.numero))
      .limit(1),
  );
  const valuations = await valuationsDoNegocio(a, dealId);
  if (ultima?.conteudo)
    return {
      secoes: ultima.conteudo.secoes,
      origem: "versaoAnterior",
      valuations,
      valuationId: ultima.conteudo.valuationId ?? null,
    };
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ codinome: deal.codinome, tipo: tipoOperacao.nome })
      .from(deal)
      .leftJoin(tipoOperacao, eq(tipoOperacao.id, deal.tipoOperacaoId))
      .where(eq(deal.id, dealId)),
  );
  const tr = await tradutor();
  const teaser = m.endsWith("_teaser");
  const lista = m.startsWith("onepager")
    ? (["sumario", "tese", "proximos"] as const)
    : SECOES.filter((x) => !(teaser && x === "societaria"));
  const inicial = (x: (typeof SECOES)[number]) =>
    x === "capa"
      ? tr("ebook.montar.textoCapa", { codinome: n?.codinome ?? "" })
      : x === "transacao" && n?.tipo
        ? tr("ebook.montar.textoTransacao", { tipo: n.tipo })
        : x === "avisoLegal"
          ? tr("ebook.montar.textoAvisoLegal")
          : "";
  return {
    secoes: lista.map((x) => ({ titulo: tr(`ebook.secoes.${x}`), texto: inicial(x) })),
    origem: "padrao",
    valuations,
    valuationId: valuations[0]?.id ?? null,
  };
}

export type PropostaDeOnePager = {
  secoes: { titulo: string; texto: string }[];
  valuationId: string | null;
  /** Versão do e-book de onde saiu a proposta. */
  versaoDoEbook: number;
};

/**
 * "Gerar a partir do e-book" (decisão menor de 2026-11-30): propõe as seções
 * do OnePager (teaser ← e-book teaser; completo ← e-book completo) a partir
 * da última versão montada do e-book, pelo módulo único de resumos (local,
 * sem IA). Só propõe: a pessoa revisa no montador antes de salvar. No teaser,
 * o nome real das vendedoras é trocado pelo codinome.
 */
export async function propostaDoOnePagerPeloEbook(
  acesso: Acesso | null,
  dealId: string,
  material: string,
): Promise<PropostaDeOnePager | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("ebook")) return desligada;
  const ctx = await contexto(a, dealId);
  if (!ctx || !ctx.pode("criar")) return { erro: "ebook.erros.semPermissao" };
  if (material !== "onepager_teaser" && material !== "onepager_completo")
    return { erro: "ebook.erros.materialInvalido" };
  const teaser = material === "onepager_teaser";
  const origem: MaterialDoEbook = teaser ? "ebook_teaser" : "ebook_completo";
  const [ultima] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ numero: ebookVersao.numero, conteudo: ebookVersao.conteudo })
      .from(ebookVersao)
      .where(
        and(
          eq(ebookVersao.dealId, dealId),
          eq(ebookVersao.material, origem),
          sql`${ebookVersao.conteudo} is not null`,
        ),
      )
      .orderBy(desc(ebookVersao.numero))
      .limit(1),
  );
  if (!ultima?.conteudo)
    return { erro: teaser ? "ebook.erros.semEbookTeaser" : "ebook.erros.semEbookCompleto" };
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ codinome: deal.codinome }).from(deal).where(eq(deal.id, dealId)),
  );
  const vendedoras = teaser
    ? (await empresasDoNegocio(a, dealId)).filter((e) => e.lado === "vendedor").map((e) => e.empresaId)
    : [];
  const nomesProibidos = vendedoras.length
    ? (
        await comTenant(a.tenant.id, (tx) =>
          tx
            .select({ razao: empresa.razaoSocial, fantasia: empresa.nomeFantasia })
            .from(empresa)
            .where(inArray(empresa.id, vendedoras)),
        )
      ).flatMap((e) => [e.razao, e.fantasia].filter((x): x is string => Boolean(x)))
    : [];
  const tr = await tradutor();
  const secoes = propostaDeOnePager({
    secoes: ultima.conteudo.secoes,
    titulos: Object.fromEntries(SECOES.map((s) => [s, tr(`ebook.secoes.${s}`)])),
    titulosDoOnePager: {
      sumario: tr("ebook.secoes.sumario"),
      tese: tr("ebook.secoes.tese"),
      proximos: tr("ebook.secoes.proximos"),
    },
    teaser,
    nomesProibidos,
    substituto: n?.codinome || tr("ebook.montar.aEmpresa"),
  });
  return { secoes, valuationId: ultima.conteudo.valuationId ?? null, versaoDoEbook: ultima.numero };
}

export type PropostaDoOnePagerComIa = PropostaDeOnePager & {
  motor: "ia" | "local";
  /** Por que a IA não respondeu (a proposta é a local, com aviso). */
  semIa?: SemIa["semIa"];
};

/** Nomes reais ligados ao negócio, para trocar por apelidos antes de sair (etapa 1,5). */
async function nomesDoNegocio(a: AcessoTenant, dealId: string, codinome: string): Promise<NomesDoNegocio> {
  const empresas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        id: empresa.id,
        razao: empresa.razaoSocial,
        fantasia: empresa.nomeFantasia,
        lado: papelEmpresa.lado,
        compradora: sql<boolean>`${papelEmpresa.padrao} = 'compradora'`,
      })
      .from(dealEmpresa)
      .innerJoin(empresa, eq(empresa.id, dealEmpresa.empresaId))
      .innerJoin(papelEmpresa, eq(papelEmpresa.id, dealEmpresa.papelId))
      .where(eq(dealEmpresa.dealId, dealId)),
  );
  const nomes = (l: typeof empresas) =>
    l.flatMap((e) => [e.razao, e.fantasia].filter((x): x is string => Boolean(x)));
  const ids = empresas.map((e) => e.id);
  const pessoas = await comTenant(a.tenant.id, async (tx) => [
    ...(await tx
      .select({ nome: pessoa.nome })
      .from(participacaoDeal)
      .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
      .where(eq(participacaoDeal.dealId, dealId))),
    ...(ids.length
      ? await tx
          .select({ nome: pessoa.nome })
          .from(vinculoPessoaEmpresa)
          .innerJoin(pessoa, eq(pessoa.id, vinculoPessoaEmpresa.pessoaId))
          .where(inArray(vinculoPessoaEmpresa.empresaId, ids))
      : []),
  ]);
  return {
    codinome,
    vendedoras: nomes(empresas.filter((e) => e.lado === "vendedor")),
    compradoras: nomes(empresas.filter((e) => e.lado !== "vendedor" && e.compradora)),
    empresas: nomes(empresas.filter((e) => e.lado !== "vendedor" && !e.compradora)),
    pessoas: [...new Set(pessoas.map((p) => p.nome))],
    clientes: await termosDoNegocio(a.tenant.id, dealId),
  };
}

/**
 * "Gerar com IA" (etapa 1,5, adendo de 2026-12-01 ao ADR-0023): só o OnePager
 * teaser, a partir do e-book teaser, com confirmação explícita de quem gera.
 * O texto sai com os nomes trocados por apelidos (onepager-ia.ts). Se a IA
 * não puder ou não conseguir responder, devolve a proposta local, com o
 * motivo (a tela avisa). Sempre só proposta: a pessoa revisa antes de salvar.
 * Auditoria sem o texto.
 */
export async function propostaDoOnePagerComIa(
  acesso: Acesso | null,
  dealId: string,
  material: string,
  confirmado: boolean,
  opcoes: { chamar?: ChamadaDaIa; ignorarLimite?: boolean } = {},
): Promise<PropostaDoOnePagerComIa | ErroDeServico> {
  if (material !== "onepager_teaser") return { erro: "ebook.erros.iaSoNoTeaser" };
  if (!confirmado) return { erro: "ebook.erros.iaSemConfirmacao" };
  const local = await propostaDoOnePagerPeloEbook(acesso, dealId, material);
  if ("erro" in local) return local;
  const a = exigirTenant(acesso);
  const [ultima] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ conteudo: ebookVersao.conteudo })
      .from(ebookVersao)
      .where(
        and(
          eq(ebookVersao.dealId, dealId),
          eq(ebookVersao.material, "ebook_teaser"),
          eq(ebookVersao.numero, local.versaoDoEbook),
        ),
      ),
  );
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ codinome: deal.codinome }).from(deal).where(eq(deal.id, dealId)),
  );
  const tr = await tradutor();
  const r = await proporOnePagerComIa(
    a,
    {
      secoes: ultima?.conteudo?.secoes ?? [],
      titulosDoOnePager: {
        sumario: tr("ebook.secoes.sumario"),
        tese: tr("ebook.secoes.tese"),
        proximos: tr("ebook.secoes.proximos"),
      },
      nomes: await nomesDoNegocio(a, dealId, n?.codinome || tr("ebook.montar.aEmpresa")),
    },
    opcoes,
  );
  const ia = !("semIa" in r);
  await auditar(a, "ebook.onepager_proposto", "deal", dealId, {
    material,
    versaoDoEbook: local.versaoDoEbook,
    motor: ia ? "ia" : "local",
    ...(ia ? { modelo: r.modelo } : { semIa: r.semIa }),
  });
  return ia ? { ...local, secoes: r.secoes, motor: "ia" } : { ...local, motor: "local", semIa: r.semIa };
}

/** PDF do material montado no sistema: cabeçalho, seções e (se marcado) números do valuation real. */
async function montarPdfDoConteudo(
  a: AcessoTenant,
  v: {
    dealId: string;
    material: MaterialDoEbook;
    numero: number;
    identidade: IdentidadeDoEbook;
    incluiValuation: boolean;
    conteudo: { secoes: { titulo: string; texto: string }[]; valuationId?: string | null };
  },
): Promise<{ nome: string; conteudo: Uint8Array }> {
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ codinome: deal.codinome }).from(deal).where(eq(deal.id, v.dealId)),
  );
  const tr = await tradutor();
  const mi = (x: number) => `R$ ${(x / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  const escolhido = v.incluiValuation
    ? (await valuationsDoNegocio(a, v.dealId)).find((x) => x.id === v.conteudo.valuationId)
    : undefined;
  // Logomarca e cor do escritório quando o material sai com a identidade dele.
  const marca = await marcaParaEmail(a.tenant.id);
  const doEscritorio = v.identidade === "tenant";
  const conteudo = await pdfDoMaterial({
    material: tr(`ebook.materiais.${v.material}`),
    // O codinome já vem como "Projeto X".
    codinome: n?.codinome ?? "",
    subtitulo: [
      doEscritorio ? a.tenant.nomeExibido : tr(`ebook.identidades.${v.identidade}`),
      tr("ebook.montar.versaoNoPdf", { numero: String(v.numero) }),
    ].join(" · "),
    secoes: [
      ...v.conteudo.secoes,
      ...(escolhido
        ? [
            {
              titulo: tr("ebook.montar.valuationNoPdf"),
              texto: tr("ebook.montar.valuationLinha", {
                ponderado: mi(escolhido.ponderado),
                minimo: mi(escolhido.faixa.minimo),
                maximo: mi(escolhido.faixa.maximo),
              }),
            },
          ]
        : []),
    ],
    cor: doEscritorio ? (marca?.corPrimaria ?? "#1f3a5f") : "#1f3a5f",
    logo: doEscritorio ? marca?.logo : null,
    rodape: `${tr(`ebook.materiais.${v.material}`)} · ${n?.codinome ?? ""}`,
  });
  const nome = `${v.material.replace("_", "-")}-v${v.numero}-${(n?.codinome ?? "projeto").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}.pdf`;
  return { nome, conteudo };
}

// --- PDF de exemplo --------------------------------------------------------------------------

/** Seções da estrutura aprovada (dominio.md); o teaser omite a estrutura societária. */
const SECOES = [
  "capa",
  "avisoLegal",
  "agenda",
  "sumario",
  "historico",
  "produtos",
  "mercado",
  "clientes",
  "operacao",
  "parcerias",
  "societaria",
  "plano",
  "financeiro",
  "tese",
  "transacao",
  "proximos",
] as const;

/**
 * PDF de exemplo da versão (simulado): estrutura do material com textos de
 * demonstração e, se marcado, a faixa do valuation de exemplo. Quem vê a
 * versão pode abri-lo; auditado.
 */
export async function pdfDaVersaoDoEbook(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ nome: string; conteudo: string } | { url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("ebook")) return desligada;
  const r = await versaoVisivel(a, versaoId);
  if (!r) return { erro: "ebook.erros.naoEncontrado" };
  // Lado vendedor precisa de "baixar"; o comprador abre o que foi liberado a ele.
  if (r.ctx.vendedor && !a.administrador && !(await pode(a, "ebook", "baixar", { dealId: r.v.dealId })))
    return { erro: "ebook.erros.semPermissao" };
  const { v } = r;
  // Versão no data room: link temporário do arquivo (download auditado pelo data room).
  if (v.documentoVersaoId) {
    const indisponivel = await arquivoIndisponivel(a, v.documentoVersaoId);
    if (indisponivel) return indisponivel;
    try {
      const link = await linkDeDownload(a, v.documentoVersaoId);
      if ("url" in link)
        await auditar(a, "ebook.baixado", "deal", v.dealId, { material: v.material, numero: v.numero });
      return link;
    } catch (e) {
      if (e instanceof AcessoNegado) return { erro: "ebook.erros.semPermissaoDocumentos" };
      throw e;
    }
  }
  const pdf = await montarPdfDeExemplo(a, v);
  await auditar(a, "ebook.baixado", "deal", v.dealId, {
    material: v.material,
    numero: v.numero,
    simulada: true,
  });
  return { nome: pdf.nome, conteudo: Buffer.from(pdf.conteudo).toString("base64") };
}

/**
 * Prévia na tela da versão sem arquivo no data room (PDF de exemplo montado na
 * hora). Mesmas regras do download: lado vendedor precisa de "baixar"; o
 * comprador vê o que foi liberado a ele. Auditado como abertura do PDF. Versão
 * com arquivo no data room usa a prévia do data room.
 */
export async function pdfDaVersaoParaVisualizar(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ nome: string; conteudo: Uint8Array } | null> {
  const a = exigirTenant(acesso);
  if (!estaLigada("ebook")) return null;
  const r = await versaoVisivel(a, versaoId);
  if (!r || r.v.documentoVersaoId) return null;
  // Mesma regra do download: lado vendedor precisa de "baixar"; o comprador abre o que foi liberado a ele.
  if (r.ctx.vendedor && !a.administrador && !(await pode(a, "ebook", "baixar", { dealId: r.v.dealId })))
    return null;
  const { v } = r;
  const pdf = await montarPdfDeExemplo(a, v);
  await auditar(a, "ebook.baixado", "deal", v.dealId, {
    material: v.material,
    numero: v.numero,
    simulada: true,
    visualizacao: true,
  });
  return pdf;
}

/** PDF de exemplo (estrutura do material com textos de demonstração e, se marcado, a faixa do valuation). */
async function montarPdfDeExemplo(
  a: AcessoTenant,
  v: {
    dealId: string;
    material: MaterialDoEbook;
    numero: number;
    identidade: IdentidadeDoEbook;
    incluiValuation: boolean;
  },
): Promise<{ nome: string; conteudo: Uint8Array }> {
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ codinome: deal.codinome }).from(deal).where(eq(deal.id, v.dealId)),
  );
  const tr = await tradutor();
  const t = (chave: string, p?: Record<string, string>) => tr(`ebook.pdf.${chave}`, p);
  const teaser = v.material.endsWith("_teaser");
  const onepager = v.material.startsWith("onepager");
  const cabecalho = [
    t("demonstracao"),
    "",
    tr(`ebook.materiais.${v.material}`).toUpperCase(),
    t("projeto", { codinome: n?.codinome ?? "" }),
    t("versao", { numero: String(v.numero), identidade: tr(`ebook.identidades.${v.identidade}`) }),
    "",
  ];
  // Números do valuation de demonstração (item 18), só se quem montou marcou a opção.
  const mi = (x: number) => `R$ ${(x / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  const valuation = v.incluiValuation
    ? [
        t("valuation", {
          minimo: mi(VALUATION_DE_EXEMPLO.faixa.minimo),
          maximo: mi(VALUATION_DE_EXEMPLO.faixa.maximo),
          ponderado: mi(resultadoDoValuation(VALUATION_DE_EXEMPLO).ponderado),
        }),
      ]
    : [];
  const secoes = onepager
    ? (["sumario", "tese", "proximos"] as const)
    : SECOES.filter((s) => !(teaser && s === "societaria"));
  const corpo = secoes.flatMap((s) => [
    tr(`ebook.secoes.${s}`),
    `   ${tr(teaser && tr.has(`ebook.pdf.teaser.${s}`) ? `ebook.pdf.teaser.${s}` : "ebook.pdf.exemplo")}`,
    ...(s === "financeiro" ? valuation.map((l) => `   ${l}`) : []),
    "",
  ]);
  const linhas = [...cabecalho, ...corpo];
  const paginas: string[][] = [];
  for (let i = 0; i < linhas.length; i += 48) paginas.push(linhas.slice(i, i + 48));
  const nome = `${v.material.replace("_", "-")}-v${v.numero}-${(n?.codinome ?? "projeto").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-demonstracao.pdf`;
  return { nome, conteudo: pdfDeTexto(paginas) };
}

// --- Versões geradas de template (2026-11-30) -------------------------------------------------

/** Número da próxima versão do material no negócio. */
export async function proximaVersaoDoMaterial(
  a: AcessoTenant,
  dealId: string,
  material: MaterialDoEbook,
): Promise<number> {
  const [{ ultimo }] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ ultimo: max(ebookVersao.numero) })
      .from(ebookVersao)
      .where(and(eq(ebookVersao.dealId, dealId), eq(ebookVersao.material, material))),
  );
  return (ultimo ?? 0) + 1;
}

/** Guarda o Word gerado de template ligado à versão (para editar no navegador). */
export async function guardarWordDaVersao(
  a: AcessoTenant,
  versaoId: string,
  docx: Uint8Array,
): Promise<void> {
  const chave = chaveDoArquivo(a.tenant.id, "ebook", versaoId, "modelo.docx");
  await gravarArquivo(chave, docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  await comTenant(a.tenant.id, (tx) =>
    tx.update(ebookVersao).set({ docxChave: chave }).where(eq(ebookVersao.id, versaoId)),
  );
}

/**
 * Word de uma versão gerada de template, para o editor: quem cria versões do
 * material (lado vendedor), negócio aberto. Devolve a versão e o contexto.
 */
export async function versaoComWord(a: AcessoTenant, versaoId: string) {
  if (!estaLigada("ebook")) return null;
  const r = await versaoVisivel(a, versaoId);
  if (!r) {
    await registrarSeExistir(a, { tabela: ebookVersao, id: ebookVersao.id }, versaoId, "ebook");
    return null;
  }
  if (!r.ctx.pode("criar")) {
    await registrarAcessoNegado(a, "ebook", "criar", { alvoId: versaoId });
    return null;
  }
  if (!r.v.docxChave || r.ctx.fechado) return null;
  return r;
}

/**
 * Troca o PDF de uma versão "Em revisão" (Word editado no navegador e
 * convertido de novo): nova versão do arquivo no data room, a versão do
 * material aponta para ela e a anterior sai quando ninguém mais a baixou.
 */
export async function substituirPdfDaVersaoDoEbook(
  acesso: Acesso | null,
  versaoId: string,
  pdf: { nome: string; conteudo: Uint8Array },
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const r = await exigirVersao(a, versaoId, "criar", "em_revisao");
  if ("erro" in r) return r;
  const { v } = r;
  const tr = await tradutor();
  const anterior = v.documentoVersaoId;
  const [doc] = anterior
    ? await comTenant(a.tenant.id, (tx) =>
        tx
          .select({ documentoId: documentoVersao.documentoId })
          .from(documentoVersao)
          .where(eq(documentoVersao.id, anterior)),
      )
    : [];
  const dr = await dataRoomDoNegocio(a, v.dealId).catch(() => null);
  let envio;
  try {
    envio = await iniciarEnvio(a, v.dealId, {
      documentoId: doc?.documentoId,
      titulo: tr(`ebook.materiais.${v.material}`),
      nomeArquivo: pdf.nome,
      tamanho: pdf.conteudo.length,
      comentario: tr("ebook.versaoEditada", { numero: v.numero }),
      usuarios: dr?.meuLado ?? [],
    });
  } catch (e) {
    if (e instanceof AcessoNegado) return { erro: "ebook.erros.semPermissaoDocumentos" };
    throw e;
  }
  if ("erro" in envio) return envio;
  await gravarArquivo(
    chaveDoArquivo(a.tenant.id, "documentos", v.dealId, envio.versaoId),
    pdf.conteudo,
    "application/pdf",
  );
  const fim = await concluirEnvio(a, envio.versaoId);
  if ("erro" in fim) return fim;
  await comTenant(a.tenant.id, (tx) =>
    tx.update(ebookVersao).set({ documentoVersaoId: envio.versaoId }).where(eq(ebookVersao.id, versaoId)),
  );
  if (anterior) await excluirVersao(a, anterior, true).catch(() => null);
  await auditar(a, "ebook.versao_editada", "deal", v.dealId, { material: v.material, numero: v.numero });
  return { ok: true };
}

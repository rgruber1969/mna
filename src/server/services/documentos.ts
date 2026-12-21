import { zipSync } from "fflate";
import { agendarAvisoDeDocumento } from "@/server/tarefas/eventos";
import { cache } from "react";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, max, sql } from "drizzle-orm";
import { z } from "zod";
import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import { comTenant, banco } from "@/server/db/cliente";
import {
  categoriaDocumento,
  documento,
  documentoVersao,
  documentoOcr,
  dealEmpresa,
  empresa,
  eventoAuditoria,
  participacaoDeal,
  perfil,
  pessoa,
  usuario,
  versaoAcesso,
  tenant,
} from "@/server/db/esquema";
import {
  apagarArquivo,
  chaveDoArquivo,
  gerarLinkDeDownload,
  gerarLinkDeEnvio,
  lerEnvio,
  efetivarEnvio,
  descartarEnvio,
  gravarArquivo,
  lerArquivo,
} from "@/server/arquivos/armazenamento";
import { AcessoNegado, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { tipoRealDoArquivo, verificarArquivo } from "./antivirus";
import { auditar } from "./empresas";
import { guardarTextoDaVersao, solicitarOcrDaVersao, temImagensParaOcr } from "./texto-de-documento";
import { contextoDeEtapas } from "./etapas";
import { ordenarEtapas } from "./tarefas";
import {
  compradoraDaEmpresa,
  empresasDoNegocio,
  ladoDaParticipacao,
  negocioFechado,
  type EmpresaNoNegocio,
  type Lado,
} from "./negocios";
import { notificar } from "./notificacoes";
import { concede, type Acao } from "./permissoes/catalogo";
import { exigirPermissao, pode, registrarSeExistir } from "./permissoes/verificador";
import { analisarArquivo, anonimizarArquivo, tipoSuportado } from "@/server/anonimizacao";
import { aplicarTarjas, tarjasEscolhidas, type PropostaDeImagens } from "@/server/anonimizacao/imagem";
import { normalizar } from "@/server/anonimizacao/termos";
import { acrescentarVariacoes, nomesPorCodigo, termosDoNegocio, veTabelaDoNegocio } from "./anonimizacoes";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";

/**
 * Data room do negócio (item 11; dominio.md, "Documentos"; respostas D1–D8).
 *
 * - Documento com versões; ligado a uma etapa ou subetapa, ou "geral".
 * - Permissões pela matriz "Documentos" na etapa (alcance das participações).
 * - Lista de acesso por versão, definida por quem envia (perfis e/ou
 *   usuários; pré-preenchida com o próprio lado, ou com a da versão anterior).
 *   Quem enviou e os administradores sempre veem. A lista só restringe.
 * - Versão de acesso restrito (gerada de template com CPF, ADR-0007): só quem
 *   enviou vê, nem administradores; a lista não pode ser alterada.
 * - O arquivo vai do navegador direto ao armazenamento (link temporário) e
 *   só fica disponível depois da verificação de tipo e antivírus (ADR-0016).
 * - Até 200 MB por arquivo (D5). Excluir: quem enviou ou o Coordenador, em
 *   até 24 h e se ninguém mais baixou (D8).
 */

type Resultado = { ok: true } | ErroDeServico;
export const TAMANHO_MAXIMO_DOCUMENTO = 200 * 1024 * 1024;
/** Prazo para excluir uma versão depois do envio (Configurações → Prazos; padrão 24 h). */
async function prazoDeExclusaoMs(tenantId: string): Promise<number> {
  const [t] = await banco()
    .select({ horas: tenant.horasExclusaoVersao })
    .from(tenant)
    .where(eq(tenant.id, tenantId));
  return (t?.horas ?? 24) * 60 * 60 * 1000;
}
const EXTENSOES = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "csv",
  "txt",
  "png",
  "jpg",
  "jpeg",
  "webp",
];
const uuidValido = (id: string) => z.uuid().safeParse(id).success;

/** Tipo real do arquivo do data room (assinatura do conteúdo, nunca só a extensão). */
export function tipoDoDocumento(conteudo: Uint8Array, nome: string): string | null {
  const n = nome.toLowerCase();
  const b = Buffer.from(conteudo.subarray(0, 8));
  if (n.endsWith(".pptx") && b[0] === 0x50 && b[1] === 0x4b)
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  // Formatos antigos do Office (doc, xls, ppt): contêiner OLE.
  if (b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    if (n.endsWith(".doc")) return "application/msword";
    if (n.endsWith(".xls")) return "application/vnd.ms-excel";
    if (n.endsWith(".ppt")) return "application/vnd.ms-powerpoint";
  }
  const conhecido = tipoRealDoArquivo(conteudo, nome);
  if (conhecido) return conhecido;
  // CSV e TXT: texto sem bytes nulos no início.
  if ((n.endsWith(".csv") || n.endsWith(".txt")) && !conteudo.subarray(0, 4096).includes(0))
    return n.endsWith(".csv") ? "text/csv" : "text/plain";
  return null;
}

// --- Categorias (cadastro auxiliar) -----------------------------------------------------------

export const CATEGORIAS_PADRAO = [
  ["societario", "Societário"],
  ["contabil", "Contábil e financeiro"],
  ["fiscal", "Fiscal"],
  ["trabalhista", "Trabalhista"],
  ["contratos", "Contratos comerciais"],
  ["imobiliario", "Imobiliário"],
  ["ambiental", "Ambiental"],
  ["pi", "Propriedade intelectual"],
  ["tecnologia", "Tecnologia"],
  ["contencioso", "Contencioso"],
  ["outros", "Outros"],
  // Materiais de apresentação (e-book e OnePager): cada versão é uma versão de documento destas categorias.
  ["ebook_teaser", "E-book teaser"],
  ["ebook_completo", "E-book completo"],
  ["onepager_teaser", "OnePager teaser"],
  ["onepager_completo", "OnePager completo"],
] as const;

export type Categoria = { id: string; nome: string; emUso: number; semNda: boolean };

export async function listarCategorias(acesso: Acesso | null): Promise<Categoria[]> {
  const recurso = (await pode(acesso, "cadastros", "ver")) ? "cadastros" : "deals";
  const a = await exigirPermissao(acesso, recurso, "ver");
  return comTenant(a.tenant.id, async (tx) => {
    const cats = await tx
      .select({ id: categoriaDocumento.id, nome: categoriaDocumento.nome, semNda: categoriaDocumento.semNda })
      .from(categoriaDocumento)
      .orderBy(asc(categoriaDocumento.nome));
    const uso = await tx
      .select({ id: documento.categoriaId, n: sql<number>`count(*)::int` })
      .from(documento)
      .groupBy(documento.categoriaId);
    const n = new Map(uso.map((u) => [u.id, u.n]));
    return cats.map((c) => ({ ...c, emUso: n.get(c.id) ?? 0 }));
  });
}

export async function salvarCategoria(
  acesso: Acesso | null,
  dados: { id?: string; nome: string; semNda?: boolean },
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "cadastros", dados.id ? "editar" : "criar");
  const semNda = Boolean(dados.semNda);
  const nome = dados.nome.trim();
  if (nome.length < 2 || nome.length > 120) return { erro: "documentos.erros.nomeCategoria" };
  const r = await comTenant(a.tenant.id, (tx) =>
    dados.id && uuidValido(dados.id)
      ? tx
          .update(categoriaDocumento)
          .set({ nome, semNda })
          .where(eq(categoriaDocumento.id, dados.id))
          .returning({ id: categoriaDocumento.id })
      : tx
          .insert(categoriaDocumento)
          .values({ tenantId: a.tenant.id, nome, semNda })
          .returning({ id: categoriaDocumento.id }),
  ).catch(() => "duplicada" as const);
  if (r === "duplicada") return { erro: "documentos.erros.categoriaJaExiste" };
  if (!r[0]) return { erro: "documentos.erros.categoriaNaoEncontrada" };
  await auditar(
    a,
    dados.id ? "categoria_documento.editada" : "categoria_documento.criada",
    "tenant",
    a.tenant.id,
    { nome, semNda },
  );
  return { ok: true };
}

/** Categoria em uso não é excluída (os documentos ficariam sem categoria). */
export async function excluirCategoria(acesso: Acesso | null, id: string): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "cadastros", "excluir");
  if (!uuidValido(id)) return { erro: "documentos.erros.categoriaNaoEncontrada" };
  const r = await comTenant(a.tenant.id, async (tx) => {
    const [uso] = await tx
      .select({ id: documento.id })
      .from(documento)
      .where(eq(documento.categoriaId, id))
      .limit(1);
    if (uso) return "emUso" as const;
    return tx
      .delete(categoriaDocumento)
      .where(eq(categoriaDocumento.id, id))
      .returning({ id: categoriaDocumento.id });
  });
  if (r === "emUso") return { erro: "documentos.erros.categoriaEmUso" };
  if (!r[0]) return { erro: "documentos.erros.categoriaNaoEncontrada" };
  await auditar(a, "categoria_documento.excluida", "tenant", a.tenant.id);
  return { ok: true };
}

/** Nega com AcessoNegado e registra a negação na auditoria (ADR-0013). */
async function negar(a: AcessoTenant, acao: Acao, dealId: string): Promise<never> {
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(eventoAuditoria).values({
      tenantId: a.tenant.id,
      tipo: "acesso.negado",
      atorId: a.usuario.id,
      alvoTipo: "recurso",
      detalhes: { recurso: "documentos", acao, dealId },
    }),
  );
  throw new AcessoNegado();
}

// --- Contexto da pessoa no data room de um negócio ---------------------------------------

/** Grupo de uma participação: "vendedor" ou `c:<compradora>` (ela e quem trabalha para ela). */
function grupoDe(empresas: EmpresaNoNegocio[], p: { empresaId: string | null; lado: Lado | null }) {
  const lado = ladoDaParticipacao(empresas, p);
  return lado === "vendedor"
    ? "vendedor"
    : lado === "comprador"
      ? `c:${compradoraDaEmpresa(empresas, p.empresaId) ?? "-"}`
      : null;
}

/**
 * Grupo da empresa do contratante no negócio ("vendedor" ou `c:<compradora>`). Vale para o que
 * foi feito por quem não tem grupo no negócio (administrador que não participa, quem saiu): conta
 * como o lado do contratante, nunca como "qualquer um".
 */
export const grupoDoContratanteNoNegocio = cache(async (a: AcessoTenant, dealId: string) => {
  const [empresas, contratantes] = await Promise.all([
    empresasDoNegocio(a, dealId),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ empresaId: dealEmpresa.empresaId })
        .from(dealEmpresa)
        .innerJoin(empresa, eq(empresa.id, dealEmpresa.empresaId))
        .where(and(eq(dealEmpresa.dealId, dealId), eq(empresa.doContratante, true))),
    ),
  ]);
  return (
    contratantes
      .map((c) => grupoDe(empresas, { empresaId: c.empresaId, lado: null }))
      .find((g): g is string => g !== null) ?? "vendedor"
  );
});

export async function contextoDoDataRoom(a: AcessoTenant, dealId: string) {
  const ctx = await contextoDeEtapas(a, dealId);
  const minhas = a.administrador
    ? []
    : await comTenant(a.tenant.id, (tx) =>
        tx
          .select({
            perfilId: participacaoDeal.perfilId,
            alcance: participacaoDeal.alcance,
            etapaIds: participacaoDeal.etapaIds,
          })
          .from(participacaoDeal)
          .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
          .where(
            and(
              eq(participacaoDeal.dealId, dealId),
              eq(pessoa.usuarioId, a.usuario.id),
              sql`${participacaoDeal.perfilId} is not null`,
              sql`(${participacaoDeal.prazo} is null or ${participacaoDeal.prazo} >= current_date)`,
            ),
          ),
      );
  const paiDe = new Map(ctx.etapas.map((e) => [e.id, e.paiId]));
  /** Perfis da pessoa que alcançam a etapa (para a lista de acesso por perfil). */
  const perfisNa = (etapaId: string | null) =>
    new Set(
      minhas
        .filter(
          (p) =>
            p.alcance === "deal" ||
            (etapaId !== null &&
              (p.etapaIds.includes(etapaId) || p.etapaIds.includes(paiDe.get(etapaId) ?? ""))),
        )
        .map((p) => p.perfilId!),
    );
  const pode = (etapaId: string | null, acao: Acao) => concede(ctx.matrizNa(etapaId), "documentos", acao);
  // Grupo de cada participante: "vendedor" ou a compradora (ela e quem trabalha para ela).
  const [todos, empresas, grupoDoContratante] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          usuarioId: pessoa.usuarioId,
          empresaId: participacaoDeal.empresaId,
          lado: participacaoDeal.lado,
        })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .where(and(eq(participacaoDeal.dealId, dealId), sql`${pessoa.usuarioId} is not null`)),
    ),
    empresasDoNegocio(a, dealId),
    grupoDoContratanteNoNegocio(a, dealId),
  ]);
  const grupoDaParticipacao = (p: { empresaId: string | null; lado: Lado | null }) => grupoDe(empresas, p);
  const gruposDe = new Map<string, Set<string>>();
  for (const p of todos) {
    const grupo = grupoDaParticipacao(p);
    if (!grupo) continue;
    gruposDe.set(p.usuarioId!, (gruposDe.get(p.usuarioId!) ?? new Set()).add(grupo));
  }
  // Quem não tem grupo no negócio (administrador que não participa, ou quem saiu) conta como o
  // lado do contratante: nunca como "qualquer grupo" (sigilo entre compradoras e entre lados).
  const meusGrupos = gruposDe.get(a.usuario.id) ?? new Set<string>();
  const gruposEfetivos = (usuarioId: string | null) => {
    const deles = usuarioId ? gruposDe.get(usuarioId) : undefined;
    return deles && deles.size > 0 ? deles : new Set([grupoDoContratante]);
  };
  /** Mesmo grupo de quem enviou (acesso por perfil não atravessa lados nem compradoras). */
  const mesmoGrupo = (usuarioId: string | null) =>
    [...gruposEfetivos(usuarioId)].some((g) => meusGrupos.has(g));
  /** Quem enviou é do lado vendedor: só ele libera "Todos os participantes" a todas as compradoras. */
  const doLadoVendedor = (usuarioId: string | null) => gruposEfetivos(usuarioId).has("vendedor");
  /** Só lado comprador (sem o vendedor): vê apenas a própria compradora (e o vendedor, se liberado). */
  const soComprador = !a.administrador && !meusGrupos.has("vendedor");
  /**
   * Pessoa que pode entrar na lista de acesso de quem envia: do lado comprador, só a própria
   * compradora (e quem trabalha para ela) e o lado vendedor; nunca outra compradora.
   */
  const podeIncluir = (usuarioId: string) => {
    if (!soComprador) return true;
    const deles = gruposDe.get(usuarioId);
    return Boolean(deles && [...deles].some((g) => g === "vendedor" || meusGrupos.has(g)));
  };
  return {
    ...ctx,
    perfisNa,
    podeDoc: pode,
    gruposDe,
    meusGrupos,
    mesmoGrupo,
    doLadoVendedor,
    soComprador,
    podeIncluir,
  };
}

/**
 * Nome de quem agiu, como o lado comprador pode ver (decisão de 2026-12-01): pessoa do lado
 * vendedor vira o rótulo "Lado vendedor"; pessoa de outra compradora não aparece (null). Para o
 * lado vendedor e administradores, o nome como está.
 */
export function nomeVistoPeloComprador(
  ctx: {
    soComprador: boolean;
    mesmoGrupo: (u: string | null) => boolean;
    doLadoVendedor: (u: string | null) => boolean;
  },
  usuarioId: string | null,
  nome: string | null,
  rotuloDoVendedor: string,
): string | null {
  if (!ctx.soComprador || usuarioId === null) return nome;
  if (ctx.mesmoGrupo(usuarioId)) return nome;
  return ctx.doLadoVendedor(usuarioId) ? rotuloDoVendedor : null;
}

type RegrasDeGrupo = {
  mesmoGrupo: (usuarioId: string | null) => boolean;
  doLadoVendedor: (usuarioId: string | null) => boolean;
  meusGrupos: Set<string>;
};

/** Lista aprovada para o lado comprador cobre a pessoa ("Todos" aprovado ou ela na lista). */
export const liberacaoCobre = (l: { todos: boolean; usuarios: string[] } | null, usuarioId: string) =>
  Boolean(l && (l.todos || l.usuarios.includes(usuarioId)));

function versaoVisivel(
  a: AcessoTenant,
  v: {
    enviadoPor: string | null;
    todos: boolean;
    acessoRestrito: boolean;
    liberacao: { todos: boolean; usuarios: string[] } | null;
  },
  acessos: { perfilId: string | null; usuarioId: string | null }[],
  perfis: Set<string>,
  g: RegrasDeGrupo,
) {
  // Gerada de template com CPF (ADR-0007, adendos de 2026-12-02 e 2026-12-12): só quem gerou.
  if (v.acessoRestrito) return v.enviadoPor === a.usuario.id;
  if (a.administrador || v.enviadoPor === a.usuario.id) return true;
  if (!versaoVisivelPelaLista(a, v, acessos, perfis, g)) return false;
  // Dupla checagem (2026-12-07): versão do lado vendedor só chega ao lado comprador depois que
  // um aprovador aprovou a lista (inclusões esperam; remoções já valem pela lista atual).
  if (!g.meusGrupos.has("vendedor") && g.doLadoVendedor(v.enviadoPor))
    return liberacaoCobre(v.liberacao, a.usuario.id);
  return true;
}

function versaoVisivelPelaLista(
  a: AcessoTenant,
  v: { enviadoPor: string | null; todos: boolean },
  acessos: { perfilId: string | null; usuarioId: string | null }[],
  perfis: Set<string>,
  g: RegrasDeGrupo,
) {
  // "Todos os participantes": do lado vendedor abre para todos os que participam; vindo de uma
  // compradora, só para a própria equipe e o lado vendedor (uma compradora nunca libera a outra).
  if (
    v.todos &&
    (g.doLadoVendedor(v.enviadoPor) || g.mesmoGrupo(v.enviadoPor) || g.meusGrupos.has("vendedor"))
  )
    return true;
  if (acessos.some((x) => x.usuarioId === a.usuario.id)) return true;
  // Por perfil: só no grupo de quem enviou (o "Advogado" da vendedora não abre para o da compradora).
  return g.mesmoGrupo(v.enviadoPor) && acessos.some((x) => x.perfilId !== null && perfis.has(x.perfilId));
}

// --- Consulta --------------------------------------------------------------------------------

export type VersaoNaTela = {
  id: string;
  numero: number;
  nomeArquivo: string;
  tamanho: number;
  situacao: "enviando" | "disponivel" | "bloqueado" | "anonimizacao";
  enviadoPor: string | null;
  criadoEm: Date;
  comentario: string | null;
  /** Tipo real do arquivo (para saber se tem prévia). */
  tipo: string | null;
  acesso: string[];
  /** Lista atual (para "Alterar quem vê"). */
  acessoIds: { todos: boolean; perfis: string[]; usuarios: string[] };
  podeAlterarAcesso: boolean;
  podeEditarComentario: boolean;
  podeBaixar: boolean;
  podeExcluir: boolean;
  /** Nomes de clientes trocados pelos códigos (anonimização de clientes). */
  anonimizada: boolean;
  /** Original guardado e a pessoa pode baixá-lo (quem enviou, administradores e quem vê a tabela). */
  podeBaixarOriginal: boolean;
  /** Pode ver na tela (lupa) o original que espera a revisão da anonimização (lado de quem enviou). */
  podeVerEmRevisao: boolean;
  /** Espera a decisão de quem enviou sobre trocar os nomes dos clientes. */
  podeRevisarAnonimizacao: boolean;
  /** Nome do template de origem, quando o arquivo foi gerado de um template (ADR-0027). */
  templateOrigem: string | null;
  /** Gerada de template com CPF: só quem gerou vê (ADR-0007, adendo de 2026-12-12). */
  acessoRestrito: boolean;
  /**
   * Liberação ao lado comprador (dupla checagem): só o lado vendedor e administradores veem;
   * null para o lado comprador e quando não há nada a aprovar.
   */
  liberacao: "pendente" | "aprovada" | "recusada" | null;
  /** Pode aprovar ou recusar a liberação pendente (marcado como aprovador e não foi quem pediu). */
  podeDecidirLiberacao: boolean;
};

export type DocumentoNaTela = {
  id: string;
  titulo: string;
  categoria: string | null;
  etapaId: string | null;
  etapa: string | null;
  versoes: VersaoNaTela[];
  podeNovaVersao: boolean;
  categoriaId: string | null;
  /** Quem criou, administradores ou quem edita documentos na etapa: título e categoria. */
  podeEditar: boolean;
};

export type DataRoom = {
  documentos: DocumentoNaTela[];
  /** Etapas e subetapas em que a pessoa pode enviar (null = geral). */
  destinos: { id: string | null; nome: string }[];
  categorias: { id: string; nome: string }[];
  /** Todas as etapas do negócio (para o filtro; a etapa inclui as subetapas). */
  etapas: { id: string; nome: string; paiId: string | null }[];
  opcoesDeAcesso: {
    perfis: { id: string; nome: string }[];
    /** grupos: "vendedor" ou `c:<compradora>` (a compradora e quem trabalha para ela). */
    usuarios: { id: string; nome: string; lado: string | null; grupos: string[] }[];
  };
  /** Usuários do mesmo lado de quem envia (pré-seleção da lista de acesso). */
  meuLado: string[];
  fechado: boolean;
  /** Edição de DOCX no navegador ligada (ADR-0026). */
  editorDocx: boolean;
  /** Horas em que uma versão ainda pode ser excluída (para a ajuda da tela). */
  horasExclusao: number;
};

/** Documentos do negócio que a pessoa vê (só as versões liberadas a ela). */
async function dataRoomDoNegocioSemCache(acesso: Acesso | null, dealId: string): Promise<DataRoom | null> {
  const a = exigirTenant(acesso);
  if (!uuidValido(dealId)) return null;
  const ctx = await contextoDoDataRoom(a, dealId);
  const nomeEtapa = new Map(
    ctx.etapas.map((e) => [
      e.id,
      e.paiId ? `${ctx.etapas.find((p) => p.id === e.paiId)?.nome ?? ""} › ${e.nome}` : e.nome,
    ]),
  );
  const fechado = Boolean(await negocioFechado(a, dealId));
  const [docs, versoes, acessos, categorias, participantes, empresas] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          id: documento.id,
          titulo: documento.titulo,
          etapaId: documento.etapaId,
          categoria: categoriaDocumento.nome,
          categoriaId: documento.categoriaId,
          criadoPor: documento.criadoPor,
        })
        .from(documento)
        .leftJoin(categoriaDocumento, eq(categoriaDocumento.id, documento.categoriaId))
        .where(eq(documento.dealId, dealId))
        .orderBy(asc(documento.titulo)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ v: documentoVersao, autor: usuario.name })
        .from(documentoVersao)
        .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
        .leftJoin(usuario, eq(usuario.id, documentoVersao.enviadoPor))
        .where(eq(documento.dealId, dealId))
        .orderBy(desc(documentoVersao.numero)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          versaoId: versaoAcesso.versaoId,
          perfilId: versaoAcesso.perfilId,
          usuarioId: versaoAcesso.usuarioId,
          perfil: perfil.nome,
          usuario: usuario.name,
        })
        .from(versaoAcesso)
        .innerJoin(documentoVersao, eq(documentoVersao.id, versaoAcesso.versaoId))
        .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
        .leftJoin(perfil, eq(perfil.id, versaoAcesso.perfilId))
        .leftJoin(usuario, eq(usuario.id, versaoAcesso.usuarioId))
        .where(eq(documento.dealId, dealId)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ id: categoriaDocumento.id, nome: categoriaDocumento.nome })
        .from(categoriaDocumento)
        .orderBy(asc(categoriaDocumento.nome)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          usuarioId: pessoa.usuarioId,
          nome: pessoa.nome,
          perfilId: participacaoDeal.perfilId,
          perfil: perfil.nome,
          empresaId: participacaoDeal.empresaId,
          lado: participacaoDeal.lado,
        })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .innerJoin(perfil, eq(perfil.id, participacaoDeal.perfilId))
        .where(and(eq(participacaoDeal.dealId, dealId), sql`${pessoa.usuarioId} is not null`)),
    ),
    empresasDoNegocio(a, dealId),
  ]);
  const acessosPor = Map.groupBy(acessos, (x) => x.versaoId);
  const veOriginais = versoes.some(({ v }) => v.anonimizada) && (await veTabelaDoNegocio(a, dealId));
  const prazoExclusao = await prazoDeExclusaoMs(a.tenant.id);
  const minhaAlcada = versoes.some(({ v }) => v.liberacaoSituacao === "pendente")
    ? await import("./liberacao-ao-comprador").then((m) => m.alcadaDeLiberacao(a))
    : null;
  const versoesPor = Map.groupBy(versoes, (x) => x.v.documentoId);
  const vendedor = a.administrador || ctx.meusGrupos.has("vendedor");
  const podeVerVendedora =
    vendedor ||
    empresas.some(
      (e) =>
        e.compradora &&
        ctx.meusGrupos.has(`c:${e.empresaId}`) &&
        e.situacaoFunil !== null &&
        ["nda", "proposta", "escolhida"].includes(e.situacaoFunil),
    );
  const pessoaVisivel = (usuarioId: string) => {
    if (vendedor) return true;
    const deles = ctx.gruposDe.get(usuarioId) ?? new Set<string>();
    if (deles.has("vendedor")) return podeVerVendedora;
    return [...deles].some((g) => ctx.meusGrupos.has(g));
  };
  const rotuloDoVendedor = ctx.soComprador ? (await tradutor())("documentos.ladoVendedor") : "";
  const documentos: DocumentoNaTela[] = [];
  for (const d of docs) {
    const perfis = ctx.perfisNa(d.etapaId);
    if (!ctx.podeDoc(d.etapaId, "ver")) continue;
    const visiveis = (versoesPor.get(d.id) ?? []).filter(
      ({ v }) =>
        versaoVisivel(a, v, acessosPor.get(v.id) ?? [], perfis, ctx) &&
        (v.situacao === "disponivel" || v.enviadoPor === a.usuario.id || a.administrador),
    );
    if (visiveis.length === 0) continue;
    documentos.push({
      id: d.id,
      titulo: d.titulo,
      categoria: d.categoria,
      etapaId: d.etapaId,
      etapa: d.etapaId ? (nomeEtapa.get(d.etapaId) ?? null) : null,
      podeNovaVersao: !fechado && ctx.podeDoc(d.etapaId, "criar"),
      categoriaId: d.categoriaId,
      podeEditar:
        !fechado && (d.criadoPor === a.usuario.id || a.administrador || ctx.podeDoc(d.etapaId, "editar")),
      versoes: visiveis.map(({ v, autor }) => ({
        id: v.id,
        numero: v.numero,
        nomeArquivo: v.nomeArquivo,
        tamanho: v.tamanho,
        tipo: v.tipoDeConteudo,
        situacao: v.situacao,
        enviadoPor: nomeVistoPeloComprador(ctx, v.enviadoPor, autor, rotuloDoVendedor),
        criadoEm: v.criadoEm,
        comentario: v.comentario,
        // Do lado comprador, a lista não mostra pessoas de outras compradoras (nem a ids delas).
        acesso: v.todos
          ? [TODOS]
          : (acessosPor.get(v.id) ?? [])
              .filter((x) => !x.usuarioId || pessoaVisivel(x.usuarioId))
              .map((x) => x.perfil ?? x.usuario ?? "—"),
        acessoIds:
          v.enviadoPor === a.usuario.id || a.administrador || vendedor
            ? {
                todos: v.todos,
                perfis: (acessosPor.get(v.id) ?? []).flatMap((x) => (x.perfilId ? [x.perfilId] : [])),
                usuarios: (acessosPor.get(v.id) ?? []).flatMap((x) => (x.usuarioId ? [x.usuarioId] : [])),
              }
            : { todos: v.todos, perfis: [], usuarios: [] },
        podeAlterarAcesso:
          !fechado && !v.acessoRestrito && (v.enviadoPor === a.usuario.id || a.administrador),
        podeEditarComentario: !fechado && (v.enviadoPor === a.usuario.id || a.administrador),
        podeBaixar: v.situacao === "disponivel" && ctx.podeDoc(d.etapaId, "baixar"),
        anonimizada: v.anonimizada,
        templateOrigem: v.templateOrigemNome,
        acessoRestrito: v.acessoRestrito,
        podeBaixarOriginal:
          v.anonimizada &&
          Boolean(v.chaveOriginal) &&
          (v.enviadoPor === a.usuario.id || a.administrador || veOriginais || ctx.mesmoGrupo(v.enviadoPor)) &&
          ctx.podeDoc(d.etapaId, "baixar"),
        podeVerEmRevisao:
          v.situacao === "anonimizacao" &&
          (v.enviadoPor === a.usuario.id || a.administrador || veOriginais || ctx.mesmoGrupo(v.enviadoPor)) &&
          ctx.podeDoc(d.etapaId, "baixar"),
        podeRevisarAnonimizacao:
          !fechado && v.situacao === "anonimizacao" && (v.enviadoPor === a.usuario.id || a.administrador),
        liberacao: vendedor ? (v.liberacaoSituacao ?? null) : null,
        podeDecidirLiberacao:
          !fechado &&
          vendedor &&
          !!minhaAlcada &&
          v.liberacaoSituacao === "pendente" &&
          (v.liberacaoPedidaPor !== a.usuario.id || minhaAlcada === "simples"),
        podeExcluir:
          !fechado &&
          !v.baixadaPorOutros &&
          Date.now() - v.criadoEm.getTime() < prazoExclusao &&
          (v.enviadoPor === a.usuario.id || a.administrador || concede(ctx.matrizNa(null), "deal", "editar")),
      })),
    });
  }
  const destinos = [
    ...(ctx.podeDoc(null, "criar") ? [{ id: null, nome: "" }] : []),
    ...ctx.etapas
      .slice()
      .sort((x, y) => (x.paiId ?? x.id).localeCompare(y.paiId ?? y.id) || x.ordem - y.ordem)
      .filter((e) => ctx.podeDoc(e.id, "criar"))
      .map((e) => ({ id: e.id as string | null, nome: nomeEtapa.get(e.id) ?? e.nome })),
  ];
  // Ordem das etapas como no negócio (etapa, depois as subetapas).
  const ordemDe = new Map(ctx.etapas.filter((e) => !e.paiId).map((e) => [e.id, e.ordem]));
  destinos.sort((x, y) => {
    if (x.id === null) return -1;
    if (y.id === null) return 1;
    const ex = ctx.etapas.find((e) => e.id === x.id)!;
    const ey = ctx.etapas.find((e) => e.id === y.id)!;
    const ox = ordemDe.get(ex.paiId ?? ex.id)! * 1000 + (ex.paiId ? ex.ordem : 0);
    const oy = ordemDe.get(ey.paiId ?? ey.id)! * 1000 + (ey.paiId ? ey.ordem : 0);
    return ox - oy;
  });
  const usuarios = [
    ...new Map(
      participantes
        .filter((p) => pessoaVisivel(p.usuarioId!))
        .map((p) => [
          p.usuarioId!,
          {
            id: p.usuarioId!,
            nome: p.nome,
            lado: ladoDaParticipacao(empresas, p),
            grupos: [...(ctx.gruposDe.get(p.usuarioId!) ?? [])],
          },
        ]),
    ).values(),
  ].sort((x, y) => x.nome.localeCompare(y.nome));
  return {
    documentos,
    destinos,
    categorias,
    etapas: ordenarEtapas(ctx.etapas).map((e) => ({
      id: e.id,
      nome: nomeEtapa.get(e.id) ?? e.nome,
      paiId: e.paiId ?? null,
    })),
    opcoesDeAcesso: {
      perfis: [
        ...new Map(participantes.map((p) => [p.perfilId!, { id: p.perfilId!, nome: p.perfil }])).values(),
      ].sort((x, y) => x.nome.localeCompare(y.nome)),
      usuarios,
    },
    meuLado: usuarios
      .filter(
        (u) =>
          u.id !== a.usuario.id && [...(ctx.gruposDe.get(u.id) ?? [])].some((g) => ctx.meusGrupos.has(g)),
      )
      .map((u) => u.id),
    fechado,
    horasExclusao: prazoExclusao / 3_600_000,
    editorDocx: Boolean(
      process.env.EDITOR_DOCX_URL?.trim() && (process.env.EDITOR_DOCX_SEGREDO?.trim().length ?? 0) >= 32,
    ),
  };
}

// --- Envio -----------------------------------------------------------------------------------

const DadosEnvio = z.object({
  documentoId: z.string().optional(),
  titulo: z.string().trim().max(200).optional(),
  etapaId: z.string().nullable().optional(),
  categoriaId: z.string().optional(),
  nomeArquivo: z.string().trim().min(1).max(200),
  tamanho: z.number().int().positive(),
  comentario: z.string().trim().max(2000).optional(),
  perfis: z.array(z.string()).default([]),
  usuarios: z.array(z.string()).default([]),
  todos: z.boolean().default(false),
});

/**
 * Prepara o envio de um documento novo ou de uma nova versão: confere a
 * permissão na etapa, registra a versão "enviando" com a lista de acesso e
 * devolve o link temporário para o navegador enviar o arquivo.
 */
export async function iniciarEnvio(
  acesso: Acesso | null,
  dealId: string,
  dados: z.input<typeof DadosEnvio>,
  /** Só do servidor (nunca do navegador): versão de acesso restrito a quem envia (CPF). */
  interno: { restrito?: boolean } = {},
): Promise<{ versaoId: string; url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!uuidValido(dealId)) return { erro: "documentos.erros.naoEncontrado" };
  const fechado = await negocioFechado(a, dealId);
  if (fechado) return fechado;
  const r = DadosEnvio.safeParse(dados);
  if (!r.success) return { erro: "documentos.erros.dadosInvalidos" };
  const d = r.data;
  if (d.tamanho > TAMANHO_MAXIMO_DOCUMENTO) return { erro: "documentos.erros.grande" };
  const ext = d.nomeArquivo.toLowerCase().split(".").pop() ?? "";
  if (!EXTENSOES.includes(ext)) return { erro: "documentos.erros.formato" };
  const ctx = await contextoDoDataRoom(a, dealId);
  let documentoId = d.documentoId && uuidValido(d.documentoId) ? d.documentoId : null;
  let etapaId: string | null = null;
  if (documentoId) {
    const [doc] = await comTenant(a.tenant.id, (tx) =>
      tx
        .select()
        .from(documento)
        .where(and(eq(documento.id, documentoId!), eq(documento.dealId, dealId))),
    );
    if (!doc) return { erro: "documentos.erros.naoEncontrado" };
    etapaId = doc.etapaId;
  } else {
    if (!d.titulo || d.titulo.length < 2)
      return { erro: "documentos.erros.tituloObrigatorio", campo: "titulo" };
    etapaId = d.etapaId && uuidValido(d.etapaId) ? d.etapaId : null;
    if (etapaId && !ctx.etapas.some((e) => e.id === etapaId))
      return { erro: "documentos.erros.etapaInvalida" };
  }
  if (!ctx.podeDoc(etapaId, "criar")) {
    await negar(a, "criar", dealId);
  }
  // A lista só restringe: perfis e usuários que participam do negócio.
  const validos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: participacaoDeal.perfilId, usuarioId: pessoa.usuarioId })
      .from(participacaoDeal)
      .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
      .where(eq(participacaoDeal.dealId, dealId)),
  );
  const restrito = interno.restrito === true;
  // Restrita: sem lista (só quem envia vê).
  const perfis = restrito ? [] : [...new Set(d.perfis)].filter((p) => validos.some((v) => v.perfilId === p));
  const usuarios = restrito
    ? []
    : [...new Set(d.usuarios)].filter((u) => validos.some((v) => v.usuarioId === u) && ctx.podeIncluir(u));
  const versaoId = randomUUID();
  const chave = chaveDoArquivo(a.tenant.id, "documentos", dealId, versaoId);
  await comTenant(a.tenant.id, async (tx) => {
    if (!documentoId) {
      // A FK simples não aplica RLS: confere que a categoria é deste tenant (B2).
      let categoriaId = d.categoriaId && uuidValido(d.categoriaId) ? d.categoriaId : null;
      if (categoriaId) {
        const [cat] = await tx
          .select({ id: categoriaDocumento.id })
          .from(categoriaDocumento)
          .where(eq(categoriaDocumento.id, categoriaId));
        if (!cat) categoriaId = null;
      }
      const [novo] = await tx
        .insert(documento)
        .values({
          tenantId: a.tenant.id,
          dealId,
          etapaId,
          categoriaId,
          titulo: d.titulo!,
          criadoPor: a.usuario.id,
        })
        .returning({ id: documento.id });
      documentoId = novo.id;
    }
    const [{ ultimo }] = await tx
      .select({ ultimo: max(documentoVersao.numero) })
      .from(documentoVersao)
      .where(eq(documentoVersao.documentoId, documentoId));
    await tx.insert(documentoVersao).values({
      id: versaoId,
      tenantId: a.tenant.id,
      documentoId,
      numero: (ultimo ?? 0) + 1,
      nomeArquivo: d.nomeArquivo,
      tamanho: d.tamanho,
      chave,
      comentario: d.comentario || null,
      todos: restrito ? false : d.todos,
      acessoRestrito: restrito,
      enviadoPor: a.usuario.id,
    });
    const linhas = [
      ...perfis.map((perfilId) => ({ tenantId: a.tenant.id, versaoId, perfilId })),
      ...usuarios.map((usuarioId) => ({ tenantId: a.tenant.id, versaoId, usuarioId })),
    ];
    if (linhas.length) await tx.insert(versaoAcesso).values(linhas);
  });
  return { versaoId, url: await gerarLinkDeEnvio(chave, "application/octet-stream", 30 * 60) };
}

/** Depois do envio: confere o tamanho, o tipo real e o antivírus; libera ou bloqueia a versão. */
export async function concluirEnvio(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ ok: true; anonimizacao?: boolean } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!uuidValido(versaoId)) return { erro: "documentos.erros.naoEncontrado" };
  const [linha] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ v: documentoVersao, dealId: documento.dealId, titulo: documento.titulo })
      .from(documentoVersao)
      .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
      .where(eq(documentoVersao.id, versaoId)),
  );
  if (!linha || linha.v.enviadoPor !== a.usuario.id || linha.v.situacao !== "enviando")
    return { erro: "documentos.erros.naoEncontrado" };
  // A2: lê o envio da chave temporária; só os bytes verificados vão para a chave final.
  const conteudo = await lerEnvio(linha.v.chave);
  const recusar = async (erro: string, situacao: "bloqueado" | null) => {
    await descartarEnvio(linha.v.chave);
    await comTenant(a.tenant.id, async (tx) => {
      if (situacao)
        await tx.update(documentoVersao).set({ situacao }).where(eq(documentoVersao.id, versaoId));
      else await removerVersaoEDocumentoVazio(tx, versaoId, linha.v.documentoId);
    });
    return { erro };
  };
  if (!conteudo || conteudo.length !== linha.v.tamanho)
    return recusar("documentos.erros.envioIncompleto", null);
  const tipo = tipoDoDocumento(conteudo, linha.v.nomeArquivo);
  if (!tipo) return recusar("documentos.erros.formato", null);
  if ((await verificarArquivo(conteudo)) === "bloqueado") {
    await auditar(a, "documento.bloqueado", "deal", linha.dealId, { versaoId });
    const admins = await comTenant(a.tenant.id, (tx) =>
      tx.execute<{ usuario_id: string }>(
        sql`select usuario_id from vinculo_tenant where tenant_id = ${a.tenant.id} and administrador and situacao = 'ativo'`,
      ),
    ).catch(() => ({ rows: [] as { usuario_id: string }[] }));
    await comTenant(a.tenant.id, async (tx) => {
      for (const ad of admins.rows) await notificar(tx, a.tenant.id, ad.usuario_id, "arquivo_bloqueado");
    });
    return recusar("documentos.erros.bloqueado", "bloqueado");
  }
  await efetivarEnvio(linha.v.chave, conteudo, tipo);
  // Anonimização de clientes: se o documento cita clientes de uma anonimização do
  // negócio, fica esperando a decisão de quem enviou (ninguém mais vê até lá).
  // Arquivo com imagem (foto, escaneado, tabela colada) em negócio com anonimização:
  // espera sempre; o OCR lê as imagens e propõe as tarjas (ADR-0029, adendo de 2026-12-08).
  const termos = await termosDoNegocio(a.tenant.id, linha.dealId);
  const comImagens = termos.length > 0 && (await temImagensParaOcr(conteudo, tipo));
  if (comImagens || (await citaClientes(termos, conteudo, tipo))) {
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(documentoVersao)
        .set({ situacao: "anonimizacao", tipoDeConteudo: tipo })
        .where(eq(documentoVersao.id, versaoId)),
    );
    if (comImagens) await solicitarOcrDaVersao(a.tenant.id, versaoId);
    await auditar(a, "documento.enviado", "deal", linha.dealId, {
      documentoId: linha.v.documentoId,
      versao: linha.v.numero,
      titulo: linha.titulo,
      anonimizacao: true,
      ...(comImagens ? { imagens: true } : {}),
    });
    return { ok: true, anonimizacao: true };
  }
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(documentoVersao)
      .set({ situacao: "disponivel", tipoDeConteudo: tipo })
      .where(eq(documentoVersao.id, versaoId)),
  );
  // Texto para a busca por conteúdo (ADR-0022), depois do antivírus.
  await guardarTextoDaVersao(a.tenant.id, versaoId, conteudo, tipo);
  await auditar(a, "documento.enviado", "deal", linha.dealId, {
    documentoId: linha.v.documentoId,
    versao: linha.v.numero,
    titulo: linha.titulo,
  });
  await avisarQuemPassouAVer(a, versaoId);
  return { ok: true };
}

type Tx = Parameters<Parameters<typeof comTenant>[1]>[0];
async function removerVersaoEDocumentoVazio(tx: Tx, versaoId: string, documentoId: string) {
  await tx.delete(documentoVersao).where(eq(documentoVersao.id, versaoId));
  const [resta] = await tx
    .select({ id: documentoVersao.id })
    .from(documentoVersao)
    .where(eq(documentoVersao.documentoId, documentoId))
    .limit(1);
  if (!resta) await tx.delete(documento).where(eq(documento.id, documentoId));
}

/** Versão que a pessoa pode ver (com o documento e a etapa), ou null. */
/** Versão que a pessoa vê, com o contexto do data room (também usada pela assinatura eletrônica). */
export async function versaoAcessivel(a: AcessoTenant, versaoId: string) {
  if (!uuidValido(versaoId)) return null;
  const [linha] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        v: documentoVersao,
        dealId: documento.dealId,
        etapaId: documento.etapaId,
        titulo: documento.titulo,
      })
      .from(documentoVersao)
      .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
      .where(eq(documentoVersao.id, versaoId)),
  );
  if (!linha) return null;
  const ctx = await contextoDoDataRoom(a, linha.dealId);
  const acessos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: versaoAcesso.perfilId, usuarioId: versaoAcesso.usuarioId })
      .from(versaoAcesso)
      .where(eq(versaoAcesso.versaoId, versaoId)),
  );
  if (
    !ctx.podeDoc(linha.etapaId, "ver") ||
    !versaoVisivel(a, linha.v, acessos, ctx.perfisNa(linha.etapaId), ctx)
  )
    return null;
  return { ...linha, ctx };
}

/**
 * versaoAcessivel para o que a própria pessoa pediu (link, botão, API): se a versão existe e ela
 * não a vê, a tela diz "não encontrado" e a tentativa vai para a auditoria (teste de 2026-12-21).
 * As consultas internas ("quem mais vê", avisos, envio externo) continuam com versaoAcessivel.
 */
async function versaoPedidaPelaPessoa(a: AcessoTenant, versaoId: string) {
  const x = await versaoAcessivel(a, versaoId);
  if (!x)
    await registrarSeExistir(a, { tabela: documentoVersao, id: documentoVersao.id }, versaoId, "documentos");
  return x;
}

/** Link temporário de download (só versão disponível e com "Documentos × baixar"); auditado. */
export async function linkDeDownload(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await versaoPedidaPelaPessoa(a, versaoId);
  if (!x || x.v.situacao !== "disponivel") return { erro: "documentos.erros.naoEncontrado" };
  if (!x.ctx.podeDoc(x.etapaId, "baixar")) await negar(a, "baixar", x.dealId);
  if (x.v.enviadoPor !== a.usuario.id && !x.v.baixadaPorOutros)
    await comTenant(a.tenant.id, (tx) =>
      tx.update(documentoVersao).set({ baixadaPorOutros: true }).where(eq(documentoVersao.id, versaoId)),
    );
  await auditar(a, "documento.baixado", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { url: await gerarLinkDeDownload(x.v.chave, x.v.nomeArquivo) };
}

/** Limites do ZIP (vários documentos de uma vez). */
export const MAXIMO_DE_VERSOES_NO_ZIP = 100;
export const TAMANHO_MAXIMO_DO_ZIP = 300 * 1024 * 1024;

/**
 * Vários documentos num ZIP (D6): cada versão passa pelas mesmas regras do
 * download individual (vê a versão, pode baixar na etapa, disponível) e gera
 * o seu evento de auditoria. As que a pessoa não pode baixar ficam de fora.
 */
export async function zipDeVersoes(
  acesso: Acesso | null,
  versaoIds: string[],
): Promise<{ conteudo: Uint8Array; nome: string; incluidas: number } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const ids = [...new Set(versaoIds)].filter(uuidValido).slice(0, MAXIMO_DE_VERSOES_NO_ZIP);
  if (ids.length === 0) return { erro: "documentos.erros.escolhaDocumentos" };
  // Baixar em lote exige confirmação recente (o download de um documento só, não).
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const arquivos: Record<string, Uint8Array> = {};
  let total = 0;
  let negocio: string | null = null;
  for (const id of ids) {
    const x = await versaoPedidaPelaPessoa(a, id);
    if (!x || x.v.situacao !== "disponivel" || !x.ctx.podeDoc(x.etapaId, "baixar")) continue;
    if (negocio && negocio !== x.dealId) continue; // um negócio por ZIP
    negocio = x.dealId;
    total += x.v.tamanho;
    if (total > TAMANHO_MAXIMO_DO_ZIP) return { erro: "documentos.erros.zipGrandeDemais" };
    const conteudo = await lerArquivo(x.v.chave);
    if (!conteudo) continue;
    // Nome único dentro do ZIP: "Título (v2) - arquivo.pdf".
    const base = `${x.titulo} (v${x.v.numero}) - ${x.v.nomeArquivo}`.replace(/[\\/:*?"<>|]/g, "_");
    let nome = base;
    for (let n = 2; arquivos[nome]; n++) nome = `${n} - ${base}`;
    arquivos[nome] = conteudo;
    if (x.v.enviadoPor !== a.usuario.id && !x.v.baixadaPorOutros)
      await comTenant(a.tenant.id, (tx) =>
        tx.update(documentoVersao).set({ baixadaPorOutros: true }).where(eq(documentoVersao.id, id)),
      );
    await auditar(a, "documento.baixado", "deal", x.dealId, {
      documentoId: x.v.documentoId,
      versao: x.v.numero,
      zip: true,
    });
  }
  const incluidas = Object.keys(arquivos).length;
  if (incluidas === 0) return { erro: "documentos.erros.nadaParaBaixar" };
  // Arquivos já comprimidos (PDF, Office, imagens) não ganham com nova compressão: nível baixo.
  const conteudo = zipSync(arquivos, { level: 1 });
  const data = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return { conteudo, nome: `documentos-${data}.zip`, incluidas };
}

/** Tamanho máximo para visualizar na tela (acima disso, só baixando). */
export const TAMANHO_MAXIMO_PREVIA = 50 * 1024 * 1024;

/**
 * Conteúdo de uma versão para a prévia na tela (PDF e imagens): mesma
 * permissão de baixar, com o seu evento de auditoria.
 */
export async function conteudoParaVisualizar(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ conteudo: Uint8Array; tipo: string; nome: string } | null> {
  const a = exigirTenant(acesso);
  const x = await versaoPedidaPelaPessoa(a, versaoId);
  if (!x || !x.v.tipoDeConteudo) return null;
  // Disponível; ou esperando a revisão da anonimização, só para o lado de quem enviou (o arquivo ainda é o original).
  const emRevisao =
    x.v.situacao === "anonimizacao" &&
    (x.v.enviadoPor === a.usuario.id ||
      a.administrador ||
      x.ctx.mesmoGrupo(x.v.enviadoPor) ||
      (await veTabelaDoNegocio(a, x.dealId)));
  if (x.v.situacao !== "disponivel" && !emRevisao) return null;
  if (!(x.v.tipoDeConteudo === "application/pdf" || x.v.tipoDeConteudo.startsWith("image/"))) return null;
  if (x.v.tamanho > TAMANHO_MAXIMO_PREVIA) return null;
  if (!x.ctx.podeDoc(x.etapaId, "baixar")) await negar(a, "baixar", x.dealId);
  const conteudo = await lerArquivo(x.v.chave);
  if (!conteudo) return null;
  await auditar(a, "documento.visualizado", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { conteudo, tipo: x.v.tipoDeConteudo, nome: x.v.nomeArquivo };
}

/** Exclui uma versão (D8): quem enviou ou o Coordenador, em até 24 h e se ninguém mais baixou. */
export async function excluirVersao(
  acesso: Acesso | null,
  versaoId: string,
  /** Troca automática de versão (e-book e OnePager): não é exclusão pedida pela pessoa. */
  semConfirmacao = false,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const x = await versaoPedidaPelaPessoa(a, versaoId);
  if (!x) return { erro: "documentos.erros.naoEncontrado" };
  const fechado = await negocioFechado(a, x.dealId);
  if (fechado) return fechado;
  const podeQuem =
    x.v.enviadoPor === a.usuario.id || a.administrador || concede(x.ctx.matrizNa(null), "deal", "editar");
  if (!podeQuem) await negar(a, "excluir", x.dealId);
  if (x.v.baixadaPorOutros || Date.now() - x.v.criadoEm.getTime() >= (await prazoDeExclusaoMs(a.tenant.id)))
    return { erro: "documentos.erros.naoExcluivel" };
  if (!semConfirmacao) {
    const confirmacao = await exigirConfirmacaoRecente(a);
    if (confirmacao) return confirmacao;
  }
  await apagarArquivo(x.v.chave).catch(() => null);
  await comTenant(a.tenant.id, (tx) => removerVersaoEDocumentoVazio(tx, versaoId, x.v.documentoId));
  await auditar(a, "documento.versao_excluida", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
    titulo: x.titulo,
  });
  return { ok: true };
}

/** Marcador que a tela traduz como "Todos os participantes". */
const TODOS = "__todos__";

/**
 * Altera quem vê uma versão já enviada (quem a enviou ou os administradores),
 * por exemplo para liberá-la ao outro lado. A lista só restringe a quem
 * participa do negócio; a mudança fica na auditoria.
 */
const DadosEdicao = z.object({
  titulo: z.string().trim().min(1, "documentos.erros.tituloObrigatorio").max(200),
  categoriaId: z.string().optional(),
});

/** Título e categoria do documento: quem o criou, administradores ou quem edita documentos na etapa. */
export async function editarDocumento(
  acesso: Acesso | null,
  documentoId: string,
  dados: z.input<typeof DadosEdicao>,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const d = DadosEdicao.safeParse(dados);
  if (!d.success) return { erro: d.error.issues[0].message, campo: "titulo" };
  if (!uuidValido(documentoId)) return { erro: "documentos.erros.naoEncontrado" };
  const [doc] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(documento).where(eq(documento.id, documentoId)),
  );
  if (!doc) return { erro: "documentos.erros.naoEncontrado" };
  const dr = await dataRoomDoNegocioSemCache(a, doc.dealId);
  const naTela = dr?.documentos.find((x) => x.id === documentoId);
  if (!naTela) return { erro: "documentos.erros.naoEncontrado" };
  if (!naTela.podeEditar) await negar(a, "editar", doc.dealId);
  const categoriaId =
    d.data.categoriaId && dr!.categorias.some((c) => c.id === d.data.categoriaId) ? d.data.categoriaId : null;
  await comTenant(a.tenant.id, (tx) =>
    tx.update(documento).set({ titulo: d.data.titulo, categoriaId }).where(eq(documento.id, documentoId)),
  );
  await auditar(a, "documento.editado", "deal", doc.dealId, { documentoId, titulo: d.data.titulo });
  return { ok: true };
}

/** Comentário de uma versão: quem a enviou ou administradores. */
export async function editarComentarioDaVersao(
  acesso: Acesso | null,
  versaoId: string,
  comentario: string,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const texto = comentario.trim().slice(0, 2000);
  const x = await versaoPedidaPelaPessoa(a, versaoId);
  if (!x) return { erro: "documentos.erros.naoEncontrado" };
  if (x.v.enviadoPor !== a.usuario.id && !a.administrador) await negar(a, "editar", x.dealId);
  const fechado = await negocioFechado(a, x.dealId);
  if (fechado) return fechado;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(documentoVersao)
      .set({ comentario: texto || null })
      .where(eq(documentoVersao.id, versaoId)),
  );
  await auditar(a, "documento.comentario_editado", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { ok: true };
}

export async function alterarAcessoDaVersao(
  acesso: Acesso | null,
  versaoId: string,
  dados: { todos: boolean; perfis: string[]; usuarios: string[] },
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const x = await versaoPedidaPelaPessoa(a, versaoId);
  if (!x) return { erro: "documentos.erros.naoEncontrado" };
  const fechado = await negocioFechado(a, x.dealId);
  if (fechado) return fechado;
  if (x.v.enviadoPor !== a.usuario.id && !a.administrador) await negar(a, "editar", x.dealId);
  // Versão com CPF fica só com quem a gerou (ADR-0007): a lista não abre para mais ninguém.
  if (x.v.acessoRestrito) return { erro: "documentos.erros.acessoRestrito" };
  const validos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: participacaoDeal.perfilId, usuarioId: pessoa.usuarioId })
      .from(participacaoDeal)
      .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
      .where(eq(participacaoDeal.dealId, x.dealId)),
  );
  const perfis = [...new Set(dados.perfis)].filter((p) => validos.some((v) => v.perfilId === p));
  const ctx = await contextoDoDataRoom(a, x.dealId);
  const usuarios = [...new Set(dados.usuarios)].filter(
    (u) => validos.some((v) => v.usuarioId === u) && ctx.podeIncluir(u),
  );
  await comTenant(a.tenant.id, async (tx) => {
    await tx.update(documentoVersao).set({ todos: dados.todos }).where(eq(documentoVersao.id, versaoId));
    await tx.delete(versaoAcesso).where(eq(versaoAcesso.versaoId, versaoId));
    const linhas = [
      ...perfis.map((perfilId) => ({ tenantId: a.tenant.id, versaoId, perfilId })),
      ...usuarios.map((usuarioId) => ({ tenantId: a.tenant.id, versaoId, usuarioId })),
    ];
    if (linhas.length) await tx.insert(versaoAcesso).values(linhas);
  });
  await auditar(a, "documento.acesso_alterado", "deal", x.dealId, {
    titulo: x.titulo,
    versao: x.v.numero,
    todos: dados.todos,
  });
  if (x.v.situacao === "disponivel") await avisarQuemPassouAVer(a, versaoId);
  return { ok: true };
}

/** Lista de acesso da última versão (pré-preenchimento de uma nova versão). */
export async function acessoDaUltimaVersao(acesso: Acesso | null, documentoId: string) {
  const a = exigirTenant(acesso);
  if (!uuidValido(documentoId)) return { perfis: [], usuarios: [] };
  const [ultima] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: documentoVersao.id })
      .from(documentoVersao)
      .where(eq(documentoVersao.documentoId, documentoId))
      .orderBy(desc(documentoVersao.numero))
      .limit(1),
  );
  const visivel = ultima ? await versaoAcessivel(a, ultima.id) : null;
  if (!ultima || !visivel) return { perfis: [], usuarios: [] };
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: versaoAcesso.perfilId, usuarioId: versaoAcesso.usuarioId })
      .from(versaoAcesso)
      .where(eq(versaoAcesso.versaoId, ultima.id)),
  );
  // Do lado comprador, o pré-preenchimento não traz pessoas de outras compradoras.
  const ctx = await contextoDoDataRoom(a, visivel.dealId);
  return {
    todos: visivel.v.todos,
    perfis: linhas.flatMap((l) => (l.perfilId ? [l.perfilId] : [])),
    usuarios: linhas.flatMap((l) => (l.usuarioId && ctx.podeIncluir(l.usuarioId) ? [l.usuarioId] : [])),
  };
}

export type AcessoDoUltimoEnvio = {
  documentoId: string;
  titulo: string;
  numero: number;
  todos: boolean;
  perfis: { id: string; nome: string }[];
  usuarios: { id: string; nome: string }[];
};

/**
 * Lista de acesso da última versão que a pessoa enviou neste negócio (atalho
 * "Usar as mesmas permissões do último documento que você enviou"), já com
 * os nomes para mostrar antes de aplicar. Só perfis e pessoas que ela pode
 * escolher hoje (os mesmos de "Quem pode ver"); null se ainda não enviou nada.
 */
export async function acessoDoUltimoEnvio(
  acesso: Acesso | null,
  dealId: string,
): Promise<AcessoDoUltimoEnvio | null> {
  const a = exigirTenant(acesso);
  if (!uuidValido(dealId)) return null;
  const [ultima] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        id: documentoVersao.id,
        numero: documentoVersao.numero,
        todos: documentoVersao.todos,
        documentoId: documento.id,
        titulo: documento.titulo,
      })
      .from(documentoVersao)
      .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
      .where(
        and(
          eq(documento.dealId, dealId),
          eq(documentoVersao.enviadoPor, a.usuario.id),
          sql`${documentoVersao.situacao} <> 'enviando'`,
        ),
      )
      .orderBy(desc(documentoVersao.criadoEm))
      .limit(1),
  );
  if (!ultima) return null;
  const dr = await dataRoomDoNegocioSemCache(a, dealId);
  if (!dr) return null;
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: versaoAcesso.perfilId, usuarioId: versaoAcesso.usuarioId })
      .from(versaoAcesso)
      .where(eq(versaoAcesso.versaoId, ultima.id)),
  );
  const perfis = new Set(linhas.flatMap((l) => (l.perfilId ? [l.perfilId] : [])));
  const usuarios = new Set(linhas.flatMap((l) => (l.usuarioId ? [l.usuarioId] : [])));
  return {
    documentoId: ultima.documentoId,
    titulo: ultima.titulo,
    numero: ultima.numero,
    todos: ultima.todos,
    perfis: dr.opcoesDeAcesso.perfis.filter((p) => perfis.has(p.id)),
    usuarios: dr.opcoesDeAcesso.usuarios
      .filter((u) => usuarios.has(u.id))
      .map((u) => ({ id: u.id, nome: u.nome })),
  };
}

/** Reaproveitado dentro do mesmo carregamento de página (React cache; gravações não usam). */
export const dataRoomDoNegocio = cache(dataRoomDoNegocioSemCache);

// --- Anonimização de clientes nos documentos (item 33 e V2) ---------------------------------

async function citaClientes(
  termos: Awaited<ReturnType<typeof termosDoNegocio>>,
  conteudo: Uint8Array,
  tipo: string,
) {
  if (!tipoSuportado(tipo)) return false;
  if (!termos.length) return false;
  const r = await analisarArquivo(conteudo, tipo, termos);
  return r.porCodigo.size > 0 || r.parecidos.length > 0;
}

/** Versão esperando a decisão sobre a anonimização, de quem enviou (ou administrador). */
async function versaoEmRevisao(a: AcessoTenant, versaoId: string) {
  if (!uuidValido(versaoId)) return null;
  const [linha] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ v: documentoVersao, dealId: documento.dealId, titulo: documento.titulo })
      .from(documentoVersao)
      .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
      .where(eq(documentoVersao.id, versaoId)),
  );
  if (!linha || linha.v.situacao !== "anonimizacao") return null;
  if (linha.v.enviadoPor !== a.usuario.id && !a.administrador) return null;
  if (await negocioFechado(a, linha.dealId)) return null;
  return linha;
}

/** Leitura das imagens (OCR) de uma versão em revisão, se houver. */
async function ocrDaRevisao(tenantId: string, versaoId: string) {
  const [o] = await comTenant(tenantId, (tx) =>
    tx
      .select({
        situacao: documentoOcr.situacao,
        proposta: documentoOcr.proposta,
        paginasLidas: documentoOcr.paginasLidas,
        paginasTotal: documentoOcr.paginasTotal,
      })
      .from(documentoOcr)
      .where(eq(documentoOcr.versaoId, versaoId)),
  );
  return o ?? null;
}
const aindaLendo = (o: { situacao: string } | null) =>
  !!o && (o.situacao === "pendente" || o.situacao === "processando");

export type RevisaoDaAnonimizacao = {
  versaoId: string;
  titulo: string;
  nomeArquivo: string;
  /**
   * Imagens do arquivo (foto, escaneado, tabela colada), lidas por OCR: "lendo"
   * enquanto a leitura não termina (a decisão espera); tarjas propostas para
   * os nomes exatos (os parecidos entram se aprovados).
   */
  imagens: {
    situacao: "lendo" | "pronta" | "sem_texto" | "falhou";
    tarjas: number;
    paginasLidas: number | null;
    paginasTotal: number | null;
  } | null;
  /** Quem vê a tabela de correspondência vê os nomes; os demais, só os códigos e os trechos. */
  veTabela: boolean;
  clientes: { codigo: string; nome: string | null; ocorrencias: number }[];
  parecidos: {
    trecho: string;
    codigo: string | null;
    nome: string | null;
    semelhanca: number;
    ocorrencias: number;
  }[];
};

export async function revisaoDaAnonimizacao(
  acesso: Acesso | null,
  versaoId: string,
): Promise<RevisaoDaAnonimizacao | null> {
  const a = exigirTenant(acesso);
  const x = await versaoEmRevisao(a, versaoId);
  if (!x) return null;
  const conteudo = await lerArquivo(x.v.chave);
  if (!conteudo || !x.v.tipoDeConteudo) return null;
  const termos = await termosDoNegocio(a.tenant.id, x.dealId);
  const analise = await analisarArquivo(conteudo, x.v.tipoDeConteudo, termos);
  const veTabela = await veTabelaDoNegocio(a, x.dealId);
  const nomes = veTabela ? await nomesPorCodigo(a.tenant.id, x.dealId) : new Map<string, string>();
  // Nomes e parecidos do texto somados aos das imagens.
  const ocr = await ocrDaRevisao(a.tenant.id, versaoId);
  const proposta = aindaLendo(ocr) ? null : (ocr?.proposta ?? null);
  const porCodigo = new Map(analise.porCodigo);
  for (const [codigo, n] of Object.entries(proposta?.porCodigo ?? {}))
    porCodigo.set(codigo, (porCodigo.get(codigo) ?? 0) + n);
  const parecidos = [...analise.parecidos];
  for (const p of proposta?.parecidos ?? []) {
    const igual = parecidos.find((q) => normalizar(q.trecho) === normalizar(p.trecho));
    if (igual) igual.ocorrencias += p.ocorrencias;
    else parecidos.push(p);
  }
  return {
    versaoId,
    titulo: x.titulo,
    nomeArquivo: x.v.nomeArquivo,
    veTabela,
    imagens: ocr
      ? {
          situacao: aindaLendo(ocr)
            ? "lendo"
            : ocr.situacao === "concluido"
              ? "pronta"
              : ocr.situacao === "sem_texto"
                ? "sem_texto"
                : "falhou",
          tarjas: proposta?.tarjas.filter((t) => t.parecido === null).length ?? 0,
          paginasLidas: ocr.paginasLidas,
          paginasTotal: ocr.paginasTotal,
        }
      : null,
    clientes: [...porCodigo]
      .sort((p, q) => q[1] - p[1])
      .map(([codigo, ocorrencias]) => ({ codigo, nome: nomes.get(codigo) ?? null, ocorrencias })),
    parecidos: parecidos.slice(0, 50).map((p) => ({
      trecho: p.trecho,
      codigo: veTabela ? p.codigo : null,
      nome: veTabela ? p.termo : null,
      semelhanca: p.semelhanca,
      ocorrencias: p.ocorrencias,
    })),
  };
}

const Decisao = z.object({
  substituir: z.boolean(),
  /** Trechos parecidos que a pessoa aprovou para trocar também. */
  parecidos: z.array(z.string().max(300)).max(50).default([]),
  /** Guardar os parecidos aprovados como variações de grafia dos clientes. */
  guardarVariacoes: z.boolean().default(false),
});

/**
 * Monta o arquivo anonimizado (sem gravar): troca os nomes do texto pelos
 * códigos e pinta as tarjas nas imagens (nomes exatos e os parecidos
 * aprovados). `mudou` falso: não havia nada para trocar.
 */
async function montarAnonimizado(
  a: AcessoTenant,
  dealId: string,
  conteudo: Uint8Array,
  tipo: string,
  proposta: PropostaDeImagens | null,
  aprovados: string[],
) {
  const termos = await termosDoNegocio(a.tenant.id, dealId);
  const analise = tipoSuportado(tipo) ? await analisarArquivo(conteudo, tipo, termos) : null;
  const aceitos = new Set(aprovados.map(normalizar));
  const extras = (analise?.parecidos ?? []).filter((p) => aceitos.has(normalizar(p.trecho)));
  let final = conteudo;
  let porCodigo = new Map<string, number>();
  let mudou = false;
  if (analise && (analise.porCodigo.size > 0 || extras.length > 0)) {
    const r = await anonimizarArquivo(conteudo, tipo, [
      ...termos,
      ...extras.map((p) => ({ termo: p.trecho, codigo: p.codigo, clienteId: p.clienteId })),
    ]);
    if ("erro" in r) return { erro: `documentos.erros.anonimizacao.${r.erro}` } as ErroDeServico;
    final = r.conteudo;
    porCodigo = new Map(r.porCodigo);
    mudou = true;
  }
  let tarjas = 0;
  if (proposta) {
    const escolhidas = tarjasEscolhidas(proposta, aprovados);
    const r = await aplicarTarjas(final, tipo, proposta, escolhidas);
    if ("erro" in r) return { erro: `documentos.erros.anonimizacao.${r.erro}` } as ErroDeServico;
    if (r.aplicadas) {
      final = r.conteudo;
      tarjas = r.aplicadas;
      mudou = true;
      for (const t of escolhidas) porCodigo.set(t.codigo, (porCodigo.get(t.codigo) ?? 0) + 1);
    }
    for (const p of proposta.parecidos)
      if (
        aceitos.has(normalizar(p.trecho)) &&
        !extras.some((e) => normalizar(e.trecho) === normalizar(p.trecho))
      )
        extras.push(p);
  }
  return { conteudo: final, mudou, porCodigo, tarjas, extras };
}

const chaveDaPrevia = (tenantId: string, dealId: string, versaoId: string) =>
  chaveDoArquivo(tenantId, "documentos", dealId, versaoId, "previa");

/**
 * Prévia da anonimização (opção C do adendo de 2026-12-08 ao ADR-0029): o
 * arquivo como vai ficar, para quem enviou conferir as tarjas antes de
 * decidir. Link curto; registrado na auditoria.
 */
export async function previaDaAnonimizacao(
  acesso: Acesso | null,
  versaoId: string,
  dados: { parecidos?: string[] },
): Promise<{ url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const aprovados = z
    .array(z.string().max(300))
    .max(50)
    .safeParse(dados?.parecidos ?? []);
  if (!aprovados.success) return { erro: "documentos.erros.dadosInvalidos" };
  const x = await versaoEmRevisao(a, versaoId);
  if (!x || !x.v.tipoDeConteudo) return { erro: "documentos.erros.naoEncontrado" };
  const ocr = await ocrDaRevisao(a.tenant.id, versaoId);
  if (aindaLendo(ocr)) return { erro: "documentos.erros.anonimizacao.lendoImagens" };
  const conteudo = await lerArquivo(x.v.chave);
  if (!conteudo) return { erro: "documentos.erros.naoEncontrado" };
  const m = await montarAnonimizado(
    a,
    x.dealId,
    conteudo,
    x.v.tipoDeConteudo,
    ocr?.proposta ?? null,
    aprovados.data,
  );
  if ("erro" in m) return m;
  const chave = chaveDaPrevia(a.tenant.id, x.dealId, versaoId);
  await gravarArquivo(chave, m.conteudo, "application/octet-stream");
  await auditar(a, "documento.previa_da_anonimizacao", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { url: await gerarLinkDeDownload(chave, `previa-${x.v.nomeArquivo}`) };
}

/**
 * Decide a anonimização de uma versão: troca os nomes pelos códigos e pinta
 * as tarjas nas imagens (guarda o original com acesso restrito) ou mantém o
 * arquivo como foi enviado. Libera a versão nos dois casos e registra na
 * auditoria (sem os nomes). Com imagens, só depois que o OCR terminar.
 */
export async function decidirAnonimizacao(
  acesso: Acesso | null,
  versaoId: string,
  dados: z.input<typeof Decisao>,
): Promise<{ ok: true; substituicoes: number } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const d = Decisao.safeParse(dados);
  if (!d.success) return { erro: "documentos.erros.dadosInvalidos" };
  const x = await versaoEmRevisao(a, versaoId);
  if (!x || !x.v.tipoDeConteudo) return { erro: "documentos.erros.naoEncontrado" };
  const ocr = await ocrDaRevisao(a.tenant.id, versaoId);
  if (aindaLendo(ocr)) return { erro: "documentos.erros.anonimizacao.lendoImagens" };
  const tipo = x.v.tipoDeConteudo;
  const conteudo = await lerArquivo(x.v.chave);
  if (!conteudo) return { erro: "documentos.erros.naoEncontrado" };
  const liberar = async (
    final: Uint8Array,
    campos: Partial<typeof documentoVersao.$inferInsert>,
    substituiu: boolean,
  ) => {
    await comTenant(a.tenant.id, async (tx) => {
      await tx
        .update(documentoVersao)
        .set({ situacao: "disponivel", ...campos })
        .where(eq(documentoVersao.id, versaoId));
      // A leitura feita para a revisão é refeita no arquivo final: texto para a
      // busca e, se houve troca, conferência (avisa se algum nome sobrou).
      if (ocr) await tx.delete(documentoOcr).where(eq(documentoOcr.versaoId, versaoId));
    });
    await apagarArquivo(chaveDaPrevia(a.tenant.id, x.dealId, versaoId)).catch(() => null);
    await guardarTextoDaVersao(a.tenant.id, versaoId, final, tipo, { avisarClientes: substituiu });
    await avisarQuemPassouAVer(a, versaoId, true);
  };
  const manter = async () => {
    await liberar(conteudo, {}, false);
    await auditar(a, "documento.anonimizacao_recusada", "deal", x.dealId, {
      documentoId: x.v.documentoId,
      versao: x.v.numero,
    });
    return { ok: true as const, substituicoes: 0 };
  };
  if (!d.data.substituir) return manter();
  const m = await montarAnonimizado(a, x.dealId, conteudo, tipo, ocr?.proposta ?? null, d.data.parecidos);
  if ("erro" in m) return m;
  // Nada para trocar (ex.: imagem sem nomes): libera como foi enviado.
  if (!m.mudou) return manter();
  // Original guardado à parte (acesso restrito); o anonimizado é o que circula.
  const chaveOriginal = chaveDoArquivo(a.tenant.id, "documentos", x.dealId, versaoId, "original");
  await gravarArquivo(chaveOriginal, conteudo, "application/octet-stream");
  await gravarArquivo(x.v.chave, m.conteudo, "application/octet-stream");
  await liberar(m.conteudo, { chaveOriginal, anonimizada: true, tamanho: m.conteudo.length }, true);
  if (d.data.guardarVariacoes && m.extras.length) {
    const porCliente = new Map<string, string[]>();
    for (const p of m.extras)
      if (p.clienteId) porCliente.set(p.clienteId, [...(porCliente.get(p.clienteId) ?? []), p.trecho]);
    await acrescentarVariacoes(a, porCliente);
  }
  const substituicoes = [...m.porCodigo.values()].reduce((soma, n) => soma + n, 0);
  await auditar(a, "documento.anonimizado", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
    substituicoes,
    clientes: m.porCodigo.size,
    parecidos: m.extras.length,
    ...(ocr ? { tarjas: m.tarjas } : {}),
  });
  return { ok: true, substituicoes };
}

/** Link do arquivo original de uma versão anonimizada (acesso restrito; auditado). */
export async function linkDoOriginal(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await versaoPedidaPelaPessoa(a, versaoId);
  if (!x || x.v.situacao !== "disponivel" || !x.v.anonimizada || !x.v.chaveOriginal)
    return { erro: "documentos.erros.naoEncontrado" };
  if (!x.ctx.podeDoc(x.etapaId, "baixar")) await negar(a, "baixar", x.dealId);
  const permitido =
    x.v.enviadoPor === a.usuario.id ||
    a.administrador ||
    x.ctx.mesmoGrupo(x.v.enviadoPor) ||
    (await veTabelaDoNegocio(a, x.dealId));
  if (!permitido) await negar(a, "baixar", x.dealId);
  await auditar(a, "documento.original_baixado", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { url: await gerarLinkDeDownload(x.v.chaveOriginal, x.v.nomeArquivo) };
}

/**
 * Avisa (sino e, depois, e-mail agrupado) quem passou a ver a versão. Em segundo
 * plano pelo Inngest; fora do ar, na hora. Import dinâmico: o módulo de avisos usa este.
 */
async function avisarQuemPassouAVer(a: AcessoTenant, versaoId: string, soMesmoLado = false) {
  // Antes do aviso: abre (ou fecha) o pedido de aprovação da liberação ao lado comprador.
  try {
    const m = await import("./liberacao-ao-comprador");
    await m.atualizarPedidoDeLiberacao(a, versaoId);
  } catch {
    // Sem log de conteúdo (ADR-0007).
  }
  // O aviso nunca derruba o envio nem a mudança de acesso.
  try {
    await agendarAvisoDeDocumento(
      { tenantId: a.tenant.id, versaoId, autorId: a.usuario.id, soMesmoLado },
      (x) =>
        import("./documentos-avisos").then((m) =>
          m.avisarDocumentoDisponivel(x.tenantId, x.versaoId, x.autorId, x.soMesmoLado),
        ),
    );
  } catch {
    // Sem log de conteúdo (ADR-0007).
  }
}

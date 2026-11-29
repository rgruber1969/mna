import { randomUUID } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import { formatarCnpj } from "@/config/documentos";
import { estaLigada } from "@/config/funcionalidades";
import {
  ALVOS_DE_TEMPLATE,
  CATALOGO,
  codigoDaTag,
  codigoDoCampo,
  opcoesDeTag,
  type AlvoDoTemplate,
} from "@/config/templates";
import {
  apagarArquivo,
  chaveDoArquivo,
  gerarLinkDeDownload,
  gravarArquivo,
  lerArquivo,
} from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import { empresa, templateDocumento, usuario } from "@/server/db/esquema";
import {
  acharPadroes,
  acharValores,
  aplicarTags,
  paragrafosDoModelo,
  preencherModelo,
  tagsDoModelo,
  tagsForaDoCatalogo,
  TIPO_DOCX,
  variantes,
  type DadosDoTemplate,
  type ErroDoModelo,
  type OcorrenciaProposta,
  type ValorConhecido,
} from "@/server/templates/motor";
import { AcessoNegado, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { verificarArquivo } from "./antivirus";
import {
  concluirArquivoDoContrato,
  iniciarArquivoDoContrato,
  listarContratos,
  obterContrato,
} from "./contratos";
import { concluirEnvio, dataRoomDoNegocio, iniciarEnvio } from "./documentos";
import { converterPdfEmDocx, editorDocxLigado } from "./editor-docx";
import { auditar } from "./empresas";
import { obterNegocio, paginaDeNegocios } from "./negocios";
import type { Acao } from "./permissoes/catalogo";
import { exigirPermissao } from "./permissoes/verificador";

/**
 * Templates de documentos (ADR-0027): modelos Word (DOCX) do tenant com
 * tags `{{grupo.campo}}` de um catálogo fechado por destino (Negócio ou
 * Contrato), preenchidos pela biblioteca docxtemplater com os dados que
 * quem gera pode ver. PDF enviado é convertido em DOCX pelo servidor de
 * edição. Ao enviar, as tags são propostas (registro de base ou modo
 * genérico) e só as confirmadas são trocadas; o modelo é gravado depois da
 * confirmação. O documento gerado vai para o data room (negócio) ou para os
 * arquivos do contrato. Cadastrar: "Cadastros gerais"; gerar: criar
 * documentos no negócio ou editar o contrato. Tudo auditado, sem conteúdo.
 */

export const TAMANHO_MAXIMO_TEMPLATE = 10 * 1024 * 1024;

const desligada = { erro: "templates.erros.funcionalidadeDesligada" } as const;
const semPermissao = { erro: "erros.acessoNegado" } as const;

/** Permissão em "Cadastros gerais"; recusa auditada (acesso.negado) e devolvida como erro. */
async function permitido(acesso: Acesso | null, acao: Acao): Promise<AcessoTenant | ErroDeServico> {
  try {
    return await exigirPermissao(acesso, "cadastros", acao);
  } catch (e) {
    if (e instanceof AcessoNegado) return semPermissao;
    throw e;
  }
}

const erroDoModelo = (e: ErroDoModelo): ErroDeServico =>
  e.erro === "arquivo_invalido"
    ? { erro: "templates.erros.arquivoInvalido" }
    : { erro: "templates.erros.modeloInvalido", parametros: { detalhes: e.detalhes.join("; ") } };

// --- Consulta --------------------------------------------------------------------------------

export type TemplateNaLista = {
  id: string;
  nome: string;
  alvo: AlvoDoTemplate;
  nomeArquivo: string;
  tamanho: number;
  origem: "docx" | "pdf";
  criadoPor: string | null;
  atualizadoEm: string;
};

export type TelaDeTemplates = {
  templates: TemplateNaLista[];
  /** Registros de base que a pessoa vê (para propor as tags a partir dos valores). */
  negocios: { id: string; nome: string }[];
  contratos: { id: string; nome: string }[];
  editorDocx: boolean;
};

async function listar(a: AcessoTenant, alvo?: AlvoDoTemplate): Promise<TemplateNaLista[]> {
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ t: templateDocumento, criadoPor: usuario.name })
      .from(templateDocumento)
      .leftJoin(usuario, eq(usuario.id, templateDocumento.criadoPor))
      .where(alvo ? eq(templateDocumento.alvo, alvo) : undefined)
      .orderBy(asc(templateDocumento.alvo), asc(templateDocumento.nome)),
  );
  return linhas.map(({ t, criadoPor }) => ({
    id: t.id,
    nome: t.nome,
    alvo: t.alvo,
    nomeArquivo: t.nomeArquivo,
    tamanho: t.tamanho,
    origem: t.origem,
    criadoPor,
    atualizadoEm: t.atualizadoEm.toISOString(),
  }));
}

/** Tela de Configurações → Documentos → Templates (quem vê os cadastros gerais). */
export async function telaDeTemplates(acesso: Acesso | null): Promise<TelaDeTemplates | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "ver");
  if ("erro" in a) return a;
  const [templates, pagina, contratos] = await Promise.all([
    listar(a),
    paginaDeNegocios(a, {}, { pagina: 1, porPagina: 100, ordem: "numero", direcao: "desc" }).catch(
      () => null,
    ),
    listarContratos(a, {}).catch(() => []),
  ]);
  return {
    templates,
    negocios: (pagina?.itens ?? []).map((n) => ({ id: n.id, nome: n.nome })),
    contratos: contratos.map((c) => ({
      id: c.id,
      nome: c.negocio ? `${c.titulo} · ${c.negocio}` : c.titulo,
    })),
    editorDocx: editorDocxLigado(),
  };
}

/** Templates de um destino, para gerar (quem gera; a permissão é conferida ao gerar). */
export async function templatesParaGerar(
  acesso: Acesso | null,
  alvo: string,
): Promise<{ id: string; nome: string; alvo: AlvoDoTemplate }[] | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("templatesDocx")) return desligada;
  if (!(ALVOS_DE_TEMPLATE as readonly string[]).includes(alvo)) return { erro: "templates.erros.alvo" };
  return (await listar(a, alvo as AlvoDoTemplate)).map((t) => ({ id: t.id, nome: t.nome, alvo: t.alvo }));
}

// --- Dados do registro -----------------------------------------------------------------------

const br = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");
const reais = (v: string | null | undefined) =>
  v ? Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "";
const cnpj = (v: string | null | undefined) => (v ? formatarCnpj(v) : "");

function datasDeHoje() {
  const agora = new Date();
  return {
    hoje: agora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    hojeExtenso: agora.toLocaleDateString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  };
}

/** Dados do negócio que a pessoa vê (vendedoras só se ela vê o lado vendedor). */
async function dadosDoNegocio(
  a: AcessoTenant,
  id: string,
): Promise<{ titulo: string; dados: DadosDoTemplate } | null> {
  const n = await obterNegocio(a, id).catch(() => null);
  if (!n) return null;
  const cnpjDe = new Map(n.empresas.map((e) => [e.empresaId, e.cnpj]));
  const unicas = <T extends { empresaId: string }>(xs: T[]) =>
    xs.filter((x, i) => xs.findIndex((y) => y.empresaId === x.empresaId) === i);
  const vendedoras = unicas(n.empresas.filter((e) => /vendedor/i.test(e.papel))).map((e) => ({
    nome: e.nome,
    cnpj: cnpj(e.cnpj),
  }));
  const compradoras = unicas(n.compradoras).map((c) => ({
    nome: c.nome,
    cnpj: cnpj(cnpjDe.get(c.empresaId)),
  }));
  return {
    titulo: n.codinome,
    dados: {
      negocio: {
        numero: String(n.numero),
        codinome: n.codinome,
        nome: n.nome,
        tipo: n.tipo ?? "",
        valorEstimado: reais(n.valorEstimado),
        previsaoFechamento: br(n.previsaoFechamento),
        dataInicio: br(n.dataInicio),
        vendedoras: vendedoras.map((x) => x.nome).join("; "),
        compradoras: compradoras.map((x) => x.nome).join("; "),
      },
      escritorio: { nome: a.tenant.nomeExibido },
      data: datasDeHoje(),
      vendedoras,
      compradoras,
    },
  };
}

/** Dados do contrato que a pessoa vê. */
async function dadosDoContrato(
  a: AcessoTenant,
  id: string,
): Promise<{ titulo: string; dados: DadosDoTemplate; podeEditar: boolean } | null> {
  const c = await obterContrato(a, id).catch(() => null);
  if (!c) return null;
  const ids = c.partes.map((p) => p.empresaId);
  const cnpjs = ids.length
    ? await comTenant(a.tenant.id, (tx) =>
        tx.select({ id: empresa.id, cnpj: empresa.cnpj }).from(empresa).where(inArray(empresa.id, ids)),
      )
    : [];
  const cnpjDe = new Map(cnpjs.map((x) => [x.id, x.cnpj]));
  const partes = (papel: "contratante" | "contratada") =>
    c.partes
      .filter((p) => p.papel === papel)
      .map((p) => ({ nome: p.nome, cnpj: cnpj(cnpjDe.get(p.empresaId)) }));
  const tr = await tradutor();
  const percentual = c.successFeePercentual
    ? `${Number(c.successFeePercentual).toLocaleString("pt-BR")}%`
    : "";
  const minimo = reais(c.successFeeMinimo);
  const vigencia = c.inicio || c.fim ? [br(c.inicio), br(c.fim)].filter(Boolean).join(" a ") : "";
  return {
    titulo: c.titulo,
    podeEditar: c.podeEditar,
    dados: {
      contrato: {
        titulo: c.titulo,
        tipo: tr(`contratos.tipos.${c.tipo}`),
        objeto: c.objeto ?? "",
        negocio: c.negocio ?? "",
        inicio: br(c.inicio),
        fim: br(c.fim),
        vigencia,
        dataAssinatura: br(c.dataAssinatura),
        honorarioFixo: reais(c.honorarioFixo),
        successFeePercentual: percentual,
        successFeeMinimo: minimo,
        successFee: [percentual, minimo ? tr("templates.minimo", { valor: minimo }) : ""]
          .filter(Boolean)
          .join(", "),
        contratantes: c.contratantes.join("; "),
        contratadas: c.contratadas.join("; "),
      },
      escritorio: { nome: a.tenant.nomeExibido },
      data: datasDeHoje(),
      contratantes: partes("contratante"),
      contratadas: partes("contratada"),
    },
  };
}

/** Valores do registro de base procurados no texto, cada um com a tag do catálogo. */
function valoresDoRegistro(alvo: AlvoDoTemplate, dados: DadosDoTemplate): ValorConhecido[] {
  const c = CATALOGO[alvo];
  const valores: ValorConhecido[] = [];
  for (const t of c.tags) {
    const [grupo, campo] = t.tag.split(".");
    const valor = (dados[grupo] as Record<string, string> | undefined)?.[campo];
    if (valor)
      for (const v of variantes(valor, t.tipo))
        valores.push({ valor: v, tag: codigoDaTag(t.tag), tipo: t.tipo });
  }
  for (const l of c.listas)
    for (const item of (dados[l.lista] as Record<string, string>[] | undefined) ?? [])
      for (const f of l.campos)
        if (item[f.tag])
          for (const v of variantes(item[f.tag], f.tipo))
            valores.push({ valor: v, tag: codigoDoCampo(l.lista, f.tag), tipo: f.tipo });
  return valores;
}

// --- Envio do modelo (prévia e confirmação) ----------------------------------------------------

const ehPdf = (c: Uint8Array) => c[0] === 0x25 && c[1] === 0x50 && c[2] === 0x44 && c[3] === 0x46;
const ehZip = (c: Uint8Array) => c[0] === 0x50 && c[1] === 0x4b;
const nomeDocx = (nome: string) =>
  (nome
    .replace(/\.(pdf|docx)$/i, "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .trim()
    .slice(0, 150) || "modelo") + ".docx";

const DadosDaPrevia = z.object({
  alvo: z.enum(ALVOS_DE_TEMPLATE),
  modo: z.enum(["registro", "generico"]),
  baseId: z.string().optional(),
});

export type PreviaDoTemplate = {
  ocorrencias: OcorrenciaProposta[];
  /** Tags que o arquivo já tem. */
  tagsExistentes: string[];
  /** Tags do arquivo fora do catálogo do destino (ficam vazias ao gerar). */
  foraDoCatalogo: string[];
  origem: "docx" | "pdf";
  nomeArquivo: string;
  /** DOCX convertido do PDF (base64): volta na confirmação, sem converter de novo. */
  convertido: string | null;
};

/** Confere o arquivo enviado e, se for PDF, converte em DOCX. */
async function modeloEnviado(
  a: AcessoTenant,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<{ docx: Uint8Array; origem: "docx" | "pdf" } | ErroDeServico> {
  if (!conteudo.length) return { erro: "templates.erros.arquivo" };
  if (conteudo.length > TAMANHO_MAXIMO_TEMPLATE) return { erro: "templates.erros.grande" };
  if ((await verificarArquivo(conteudo)) === "bloqueado") return { erro: "documentos.erros.bloqueado" };
  if (ehPdf(conteudo)) {
    if (!editorDocxLigado()) return { erro: "templates.erros.pdfSemEditor" };
    const docx = await converterPdfEmDocx(a.tenant.id, conteudo, nomeArquivo);
    if ("erro" in docx) return docx;
    return { docx, origem: "pdf" };
  }
  if (!ehZip(conteudo)) return { erro: "templates.erros.formato" };
  return { docx: conteudo, origem: "docx" };
}

/**
 * Etapa 1 do envio (nada é gravado): converte o PDF, lê o texto e propõe as
 * tags, pelo registro de base escolhido ou pelos padrões (modo genérico).
 */
export async function previaDoTemplate(
  acesso: Acesso | null,
  dados: z.input<typeof DadosDaPrevia>,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<PreviaDoTemplate | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "criar");
  if ("erro" in a) return a;
  const p = DadosDaPrevia.safeParse(dados);
  if (!p.success) return { erro: "templates.erros.dadosInvalidos" };
  const { alvo, modo, baseId } = p.data;
  let valores: ValorConhecido[] = [];
  if (modo === "registro") {
    const base =
      baseId && z.uuid().safeParse(baseId).success
        ? alvo === "negocio"
          ? await dadosDoNegocio(a, baseId)
          : await dadosDoContrato(a, baseId)
        : null;
    if (!base) return { erro: `templates.erros.${alvo}Obrigatorio` };
    valores = valoresDoRegistro(alvo, base.dados);
  }
  const enviado = await modeloEnviado(a, conteudo, nomeArquivo);
  if ("erro" in enviado) return enviado;
  const tags = tagsDoModelo(enviado.docx);
  if ("erro" in tags) return erroDoModelo(tags);
  const paragrafos = paragrafosDoModelo(enviado.docx);
  return {
    ocorrencias: modo === "registro" ? acharValores(paragrafos, valores) : acharPadroes(paragrafos),
    tagsExistentes: [
      ...tags.simples.map((t) => `{{${t}}}`),
      ...Object.entries(tags.listas).map(([l, fs]) => `{{#${l}}} ${fs.join(", ")} {{/${l}}}`),
    ],
    foraDoCatalogo: tagsForaDoCatalogo(alvo, tags),
    origem: enviado.origem,
    nomeArquivo: nomeDocx(nomeArquivo),
    convertido: enviado.origem === "pdf" ? Buffer.from(enviado.docx).toString("base64") : null,
  };
}

const DadosDoTemplate = z.object({
  nome: z.string().trim().min(2, "templates.erros.nome").max(150, "templates.erros.nome"),
  alvo: z.enum(ALVOS_DE_TEMPLATE),
  /** "pdf" quando o arquivo é o DOCX convertido devolvido pela prévia. */
  origem: z.enum(["docx", "pdf"]).default("docx"),
  trocas: z
    .array(z.object({ valor: z.string().min(1).max(500), tag: z.string().min(1).max(200) }))
    .max(500)
    .default([]),
});

/**
 * Etapa 2 do envio: troca só os valores confirmados pelas tags, confere a
 * montagem do modelo e grava. O arquivo é o DOCX enviado (ou o convertido
 * pela prévia, com `origem: "pdf"`).
 */
export async function criarTemplate(
  acesso: Acesso | null,
  dados: z.input<typeof DadosDoTemplate>,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<{ id: string; trocadas: number; foraDoCatalogo: string[] } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "criar");
  if ("erro" in a) return a;
  const p = DadosDoTemplate.safeParse(dados);
  if (!p.success)
    return {
      erro: p.error.issues[0].message.startsWith("templates.")
        ? p.error.issues[0].message
        : "templates.erros.dadosInvalidos",
    };
  const d = p.data;
  const permitidas = new Set(opcoesDeTag(d.alvo).map((o) => o.codigo));
  const fora = d.trocas.find((t) => !permitidas.has(t.tag));
  if (fora) return { erro: "templates.erros.tagInvalida", parametros: { tag: fora.tag } };
  // O DOCX convertido volta da prévia; um PDF aqui seria converter de novo sem revisão.
  if (ehPdf(conteudo)) return { erro: "templates.erros.formato" };
  const enviado = await modeloEnviado(a, conteudo, nomeArquivo);
  if ("erro" in enviado) return enviado;
  const trocado = aplicarTags(enviado.docx, d.trocas);
  if ("erro" in trocado) return erroDoModelo(trocado);
  const tags = tagsDoModelo(trocado.conteudo);
  if ("erro" in tags) return erroDoModelo(tags);
  const id = randomUUID();
  const chave = chaveDoArquivo(a.tenant.id, "templates", id);
  await gravarArquivo(chave, trocado.conteudo, TIPO_DOCX);
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(templateDocumento).values({
      id,
      tenantId: a.tenant.id,
      nome: d.nome,
      alvo: d.alvo,
      chave,
      nomeArquivo: nomeDocx(nomeArquivo),
      tamanho: trocado.conteudo.length,
      origem: d.origem,
      criadoPor: a.usuario.id,
    }),
  );
  await auditar(a, "template.criado", "template", id, {
    alvo: d.alvo,
    origem: d.origem,
    trocadas: trocado.trocadas,
  });
  return { id, trocadas: trocado.trocadas, foraDoCatalogo: tagsForaDoCatalogo(d.alvo, tags) };
}

async function linha(a: AcessoTenant, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const [x] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(templateDocumento).where(eq(templateDocumento.id, id)),
  );
  return x ?? null;
}

/** Renomeia ou troca o destino do template. */
export async function editarTemplate(
  acesso: Acesso | null,
  id: string,
  dados: { nome: string; alvo: string },
): Promise<{ ok: true } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "editar");
  if ("erro" in a) return a;
  const p = DadosDoTemplate.pick({ nome: true, alvo: true }).safeParse(dados);
  if (!p.success)
    return {
      erro: p.error.issues[0].message.startsWith("templates.")
        ? p.error.issues[0].message
        : "templates.erros.dadosInvalidos",
    };
  const x = await linha(a, id);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(templateDocumento)
      .set({ nome: p.data.nome, alvo: p.data.alvo, atualizadoEm: new Date() })
      .where(eq(templateDocumento.id, id)),
  );
  await auditar(a, "template.editado", "template", id, { alvo: p.data.alvo });
  return { ok: true };
}

export async function excluirTemplate(
  acesso: Acesso | null,
  id: string,
): Promise<{ ok: true } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "excluir");
  if ("erro" in a) return a;
  const x = await linha(a, id);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  await comTenant(a.tenant.id, (tx) => tx.delete(templateDocumento).where(eq(templateDocumento.id, id)));
  await apagarArquivo(x.chave).catch(() => undefined);
  await auditar(a, "template.excluido", "template", id, { alvo: x.alvo });
  return { ok: true };
}

/** Link temporário para baixar o modelo (auditado). */
export async function linkDoTemplate(
  acesso: Acesso | null,
  id: string,
): Promise<{ url: string } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "ver");
  if ("erro" in a) return a;
  const x = await linha(a, id);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  await auditar(a, "template.baixado", "template", id);
  return { url: await gerarLinkDeDownload(x.chave, x.nomeArquivo) };
}

// --- Gerar o documento -----------------------------------------------------------------------

export type DocumentoGerado =
  | { alvo: "negocio"; dealId: string; versaoId: string; nomeArquivo: string }
  | { alvo: "contrato"; contratoId: string; arquivoId: string; nomeArquivo: string };

const paraNome = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 60);

/**
 * Gera o documento do template com os dados do negócio ou do contrato (só o
 * que quem gera vê) e grava no data room (lista de acesso: o lado de quem
 * gera; etapa opcional) ou nos arquivos do contrato.
 */
export async function gerarDoTemplate(
  acesso: Acesso | null,
  templateId: string,
  alvoId: string,
  opcoes: { etapaId?: string | null } = {},
): Promise<DocumentoGerado | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("templatesDocx")) return desligada;
  const t = await linha(a, templateId);
  if (!t) return { erro: "templates.erros.templateInexistente" };
  if (!z.uuid().safeParse(alvoId).success) return { erro: `templates.erros.${t.alvo}Obrigatorio` };
  const registro = t.alvo === "negocio" ? await dadosDoNegocio(a, alvoId) : await dadosDoContrato(a, alvoId);
  if (!registro) return { erro: `templates.erros.${t.alvo}Obrigatorio` };
  if ("podeEditar" in registro && !registro.podeEditar) return semPermissao;
  const modelo = await lerArquivo(t.chave);
  if (!modelo) return { erro: "templates.erros.arquivoIndisponivel" };
  const gerado = preencherModelo(modelo, registro.dados);
  if ("erro" in gerado) return erroDoModelo(gerado);
  const nomeArquivo = `${paraNome(t.nome) || "documento"}-${paraNome(registro.titulo) || "gerado"}.docx`;
  const tr = await tradutor();
  const comentario = tr("templates.gerar.comentario", { nome: t.nome });
  if (t.alvo === "negocio") {
    const dr = await dataRoomDoNegocio(a, alvoId).catch(() => null);
    let envio;
    try {
      envio = await iniciarEnvio(a, alvoId, {
        titulo: t.nome,
        etapaId: opcoes.etapaId ?? null,
        nomeArquivo,
        tamanho: gerado.length,
        comentario,
        usuarios: dr?.meuLado ?? [],
      });
    } catch (e) {
      if (e instanceof AcessoNegado) return { erro: "templates.erros.semPermissaoNoNegocio" };
      throw e;
    }
    if ("erro" in envio) return envio;
    await gravarArquivo(chaveDoArquivo(a.tenant.id, "documentos", alvoId, envio.versaoId), gerado, TIPO_DOCX);
    const fim = await concluirEnvio(a, envio.versaoId);
    if ("erro" in fim) return fim;
    await auditar(a, "template.gerado", "deal", alvoId, { templateId: t.id, versaoId: envio.versaoId });
    return { alvo: "negocio", dealId: alvoId, versaoId: envio.versaoId, nomeArquivo };
  }
  const inicio = await iniciarArquivoDoContrato(a, alvoId, {
    nomeArquivo,
    tamanho: gerado.length,
    comentario,
  });
  if ("erro" in inicio) return inicio;
  await gravarArquivo(chaveDoArquivo(a.tenant.id, "contratos", alvoId, inicio.arquivoId), gerado, TIPO_DOCX);
  const fim = await concluirArquivoDoContrato(a, inicio.arquivoId);
  if ("erro" in fim) return fim;
  await auditar(a, "template.gerado", "contrato", alvoId, { templateId: t.id, arquivoId: inicio.arquivoId });
  return { alvo: "contrato", contratoId: alvoId, arquivoId: inicio.arquivoId, nomeArquivo };
}

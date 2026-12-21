import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { descompactarZip } from "@/server/arquivos/zip-seguro";
import type { ErroDeServico } from "@/i18n/servidor";
import { estaLigada } from "@/config/funcionalidades";
import { apagarArquivo, chaveDoArquivo, gravarArquivo, lerArquivo } from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import {
  contratoArquivo,
  documentoVersao,
  ebookVersao,
  templateDocumento,
  versaoAcesso,
} from "@/server/db/esquema";
import {
  arquivoLiberadoPara,
  concluirArquivoDoContrato,
  iniciarArquivoDoContrato,
  obterContrato,
} from "./contratos";
import {
  criarVersaoDoEbook,
  guardarWordDaVersao,
  substituirPdfDaVersaoDoEbook,
  versaoComWord,
} from "./ebook";
import { acessoDoEditorDeDocumentos, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { pode, registrarAcessoNegado } from "./permissoes/verificador";
import { concluirEnvio, iniciarEnvio, versaoAcessivel } from "./documentos";
import { auditar } from "./empresas";

/**
 * Edição de DOCX no navegador (ADR-0026): módulo único; implementação
 * OnlyOffice Docs em servidor próprio. Toda troca é assinada (JWT HS256)
 * com EDITOR_DOCX_SEGREDO. Salvar cria nova versão no data room. Dois
 * alvos: versão de documento do data room e template de documento
 * (ADR-0027; salvar substitui o arquivo do template). Também converte PDF
 * em DOCX para os templates (ConvertService do mesmo servidor).
 *
 * Variáveis: EDITOR_DOCX_URL (endereço do editor visto pelo navegador),
 * EDITOR_DOCX_SEGREDO (o mesmo JWT_SECRET do contêiner) e
 * EDITOR_DOCX_APLICACAO (endereço da aplicação visto pelo editor; no
 * Docker local, http://host.docker.internal:3000).
 */

export const TIPO_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const segredo = () => process.env.EDITOR_DOCX_SEGREDO?.trim() ?? "";
const servidor = () => process.env.EDITOR_DOCX_URL?.trim().replace(/\/$/, "") ?? "";
/** Endereço do editor visto pela aplicação (no Docker local pode ser outro). */
const servidorInterno = () => (process.env.EDITOR_DOCX_URL_INTERNA?.trim() || servidor()).replace(/\/$/, "");
const aplicacao = () =>
  (process.env.EDITOR_DOCX_APLICACAO?.trim() || "http://host.docker.internal:3000").replace(/\/$/, "");

/** Edição ligada só com endereço e segredo configurados (senão o botão não aparece). */
export const editorDocxLigado = () => Boolean(servidor() && segredo().length >= 32);

// --- JWT HS256 -------------------------------------------------------------------------------

const b64 = (x: Buffer | string) => Buffer.from(x).toString("base64url");

export function assinar(dados: Record<string, unknown>, chave = segredo()): string {
  const cabecalho = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const corpo = b64(JSON.stringify(dados));
  const assinatura = b64(createHmac("sha256", chave).update(`${cabecalho}.${corpo}`).digest());
  return `${cabecalho}.${corpo}.${assinatura}`;
}

export function conferir(
  token: string | null | undefined,
  chave = segredo(),
): Record<string, unknown> | null {
  if (!token || !chave) return null;
  const [c, d, s] = token.split(".");
  if (!c || !d || !s) return null;
  try {
    if (JSON.parse(Buffer.from(c, "base64url").toString()).alg !== "HS256") return null;
    const esperada = createHmac("sha256", chave).update(`${c}.${d}`).digest();
    const recebida = Buffer.from(s, "base64url");
    if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
    const dados = JSON.parse(Buffer.from(d, "base64url").toString()) as Record<string, unknown>;
    // Validade obrigatória (B1): token sem `exp` é recusado. Os do OnlyOffice trazem `exp` (outbox.expires).
    if (typeof dados.exp !== "number" || dados.exp < Date.now() / 1000) return null;
    return dados;
  } catch {
    return null;
  }
}

const daqui = (segundos: number) => Math.floor(Date.now() / 1000) + segundos;

// --- Comparação de conteúdo -------------------------------------------------------------------

/**
 * Impressão digital do DOCX: SHA-256 de todas as entradas do pacote, em
 * ordem de nome, exceto as de docProps/ (datas e contadores que o editor
 * muda a cada gravação). Arquivo que não abre como ZIP: hash dos bytes.
 */
export function impressaoDoDocx(conteudo: Uint8Array): string {
  const h = createHash("sha256");
  let entradas: Record<string, Uint8Array>;
  try {
    entradas = descompactarZip(conteudo, { filter: (e) => !e.name.startsWith("docProps/") });
  } catch {
    return h.update(conteudo).digest("hex");
  }
  for (const nome of Object.keys(entradas).sort()) {
    h.update(nome).update("\0").update(String(entradas[nome].length)).update("\0").update(entradas[nome]);
  }
  return h.digest("hex");
}

/** Mesmo conteúdo, ignorando as propriedades do arquivo (docProps/). */
export const mesmoConteudoDocx = (a: Uint8Array, b: Uint8Array) => impressaoDoDocx(a) === impressaoDoDocx(b);

// --- Abrir o editor --------------------------------------------------------------------------

export type ConfiguracaoDoEditor = { servidor: string; config: Record<string, unknown> };

/** Configuração assinada do editor para uma versão DOCX que a pessoa pode editar. */
export async function abrirNoEditor(
  acesso: Acesso | null,
  versaoId: string,
  modo: "editar" | "ver" = "editar",
): Promise<ConfiguracaoDoEditor | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado()) return { erro: "documentos.editor.desligado" };
  const x = await versaoAcessivel(a, versaoId);
  if (!x) return { erro: "documentos.erros.naoEncontrado" };
  if (x.v.tipoDeConteudo !== TIPO_DOCX) return { erro: "documentos.editor.soDocx" };
  // "Ver" (somente leitura): também a versão que espera a revisão da anonimização,
  // só para o lado de quem enviou (o arquivo ainda é o original).
  const ladoDeQuemEnviou =
    x.v.enviadoPor === a.usuario.id || a.administrador || x.ctx.mesmoGrupo(x.v.enviadoPor);
  if (modo === "ver") {
    const ok =
      x.ctx.podeDoc(x.etapaId, "baixar") &&
      (x.v.situacao === "disponivel" || (x.v.situacao === "anonimizacao" && ladoDeQuemEnviou));
    if (!ok) return { erro: "documentos.editor.semPermissao" };
  } else {
    if (!x.ctx.podeDoc(x.etapaId, "editar")) return { erro: "documentos.editor.semPermissao" };
    if (x.v.situacao !== "disponivel") return { erro: "documentos.editor.soDocx" };
  }
  const base = { tenantId: a.tenant.id, versaoId, usuarioId: a.usuario.id };
  if (modo === "ver") {
    const config: Record<string, unknown> = {
      documentType: "word",
      document: {
        fileType: "docx",
        key: `${versaoId}-ver`,
        title: x.v.nomeArquivo,
        url: `${aplicacao()}/api/editor-docx/arquivo?t=${assinar({ ...base, tipo: "arquivo", ver: true, exp: daqui(3600) })}`,
        permissions: { edit: false, download: false, print: false, comment: false },
      },
      editorConfig: {
        mode: "view",
        lang: "pt-BR",
        region: "pt-BR",
        user: { id: a.usuario.id, name: a.usuario.nome },
        customization: { compactHeader: true },
      },
    };
    config.token = assinar(config);
    await auditar(a, "documento.visualizado", "deal", x.dealId, {
      documentoId: x.v.documentoId,
      versao: x.v.numero,
      editor: true,
    });
    return { servidor: servidor(), config };
  }
  const config: Record<string, unknown> = {
    documentType: "word",
    document: {
      fileType: "docx",
      // A mesma chave para quem edita a mesma versão no mesmo grupo (coedição); lados e
      // compradoras diferentes nunca caem na mesma sessão (veriam nomes e alterações uns dos
      // outros). Salvar gera outra versão.
      key: a.administrador
        ? versaoId
        : `${versaoId}-${createHash("sha256")
            .update([...x.ctx.meusGrupos].sort().join("|"))
            .digest("hex")
            .slice(0, 16)}`,
      title: x.v.nomeArquivo,
      url: `${aplicacao()}/api/editor-docx/arquivo?t=${assinar({ ...base, tipo: "arquivo", exp: daqui(3600) })}`,
      permissions: { edit: true, download: true, print: true },
    },
    editorConfig: {
      callbackUrl: `${aplicacao()}/api/editor-docx/salvar?t=${assinar({ ...base, tipo: "salvar", exp: daqui(86_400) })}`,
      lang: "pt-BR",
      region: "pt-BR",
      user: { id: a.usuario.id, name: a.usuario.nome },
      customization: { forcesave: true, compactHeader: true },
    },
  };
  config.token = assinar(config);
  await auditar(a, "documento.editor_aberto", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { servidor: servidor(), config };
}

// --- Chamadas do servidor de edição -----------------------------------------------------------

/** Arquivo para o editor (link assinado de 1 hora). */
export async function arquivoParaOEditor(
  token: string | null,
): Promise<{ conteudo: Uint8Array; nome: string; tipo?: string } | null> {
  const t = conferir(token);
  if (!t || typeof t.tenantId !== "string") return null;
  if (t.tipo === "temporario") return arquivoTemporario(t.tenantId, t.chave);
  if (t.tipo === "arquivo_template") return arquivoDoTemplate(t.tenantId, t.templateId);
  if (t.tipo === "arquivo_contrato") return arquivoDoContratoParaOEditor(t.tenantId, t.arquivoId);
  if (t.tipo === "arquivo_material") return materialParaOEditor(t.tenantId, t.ebookVersaoId);
  if (t.tipo !== "arquivo" || typeof t.versaoId !== "string") return null;
  const [v] = await comTenant(t.tenantId, (tx) =>
    tx
      .select()
      .from(documentoVersao)
      .where(eq(documentoVersao.id, t.versaoId as string)),
  );
  // Somente leitura ("ver"): também a versão que espera a revisão da anonimização.
  if (!v || !(v.situacao === "disponivel" || (t.ver === true && v.situacao === "anonimizacao"))) return null;
  const conteudo = await lerArquivo(v.chave);
  return conteudo ? { conteudo, nome: v.nomeArquivo } : null;
}

/** Origem permitida do arquivo editado (evita a aplicação baixar de qualquer endereço). */
function origemPermitida(url: string): boolean {
  try {
    const u = new URL(url);
    const permitidas = [servidor(), process.env.EDITOR_DOCX_URL_INTERNA?.trim() ?? ""]
      .filter(Boolean)
      .map((x) => new URL(x).origin);
    return permitidas.includes(u.origin);
  } catch {
    return false;
  }
}

export type AvisoDoEditor = { status?: number; url?: string; token?: string; key?: string };

/**
 * Aviso de salvamento do editor. Confere o token da aplicação (no endereço) e
 * o do editor (no corpo ou no cabeçalho). Status 2 (todos fecharam) ou 6
 * (salvar forçado): baixa o arquivo editado e cria nova versão no data room,
 * com a mesma lista de acesso da versão editada. Responde {error:0}.
 */
export async function salvarDoEditor(
  tokenDoEndereco: string | null,
  corpo: AvisoDoEditor,
  autorizacao: string | null,
  baixar: typeof fetch = fetch,
): Promise<{ error: number }> {
  const t = conferir(tokenDoEndereco);
  const SALVAR = new Set(["salvar", "salvar_template", "salvar_contrato", "salvar_material"]);
  if (!t || !SALVAR.has(String(t.tipo))) return { error: 1 };
  const doEditor = conferir(corpo.token) ?? conferir(autorizacao?.replace(/^Bearer\s+/i, ""));
  if (!doEditor) return { error: 1 };
  const aviso = ((doEditor.payload as AvisoDoEditor | undefined) ??
    (doEditor as AvisoDoEditor)) as AvisoDoEditor;
  if (aviso.status !== 2 && aviso.status !== 6) return { error: 0 };
  if (!aviso.url || !origemPermitida(aviso.url)) return { error: 1 };
  const a = await acessoDoEditorDeDocumentos(String(t.tenantId), String(t.usuarioId));
  if (!a) return { error: 1 };
  if (t.tipo === "salvar_template") return salvarTemplate(a, String(t.templateId), aviso.url, baixar);
  if (t.tipo === "salvar_contrato") return salvarArquivoDoContrato(a, String(t.arquivoId), aviso.url, baixar);
  if (t.tipo === "salvar_material")
    return salvarMaterialDoEditor(a, String(t.ebookVersaoId), aviso.url, baixar);
  const x = await versaoAcessivel(a, String(t.versaoId));
  if (!x || !x.ctx.podeDoc(x.etapaId, "editar")) return { error: 1 };
  const r = await baixar(aviso.url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) return { error: 1 };
  const conteudo = new Uint8Array(await r.arrayBuffer());
  // Salvar no meio (status 6) e fechar sem mudanças (status 2) não duplica a versão:
  // compara com a versão mais recente do mesmo documento, não só com a editada.
  const [recente] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ chave: documentoVersao.chave })
      .from(documentoVersao)
      .where(
        and(eq(documentoVersao.documentoId, x.v.documentoId), eq(documentoVersao.situacao, "disponivel")),
      )
      .orderBy(desc(documentoVersao.numero))
      .limit(1),
  );
  const atual = recente ? await lerArquivo(recente.chave) : null;
  if (atual && mesmoConteudoDocx(atual, conteudo)) return { error: 0 };
  const acessos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: versaoAcesso.perfilId, usuarioId: versaoAcesso.usuarioId })
      .from(versaoAcesso)
      .where(eq(versaoAcesso.versaoId, x.v.id)),
  );
  const envio = await iniciarEnvio(
    a,
    x.dealId,
    {
      documentoId: x.v.documentoId,
      nomeArquivo: x.v.nomeArquivo,
      tamanho: conteudo.length,
      comentario: `Editada no navegador a partir da versão ${x.v.numero}`,
      perfis: acessos.map((y) => y.perfilId).filter((y): y is string => Boolean(y)),
      usuarios: acessos.map((y) => y.usuarioId).filter((y): y is string => Boolean(y)),
      todos: x.v.todos,
    },
    // Versão com CPF (ADR-0007): a nova versão herda a restrição.
    { restrito: x.v.acessoRestrito },
  );
  if ("erro" in envio) return { error: 1 };
  const put = await fetch(envio.url, {
    method: "PUT",
    body: Buffer.from(conteudo),
    headers: { "content-type": "application/octet-stream" },
  });
  if (!put.ok) return { error: 1 };
  const fim = await concluirEnvio(a, envio.versaoId);
  if ("erro" in fim) return { error: 1 };
  await auditar(a, "documento.editado_no_navegador", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
  });
  return { error: 0 };
}

// --- Templates de documentos (ADR-0027) ------------------------------------------------------

const prefixoTemporario = (tenantId: string) => `tenant/${tenantId}/templates/temporarios/`;

async function arquivoTemporario(tenantId: string, chave: unknown) {
  if (typeof chave !== "string" || !chave.startsWith(prefixoTemporario(tenantId))) return null;
  const conteudo = await lerArquivo(chave);
  if (!conteudo) return null;
  return chave.endsWith(".docx")
    ? { conteudo, nome: "documento.docx", tipo: TIPO_DOCX }
    : { conteudo, nome: "modelo.pdf", tipo: "application/pdf" };
}

async function linhaDoTemplate(tenantId: string, templateId: unknown) {
  if (typeof templateId !== "string" || !/^[0-9a-f-]{36}$/i.test(templateId)) return null;
  const [x] = await comTenant(tenantId, (tx) =>
    tx.select().from(templateDocumento).where(eq(templateDocumento.id, templateId)),
  );
  return x ?? null;
}

async function arquivoDoTemplate(tenantId: string, templateId: unknown) {
  const x = await linhaDoTemplate(tenantId, templateId);
  if (!x) return null;
  const conteudo = await lerArquivo(x.chave);
  return conteudo ? { conteudo, nome: x.nomeArquivo } : null;
}

/** Configuração assinada do editor para um template (quem edita os cadastros gerais). */
export async function abrirTemplateNoEditor(
  acesso: Acesso | null,
  templateId: string,
): Promise<ConfiguracaoDoEditor | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado() || !estaLigada("templatesDocx")) return { erro: "documentos.editor.desligado" };
  if (!(await pode(a, "cadastros", "editar"))) {
    await registrarAcessoNegado(a, "cadastros", "editar", { alvoId: templateId });
    return { erro: "documentos.editor.semPermissao" };
  }
  const x = await linhaDoTemplate(a.tenant.id, templateId);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  const base = { tenantId: a.tenant.id, templateId: x.id, usuarioId: a.usuario.id };
  const config: Record<string, unknown> = {
    documentType: "word",
    document: {
      fileType: "docx",
      // Muda a cada gravação: o editor não reaproveita o arquivo antigo.
      key: `${x.id}-${x.atualizadoEm.getTime()}`,
      title: x.nomeArquivo,
      url: `${aplicacao()}/api/editor-docx/arquivo?t=${assinar({ ...base, tipo: "arquivo_template", exp: daqui(3600) })}`,
      permissions: { edit: true, download: true, print: true },
    },
    editorConfig: {
      callbackUrl: `${aplicacao()}/api/editor-docx/salvar?t=${assinar({ ...base, tipo: "salvar_template", exp: daqui(86_400) })}`,
      lang: "pt-BR",
      region: "pt-BR",
      user: { id: a.usuario.id, name: a.usuario.nome },
      customization: { forcesave: true, compactHeader: true },
    },
  };
  config.token = assinar(config);
  await auditar(a, "template.editor_aberto", "template", x.id);
  return { servidor: servidor(), config };
}

/** Salvar no editor substitui o arquivo do template (com auditoria). */
async function salvarTemplate(
  a: AcessoTenant,
  templateId: string,
  url: string,
  baixar: typeof fetch,
): Promise<{ error: number }> {
  if (!(await pode(a, "cadastros", "editar"))) return { error: 1 };
  const x = await linhaDoTemplate(a.tenant.id, templateId);
  if (!x) return { error: 1 };
  const r = await baixar(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) return { error: 1 };
  const conteudo = new Uint8Array(await r.arrayBuffer());
  if (!conteudo.length) return { error: 1 };
  // Sem mudanças desde a última gravação: não regrava.
  const atual = await lerArquivo(x.chave);
  if (atual && mesmoConteudoDocx(atual, conteudo)) return { error: 0 };
  await gravarArquivo(x.chave, conteudo, TIPO_DOCX);
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(templateDocumento)
      .set({ tamanho: conteudo.length, atualizadoEm: new Date() })
      .where(eq(templateDocumento.id, x.id)),
  );
  await auditar(a, "template.editado_no_navegador", "template", x.id);
  return { error: 0 };
}

/**
 * Converte um PDF em DOCX pelo servidor de edição (ConvertService). O PDF
 * fica no armazenamento só durante a conversão, num link assinado de 10
 * minutos; o resultado só é baixado de origem permitida.
 */
export async function converterPdfEmDocx(
  tenantId: string,
  conteudo: Uint8Array,
  nomeArquivo: string,
  chamar: typeof fetch = fetch,
): Promise<Uint8Array | ErroDeServico> {
  if (!editorDocxLigado()) return { erro: "templates.erros.pdfSemEditor" };
  return converter(tenantId, conteudo, "pdf", "docx", nomeArquivo, chamar, {
    erro: "templates.erros.conversao",
  });
}

/** Converte um DOCX em PDF pelo servidor de edição (documentos gerados de template, 2026-11-30). */
export async function converterDocxEmPdf(
  tenantId: string,
  conteudo: Uint8Array,
  nomeArquivo: string,
  chamar: typeof fetch = fetch,
): Promise<Uint8Array | ErroDeServico> {
  if (!editorDocxLigado()) return { erro: "templates.erros.pdfSemEditorParaGerar" };
  return converter(tenantId, conteudo, "docx", "pdf", nomeArquivo, chamar, {
    erro: "templates.erros.conversaoEmPdf",
  });
}

export type Conversor = typeof converterDocxEmPdf;

async function converter(
  tenantId: string,
  conteudo: Uint8Array,
  de: "pdf" | "docx",
  para: "pdf" | "docx",
  nomeArquivo: string,
  chamar: typeof fetch,
  falhou: ErroDeServico,
): Promise<Uint8Array | ErroDeServico> {
  const id = randomUUID();
  const chave = chaveDoArquivo(tenantId, "templates", "temporarios", `${id}.${de}`);
  await gravarArquivo(chave, conteudo, de === "pdf" ? "application/pdf" : TIPO_DOCX);
  try {
    const pedido = {
      async: false,
      filetype: de,
      outputtype: para,
      key: id,
      title: nomeArquivo.slice(0, 200),
      url: `${aplicacao()}/api/editor-docx/arquivo?t=${assinar({ tipo: "temporario", tenantId, chave, exp: daqui(600) })}`,
    };
    const r = await chamar(`${servidorInterno()}/ConvertService.ashx`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${assinar({ payload: pedido })}`,
      },
      body: JSON.stringify({ ...pedido, token: assinar(pedido) }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!r.ok) return falhou;
    const j = (await r.json().catch(() => ({}))) as {
      endConvert?: boolean;
      fileUrl?: string;
      error?: number;
    };
    if (j.error || !j.endConvert || !j.fileUrl || !origemPermitida(j.fileUrl)) return falhou;
    const arquivo = await chamar(j.fileUrl, { signal: AbortSignal.timeout(60_000) });
    if (!arquivo.ok) return falhou;
    return new Uint8Array(await arquivo.arrayBuffer());
  } catch {
    return falhou;
  } finally {
    await apagarArquivo(chave).catch(() => undefined);
  }
}

// --- Configuração comum do editor (alvos novos, 2026-11-30) -------------------------------------

function configuracao(
  a: AcessoTenant,
  dados: { chave: string; titulo: string; base: Record<string, unknown>; arquivo: string; salvar: string },
): Record<string, unknown> {
  const config: Record<string, unknown> = {
    documentType: "word",
    document: {
      fileType: "docx",
      key: dados.chave,
      title: dados.titulo,
      url: `${aplicacao()}/api/editor-docx/arquivo?t=${assinar({ ...dados.base, tipo: dados.arquivo, exp: daqui(3600) })}`,
      permissions: { edit: true, download: true, print: true },
    },
    editorConfig: {
      callbackUrl: `${aplicacao()}/api/editor-docx/salvar?t=${assinar({ ...dados.base, tipo: dados.salvar, exp: daqui(86_400) })}`,
      lang: "pt-BR",
      region: "pt-BR",
      user: { id: a.usuario.id, name: a.usuario.nome },
      customization: { forcesave: true, compactHeader: true },
    },
  };
  config.token = assinar(config);
  return config;
}

const uuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x);

// --- Arquivo do contrato --------------------------------------------------------------------------

async function linhaDoArquivoDoContrato(tenantId: string, arquivoId: unknown) {
  if (!uuid(arquivoId)) return null;
  const [x] = await comTenant(tenantId, (tx) =>
    tx.select().from(contratoArquivo).where(eq(contratoArquivo.id, arquivoId)),
  );
  return x ?? null;
}

/** Arquivo DOCX do contrato que a pessoa pode editar (quem edita o contrato). */
async function arquivoDoContratoEditavel(a: AcessoTenant, arquivoId: string) {
  const x = await linhaDoArquivoDoContrato(a.tenant.id, arquivoId);
  if (!x || x.situacao !== "disponivel" || x.tipoDeConteudo !== TIPO_DOCX) return null;
  if (!arquivoLiberadoPara(a, x)) return null;
  const c = await obterContrato(a, x.contratoId).catch(() => null);
  if (!c || !c.podeEditar) return null;
  return x;
}

/** Configuração assinada do editor para um arquivo DOCX do contrato. */
export async function abrirArquivoDoContratoNoEditor(
  acesso: Acesso | null,
  arquivoId: string,
): Promise<ConfiguracaoDoEditor | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado()) return { erro: "documentos.editor.desligado" };
  const x = await arquivoDoContratoEditavel(a, arquivoId);
  if (!x) return { erro: "documentos.editor.semPermissao" };
  const base = { tenantId: a.tenant.id, arquivoId: x.id, usuarioId: a.usuario.id };
  const config = configuracao(a, {
    chave: x.id,
    titulo: x.nomeArquivo,
    base,
    arquivo: "arquivo_contrato",
    salvar: "salvar_contrato",
  });
  await auditar(a, "contrato.editor_aberto", "contrato", x.contratoId, { arquivoId: x.id, numero: x.numero });
  return { servidor: servidor(), config };
}

async function arquivoDoContratoParaOEditor(tenantId: string, arquivoId: unknown) {
  const x = await linhaDoArquivoDoContrato(tenantId, arquivoId);
  if (!x || x.situacao !== "disponivel") return null;
  const conteudo = await lerArquivo(x.chave);
  return conteudo ? { conteudo, nome: x.nomeArquivo } : null;
}

/**
 * Salvar no editor cria uma NOVA VERSÃO do arquivo do contrato (os arquivos
 * do contrato já são versionados: nunca sobrescreve), com o comentário de
 * onde veio, antivírus e auditoria. Igual ao mais recente: não cria nada.
 */
async function salvarArquivoDoContrato(
  a: AcessoTenant,
  arquivoId: string,
  url: string,
  baixar: typeof fetch,
): Promise<{ error: number }> {
  const x = await arquivoDoContratoEditavel(a, arquivoId);
  if (!x) return { error: 1 };
  const r = await baixar(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) return { error: 1 };
  const conteudo = new Uint8Array(await r.arrayBuffer());
  if (!conteudo.length) return { error: 1 };
  const [recente] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ chave: contratoArquivo.chave })
      .from(contratoArquivo)
      .where(and(eq(contratoArquivo.contratoId, x.contratoId), eq(contratoArquivo.situacao, "disponivel")))
      .orderBy(desc(contratoArquivo.numero))
      .limit(1),
  );
  const atual = recente ? await lerArquivo(recente.chave) : null;
  if (atual && mesmoConteudoDocx(atual, conteudo)) return { error: 0 };
  const inicio = await iniciarArquivoDoContrato(a, x.contratoId, {
    nomeArquivo: x.nomeArquivo,
    tamanho: conteudo.length,
    comentario: `Editado no navegador a partir da versão ${x.numero}`,
    restrito: x.acessoRestrito,
  });
  if ("erro" in inicio) return { error: 1 };
  await gravarArquivo(
    chaveDoArquivo(a.tenant.id, "contratos", x.contratoId, inicio.arquivoId),
    conteudo,
    TIPO_DOCX,
  );
  const fim = await concluirArquivoDoContrato(a, inicio.arquivoId);
  if ("erro" in fim) return { error: 1 };
  await auditar(a, "contrato.arquivo_editado_no_navegador", "contrato", x.contratoId, {
    arquivoId: inicio.arquivoId,
    origem: x.id,
  });
  return { error: 0 };
}

// --- Word de material gerado de template ---------------------------------------------------------

/** Configuração assinada do editor para o Word de uma versão do material. */
export async function abrirMaterialNoEditor(
  acesso: Acesso | null,
  ebookVersaoId: string,
): Promise<ConfiguracaoDoEditor | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado()) return { erro: "documentos.editor.desligado" };
  const r = await versaoComWord(a, ebookVersaoId);
  if (!r) return { erro: "documentos.editor.semPermissao" };
  const base = { tenantId: a.tenant.id, ebookVersaoId: r.v.id, usuarioId: a.usuario.id };
  const config = configuracao(a, {
    chave: `${r.v.id}-${r.v.documentoVersaoId ?? "0"}`,
    titulo: `${r.v.material}-v${r.v.numero}.docx`,
    base,
    arquivo: "arquivo_material",
    salvar: "salvar_material",
  });
  await auditar(a, "ebook.editor_aberto", "deal", r.v.dealId, { material: r.v.material, numero: r.v.numero });
  return { servidor: servidor(), config };
}

async function materialParaOEditor(tenantId: string, ebookVersaoId: unknown) {
  if (!uuid(ebookVersaoId)) return null;
  const [v] = await comTenant(tenantId, (tx) =>
    tx.select().from(ebookVersao).where(eq(ebookVersao.id, ebookVersaoId)),
  );
  if (!v?.docxChave) return null;
  const conteudo = await lerArquivo(v.docxChave);
  return conteudo ? { conteudo, nome: `${v.material}-v${v.numero}.docx` } : null;
}

/**
 * Salvar o Word do material gera o PDF de novo (servidor de edição): na
 * mesma versão se ainda está "Em revisão"; numa nova versão (com o Word
 * ligado a ela) se já foi aprovada ou liberada (regra de "Editar" × "Editar
 * como nova versão" da gaveta).
 */
export async function salvarMaterial(
  a: AcessoTenant,
  ebookVersaoId: string,
  docx: Uint8Array,
  chamar: typeof fetch = fetch,
): Promise<ErroDeServico | { ok: true; ebookVersaoId: string }> {
  const r = await versaoComWord(a, ebookVersaoId);
  if (!r) return { erro: "documentos.editor.semPermissao" };
  const atual = await lerArquivo(r.v.docxChave!);
  if (atual && mesmoConteudoDocx(atual, docx)) return { ok: true, ebookVersaoId };
  const nome = `${r.v.material}-v${r.v.numero}.pdf`;
  const pdf = await converterDocxEmPdf(a.tenant.id, docx, nome.replace(/\.pdf$/, ".docx"), chamar);
  if ("erro" in pdf) return pdf;
  if (r.v.situacao === "em_revisao") {
    const s = await substituirPdfDaVersaoDoEbook(a, ebookVersaoId, { nome, conteudo: pdf });
    if ("erro" in s) return s;
    await gravarArquivo(r.v.docxChave!, docx, TIPO_DOCX);
    return { ok: true, ebookVersaoId };
  }
  const nova = await criarVersaoDoEbook(
    a,
    r.v.dealId,
    {
      material: r.v.material,
      identidade: r.v.identidade,
      incluiValuation: r.v.incluiValuation,
      observacoes: `Editada no navegador a partir da versão ${r.v.numero}`,
    },
    { nome: `${r.v.material}-editado.pdf`, conteudo: pdf },
  );
  if ("erro" in nova) return nova;
  await guardarWordDaVersao(a, nova.id, docx);
  return { ok: true, ebookVersaoId: nova.id };
}

async function salvarMaterialDoEditor(
  a: AcessoTenant,
  ebookVersaoId: string,
  url: string,
  baixar: typeof fetch,
): Promise<{ error: number }> {
  const r = await baixar(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) return { error: 1 };
  const docx = new Uint8Array(await r.arrayBuffer());
  if (!docx.length) return { error: 1 };
  const s = await salvarMaterial(a, ebookVersaoId, docx, baixar);
  return "erro" in s ? { error: 1 } : { error: 0 };
}

// --- Converter em PDF (Word gerado ou editado) -----------------------------------------------------

/**
 * "Converter em PDF" de qualquer Word do data room: nova versão do mesmo
 * documento em PDF (o Word fica como versão anterior), com a mesma lista de
 * acesso, pelo concluirEnvio de sempre (antivírus, anonimização, busca). Só
 * quem pode criar nova versão do documento, só versão disponível, só com o
 * servidor de edição. Se a versão mais recente já é o PDF convertido deste
 * Word, não cria outra.
 */
export async function converterVersaoEmPdf(
  acesso: Acesso | null,
  versaoId: string,
  chamar: typeof fetch = fetch,
): Promise<{ versaoId: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado()) return { erro: "templates.erros.pdfSemEditorParaGerar" };
  const x = await versaoAcessivel(a, versaoId);
  if (!x) return { erro: "documentos.erros.naoEncontrado" };
  if (!x.ctx.podeDoc(x.etapaId, "criar")) return { erro: "documentos.editor.semPermissao" };
  if (x.v.situacao !== "disponivel" || x.v.tipoDeConteudo !== TIPO_DOCX)
    return { erro: "documentos.editor.soDocx" };
  const comentarioDaConversao = `Convertida em PDF a partir da versão ${x.v.numero}`;
  const [recente] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ tipo: documentoVersao.tipoDeConteudo, comentario: documentoVersao.comentario })
      .from(documentoVersao)
      .where(eq(documentoVersao.documentoId, x.v.documentoId))
      .orderBy(desc(documentoVersao.numero))
      .limit(1),
  );
  if (recente?.tipo === "application/pdf" && recente.comentario === comentarioDaConversao)
    return { erro: "documentos.erros.jaConvertidaEmPdf" };
  const docx = await lerArquivo(x.v.chave);
  if (!docx) return { erro: "documentos.erros.naoEncontrado" };
  const nome = x.v.nomeArquivo.replace(/\.docx$/i, "") + ".pdf";
  const pdf = await converterDocxEmPdf(a.tenant.id, docx, x.v.nomeArquivo, chamar);
  if ("erro" in pdf) return pdf;
  const acessos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ perfilId: versaoAcesso.perfilId, usuarioId: versaoAcesso.usuarioId })
      .from(versaoAcesso)
      .where(eq(versaoAcesso.versaoId, x.v.id)),
  );
  const envio = await iniciarEnvio(
    a,
    x.dealId,
    {
      documentoId: x.v.documentoId,
      nomeArquivo: nome,
      tamanho: pdf.length,
      comentario: comentarioDaConversao,
      perfis: acessos.map((y) => y.perfilId).filter((y): y is string => Boolean(y)),
      usuarios: acessos.map((y) => y.usuarioId).filter((y): y is string => Boolean(y)),
      todos: x.v.todos,
    },
    // Versão com CPF (ADR-0007): a nova versão herda a restrição.
    { restrito: x.v.acessoRestrito },
  );
  if ("erro" in envio) return envio;
  await gravarArquivo(
    chaveDoArquivo(a.tenant.id, "documentos", x.dealId, envio.versaoId),
    pdf,
    "application/pdf",
  );
  const fim = await concluirEnvio(a, envio.versaoId);
  if ("erro" in fim) return fim;
  await auditar(a, "documento.convertido_pdf", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
    versaoId: envio.versaoId,
  });
  return { versaoId: envio.versaoId };
}

/** Converte um arquivo DOCX do contrato em PDF: novo arquivo (versão) do contrato. */
export async function converterArquivoDoContratoEmPdf(
  acesso: Acesso | null,
  arquivoId: string,
  chamar: typeof fetch = fetch,
): Promise<{ arquivoId: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado()) return { erro: "templates.erros.pdfSemEditorParaGerar" };
  const x = await arquivoDoContratoEditavel(a, arquivoId);
  if (!x) return { erro: "documentos.editor.semPermissao" };
  const docx = await lerArquivo(x.chave);
  if (!docx) return { erro: "contratos.erros.naoEncontrado" };
  const pdf = await converterDocxEmPdf(a.tenant.id, docx, x.nomeArquivo, chamar);
  if ("erro" in pdf) return pdf;
  const inicio = await iniciarArquivoDoContrato(a, x.contratoId, {
    nomeArquivo: x.nomeArquivo.replace(/\.docx$/i, "") + ".pdf",
    tamanho: pdf.length,
    comentario: `Convertido em PDF a partir da versão ${x.numero}`,
    restrito: x.acessoRestrito,
  });
  if ("erro" in inicio) return inicio;
  await gravarArquivo(
    chaveDoArquivo(a.tenant.id, "contratos", x.contratoId, inicio.arquivoId),
    pdf,
    "application/pdf",
  );
  const fim = await concluirArquivoDoContrato(a, inicio.arquivoId);
  if ("erro" in fim) return fim;
  await auditar(a, "contrato.arquivo_convertido_em_pdf", "contrato", x.contratoId, {
    arquivoId: inicio.arquivoId,
    origem: x.id,
  });
  return { arquivoId: inicio.arquivoId };
}

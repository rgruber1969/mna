import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { unzipSync } from "fflate";
import type { ErroDeServico } from "@/i18n/servidor";
import { estaLigada } from "@/config/funcionalidades";
import { apagarArquivo, chaveDoArquivo, gravarArquivo, lerArquivo } from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import { documentoVersao, templateDocumento, versaoAcesso } from "@/server/db/esquema";
import { acessoDoEditorDeDocumentos, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { pode } from "./permissoes/verificador";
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
    if (typeof dados.exp === "number" && dados.exp < Date.now() / 1000) return null;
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
    entradas = unzipSync(conteudo, { filter: (e) => !e.name.startsWith("docProps/") });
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
      // A mesma chave para todos que editam a mesma versão (coedição); salvar gera outra versão.
      key: versaoId,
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
  if (!t || (t.tipo !== "salvar" && t.tipo !== "salvar_template")) return { error: 1 };
  const doEditor = conferir(corpo.token) ?? conferir(autorizacao?.replace(/^Bearer\s+/i, ""));
  if (!doEditor) return { error: 1 };
  const aviso = ((doEditor.payload as AvisoDoEditor | undefined) ??
    (doEditor as AvisoDoEditor)) as AvisoDoEditor;
  if (aviso.status !== 2 && aviso.status !== 6) return { error: 0 };
  if (!aviso.url || !origemPermitida(aviso.url)) return { error: 1 };
  const a = await acessoDoEditorDeDocumentos(String(t.tenantId), String(t.usuarioId));
  if (!a) return { error: 1 };
  if (t.tipo === "salvar_template") return salvarTemplate(a, String(t.templateId), aviso.url, baixar);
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
  const envio = await iniciarEnvio(a, x.dealId, {
    documentoId: x.v.documentoId,
    nomeArquivo: x.v.nomeArquivo,
    tamanho: conteudo.length,
    comentario: `Editada no navegador a partir da versão ${x.v.numero}`,
    perfis: acessos.map((y) => y.perfilId).filter((y): y is string => Boolean(y)),
    usuarios: acessos.map((y) => y.usuarioId).filter((y): y is string => Boolean(y)),
    todos: x.v.todos,
  });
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
  return conteudo ? { conteudo, nome: "modelo.pdf", tipo: "application/pdf" } : null;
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
  if (!(await pode(a, "cadastros", "editar"))) return { erro: "documentos.editor.semPermissao" };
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
  const falhou = { erro: "templates.erros.conversao" };
  const id = randomUUID();
  const chave = chaveDoArquivo(tenantId, "templates", "temporarios", `${id}.pdf`);
  await gravarArquivo(chave, conteudo, "application/pdf");
  try {
    const pedido = {
      async: false,
      filetype: "pdf",
      outputtype: "docx",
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

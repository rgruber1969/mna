import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { ErroDeServico } from "@/i18n/servidor";
import { lerArquivo } from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import { documentoVersao, versaoAcesso } from "@/server/db/esquema";
import { acessoDoEditorDeDocumentos, exigirTenant, type Acesso } from "./acesso";
import { concluirEnvio, iniciarEnvio, versaoAcessivel } from "./documentos";
import { auditar } from "./empresas";

/**
 * Edição de DOCX no navegador (ADR-0026): módulo único; implementação
 * OnlyOffice Docs em servidor próprio. Toda troca é assinada (JWT HS256)
 * com EDITOR_DOCX_SEGREDO. Salvar cria nova versão no data room.
 *
 * Variáveis: EDITOR_DOCX_URL (endereço do editor visto pelo navegador),
 * EDITOR_DOCX_SEGREDO (o mesmo JWT_SECRET do contêiner) e
 * EDITOR_DOCX_APLICACAO (endereço da aplicação visto pelo editor; no
 * Docker local, http://host.docker.internal:3000).
 */

export const TIPO_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const segredo = () => process.env.EDITOR_DOCX_SEGREDO?.trim() ?? "";
const servidor = () => process.env.EDITOR_DOCX_URL?.trim().replace(/\/$/, "") ?? "";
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

// --- Abrir o editor --------------------------------------------------------------------------

export type ConfiguracaoDoEditor = { servidor: string; config: Record<string, unknown> };

/** Configuração assinada do editor para uma versão DOCX que a pessoa pode editar. */
export async function abrirNoEditor(
  acesso: Acesso | null,
  versaoId: string,
): Promise<ConfiguracaoDoEditor | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!editorDocxLigado()) return { erro: "documentos.editor.desligado" };
  const x = await versaoAcessivel(a, versaoId);
  if (!x) return { erro: "documentos.erros.naoEncontrado" };
  if (!x.ctx.podeDoc(x.etapaId, "editar")) return { erro: "documentos.editor.semPermissao" };
  if (x.v.situacao !== "disponivel" || x.v.tipoDeConteudo !== TIPO_DOCX)
    return { erro: "documentos.editor.soDocx" };
  const base = { tenantId: a.tenant.id, versaoId, usuarioId: a.usuario.id };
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
): Promise<{ conteudo: Uint8Array; nome: string } | null> {
  const t = conferir(token);
  if (!t || t.tipo !== "arquivo" || typeof t.tenantId !== "string" || typeof t.versaoId !== "string")
    return null;
  const [v] = await comTenant(t.tenantId, (tx) =>
    tx
      .select()
      .from(documentoVersao)
      .where(eq(documentoVersao.id, t.versaoId as string)),
  );
  if (!v || v.situacao !== "disponivel") return null;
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
  if (!t || t.tipo !== "salvar") return { error: 1 };
  const doEditor = conferir(corpo.token) ?? conferir(autorizacao?.replace(/^Bearer\s+/i, ""));
  if (!doEditor) return { error: 1 };
  const aviso = ((doEditor.payload as AvisoDoEditor | undefined) ??
    (doEditor as AvisoDoEditor)) as AvisoDoEditor;
  if (aviso.status !== 2 && aviso.status !== 6) return { error: 0 };
  if (!aviso.url || !origemPermitida(aviso.url)) return { error: 1 };
  const a = await acessoDoEditorDeDocumentos(String(t.tenantId), String(t.usuarioId));
  if (!a) return { error: 1 };
  const x = await versaoAcessivel(a, String(t.versaoId));
  if (!x || !x.ctx.podeDoc(x.etapaId, "editar")) return { error: 1 };
  const r = await baixar(aviso.url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) return { error: 1 };
  const conteudo = new Uint8Array(await r.arrayBuffer());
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

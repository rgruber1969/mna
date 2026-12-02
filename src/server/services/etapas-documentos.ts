import { and, asc, eq, max } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import { dealEtapa, etapaPadrao, etapaPadraoDocumento, templateDocumento } from "@/server/db/esquema";
import { exigirTenant, type Acesso } from "./acesso";
import { auditar } from "./empresas";
import { etapasDoNegocio, type EtapaDoNegocio } from "./etapas";
import { exigirPermissao } from "./permissoes/verificador";
import { gerarDoTemplate, type DocumentoGerado, type FormatoGerado } from "./templates";

/**
 * Documentos padrão das etapas (catálogo do tenant): lista dos documentos
 * esperados em cada etapa ou subetapa padrão, com um template opcional (destino
 * Negócio, ADR-0027). Na etapa do negócio, o documento com template oferece
 * "Gerar do template", que grava a versão no data room (mesma geração, mesmas
 * permissões e auditoria dos templates).
 */

type Resultado = { ok: true } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;
const Nome = z
  .string()
  .trim()
  .min(2, "etapas.documentos.erros.nomeObrigatorio")
  .max(200, "etapas.documentos.erros.nomeLongo");

export type DocumentoPadraoDaEtapa = {
  id: string;
  etapaPadraoId: string;
  nome: string;
  templateId: string | null;
  templateNome: string | null;
};

/** Documentos padrão de todas as etapas e os templates de negócio que podem ser ligados (cadastros × ver). */
export async function listarDocumentosPadrao(
  acesso: Acesso | null,
): Promise<{ documentos: DocumentoPadraoDaEtapa[]; templates: { id: string; nome: string }[] }> {
  const a = await exigirPermissao(acesso, "cadastros", "ver");
  return comTenant(a.tenant.id, async (tx) => {
    const linhas = await tx
      .select({ d: etapaPadraoDocumento, templateNome: templateDocumento.nome })
      .from(etapaPadraoDocumento)
      .leftJoin(templateDocumento, eq(templateDocumento.id, etapaPadraoDocumento.templateId))
      .orderBy(asc(etapaPadraoDocumento.ordem), asc(etapaPadraoDocumento.criadoEm));
    const templates = await tx
      .select({ id: templateDocumento.id, nome: templateDocumento.nome })
      .from(templateDocumento)
      .where(eq(templateDocumento.alvo, "negocio"))
      .orderBy(asc(templateDocumento.nome));
    return {
      documentos: linhas.map(({ d, templateNome }) => ({
        id: d.id,
        etapaPadraoId: d.etapaPadraoId,
        nome: d.nome,
        templateId: d.templateId,
        templateNome,
      })),
      templates,
    };
  });
}

/** Inclui ou edita um documento padrão de uma etapa padrão; `templateId` vazio desliga o template. */
export async function salvarDocumentoPadrao(
  acesso: Acesso | null,
  dados: { id?: string; etapaPadraoId?: string; nome: string; templateId?: string },
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "cadastros", dados.id ? "editar" : "criar");
  const nome = Nome.safeParse(dados.nome);
  if (!nome.success)
    return { erro: nome.error.issues[0]?.message ?? "etapas.documentos.erros.nomeObrigatorio" };
  const templateId = dados.templateId ? dados.templateId : null;
  if (templateId && !uuidValido(templateId)) return { erro: "etapas.documentos.erros.templateInvalido" };
  const r = await comTenant(a.tenant.id, async (tx): Promise<Resultado> => {
    if (templateId) {
      const [t] = await tx
        .select({ alvo: templateDocumento.alvo })
        .from(templateDocumento)
        .where(eq(templateDocumento.id, templateId));
      if (t?.alvo !== "negocio") return { erro: "etapas.documentos.erros.templateInvalido" };
    }
    if (dados.id) {
      if (!uuidValido(dados.id)) return { erro: "etapas.documentos.erros.naoEncontrado" };
      const atualizados = await tx
        .update(etapaPadraoDocumento)
        .set({ nome: nome.data, templateId })
        .where(eq(etapaPadraoDocumento.id, dados.id))
        .returning({ id: etapaPadraoDocumento.id });
      return atualizados.length ? { ok: true } : { erro: "etapas.documentos.erros.naoEncontrado" };
    }
    if (!dados.etapaPadraoId || !uuidValido(dados.etapaPadraoId))
      return { erro: "etapas.erros.naoEncontrada" };
    const [e] = await tx
      .select({ id: etapaPadrao.id })
      .from(etapaPadrao)
      .where(eq(etapaPadrao.id, dados.etapaPadraoId));
    if (!e) return { erro: "etapas.erros.naoEncontrada" };
    const [{ ultima }] = await tx
      .select({ ultima: max(etapaPadraoDocumento.ordem) })
      .from(etapaPadraoDocumento)
      .where(eq(etapaPadraoDocumento.etapaPadraoId, e.id));
    await tx.insert(etapaPadraoDocumento).values({
      tenantId: a.tenant.id,
      etapaPadraoId: e.id,
      nome: nome.data,
      ordem: (ultima ?? 0) + 1,
      templateId,
    });
    return { ok: true };
  });
  if ("erro" in r) return r;
  await auditar(
    a,
    dados.id ? "etapa_padrao.documento_editado" : "etapa_padrao.documento_criado",
    "tenant",
    a.tenant.id,
    { nome: nome.data, comTemplate: Boolean(templateId) },
  );
  return { ok: true };
}

export async function excluirDocumentoPadrao(acesso: Acesso | null, id: string): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "cadastros", "excluir");
  if (!uuidValido(id)) return { erro: "etapas.documentos.erros.naoEncontrado" };
  const apagados = await comTenant(a.tenant.id, (tx) =>
    tx
      .delete(etapaPadraoDocumento)
      .where(eq(etapaPadraoDocumento.id, id))
      .returning({ nome: etapaPadraoDocumento.nome }),
  );
  if (!apagados.length) return { erro: "etapas.documentos.erros.naoEncontrado" };
  await auditar(a, "etapa_padrao.documento_excluido", "tenant", a.tenant.id, { nome: apagados[0].nome });
  return { ok: true };
}

const acharEtapa = (etapas: EtapaDoNegocio[], id: string): EtapaDoNegocio | null => {
  for (const e of etapas) {
    if (e.id === id) return e;
    const s = acharEtapa(e.subetapas, id);
    if (s) return s;
  }
  return null;
};

/** Etapa do negócio que a pessoa vê, com o id da etapa padrão de origem; senão null. */
async function etapaVisivel(acesso: Acesso | null, dealId: string, etapaId: string) {
  if (!uuidValido(dealId) || !uuidValido(etapaId)) return null;
  const tela = await etapasDoNegocio(acesso, dealId);
  if (!tela || !acharEtapa(tela.etapas, etapaId)) return null;
  const a = exigirTenant(acesso);
  const [e] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ padraoId: dealEtapa.etapaPadraoId })
      .from(dealEtapa)
      .where(and(eq(dealEtapa.id, etapaId), eq(dealEtapa.dealId, dealId))),
  );
  return e ?? null;
}

/** Documentos padrão da etapa (pela etapa padrão de origem), na etapa do negócio que a pessoa vê. */
export async function documentosPadraoDaEtapa(
  acesso: Acesso | null,
  dealId: string,
  etapaId: string,
): Promise<DocumentoPadraoDaEtapa[]> {
  const e = await etapaVisivel(acesso, dealId, etapaId);
  if (!e?.padraoId) return [];
  const padraoId = e.padraoId;
  const a = exigirTenant(acesso);
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ d: etapaPadraoDocumento, templateNome: templateDocumento.nome })
      .from(etapaPadraoDocumento)
      .leftJoin(templateDocumento, eq(templateDocumento.id, etapaPadraoDocumento.templateId))
      .where(eq(etapaPadraoDocumento.etapaPadraoId, padraoId))
      .orderBy(asc(etapaPadraoDocumento.ordem)),
  );
  return linhas.map(({ d, templateNome }) => ({
    id: d.id,
    etapaPadraoId: d.etapaPadraoId,
    nome: d.nome,
    templateId: d.templateId,
    templateNome,
  }));
}

/**
 * "Gerar do template" de um documento padrão da etapa: grava a versão no data
 * room, na etapa, com o nome do documento padrão. Permissões e auditoria são
 * as da geração de templates (criar documentos na etapa).
 */
export async function gerarDocumentoPadrao(
  acesso: Acesso | null,
  dealId: string,
  etapaId: string,
  documentoPadraoId: string,
  opcoes: { formato?: FormatoGerado; campos?: Record<string, string> } = {},
): Promise<DocumentoGerado | ErroDeServico> {
  const e = await etapaVisivel(acesso, dealId, etapaId);
  if (!e?.padraoId || !uuidValido(documentoPadraoId))
    return { erro: "etapas.documentos.erros.naoEncontrado" };
  const padraoId = e.padraoId;
  const a = exigirTenant(acesso);
  const [d] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select()
      .from(etapaPadraoDocumento)
      .where(
        and(eq(etapaPadraoDocumento.id, documentoPadraoId), eq(etapaPadraoDocumento.etapaPadraoId, padraoId)),
      ),
  );
  if (!d) return { erro: "etapas.documentos.erros.naoEncontrado" };
  if (!d.templateId) return { erro: "etapas.documentos.erros.semTemplate" };
  return gerarDoTemplate(acesso, d.templateId, dealId, { ...opcoes, etapaId, titulo: d.nome });
}

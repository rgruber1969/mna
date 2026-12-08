"use server";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  acessoDaUltimaVersao,
  acessoDoUltimoEnvio,
  alterarAcessoDaVersao,
  editarComentarioDaVersao,
  editarDocumento,
  concluirEnvio,
  decidirAnonimizacao,
  previaDaAnonimizacao,
  excluirCategoria,
  excluirVersao,
  iniciarEnvio,
  linkDeDownload,
  linkDoOriginal,
  revisaoDaAnonimizacao,
  salvarCategoria,
} from "@/server/services/documentos";
import { resumoDoDocumento } from "@/server/services/resumos";
import type { Estado } from "./acesso";

/** Data room: só repassam para a camada de serviços (ADR-0004). */

const acesso = async () => obterAcesso(new Headers(await headers()));
const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "");

export async function iniciarEnvioAcao(
  dealId: string,
  dados: {
    documentoId?: string;
    titulo?: string;
    etapaId?: string | null;
    categoriaId?: string;
    nomeArquivo: string;
    tamanho: number;
    comentario?: string;
    perfis: string[];
    usuarios: string[];
    todos?: boolean;
  },
): Promise<{ versaoId?: string; url?: string; erro?: string }> {
  const r = await iniciarEnvio(await acesso(), dealId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function concluirEnvioAcao(
  versaoId: string,
): Promise<{ erro?: string; anonimizacao?: boolean }> {
  const r = await concluirEnvio(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : { anonimizacao: r.anonimizacao };
}

/** Anonimização de clientes: o que o documento cita, para quem enviou decidir. */
export async function revisaoDaAnonimizacaoAcao(versaoId: string) {
  return revisaoDaAnonimizacao(await acesso(), versaoId);
}

export async function decidirAnonimizacaoAcao(
  versaoId: string,
  decisao: { substituir: boolean; parecidos: string[]; guardarVariacoes: boolean },
): Promise<{ erro?: string; substituicoes?: number }> {
  const r = await decidirAnonimizacao(await acesso(), versaoId, decisao);
  return "erro" in r ? { erro: await traduzirErro(r) } : { substituicoes: r.substituicoes };
}

/** Prévia do arquivo anonimizado (tarjas nas imagens), para conferir antes de decidir. */
export async function previaDaAnonimizacaoAcao(
  versaoId: string,
  parecidos: string[],
): Promise<{ erro?: string; url?: string }> {
  const r = await previaDaAnonimizacao(await acesso(), versaoId, { parecidos });
  return "erro" in r ? { erro: await traduzirErro(r) } : { url: r.url };
}

export async function decidirLiberacaoAcao(versaoId: string, aprovar: boolean): Promise<{ erro?: string }> {
  const { decidirLiberacao } = await import("@/server/services/liberacao-ao-comprador");
  const r = await decidirLiberacao(await acesso(), versaoId, aprovar);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function linkDoOriginalAcao(versaoId: string): Promise<{ url?: string; erro?: string }> {
  const r = await linkDoOriginal(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function linkDeDownloadAcao(versaoId: string): Promise<{ url?: string; erro?: string }> {
  const r = await linkDeDownload(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function excluirVersaoAcao(_: Estado, f: FormData): Promise<Estado> {
  const t = await getTranslations("documentos.mensagens");
  const r = await excluirVersao(await acesso(), texto(f, "id"));
  return "erro" in r ? { erro: await traduzirErro(r) } : { ok: t("versaoExcluida") };
}

export async function acessoDaUltimaVersaoAcao(documentoId: string) {
  return acessoDaUltimaVersao(await acesso(), documentoId);
}

/** Lista de acesso (com nomes) da última versão que a pessoa enviou no negócio. */
export async function acessoDoUltimoEnvioAcao(dealId: string) {
  return acessoDoUltimoEnvio(await acesso(), dealId);
}

export async function salvarCategoriaAcao(_: Estado, f: FormData): Promise<Estado> {
  const t = await getTranslations("documentos.mensagens");
  const r = await salvarCategoria(await acesso(), {
    id: texto(f, "id") || undefined,
    nome: texto(f, "nome"),
    // A tabela de cadastros auxiliares usa a mesma caixa de marcar dos tipos (nome "comPercentual").
    semNda: texto(f, "comPercentual") === "sim",
  });
  return "erro" in r ? { erro: await traduzirErro(r) } : { ok: t("categoriaSalva") };
}

export async function excluirCategoriaAcao(_: Estado, f: FormData): Promise<Estado> {
  const t = await getTranslations("documentos.mensagens");
  const r = await excluirCategoria(await acesso(), texto(f, "id"));
  return "erro" in r ? { erro: await traduzirErro(r) } : { ok: t("categoriaExcluida") };
}

export async function alterarAcessoDaVersaoAcao(
  versaoId: string,
  dados: { todos: boolean; perfis: string[]; usuarios: string[] },
): Promise<{ erro?: string }> {
  const r = await alterarAcessoDaVersao(await acesso(), versaoId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function editarDocumentoAcao(
  documentoId: string,
  dados: { titulo: string; categoriaId: string },
): Promise<{ erro?: string }> {
  const r = await editarDocumento(await acesso(), documentoId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function editarComentarioDaVersaoAcao(
  versaoId: string,
  comentario: string,
): Promise<{ erro?: string }> {
  const r = await editarComentarioDaVersao(await acesso(), versaoId, comentario);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function resumoDoDocumentoAcao(documentoId: string) {
  return resumoDoDocumento(await acesso(), documentoId);
}

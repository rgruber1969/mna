"use server";

import { headers } from "next/headers";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import type { AlvoDoTemplate, CampoLivre } from "@/config/templates";
import { obterAcesso } from "@/server/services/acesso";
import { converterArquivoDoContratoEmPdf, converterVersaoEmPdf } from "@/server/services/editor-docx";
import {
  arquivoParaTemplate,
  avisosDaGeracao,
  type OrigemDoTemplate,
  configuracaoDeTemplates,
  criarTemplate,
  editarTemplate,
  excluirTemplate,
  gerarDoTemplate,
  linkDoTemplate,
  previaDoTemplate,
  templatesParaGerar,
  TAMANHO_MAXIMO_TEMPLATE,
  type DocumentoGerado,
  type PreviaDoTemplate,
} from "@/server/services/templates";

/** Templates de documentos (ADR-0027): só repassam para a camada de serviços (ADR-0004). */

const acesso = async () => obterAcesso(new Headers(await headers()));
const erro = async (r: ErroDeServico) => ({ erro: await traduzirErro(r) });

async function arquivoDe(f: FormData): Promise<{ conteudo: Uint8Array; nome: string } | null> {
  const arquivo = f.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > TAMANHO_MAXIMO_TEMPLATE) return null;
  return { conteudo: new Uint8Array(await arquivo.arrayBuffer()), nome: arquivo.name };
}

const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "");

/** Etapa 1: prévia com as tags propostas (nada é gravado). */
export async function previaDoTemplateAcao(
  f: FormData,
): Promise<{ erro?: string; previa?: PreviaDoTemplate }> {
  const arq = await arquivoDe(f);
  if (!arq) return erro({ erro: "templates.erros.arquivo" });
  const r = await previaDoTemplate(
    await acesso(),
    {
      alvo: texto(f, "alvo") as never,
      modo: texto(f, "modo") as never,
      baseId: texto(f, "baseId") || undefined,
    },
    arq.conteudo,
    arq.nome,
  );
  return "erro" in r ? erro(r) : { previa: r };
}

/** Etapa 2: troca as tags confirmadas e grava o modelo. */
export async function criarTemplateAcao(
  f: FormData,
): Promise<{ erro?: string; id?: string; trocadas?: number; foraDoCatalogo?: string[] }> {
  const arq = await arquivoDe(f);
  if (!arq) return erro({ erro: "templates.erros.arquivo" });
  let trocas: never[] = [];
  let livres: never[] = [];
  try {
    trocas = JSON.parse(texto(f, "trocas") || "[]") as never[];
    livres = JSON.parse(texto(f, "livres") || "[]") as never[];
  } catch {
    return erro({ erro: "templates.erros.dadosInvalidos" });
  }
  const r = await criarTemplate(
    await acesso(),
    {
      nome: texto(f, "nome"),
      alvo: texto(f, "alvo") as never,
      origem: texto(f, "origem") as never,
      trocas,
      livres,
    },
    arq.conteudo,
    arq.nome,
  );
  return "erro" in r ? erro(r) : r;
}

export async function editarTemplateAcao(id: string, nome: string, alvo: string): Promise<{ erro?: string }> {
  const r = await editarTemplate(await acesso(), id, { nome, alvo });
  return "erro" in r ? erro(r) : {};
}

export async function excluirTemplateAcao(id: string): Promise<{ erro?: string }> {
  const r = await excluirTemplate(await acesso(), id);
  return "erro" in r ? erro(r) : {};
}

export async function linkDoTemplateAcao(id: string): Promise<{ erro?: string; url?: string }> {
  const r = await linkDoTemplate(await acesso(), id);
  return "erro" in r ? erro(r) : r;
}

export async function templatesParaGerarAcao(
  alvo: AlvoDoTemplate,
): Promise<{ erro?: string; templates?: { id: string; nome: string; camposLivres: CampoLivre[] }[] }> {
  const r = await templatesParaGerar(await acesso(), alvo);
  return "erro" in r ? erro(r) : { templates: r };
}

export async function gerarDoTemplateAcao(
  templateId: string,
  alvoId: string,
  opcoes: {
    etapaId?: string | null;
    campos?: Record<string, string>;
    formato?: "docx" | "pdf";
    material?: { identidade?: string; incluiValuation?: boolean; observacoes?: string };
  } = {},
): Promise<{ erro?: string; gerado?: DocumentoGerado }> {
  const r = await gerarDoTemplate(await acesso(), templateId, alvoId, {
    etapaId: opcoes.etapaId ?? null,
    campos: opcoes.campos,
    formato: opcoes.formato,
    material: opcoes.material,
  });
  return "erro" in r ? erro(r) : { gerado: r };
}

/** Aviso antes de gerar (CPF em branco por falta de permissão). */
export async function avisosDaGeracaoAcao(
  templateId: string,
): Promise<{ erro?: string; cpfEmBranco?: boolean }> {
  const r = await avisosDaGeracao(await acesso(), templateId);
  return "erro" in r ? erro(r) : { cpfEmBranco: r.cpfEmBranco };
}

export async function configuracaoDeTemplatesAcao(): Promise<{
  ligado: boolean;
  podeCriar: boolean;
  editorDocx: boolean;
}> {
  const a = await acesso();
  if (a?.area !== "tenant") return { ligado: false, podeCriar: false, editorDocx: false };
  return configuracaoDeTemplates(a);
}

/** "Converter em PDF" de um Word do data room ou dos arquivos do contrato (nova versão em PDF). */
export async function converterEmPdfAcao(origem: {
  tipo: "versao" | "contrato";
  id: string;
}): Promise<{ erro?: string; id?: string }> {
  const r =
    origem.tipo === "versao"
      ? await converterVersaoEmPdf(await acesso(), origem.id)
      : await converterArquivoDoContratoEmPdf(await acesso(), origem.id);
  if ("erro" in r) return erro(r);
  return { id: "versaoId" in r ? r.versaoId : r.arquivoId };
}

/** Arquivo de um documento já enviado, para "Transformar em template" (base64). */
export async function arquivoParaTemplateAcao(
  origem: OrigemDoTemplate,
): Promise<{ erro?: string; nome?: string; conteudo?: string; alvo?: AlvoDoTemplate }> {
  const r = await arquivoParaTemplate(await acesso(), origem);
  return "erro" in r ? erro(r) : r;
}

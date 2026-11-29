"use server";

import { headers } from "next/headers";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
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
  let trocas: { valor: string; tag: string }[] = [];
  try {
    trocas = JSON.parse(texto(f, "trocas") || "[]") as typeof trocas;
  } catch {
    return erro({ erro: "templates.erros.dadosInvalidos" });
  }
  const r = await criarTemplate(
    await acesso(),
    { nome: texto(f, "nome"), alvo: texto(f, "alvo") as never, origem: texto(f, "origem") as never, trocas },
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
  alvo: "negocio" | "contrato",
): Promise<{ erro?: string; templates?: { id: string; nome: string }[] }> {
  const r = await templatesParaGerar(await acesso(), alvo);
  return "erro" in r ? erro(r) : { templates: r };
}

export async function gerarDoTemplateAcao(
  templateId: string,
  alvoId: string,
  etapaId?: string | null,
): Promise<{ erro?: string; gerado?: DocumentoGerado }> {
  const r = await gerarDoTemplate(await acesso(), templateId, alvoId, { etapaId: etapaId ?? null });
  return "erro" in r ? erro(r) : { gerado: r };
}

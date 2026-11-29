"use server";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  criarAnonimizacao,
  definirAcesso,
  definirNegocios,
  excluirAnonimizacao,
  excluirCliente,
  importarClientes,
  modeloDaPlanilha,
  previaDaImportacao,
  renomearAnonimizacao,
  salvarCliente,
  type PreviaDaImportacao,
} from "@/server/services/anonimizacoes";

/** Anonimização de clientes: só repassam para a camada de serviços (ADR-0004). */
const acesso = async () => obterAcesso(new Headers(await headers()));
type Resposta = { erro?: string; id?: string };
const resposta = async (
  r: { ok: true; id?: string } | { erro: string; parametros?: Record<string, string | number> },
) => ("erro" in r ? { erro: await traduzirErro(r) } : { id: r.id });

const TAMANHO_MAXIMO = 10 * 1024 * 1024;

export async function criarAnonimizacaoAcao(nome: string): Promise<Resposta> {
  return resposta(await criarAnonimizacao(await acesso(), nome));
}
export async function renomearAnonimizacaoAcao(id: string, nome: string): Promise<Resposta> {
  return resposta(await renomearAnonimizacao(await acesso(), id, nome));
}
export async function excluirAnonimizacaoAcao(id: string): Promise<Resposta> {
  return resposta(await excluirAnonimizacao(await acesso(), id));
}
export async function salvarClienteAcao(
  anonId: string,
  clienteId: string | null,
  dados: { razaoSocial: string; nomeFantasia: string; variacoes: string[]; grupo: string },
): Promise<Resposta> {
  return resposta(await salvarCliente(await acesso(), anonId, clienteId, dados));
}
export async function excluirClienteAcao(anonId: string, clienteId: string): Promise<Resposta> {
  return resposta(await excluirCliente(await acesso(), anonId, clienteId));
}
export async function definirNegociosAcao(anonId: string, dealIds: string[]): Promise<Resposta> {
  return resposta(await definirNegocios(await acesso(), anonId, dealIds));
}
export async function definirAcessoAcao(anonId: string, usuarioIds: string[]): Promise<Resposta> {
  return resposta(await definirAcesso(await acesso(), anonId, usuarioIds));
}

async function arquivoDe(f: FormData): Promise<{ conteudo: Uint8Array; nome: string } | null> {
  const arquivo = f.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > TAMANHO_MAXIMO) return null;
  return { conteudo: new Uint8Array(await arquivo.arrayBuffer()), nome: arquivo.name };
}

export async function previaDaImportacaoAcao(
  anonId: string,
  f: FormData,
): Promise<{ erro?: string; previa?: PreviaDaImportacao }> {
  const arq = await arquivoDe(f);
  if (!arq) return { erro: (await getTranslations("anonimizacao.erros"))("arquivo") };
  const aba = String(f.get("aba") ?? "") || undefined;
  const r = await previaDaImportacao(await acesso(), anonId, arq.conteudo, arq.nome, aba);
  return "erro" in r ? { erro: await traduzirErro(r) } : { previa: r };
}

export async function importarClientesAcao(
  anonId: string,
  f: FormData,
): Promise<{ erro?: string; criados?: number; repetidos?: number; invalidos?: number }> {
  const arq = await arquivoDe(f);
  if (!arq) return { erro: (await getTranslations("anonimizacao.erros"))("arquivo") };
  const mapeamento = String(f.get("mapeamento") ?? "").split(",");
  const cabecalho = Number(f.get("cabecalho") ?? -1);
  const aba = String(f.get("aba") ?? "") || undefined;
  const r = await importarClientes(
    await acesso(),
    anonId,
    arq.conteudo,
    arq.nome,
    cabecalho,
    mapeamento,
    aba,
  );
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

/** Modelo da planilha (XLSX em base64, para o navegador baixar). */
export async function modeloDaPlanilhaAcao(): Promise<string> {
  const t = await getTranslations("anonimizacao.importar.colunas");
  return Buffer.from(
    modeloDaPlanilha({
      razao: t("razaoSocial"),
      cnpj: t("cnpj"),
      fantasia: t("nomeFantasia"),
      variacoes: t("variacoes"),
      grupo: t("grupo"),
    }),
  ).toString("base64");
}

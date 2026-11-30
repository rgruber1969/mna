"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  aceitarOferta,
  salvarCondicoesDaOferta,
  type DadosDasCondicoes,
  concluirArquivoDaOferta,
  criarOferta,
  editarOferta,
  excluirOferta,
  iniciarArquivoDaOferta,
  linkDoArquivoDaOferta,
  salvarRateioDoNegocio,
  type DadosOferta,
} from "@/server/services/ofertas";
import {
  importarOfertaDoDocumento,
  previaDeOfertaDoDocumento,
  TAMANHO_MAXIMO_CARTA,
  type PreviaDaOfertaImportada,
} from "@/server/services/ofertas-importacao";

/** Ofertas recebidas: só repassam para a camada de serviços (ADR-0004). */

const acesso = async () => obterAcesso(new Headers(await headers()));
type Resposta = { erro?: string; campo?: string };

export async function salvarOfertaAcao(
  dealId: string,
  id: string | null,
  dados: DadosOferta,
): Promise<Resposta & { id?: string }> {
  const r = id
    ? await editarOferta(await acesso(), id, dados)
    : await criarOferta(await acesso(), dealId, dados);
  if ("erro" in r) return { erro: await traduzirErro(r), campo: r.campo };
  return { id: "id" in r ? r.id : (id ?? undefined) };
}

export async function excluirOfertaAcao(id: string): Promise<Resposta> {
  const r = await excluirOferta(await acesso(), id);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function salvarRateioAcao(
  dealId: string,
  dados: { percentuais: { empresaId: string; percentual: string }[]; criterio: string },
): Promise<Resposta> {
  const r = await salvarRateioDoNegocio(await acesso(), dealId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function iniciarArquivoDaOfertaAcao(
  ofertaId: string,
  dados: { nomeArquivo: string; tamanho: number },
): Promise<{ arquivoId?: string; url?: string; erro?: string }> {
  const r = await iniciarArquivoDaOferta(await acesso(), ofertaId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function concluirArquivoDaOfertaAcao(arquivoId: string): Promise<Resposta> {
  const r = await concluirArquivoDaOferta(await acesso(), arquivoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function linkDoArquivoDaOfertaAcao(arquivoId: string): Promise<{ url?: string; erro?: string }> {
  const r = await linkDoArquivoDaOferta(await acesso(), arquivoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function aceitarOfertaAcao(id: string): Promise<Resposta & { funil?: boolean }> {
  const r = await aceitarOferta(await acesso(), id);
  return "erro" in r ? { erro: await traduzirErro(r) } : { funil: r.funil };
}

export async function salvarCondicoesAcao(dealId: string, dados: DadosDasCondicoes): Promise<Resposta> {
  const r = await salvarCondicoesDaOferta(await acesso(), dealId, dados);
  return "erro" in r ? { erro: await traduzirErro(r), campo: r.campo } : {};
}

/** Importar oferta da carta (2026-11-30): prévia sem gravar e confirmação. */
async function cartaDe(f: FormData): Promise<{ conteudo: Uint8Array; nome: string } | null> {
  const arquivo = f.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0 || arquivo.size > TAMANHO_MAXIMO_CARTA) return null;
  return { conteudo: new Uint8Array(await arquivo.arrayBuffer()), nome: arquivo.name };
}

export async function previaDeOfertaAcao(
  dealId: string,
  f: FormData,
): Promise<{ erro?: string; previa?: PreviaDaOfertaImportada }> {
  const arq = await cartaDe(f);
  if (!arq) return { erro: await traduzirErro({ erro: "ofertas.importar.erros.arquivo" }) };
  const r = await previaDeOfertaDoDocumento(await acesso(), dealId, arq.conteudo);
  return "erro" in r ? { erro: await traduzirErro(r) } : { previa: r };
}

export async function importarOfertaAcao(
  dealId: string,
  f: FormData,
): Promise<Resposta & { id?: string; aviso?: string }> {
  const arq = await cartaDe(f);
  if (!arq) return { erro: await traduzirErro({ erro: "ofertas.importar.erros.arquivo" }) };
  let dados: DadosOferta;
  try {
    dados = JSON.parse(String(f.get("dados") ?? "{}")) as DadosOferta;
  } catch {
    return { erro: await traduzirErro({ erro: "ofertas.erros.dadosInvalidos" }) };
  }
  const r = await importarOfertaDoDocumento(await acesso(), dealId, dados, arq.conteudo, arq.nome);
  if ("erro" in r) return { erro: await traduzirErro(r), campo: r.campo };
  return { id: r.id, aviso: r.avisoDocumento ? await traduzirErro(r.avisoDocumento) : undefined };
}

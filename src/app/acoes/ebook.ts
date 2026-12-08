"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  modeloDoMaterial,
  propostaDoOnePagerPeloEbook,
  propostaDoOnePagerComIa,
  aprovarVersaoDoEbook,
  comentarVersaoDoEbook,
  concluirVersaoDoEbook,
  criarVersaoDoEbook,
  excluirVersaoDoEbook,
  liberarVersaoDoEbook,
  decidirLiberacaoDoEbook,
  pdfDaVersaoDoEbook,
  type DadosVersaoDoEbook,
} from "@/server/services/ebook";

/** E-book e OnePager (item 19): só repassam para a camada de serviços (ADR-0004). */

const acesso = async () => obterAcesso(new Headers(await headers()));
type Resposta = { erro?: string };

/** Cria a versão; com arquivo, devolve o link para o navegador enviar o PDF ao data room. */
export async function criarVersaoDoEbookAcao(
  dealId: string,
  dados: DadosVersaoDoEbook,
): Promise<Resposta & { id?: string; url?: string }> {
  const r = await criarVersaoDoEbook(await acesso(), dealId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : { id: r.id, url: r.url };
}

/** Ponto de partida para montar o material no sistema (seções e valuations do negócio). */
export async function modeloDoMaterialAcao(dealId: string, material: string) {
  const r = await modeloDoMaterial(await acesso(), dealId, material);
  return "erro" in r ? { erro: await traduzirErro(r) } : { modelo: r };
}

export async function propostaDoOnePagerAcao(dealId: string, material: string) {
  const r = await propostaDoOnePagerPeloEbook(await acesso(), dealId, material);
  return "erro" in r ? { erro: await traduzirErro(r) } : { proposta: r };
}

/** "Gerar com IA" (etapa 1,5): só o teaser, com confirmação; sem IA, volta a proposta local com o motivo. */
export async function propostaDoOnePagerComIaAcao(dealId: string, material: string, confirmado: boolean) {
  const r = await propostaDoOnePagerComIa(await acesso(), dealId, material, confirmado);
  return "erro" in r ? { erro: await traduzirErro(r) } : { proposta: r };
}

export async function concluirVersaoDoEbookAcao(versaoId: string): Promise<Resposta> {
  const r = await concluirVersaoDoEbook(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function comentarVersaoDoEbookAcao(versaoId: string, texto: string): Promise<Resposta> {
  const r = await comentarVersaoDoEbook(await acesso(), versaoId, texto);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function aprovarVersaoDoEbookAcao(versaoId: string): Promise<Resposta> {
  const r = await aprovarVersaoDoEbook(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function liberarVersaoDoEbookAcao(
  versaoId: string,
  compradoras?: string[],
): Promise<Resposta & { avisados?: number; pendente?: boolean }> {
  const r = await liberarVersaoDoEbook(await acesso(), versaoId, compradoras);
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return r.pendente ? { pendente: true } : { avisados: r.avisados };
}

/** Aprova ou recusa o pedido de liberação de um material (alçada, 2026-12-08). */
export async function decidirLiberacaoDoEbookAcao(
  versaoId: string,
  aprovar: boolean,
): Promise<Resposta & { avisados?: number }> {
  const r = await decidirLiberacaoDoEbook(await acesso(), versaoId, aprovar);
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return aprovar ? { avisados: r.avisados } : {};
}

export async function excluirVersaoDoEbookAcao(versaoId: string): Promise<Resposta> {
  const r = await excluirVersaoDoEbook(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

/** Arquivo da versão: link do data room ou, nas versões antigas, o PDF de exemplo em base64. */
export async function pdfDaVersaoDoEbookAcao(
  versaoId: string,
): Promise<{ nome?: string; conteudo?: string; url?: string; erro?: string }> {
  const r = await pdfDaVersaoDoEbook(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

/** Apresentação PPTX da versão montada no sistema (base64). */
export async function pptxDaVersaoAcao(versaoId: string) {
  const { pptxDaVersao } = await import("@/server/services/ebook-formatos");
  const r = await pptxDaVersao(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

/** Cria (ou renova) o link privado da página web da versão liberada. */
export async function criarLinkPrivadoAcao(versaoId: string) {
  const { criarLinkPrivado } = await import("@/server/services/ebook-formatos");
  const r = await criarLinkPrivado(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function revogarLinkPrivadoAcao(versaoId: string) {
  const { revogarLinkPrivado } = await import("@/server/services/ebook-formatos");
  const r = await revogarLinkPrivado(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

/** Edita a própria versão montada (em revisão). */
export async function editarVersaoDoEbookAcao(
  versaoId: string,
  dados: {
    conteudo: { secoes: { titulo: string; texto: string }[]; valuationId: string | null };
    observacoes?: string;
  },
) {
  const { editarVersaoDoEbook } = await import("@/server/services/ebook");
  const r = await editarVersaoDoEbook(await acesso(), versaoId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { previaDoModeloDeEmail } from "@/server/services/emails";
import {
  configurarRemetente,
  removerRemetente,
  salvarTextosDoEmail,
  verificarRemetente,
} from "@/server/services/emails-personalizados";
import type { RespostaDaPrevia } from "./emails";

/** Personalização dos e-mails (ADR-0032): só repassa para a camada de serviços. */
const acesso = async () => obterAcesso(new Headers(await headers()));
type Resposta = { ok?: true; erro?: string; campo?: string; verificado?: boolean };

const responder = async (
  r: { ok: true; verificado?: boolean } | { erro: string; campo?: string },
): Promise<Resposta> => {
  if ("erro" in r) return { erro: await traduzirErro(r), campo: r.campo };
  revalidatePath("/configuracoes");
  return r;
};

export async function salvarTextosDoEmailAcao(
  tipo: string,
  dados: { introducao: string; assinatura: string },
): Promise<Resposta> {
  return responder(await salvarTextosDoEmail(await acesso(), tipo, dados));
}

/** Prévia com os textos ainda não gravados (o que está no formulário). */
export async function previaComTextosAcao(
  tipo: string,
  textos: { introducao: string; assinatura: string },
): Promise<RespostaDaPrevia> {
  const r = await previaDoModeloDeEmail(await acesso(), tipo, textos);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function configurarRemetenteAcao(dados: {
  dominio: string;
  endereco: string;
  nome: string;
}): Promise<Resposta> {
  return responder(await configurarRemetente(await acesso(), dados));
}

export async function verificarRemetenteAcao(): Promise<Resposta> {
  return responder(await verificarRemetente(await acesso()));
}

export async function removerRemetenteAcao(): Promise<Resposta> {
  return responder(await removerRemetente(await acesso()));
}

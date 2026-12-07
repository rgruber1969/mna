"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import type { PreviaDoEmail } from "@/server/email/previa";
import { obterAcesso } from "@/server/services/acesso";
import { previaDoAvisoAoFinanceiro } from "@/server/services/contratos";
import { previaDaApuracao, type EntradaDeApuracao } from "@/server/services/contratos-apuracoes";
import { previaDoModeloDeEmail } from "@/server/services/emails";
import { previaDoEnvioExterno } from "@/server/services/envios-externos";
import { lerAlvo, previaDoAvisoDeMensagem } from "@/server/services/mensagens";
import { previaDoConvite } from "@/server/services/usuarios";

/** Prévias de e-mail: só repassam para a camada de serviços (ADR-0004); nada é enviado. */
const acesso = async () => obterAcesso(new Headers(await headers()));
export type RespostaDaPrevia = PreviaDoEmail | { erro: string };

const responder = async (r: PreviaDoEmail | { erro: string; campo?: string }): Promise<RespostaDaPrevia> =>
  "erro" in r ? { erro: await traduzirErro(r) } : r;

export async function previaDoModeloAcao(tipo: string): Promise<RespostaDaPrevia> {
  return responder(await previaDoModeloDeEmail(await acesso(), tipo));
}

export async function previaDoConviteAcao(dados: { nome: string; email: string }): Promise<RespostaDaPrevia> {
  return responder(await previaDoConvite(await acesso(), dados));
}

export async function previaDoEnvioExternoAcao(
  dealId: string,
  dados: { nome: string; email: string; itens: number; mensagem: string; prazoDias: number },
): Promise<RespostaDaPrevia> {
  return responder(await previaDoEnvioExterno(await acesso(), dealId, dados));
}

/** `alvo` no formato da tela de mensagens ("tipo:id"), como no envio da mensagem. */
export async function previaDoAvisoDeMensagemAcao(
  dealId: string,
  alvo: string,
  canal: string,
): Promise<RespostaDaPrevia> {
  const a = lerAlvo(alvo);
  if (!a) return responder({ erro: "mensagens.erros.naoEncontrada" });
  return responder(await previaDoAvisoDeMensagem(await acesso(), dealId, a, canal));
}

export async function previaDoAvisoAoFinanceiroAcao(contratoId: string): Promise<RespostaDaPrevia> {
  return responder(await previaDoAvisoAoFinanceiro(await acesso(), contratoId));
}

export async function previaDaApuracaoAcao(
  contratoId: string,
  dados: EntradaDeApuracao,
): Promise<RespostaDaPrevia> {
  return responder(await previaDaApuracao(await acesso(), contratoId, dados));
}

"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  melhorarRespostaComIa,
  responderPergunta,
  type RespostaDoAssistente,
} from "@/server/services/assistente";
import type { SemIa } from "@/server/services/assistente-ia";

/** "Pergunte ao sistema": só repassa para a camada de serviços (ADR-0004). */
export async function perguntarAoSistemaAcao(
  pergunta: string,
): Promise<{ erro?: string; resposta?: RespostaDoAssistente }> {
  const r = await responderPergunta(await obterAcesso(new Headers(await headers())), pergunta);
  return "erro" in r ? { erro: await traduzirErro(r) } : { resposta: r };
}

/** "Melhorar resposta com IA": só quando a pessoa clica; refaz a mesma pergunta pela IA (ADR-0023). */
export async function melhorarRespostaComIaAcao(
  pergunta: string,
): Promise<{ erro?: string; resposta?: RespostaDoAssistente; semIa?: SemIa["semIa"] }> {
  const r = await melhorarRespostaComIa(await obterAcesso(new Headers(await headers())), pergunta);
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return "semIa" in r ? { semIa: r.semIa } : { resposta: r };
}

/** Ícone de consumo da IA: administrador vê tokens e custo; os demais, só quantos usos restam. */
export async function consumoDaIaAcao() {
  const { consumoDaIa } = await import("@/server/services/uso-da-ia");
  return consumoDaIa(await obterAcesso(new Headers(await headers())));
}

/** "Detalhar" do limite diário: usos da IA por pessoa (só administrador). */
export async function consumoDaIaPorUsuarioAcao() {
  const { consumoDaIaPorUsuario } = await import("@/server/services/uso-da-ia");
  return consumoDaIaPorUsuario(await obterAcesso(new Headers(await headers())));
}

/** Configurações → Inteligência artificial: liga ou desliga a IA externa do tenant (ADR-0023). */
export async function salvarIaExternaAcao(ligada: boolean): Promise<{ erro?: string }> {
  const { salvarIaExterna } = await import("@/server/services/assistente-ia");
  const r = await salvarIaExterna(await obterAcesso(new Headers(await headers())), ligada);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

/** Configurações → Inteligência artificial: liga ou desliga a leitura por IA no cadastro por documento (ADR-0030). */
export async function salvarLeituraPorIaAcao(ligada: boolean): Promise<{ erro?: string }> {
  const { salvarLeituraPorIa } = await import("@/server/services/assistente-ia");
  const r = await salvarLeituraPorIa(await obterAcesso(new Headers(await headers())), ligada);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

/** Configurações → APIs e IA: liga ou desliga a leitura da imagem do documento de identidade por IA (adendo ao ADR-0030). */
export async function salvarLeituraDeImagemPorIaAcao(ligada: boolean): Promise<{ erro?: string }> {
  const { salvarLeituraDeImagemPorIa } = await import("@/server/services/assistente-ia");
  const r = await salvarLeituraDeImagemPorIa(await obterAcesso(new Headers(await headers())), ligada);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { responderPergunta, type RespostaDoAssistente } from "@/server/services/assistente";

/** "Pergunte ao sistema": só repassa para a camada de serviços (ADR-0004). */
export async function perguntarAoSistemaAcao(
  pergunta: string,
): Promise<{ erro?: string; resposta?: RespostaDoAssistente }> {
  const r = await responderPergunta(await obterAcesso(new Headers(await headers())), pergunta);
  return "erro" in r ? { erro: await traduzirErro(r) } : { resposta: r };
}

/** Configurações → Inteligência artificial: liga ou desliga a IA externa do tenant (ADR-0023). */
export async function salvarIaExternaAcao(ligada: boolean): Promise<{ erro?: string }> {
  const { salvarIaExterna } = await import("@/server/services/assistente-ia");
  const r = await salvarIaExterna(await obterAcesso(new Headers(await headers())), ligada);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

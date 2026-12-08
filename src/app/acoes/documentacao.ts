"use server";

import { headers } from "next/headers";
import { obterAcesso } from "@/server/services/acesso";
import { adrDoConsole, situacaoDasRotinas } from "@/server/services/documentacao";

/** Texto completo de um ADR para a gaveta da aba Decisões (só repassa ao serviço). */
export async function lerAdrAcao(numero: string) {
  return adrDoConsole(await obterAcesso(new Headers(await headers())), numero);
}

/** Situação das rotinas, lida na hora em que a aba Procedimentos abre. */
export async function situacaoDasRotinasAcao() {
  return situacaoDasRotinas(await obterAcesso(new Headers(await headers())));
}

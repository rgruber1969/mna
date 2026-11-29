"use server";

import { headers } from "next/headers";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { excluirNota, salvarNota } from "@/server/services/notas-internas";

/** Notas internas do negócio: só repassa para a camada de serviços. */
const acesso = async () => obterAcesso(new Headers(await headers()));
const resposta = async (r: { ok: true } | ErroDeServico) =>
  "erro" in r ? { erro: await traduzirErro(r) } : {};

export async function salvarNotaAcao(
  dealId: string,
  id: string | null,
  dados: { titulo: string; texto: string; restrita: boolean; pessoas: string[] },
) {
  return resposta(await salvarNota(await acesso(), dealId, id, dados));
}

export async function excluirNotaAcao(dealId: string, id: string) {
  return resposta(await excluirNota(await acesso(), dealId, id));
}

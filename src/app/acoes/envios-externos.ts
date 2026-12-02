"use server";

import { headers } from "next/headers";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  aprovarEnvioExterno,
  criarEnvioExterno,
  recusarEnvioExterno,
  revogarEnvioExterno,
  type DadosDoEnvioExterno,
} from "@/server/services/envios-externos";

/** Envios para fora do sistema: só repassam para a camada de serviços (ADR-0004). */
const acesso = async () => obterAcesso(new Headers(await headers()));
const resposta = async (r: { ok: true } | ErroDeServico) =>
  "erro" in r ? { erro: await traduzirErro(r) } : {};

export async function criarEnvioExternoAcao(dealId: string, dados: DadosDoEnvioExterno) {
  const r = await criarEnvioExterno(await acesso(), dealId, dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function aprovarEnvioExternoAcao(envioId: string) {
  return resposta(await aprovarEnvioExterno(await acesso(), envioId));
}

export async function recusarEnvioExternoAcao(envioId: string) {
  return resposta(await recusarEnvioExterno(await acesso(), envioId));
}

export async function revogarEnvioExternoAcao(envioId: string) {
  return resposta(await revogarEnvioExterno(await acesso(), envioId));
}

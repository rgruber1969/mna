"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  atenderPedidoDoTitular,
  previaDoAtendimento,
  recusarPedidoDoTitular,
  registrarPedidoDoTitular,
  type DadosDoPedidoDoTitular,
  type PreviaDoAtendimento,
} from "@/server/services/titulares";

/** Pedidos de titulares (LGPD): só repassam para a camada de serviços (ADR-0004). */
const acesso = async () => obterAcesso(new Headers(await headers()));

export async function registrarPedidoDoTitularAcao(dados: DadosDoPedidoDoTitular) {
  const r = await registrarPedidoDoTitular(await acesso(), dados);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function previaDoAtendimentoAcao(
  pedidoId: string,
): Promise<{ erro: string } | { previa: PreviaDoAtendimento }> {
  const r = await previaDoAtendimento(await acesso(), pedidoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : { previa: r };
}

export async function atenderPedidoDoTitularAcao(pedidoId: string, confirmacaoDoNome: string) {
  const r = await atenderPedidoDoTitular(await acesso(), pedidoId, confirmacaoDoNome);
  return "erro" in r ? { erro: await traduzirErro(r) } : { numero: r.numeroTitular };
}

export async function recusarPedidoDoTitularAcao(pedidoId: string, motivo: string) {
  const r = await recusarPedidoDoTitular(await acesso(), pedidoId, motivo);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

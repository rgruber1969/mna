"use server";

import { linhasDoHistorico } from "@/i18n/historico-do-negocio";
import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { etapasDoNegocio } from "@/server/services/etapas";
import { dataRoomDoNegocio } from "@/server/services/documentos";
import { obterNegocio } from "@/server/services/negocios";
import { tarefasDoNegocio } from "@/server/services/tarefas";
import { andamentoDoNegocio } from "@/server/services/negocios-andamento";
import { moverNegocioParaEtapa } from "@/server/services/negocios-kanban";
import { totaisDeMensagens } from "@/server/services/mensagens";

/** Kanban de negócios: só repassam para a camada de serviços (ADR-0004). */

const acesso = async () => obterAcesso(new Headers(await headers()));

export async function moverNegocioParaEtapaAcao(
  dealId: string,
  etapaPadraoId: string,
): Promise<{ erro?: string }> {
  const r = await moverNegocioParaEtapa(await acesso(), dealId, etapaPadraoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

/** Dados do painel lateral do cartão: etapas do negócio e os últimos eventos. */
export async function painelDoNegocioAcao(dealId: string) {
  const a = await acesso();
  const [etapas, andamento, dataRoom, negocio, tarefas, mensagens] = await Promise.all([
    etapasDoNegocio(a, dealId),
    andamentoDoNegocio(a, dealId),
    dataRoomDoNegocio(a, dealId),
    obterNegocio(a, dealId).catch(() => null),
    tarefasDoNegocio(a, dealId),
    totaisDeMensagens(a, dealId),
  ]);
  if (!andamento) return null;
  const historico = await linhasDoHistorico(andamento.historico.slice(0, 500));
  return {
    etapas,
    mensagens,
    historico,
    dataRoom,
    tarefas,
    resumo: negocio && {
      nomeInterno: negocio.nomeInterno,
      tipo: negocio.tipo,
      dataInicio: negocio.dataInicio,
      previsaoFechamento: negocio.previsaoFechamento,
      valorEstimado: negocio.valorEstimado,
      descricao: negocio.descricao,
    },
    empresas: negocio?.empresas ?? [],
    participantes: negocio?.participantes ?? [],
  };
}

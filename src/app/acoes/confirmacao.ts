"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  confirmarOperacaoSensivel,
  iniciarConfirmacao,
  type DadosDaConfirmacao,
} from "@/server/services/confirmacao-recente";

/** "Confirme que é você": só repassa para a camada de serviços (ADR-0004). */
const cabecalhos = async () => new Headers(await headers());

export async function iniciarConfirmacaoAcao(): Promise<
  | { metodo: "passkey"; opcoes: Record<string, unknown>; minutos: number }
  | { metodo: "totp" | "senha"; minutos: number }
  | { erro: string }
> {
  const h = await cabecalhos();
  const r = await iniciarConfirmacao(await obterAcesso(h), h);
  return "erro" in r ? { erro: await traduzirErro(r) } : r;
}

export async function confirmarOperacaoSensivelAcao(dados: DadosDaConfirmacao): Promise<{ erro?: string }> {
  const h = await cabecalhos();
  const r = await confirmarOperacaoSensivel(await obterAcesso(h), h, {
    codigo: typeof dados.codigo === "string" ? dados.codigo : undefined,
    senha: typeof dados.senha === "string" ? dados.senha : undefined,
    resposta: dados.resposta,
  });
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

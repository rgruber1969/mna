"use server";

import { headers } from "next/headers";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  aprovarValuation,
  criarValuation,
  definirAcessoDoValuation,
  excluirValuation,
  gravarVersaoDoValuation,
  importarPlanilhaDoValuation,
  planilhaDoValuation,
  salvarPesosDoValuation,
  salvarValuation,
} from "@/server/services/valuations";
import { taxaLivreDeRisco } from "@/server/services/dados-de-mercado";

/** Valuations reais: só repassa para a camada de serviços. */
const acesso = async () => obterAcesso(new Headers(await headers()));
type Resposta = { erro?: string; id?: string };
const resposta = async (r: { ok: true; id?: string } | ErroDeServico): Promise<Resposta> =>
  "erro" in r ? { erro: await traduzirErro(r) } : { id: r.id };

export async function criarValuationAcao(dados: { titulo: string; empresa: string; dealId: string }) {
  return resposta(await criarValuation(await acesso(), dados));
}
export async function salvarValuationAcao(id: string, dados: unknown) {
  return resposta(await salvarValuation(await acesso(), id, dados));
}
export async function salvarPesosDoValuationAcao(id: string, pesos: Record<string, number>) {
  return resposta(await salvarPesosDoValuation(await acesso(), id, pesos));
}
export async function gravarVersaoDoValuationAcao(id: string, comentario: string) {
  return resposta(await gravarVersaoDoValuation(await acesso(), id, comentario));
}
export async function aprovarValuationAcao(id: string) {
  return resposta(await aprovarValuation(await acesso(), id));
}
export async function definirAcessoDoValuationAcao(
  id: string,
  dados: { usuarios: string[]; perfis: string[] },
) {
  return resposta(await definirAcessoDoValuation(await acesso(), id, dados));
}
export async function excluirValuationAcao(id: string) {
  return resposta(await excluirValuation(await acesso(), id));
}

/** Taxa livre de risco sugerida (Selic meta do Banco Central), para o WACC por componentes. */
export async function taxaLivreDeRiscoAcao() {
  const r = await taxaLivreDeRisco(await acesso());
  return "erro" in r ? { erro: await traduzirErro(r) } : { taxa: r };
}

export async function planilhaDoValuationAcao(id: string) {
  return planilhaDoValuation(await acesso(), id);
}

export async function importarPlanilhaDoValuationAcao(id: string, f: FormData) {
  const arquivo = f.get("arquivo");
  if (!(arquivo instanceof File) || !arquivo.name.toLowerCase().endsWith(".xlsx"))
    return { erro: await traduzirErro({ erro: "valuation.erros.planilha" }) };
  const r = await importarPlanilhaDoValuation(
    await acesso(),
    id,
    new Uint8Array(await arquivo.arrayBuffer()),
  );
  return "erro" in r ? { erro: await traduzirErro(r) } : { dados: r.dados };
}

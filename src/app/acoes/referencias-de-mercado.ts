"use server";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { lerNumero } from "@/config/ofertas";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { excluirReferenciaDeMercado, salvarReferenciaDeMercado } from "@/server/services/dados-de-mercado";
import type { Estado } from "./acesso";

/** Tabela de referência de beta e prêmios (console): só repassa para a camada de serviços. */

const acesso = async () => obterAcesso(new Headers(await headers()));
const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "").trim();

async function estado(r: { ok: true } | ErroDeServico, mensagem: string): Promise<Estado> {
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: (await getTranslations("referenciasDeMercado"))(mensagem) };
}

export async function salvarReferenciaDeMercadoAcao(_: Estado, f: FormData): Promise<Estado> {
  const valor = lerNumero(texto(f, "valor"));
  const r = await salvarReferenciaDeMercado(await acesso(), {
    id: texto(f, "id") || undefined,
    tipo: texto(f, "tipo"),
    setor: texto(f, "setor") || undefined,
    valor: valor === null ? Number.NaN : Number(valor),
    data: texto(f, "data"),
    fonte: texto(f, "fonte"),
    exemplo: f.get("exemplo") === "on",
  });
  return estado(r, "salva");
}

export async function excluirReferenciaDeMercadoAcao(_: Estado, f: FormData): Promise<Estado> {
  return estado(await excluirReferenciaDeMercado(await acesso(), texto(f, "id")), "excluida");
}

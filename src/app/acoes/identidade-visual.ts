"use server";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  enviarImagemDaMarca,
  removerImagemDaMarca,
  restaurarPadrao,
  salvarIdentidade,
} from "@/server/services/identidade-visual";
import type { Estado } from "./acesso";

/** Identidade visual do tenant: só repassam para a camada de serviços (ADR-0004). */

const acesso = async () => obterAcesso(new Headers(await headers()));
const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "");

export async function salvarIdentidadeAcao(_: Estado, f: FormData): Promise<Estado> {
  const r = await salvarIdentidade(await acesso(), {
    nomeExibicao: texto(f, "nomeExibicao"),
    corPrimaria: texto(f, "corPrimaria"),
    corDestaque: texto(f, "corDestaque"),
    corAcento: texto(f, "corAcento"),
    fonte: texto(f, "fonte"),
    tamanhoFonte: texto(f, "tamanhoFonte"),
  });
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: (await getTranslations("administracao"))("acoes.identidadeSalva") };
}

export async function restaurarPadraoAcao(): Promise<Estado> {
  const r = await restaurarPadrao(await acesso());
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: (await getTranslations("administracao"))("acoes.coresPadrao") };
}

export async function enviarImagemAcao(_: Estado, f: FormData): Promise<Estado> {
  const arquivo = f.get("imagem");
  const r = await enviarImagemDaMarca(
    await acesso(),
    texto(f, "tipo"),
    arquivo instanceof File ? arquivo : null,
  );
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: (await getTranslations("administracao"))("acoes.imagemAtualizada") };
}

export async function removerImagemAcao(_: Estado, f: FormData): Promise<Estado> {
  const r = await removerImagemDaMarca(await acesso(), texto(f, "tipo"));
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: (await getTranslations("administracao"))("acoes.imagemRemovida") };
}

/** Modo avançado do tema (ADR-0025): null volta ao modo simples. */
export async function salvarTemaAvancadoAcao(tema: unknown): Promise<{ erro?: string }> {
  const { salvarTemaAvancado } = await import("@/server/services/identidade-visual");
  const r = await salvarTemaAvancado(await acesso(), tema);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

"use server";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { responderAutorizacao, revogarConexao } from "@/server/services/oauth-mcp";
import type { Estado } from "./acesso";

/** OAuth do MCP (ADR-0028): só repassam para a camada de serviços (ADR-0004). */

const cabecalhos = async () => new Headers(await headers());
const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "");

/** Autorizar ou recusar: devolve o endereço de volta ao aplicativo (o navegador segue). */
export async function responderAutorizacaoAcao(_: Estado, f: FormData): Promise<Estado> {
  const r = await responderAutorizacao(
    await cabecalhos(),
    texto(f, "consulta"),
    texto(f, "decisao") === "autorizar",
  );
  return "erro" in r ? { erro: await traduzirErro(r) } : { destino: r.url };
}

export async function revogarConexaoAcao(_: Estado, f: FormData): Promise<Estado> {
  const t = await getTranslations("acesso.conexoes");
  try {
    await revogarConexao(await obterAcesso(await cabecalhos()), texto(f, "id"));
    return { ok: t("revogada") };
  } catch {
    return { erro: await traduzirErro({ erro: "erros.acessoNegado" }) };
  }
}

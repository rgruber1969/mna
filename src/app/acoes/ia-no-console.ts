"use server";

import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { salvarIaDoTenant, salvarPadraoDaIa } from "@/server/services/ia-no-console";
import type { Estado } from "./acesso";

/** Inteligência artificial no console: só repassa para a camada de serviços. */

const acesso = async () => obterAcesso(new Headers(await headers()));
const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "").trim();

async function estado(r: { ok: true } | ErroDeServico): Promise<Estado> {
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: (await getTranslations("consoleIa"))("salvo") };
}

export async function salvarPadraoDaIaAcao(_: Estado, f: FormData): Promise<Estado> {
  return estado(
    await salvarPadraoDaIa(await acesso(), {
      modelo: texto(f, "modelo"),
      limiteDiario: texto(f, "limiteDiario"),
    }),
  );
}

export async function salvarIaDoTenantAcao(_: Estado, f: FormData): Promise<Estado> {
  return estado(
    await salvarIaDoTenant(await acesso(), {
      tenantId: texto(f, "tenantId"),
      modelo: texto(f, "modelo"),
      limiteDiario: texto(f, "limiteDiario"),
      contratoAssinado: f.get("contratoAssinado") === "on",
    }),
  );
}

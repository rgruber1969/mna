"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { aceitarTermos } from "@/server/services/termos";
import type { Estado } from "./acesso";

/** Aceite dos termos de uso: só repassa para a camada de serviços (ADR-0004). */
export async function aceitarTermosAcao(_: Estado, f: FormData): Promise<Estado> {
  const h = new Headers(await headers());
  const r = await aceitarTermos(await obterAcesso(h), h, {
    concordo: f.get("concordo") === "on",
    idioma: h.get("accept-language")?.split(",")[0] ?? null,
  });
  if ("erro" in r) return { erro: await traduzirErro(r) };
  return { ok: "aceito" };
}

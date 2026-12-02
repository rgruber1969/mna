"use server";

import { cookies, headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { resolverArea } from "@/server/enderecos";
import { caminhoDoEnvio, nomeDoCookieDoEnvio } from "@/server/envio-cookie";
import { ipDoPedido } from "@/server/services/limite-de-uso";
import {
  pedirCodigoDoLink,
  verificarCodigoDoLink,
  VALIDADE_DA_SESSAO_MS,
} from "@/server/services/envios-externos";

/** Página pública do envio para fora (sem login): só repassa para o serviço. O tenant vem do endereço. */
type Resposta = { erro?: string; ok?: boolean };

async function contexto() {
  const h = new Headers(await headers());
  const area = resolverArea(h.get("host"));
  return { slug: area.tipo === "tenant" ? area.slug : "", ip: ipDoPedido(h) };
}

export async function pedirCodigoAcao(token: string): Promise<Resposta> {
  const { slug, ip } = await contexto();
  const r = await pedirCodigoDoLink(slug, token, ip);
  return "erro" in r ? { erro: await traduzirErro({ erro: r.erro }) } : { ok: true };
}

export async function verificarCodigoAcao(token: string, codigo: string): Promise<Resposta> {
  const { slug, ip } = await contexto();
  const r = await verificarCodigoDoLink(slug, token, codigo, ip);
  if ("erro" in r) return { erro: await traduzirErro({ erro: r.erro }) };
  (await cookies()).set(nomeDoCookieDoEnvio(token), r.sessao, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: caminhoDoEnvio(token),
    maxAge: VALIDADE_DA_SESSAO_MS / 1000,
  });
  return { ok: true };
}

export async function sairDoEnvioAcao(token: string): Promise<Resposta> {
  (await cookies()).delete({ name: nomeDoCookieDoEnvio(token), path: caminhoDoEnvio(token) });
  return { ok: true };
}

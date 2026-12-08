"use server";

import { headers } from "next/headers";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { ipDoPedido } from "@/server/services/limite-de-uso";
import { salvarRedeDoEscritorio, type ItemDaRede } from "@/server/services/rede-do-escritorio";
import { limparRedeDoEscritorio } from "@/server/services/console";
import { definirRedeDoPerfil } from "@/server/services/perfis";

/** Lista de IPs do escritório (ADR-0033): só repassa para a camada de serviços. */

async function contexto() {
  const h = new Headers(await headers());
  return { acesso: await obterAcesso(h), ip: ipDoPedido(h) };
}

export async function salvarRedeDoEscritorioAcao(itens: ItemDaRede[]): Promise<{ erro?: string }> {
  const { acesso, ip } = await contexto();
  const lista = Array.isArray(itens)
    ? itens
        .slice(0, 200)
        .map((i) => ({ endereco: String(i?.endereco ?? ""), descricao: String(i?.descricao ?? "") }))
    : [];
  const r = await salvarRedeDoEscritorio(acesso, lista, ip);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function definirRedeDoPerfilAcao(perfilId: string, soRede: boolean): Promise<{ erro?: string }> {
  const { acesso, ip } = await contexto();
  const r = await definirRedeDoPerfil(acesso, perfilId, soRede, ip);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function limparRedeDoEscritorioAcao(tenantId: string): Promise<{ erro?: string }> {
  const { acesso } = await contexto();
  const r = await limparRedeDoEscritorio(acesso, tenantId);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

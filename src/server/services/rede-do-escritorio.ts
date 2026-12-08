import { BlockList, isIP } from "node:net";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import type { ErroDeServico } from "@/i18n/servidor";
import { banco, comTenant } from "@/server/db/cliente";
import { eventoAuditoria, perfil, perfilUsuario, tenant } from "@/server/db/esquema";
import { exigirAdministrador, type Acesso, type AcessoTenant } from "./acesso";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";
import { auditar } from "./empresas";

/**
 * Lista de IPs do escritório (ADR-0033). Cada tenant pode cadastrar os
 * endereços e faixas da rede do escritório (e da VPN); quem tem algum perfil
 * do tenant marcado "só entra pela rede do escritório" só usa o tenant a
 * partir deles. Sem lista, nada muda. Vale para telas, API e MCP. O endereço
 * IP nunca vai para log nem para a auditoria (pode ser dado pessoal).
 */

export type ItemDaRede = { endereco: string; descricao: string };

export const MAXIMO_DE_ITENS_DA_REDE = 50;
/** Faixas mais largas que isso são recusadas (quase a internet inteira). */
const PREFIXO_MINIMO = { 4: 8, 6: 16 } as const;

type Transacao = Parameters<Parameters<typeof comTenant>[1]>[0];

/** IP do pedido em forma canônica (tira `::ffff:` do IPv4 e colchetes); null se inválido. */
export function normalizarIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  let x = ip.trim().replace(/^\[|\]$/g, "");
  if (x.toLowerCase().startsWith("::ffff:") && isIP(x.slice(7)) === 4) x = x.slice(7);
  return isIP(x) ? x : null;
}

/** Endereço ou faixa válida ("203.0.113.10", "203.0.113.0/24", "2001:db8::/48"); null se não. */
export function validarEndereco(texto: string): string | null {
  const [base, prefixo, ...resto] = texto.trim().split("/");
  if (resto.length) return null;
  const ip = normalizarIp(base);
  if (!ip) return null;
  const versao = isIP(ip) as 4 | 6;
  if (prefixo === undefined) return ip;
  if (!/^\d{1,3}$/.test(prefixo)) return null;
  const n = Number(prefixo);
  if (n > (versao === 4 ? 32 : 128) || n < PREFIXO_MINIMO[versao]) return null;
  return `${ip}/${n}`;
}

/** O IP está em algum endereço ou faixa da lista? */
export function ipNaRede(ip: string | null, itens: ItemDaRede[]): boolean {
  const x = normalizarIp(ip);
  if (!x) return false;
  const lista = new BlockList();
  for (const i of itens) {
    const [base, prefixo] = i.endereco.split("/");
    const tipo = isIP(base) === 6 ? "ipv6" : "ipv4";
    if (prefixo === undefined) lista.addAddress(base, tipo);
    else lista.addSubnet(base, Number(prefixo), tipo);
  }
  return lista.check(x, isIP(x) === 6 ? "ipv6" : "ipv4");
}

/** Quem, entre os usuários, tem algum perfil do tenant marcado "só pela rede do escritório". */
export async function restritosPelaRede(tx: Transacao, usuarioIds: string[]): Promise<Set<string>> {
  if (!usuarioIds.length) return new Set();
  const r = await tx
    .select({ usuarioId: perfilUsuario.usuarioId })
    .from(perfilUsuario)
    .innerJoin(perfil, eq(perfil.id, perfilUsuario.perfilId))
    .where(
      and(
        inArray(perfilUsuario.usuarioId, usuarioIds),
        eq(perfil.camada, "tenant"),
        eq(perfil.soRedeDoEscritorio, true),
      ),
    );
  return new Set(r.map((x) => x.usuarioId));
}

async function itensDoTenant(tenantId: string): Promise<ItemDaRede[]> {
  const [t] = await banco()
    .select({ itens: tenant.redeDoEscritorio })
    .from(tenant)
    .where(eq(tenant.id, tenantId));
  return t?.itens ?? [];
}

/**
 * A pessoa está fora da rede do escritório (e por isso não pode usar o tenant)?
 * Só quando há lista e a pessoa tem perfil marcado. IP desconhecido conta como fora.
 */
export async function foraDaRede(tenantId: string, usuarioId: string, ip: string | null): Promise<boolean> {
  const itens = await itensDoTenant(tenantId);
  if (!itens.length) return false;
  const restrito = (await comTenant(tenantId, (tx) => restritosPelaRede(tx, [usuarioId]))).has(usuarioId);
  return restrito && !ipNaRede(ip, itens);
}

/** Auditoria do bloqueio, no máximo uma vez por hora por pessoa (sem o IP). */
export async function registrarBloqueioPorRede(a: AcessoTenant): Promise<void> {
  const umaHora = new Date(Date.now() - 60 * 60_000);
  const [ja] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: eventoAuditoria.id })
      .from(eventoAuditoria)
      .where(
        and(
          eq(eventoAuditoria.tipo, "acesso.fora_da_rede"),
          eq(eventoAuditoria.atorId, a.usuario.id),
          gt(eventoAuditoria.ocorridoEm, umaHora),
        ),
      )
      .limit(1),
  );
  if (!ja) await auditar(a, "acesso.fora_da_rede", "usuario", a.usuario.id);
}

export type RedeDoEscritorio = {
  itens: ItemDaRede[];
  /** Endereço de quem está vendo a tela agora. */
  seuIp: string | null;
  /** Perfis do tenant marcados "só pela rede do escritório". */
  perfisMarcados: { id: string; nome: string }[];
  /** Quem está vendo tem perfil marcado (a lista precisa incluir o endereço dela). */
  voceRestrito: boolean;
};

export async function redeDoEscritorio(acesso: Acesso | null, ip: string | null): Promise<RedeDoEscritorio> {
  const a = exigirAdministrador(acesso);
  const [itens, perfisMarcados, restritos] = await Promise.all([
    itensDoTenant(a.tenant.id),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ id: perfil.id, nome: perfil.nome })
        .from(perfil)
        .where(and(eq(perfil.camada, "tenant"), eq(perfil.soRedeDoEscritorio, true)))
        .orderBy(perfil.nome),
    ),
    comTenant(a.tenant.id, (tx) => restritosPelaRede(tx, [a.usuario.id])),
  ]);
  return { itens, seuIp: normalizarIp(ip), perfisMarcados, voceRestrito: restritos.has(a.usuario.id) };
}

/**
 * Salva a lista (administrador, com "Confirme que é você"). Não deixa salvar
 * uma lista que tire de dentro quem está salvando.
 */
export async function salvarRedeDoEscritorio(
  acesso: Acesso | null,
  entrada: ItemDaRede[],
  ip: string | null,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const itens: ItemDaRede[] = [];
  for (const i of entrada) {
    if (!i.endereco.trim() && !i.descricao.trim()) continue;
    const endereco = validarEndereco(i.endereco);
    if (!endereco)
      return {
        erro: "configuracoes.rede.erros.enderecoInvalido",
        parametros: { endereco: i.endereco.trim().slice(0, 60) },
      };
    if (itens.some((x) => x.endereco === endereco)) continue;
    itens.push({ endereco, descricao: i.descricao.trim().slice(0, 80) });
  }
  if (itens.length > MAXIMO_DE_ITENS_DA_REDE)
    return { erro: "configuracoes.rede.erros.itensDemais", parametros: { n: MAXIMO_DE_ITENS_DA_REDE } };
  if (itens.length) {
    const restrito = (await comTenant(a.tenant.id, (tx) => restritosPelaRede(tx, [a.usuario.id]))).has(
      a.usuario.id,
    );
    if (restrito && !ipNaRede(ip, itens)) return { erro: "configuracoes.rede.erros.voceFicariaDeFora" };
  }
  await banco().update(tenant).set({ redeDoEscritorio: itens }).where(eq(tenant.id, a.tenant.id));
  await auditar(a, "tenant.rede_do_escritorio_alterada", "tenant", a.tenant.id, { itens: itens.length });
  return { ok: true };
}

/**
 * Marcar um perfil "só pela rede do escritório" não pode tirar de dentro quem
 * marca: se a pessoa tem o perfil e a lista existe, o endereço dela precisa estar nela.
 */
export async function marcacaoTrancariaQuemSalva(
  a: AcessoTenant,
  tx: Transacao,
  perfilId: string,
  ip: string | null,
): Promise<boolean> {
  const itens = await itensDoTenant(a.tenant.id);
  if (!itens.length || ipNaRede(ip, itens)) return false;
  const [tem] = await tx
    .select({ id: perfilUsuario.id })
    .from(perfilUsuario)
    .where(and(eq(perfilUsuario.perfilId, perfilId), eq(perfilUsuario.usuarioId, a.usuario.id)))
    .limit(1);
  return Boolean(tem);
}

/** Quantos itens a lista do tenant tem (para o console). */
export async function itensDaRedeDoTenant(tenantId: string): Promise<number> {
  const [t] = await banco()
    .select({ n: sql<number>`jsonb_array_length(${tenant.redeDoEscritorio})`.mapWith(Number) })
    .from(tenant)
    .where(eq(tenant.id, tenantId));
  return t?.n ?? 0;
}

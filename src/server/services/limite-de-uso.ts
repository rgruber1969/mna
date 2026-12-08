import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { banco, comTenant } from "@/server/db/cliente";

/**
 * Limite de uso próprio (revisão de segurança 2026-12, A1 e M4).
 *
 * Por que no Postgres: na Vercel cada pedido pode cair numa instância
 * diferente, então um contador em memória não serve. O banco já é
 * compartilhado, transacional e tem RLS; um Redis seria mais um serviço para
 * contratar e proteger. O custo é uma escrita por tentativa, o que é pouco
 * para logins e, para a API, cabe no volume do piloto.
 *
 * Janela deslizante aproximada ("sliding window counter"): guarda a contagem
 * da janela fixa atual e da anterior; a estimativa é
 * `anterior × (parte da janela anterior ainda dentro dos últimos N segundos) + atual`.
 * Uma única instrução (upsert) conta e devolve os números: sem corrida entre
 * instâncias.
 *
 * As chaves vão para o banco como SHA-256 (nunca e-mail ou IP em claro).
 */
export type RegraDeLimite = {
  /** Tipo + partes (ex.: ["senha:email", "fulano@x"]); vira hash. */
  partes: string[];
  maximo: number;
  janelaS: number;
  /** null = chave global (conta, console). */
  tenantId: string | null;
};

export type SituacaoDoLimite = { bloqueado: boolean; esperarS: number };

const hash = (r: RegraDeLimite) =>
  createHash("sha256")
    .update([r.tenantId ?? "-", ...r.partes].join("\u0000"))
    .digest("hex");

function executar<T>(tenantId: string | null, fn: Parameters<typeof comTenant<T>>[1]): Promise<T> {
  return tenantId ? comTenant(tenantId, fn) : banco().transaction(fn);
}

function estimar(regra: RegraDeLimite, agora: number, inicioMs: number, atual: number, anterior: number) {
  const janelaMs = regra.janelaS * 1000;
  const peso = Math.max(0, 1 - (agora - inicioMs) / janelaMs);
  const total = anterior * peso + atual;
  const bloqueado = total > regra.maximo;
  // Quando sai do bloqueio: no pior caso, ao fim da janela atual (a anterior deixa de pesar).
  const esperarS = bloqueado ? Math.max(1, Math.ceil((inicioMs + janelaMs - agora) / 1000)) : 0;
  return { bloqueado, esperarS };
}

async function umaRegra(regra: RegraDeLimite, somar: number): Promise<SituacaoDoLimite> {
  const agora = Date.now();
  const janelaMs = regra.janelaS * 1000;
  const inicioMs = Math.floor(agora / janelaMs) * janelaMs;
  const chave = hash(regra);
  const inicio = new Date(inicioMs).toISOString();
  const anteriorInicio = new Date(inicioMs - janelaMs).toISOString();
  const linhas = await executar(regra.tenantId, async (tx) => {
    // Limpeza ocasional das janelas velhas (visíveis neste contexto do RLS).
    if (somar > 0 && Math.random() < 0.01)
      await tx.execute(sql`delete from limite_de_uso where inicio < now() - interval '2 days'`);
    const r = await tx.execute<{ atual: number; anterior: number }>(sql`
      with atual as (
        insert into limite_de_uso (tenant_id, chave, inicio, contagem)
        values (${regra.tenantId}, ${chave}, ${inicio}, greatest(0, ${somar}::int))
        on conflict (chave, inicio) do update set contagem = greatest(0, limite_de_uso.contagem + ${somar}::int)
        returning contagem
      )
      select (select contagem from atual)::int as atual,
             coalesce((select contagem from limite_de_uso
                       where chave = ${chave} and inicio = ${anteriorInicio}), 0)::int as anterior`);
    return r.rows;
  });
  const { atual, anterior } = linhas[0] ?? { atual: 0, anterior: 0 };
  return estimar(regra, agora, inicioMs, Number(atual), Number(anterior));
}

function juntar(rs: SituacaoDoLimite[]): SituacaoDoLimite {
  const bloqueados = rs.filter((r) => r.bloqueado);
  return { bloqueado: bloqueados.length > 0, esperarS: Math.max(0, ...bloqueados.map((r) => r.esperarS)) };
}

/**
 * Conta uma tentativa e confere, de uma vez, em todas as regras (bloqueado se
 * QUALQUER uma passou do máximo). Conta ANTES de tentar: vários pedidos em
 * paralelo não passam juntos pela conferência.
 */
export async function consumirLimite(regras: RegraDeLimite[]): Promise<SituacaoDoLimite> {
  return juntar(await Promise.all(regras.map((r) => umaRegra(r, 1))));
}

/** Desconta a tentativa que deu certo (o limite de login conta só as falhas). */
export async function devolverNoLimite(regras: RegraDeLimite[]): Promise<void> {
  await Promise.all(regras.map((r) => umaRegra(r, -1)));
}

/** Apaga as contagens das regras (janela atual e anterior): o bloqueio delas acaba na hora. */
export async function zerarLimite(regras: RegraDeLimite[]): Promise<void> {
  for (const regra of regras) {
    const chave = hash(regra);
    await executar(regra.tenantId, (tx) => tx.execute(sql`delete from limite_de_uso where chave = ${chave}`));
  }
}

/**
 * IP do cliente. Na Vercel, `x-real-ip` e o primeiro item de
 * `x-forwarded-for` são definidos pelo próprio proxy (o cliente não consegue
 * falsificá-los). Fora dela, o valor pode ser forjado: por isso toda regra
 * por IP vem acompanhada de uma regra só pela conta. Sem IP conhecido (só
 * chamadas internas e testes), valem só as regras pela conta ou credencial.
 */
export function ipDoPedido(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/**
 * Limite de requisições da API v1 e do MCP (revisão de segurança 2026-12, M4):
 * por credencial (chave de API ou token OAuth, guardada só como hash) e por
 * IP. Global (sem tenant): a credencial ainda não foi conferida neste ponto.
 */
export const LIMITE_DA_API = { porCredencial: 120, porIp: 600, janelaS: 60 };

export async function limiteDaApi(headers: Headers, tipo: "api" | "mcp"): Promise<SituacaoDoLimite> {
  const credencial = headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "")
    .trim();
  const ip = ipDoPedido(headers);
  const { porCredencial, porIp, janelaS } = LIMITE_DA_API;
  const regras: RegraDeLimite[] = [];
  if (credencial)
    regras.push({
      partes: [`${tipo}:credencial`, credencial],
      maximo: porCredencial,
      janelaS,
      tenantId: null,
    });
  if (ip) regras.push({ partes: [`${tipo}:ip`, ip], maximo: porIp, janelaS, tenantId: null });
  return regras.length ? consumirLimite(regras) : { bloqueado: false, esperarS: 0 };
}

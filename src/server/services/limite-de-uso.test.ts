import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { consumirLimite, devolverNoLimite, ipDoPedido, type RegraDeLimite } from "./limite-de-uso";

/** Limite de uso próprio (A1, M4) contra o banco de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
let tenantA = "";
let tenantB = "";

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Limite A'), ($2, 'Limite B') returning id`,
    [`lim-a-${sufixo}`, `lim-b-${sufixo}`],
  );
  [tenantA, tenantB] = t.rows.map((x) => x.id);
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = any($1)`, [[tenantA, tenantB]]);
  await dono.end();
});

const regra = (tenantId: string | null, maximo = 2): RegraDeLimite => ({
  partes: ["teste", randomUUID()],
  maximo,
  janelaS: 600,
  tenantId,
});

describe("limite de uso (janela deslizante no Postgres)", () => {
  it("bloqueia depois do máximo e a devolução libera de novo", async () => {
    const r = regra(tenantA);
    expect((await consumirLimite([r])).bloqueado).toBe(false);
    expect((await consumirLimite([r])).bloqueado).toBe(false);
    const terceira = await consumirLimite([r]);
    expect(terceira.bloqueado).toBe(true);
    expect(terceira.esperarS).toBeGreaterThan(0);
    await devolverNoLimite([r]);
    await devolverNoLimite([r]);
    expect((await consumirLimite([r])).bloqueado).toBe(false);
  });

  it("pedidos em paralelo não passam juntos do máximo", async () => {
    const r = regra(null, 5);
    const rs = await Promise.all(Array.from({ length: 12 }, () => consumirLimite([r])));
    expect(rs.filter((x) => !x.bloqueado)).toHaveLength(5);
  });

  it("chave guardada só como hash; RLS separa tenant e global", async () => {
    const r = regra(tenantA, 1);
    await consumirLimite([r]);
    const linhas = await dono.query(`select tenant_id, chave from limite_de_uso where tenant_id = $1`, [
      tenantA,
    ]);
    expect(linhas.rows.length).toBeGreaterThan(0);
    expect(linhas.rows.every((l) => /^[0-9a-f]{64}$/.test(l.chave))).toBe(true);
    expect(JSON.stringify(linhas.rows)).not.toContain(r.partes[1]);
    const politica = await dono.query(
      `select qual from pg_policies where tablename = 'limite_de_uso' and policyname = 'isolamento_tenant'`,
    );
    expect(politica.rows[0].qual).toContain("app.tenant_id");
    // A mesma chave em outro tenant é outra contagem.
    expect((await consumirLimite([{ ...r, tenantId: tenantB }])).bloqueado).toBe(false);
  });

  it("IP só pelos cabeçalhos do proxy", () => {
    expect(ipDoPedido(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe("203.0.113.9");
    expect(ipDoPedido(new Headers({ "x-real-ip": "198.51.100.7", "x-forwarded-for": "1.1.1.1" }))).toBe(
      "198.51.100.7",
    );
    expect(ipDoPedido(new Headers())).toBeNull();
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { idsDosPassosDoTour } from "@/config/tour-guiado";
import type { Acesso } from "./acesso";
import { dadosDoTour, registrarTour } from "./tour-guiado";

/** Tour guiado do primeiro acesso (V1, 2026-12-07), contra o banco de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const tenants = { A: "", B: "" };
let usuarioId = "";

function acesso(tenantId: string): Acesso {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: "x",
      nome: "X",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "X",
      logo: null,
    },
    usuario: {
      id: usuarioId,
      nome: "P",
      email: "",
      temAutenticador: false,
      temPasskey: false,
      doisFatoresAtivo: false,
    },
    administrador: false,
    exigeDoisFatores: false,
    sessaoId: "00000000-0000-0000-0000-000000000000",
    segundoFatorNaSessao: false,
  };
}

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Tour A'), ($2, 'Tour B') returning id`,
    [`ta-${sufixo}`, `tb-${sufixo}`],
  );
  [tenants.A, tenants.B] = r.rows.map((x) => x.id);
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: "Pessoa Tour", email: `tour-${sufixo}@exemplo.test`, emailVerified: true },
    { method: "admin" },
  );
  usuarioId = u.id;
  for (const t of [tenants.A, tenants.B])
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`,
      [t, usuarioId],
    );
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = any($1)`, [[tenants.A, tenants.B]]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("passos do tour", () => {
  it("7 do vendedor, 6 do comprador; área sem acesso é omitida", () => {
    expect(idsDosPassosDoTour({ lado: "vendedor", negocioId: "n", veNegocios: true })).toHaveLength(7);
    expect(idsDosPassosDoTour({ lado: "comprador", negocioId: "n", veNegocios: true })).toEqual([
      "painel",
      "negocios",
      "documentos",
      "mensagens",
      "busca",
      "conta",
    ]);
    expect(idsDosPassosDoTour({ lado: "vendedor", negocioId: null, veNegocios: false })).toEqual([
      "painel",
      "menu",
      "mensagens",
      "busca",
      "conta",
    ]);
  });
});

describe("estado do tour (por vínculo) e auditoria", () => {
  it("abre sozinho até concluir ou pular; rever não muda o estado; cada tenant tem o seu", async () => {
    const antes = await dadosDoTour(acesso(tenants.A));
    expect(antes).toMatchObject({ automatico: true, lado: "vendedor", situacao: null, negocioId: null });

    await registrarTour(acesso(tenants.A), "pulado");
    await registrarTour(acesso(tenants.A), "reiniciado");
    await registrarTour(acesso(tenants.A), "qualquer"); // ignorado
    const depois = await dadosDoTour(acesso(tenants.A));
    expect(depois).toMatchObject({ automatico: false, situacao: "pulado" });
    expect(depois.em).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // O outro tenant não foi afetado.
    expect((await dadosDoTour(acesso(tenants.B))).automatico).toBe(true);

    await registrarTour(acesso(tenants.A), "concluido");
    expect((await dadosDoTour(acesso(tenants.A))).situacao).toBe("concluido");

    const eventos = await dono.query<{ tipo: string; ator_id: string; detalhes: unknown }>(
      `select tipo, ator_id, detalhes from evento_auditoria where tenant_id = $1 order by tipo`,
      [tenants.A],
    );
    expect(eventos.rows.map((e) => e.tipo).sort()).toEqual([
      "tour.concluido",
      "tour.pulado",
      "tour.reiniciado",
    ]);
    // Só o identificador da pessoa, sem outro dado pessoal.
    expect(eventos.rows.every((e) => e.ator_id === usuarioId && e.detalhes === null)).toBe(true);
  });
});

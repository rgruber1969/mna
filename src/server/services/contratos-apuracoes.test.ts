import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { hojeNoBrasil } from "@/config/prazos";
import type { AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { criarContrato, excluirContrato } from "./contratos";
import { listarApuracoes, lancarApuracao } from "./contratos-apuracoes";

/** E-mails presos aqui (nada vai ao Mailpit). */
const emails = vi.hoisted(() => [] as { para: string; assunto: string; texto: string }[]);
vi.mock("@/server/email/enviar", () => ({
  enviarEmail: async (m: { para: string; assunto: string; texto: string }) => {
    emails.push(m);
  },
}));

/** Apurações mensais dos honorários variáveis do contrato. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
let tenantId = "";
let adminId = "";
let outroId = "";
let contratante = "";
let contratadaComEmail = "";
let contratadaSemEmail = "";

const mesAtual = hojeNoBrasil().slice(0, 7);
const mesAnterior = (() => {
  const [a, m] = mesAtual.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
})();

function acessoDe(usuarioId: string, administrador: boolean): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: `ap-${sufixo}`,
      nome: "Apurações",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Apurações",
      logo: null,
    },
    usuario: {
      id: usuarioId,
      nome: "Teste",
      email: "",
      temAutenticador: false,
      temPasskey: false,
      doisFatoresAtivo: false,
    },
    administrador,
    exigeDoisFatores: false,
    sessaoId: "00000000-0000-0000-0000-000000000000",
    segundoFatorNaSessao: false,
  } as AcessoTenant;
}

async function empresa(nome: string, emailFinanceiro: string | null) {
  const r = await dono.query<{ id: string }>(
    `insert into empresa (tenant_id, razao_social, email_financeiro) values ($1, $2, $3) returning id`,
    [tenantId, nome, emailFinanceiro],
  );
  return r.rows[0].id;
}

const base = () => ({
  tipo: "honorarios" as const,
  titulo: "Honorários de teste",
  contratantes: [contratante],
  contratadas: [contratadaComEmail],
});

async function novoContrato(extra: Record<string, unknown>) {
  const r = await criarContrato(acessoDe(adminId, true), { ...base(), ...extra });
  if (!("id" in r)) throw new Error(r.erro);
  return r.id;
}

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Apurações') returning id`,
    [`ap-${sufixo}`],
  );
  tenantId = r.rows[0].id;
  const ctx = await auth.$context;
  const criar = async (nome: string, admin: boolean) => {
    const u = await ctx.internalAdapter.createUser(
      { name: nome, email: `${nome}-${sufixo}@exemplo.test`, emailVerified: true },
      { method: "admin" },
    );
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao, administrador) values ($1, $2, 'ativo', $3)`,
      [tenantId, u.id, admin],
    );
    return u.id;
  };
  adminId = await criar("admin", true);
  outroId = await criar("outro", false);
  await completarCadastrosPadrao(tenantId);
  contratante = await empresa("Contratante Exemplo", null);
  contratadaComEmail = await empresa("Contratada Exemplo", "financeiro@exemplo.test");
  contratadaSemEmail = await empresa("Contratada Sem Email", null);
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("apurações mensais dos honorários variáveis", () => {
  it("horas com limite mensal: guarda, soma, avisa o financeiro por e-mail e substitui a competência", async () => {
    const a = acessoDe(adminId, true);
    const id = await novoContrato({
      honorarioVariavel: true,
      variavelCriterio: "horas",
      variavelValorHora: "500,00",
      variavelTeto: "10.000,00",
    });

    expect(await lancarApuracao(a, id, { competencia: "2026-13", horas: "10" })).toMatchObject({
      erro: "contratos.apuracoes.erros.competenciaInvalida",
    });
    const futuro = `${Number(mesAtual.slice(0, 4)) + 1}-01`;
    expect(await lancarApuracao(a, id, { competencia: futuro, horas: "10" })).toMatchObject({
      erro: "contratos.apuracoes.erros.competenciaFutura",
    });
    expect(await lancarApuracao(a, id, { competencia: mesAnterior, horas: "" })).toMatchObject({
      erro: "contratos.apuracoes.erros.horasInvalidas",
    });

    emails.length = 0;
    const r1 = await lancarApuracao(a, id, {
      competencia: mesAnterior,
      horas: "12,5",
      observacao: "Fechamento",
    });
    expect(r1).toEqual({ valorFinal: "6250.00", tetoAplicado: false, substituiu: false, aviso: "email" });
    expect(emails).toHaveLength(1);
    expect(emails[0].para).toBe("financeiro@exemplo.test");
    expect(emails[0].assunto).toContain("Honorários de teste");

    // Mês atual passa do limite: vale o teto.
    const r2 = await lancarApuracao(a, id, { competencia: mesAtual, horas: "30" });
    expect(r2).toMatchObject({ valorFinal: "10000.00", tetoAplicado: true, substituiu: false });

    let l = await listarApuracoes(a, id);
    expect(l).toMatchObject({ criterio: "horas", podeLancar: true, total: "16250.00" });
    expect(l!.itens.map((i) => i.competencia)).toEqual([mesAtual, mesAnterior]);
    expect(l!.itens[0]).toMatchObject({
      valorCalculado: "15000.00",
      valorFinal: "10000.00",
      tetoAplicado: true,
    });
    expect(l!.itens[1]).toMatchObject({ horas: "12.50", observacao: "Fechamento", lancadoPor: "admin" });
    expect(l!.itens[1].financeiroAvisadoEm).not.toBeNull();

    // Lançar de novo a mesma competência substitui (uma por competência), com auditoria própria.
    const r3 = await lancarApuracao(a, id, { competencia: mesAnterior, horas: "8" });
    expect(r3).toMatchObject({ valorFinal: "4000.00", substituiu: true });
    l = await listarApuracoes(a, id);
    expect(l!.itens).toHaveLength(2);
    expect(l!.total).toBe("14000.00");
    const aud = await dono.query<{ acao: string }>(
      `select tipo as acao from evento_auditoria where tenant_id = $1 and alvo_id = $2 and tipo like 'contrato.apuracao%'`,
      [tenantId, id],
    );
    expect(aud.rows.map((x) => x.acao)).toEqual(
      expect.arrayContaining(["contrato.apuracao_lancada", "contrato.apuracao_substituida"]),
    );
    expect(JSON.stringify(aud.rows)).not.toContain("Fechamento");
  });

  it("percentual sobre a base e valor direto; sem e-mail do financeiro vira notificação interna", async () => {
    const a = acessoDe(adminId, true);
    const pct = await novoContrato({
      contratadas: [contratadaSemEmail],
      honorarioVariavel: true,
      variavelCriterio: "percentual",
      variavelPercentual: "2",
      variavelBase: "Faturamento bruto do mês",
    });
    emails.length = 0;
    const r = await lancarApuracao(a, pct, { competencia: mesAtual, base: "150.000,00" });
    expect(r).toEqual({ valorFinal: "3000.00", tetoAplicado: false, substituiu: false, aviso: "interno" });
    expect(emails).toHaveLength(0);
    const n = await dono.query(
      `select parametros from notificacao where tenant_id = $1 and tipo = 'contrato_apuracao' and usuario_id = $2`,
      [tenantId, adminId],
    );
    expect(n.rows).toHaveLength(1);
    expect(n.rows[0].parametros).toMatchObject({ contrato: "Honorários de teste" });
    expect(await lancarApuracao(a, pct, { competencia: mesAtual, base: "" })).toMatchObject({
      erro: "contratos.apuracoes.erros.baseInvalida",
    });

    const outro = await novoContrato({
      honorarioVariavel: true,
      variavelCriterio: "outro",
      variavelBase: "Combinado caso a caso",
    });
    expect(await lancarApuracao(a, outro, { competencia: mesAtual, base: "1.234,56" })).toMatchObject({
      valorFinal: "1234.56",
    });
  });

  it("só com honorário variável; só quem vê e pode editar lança; excluir o contrato leva as apurações", async () => {
    const a = acessoDe(adminId, true);
    const semVariavel = await novoContrato({ honorarioFixo: "1.000,00", periodicidade: "mensal" });
    expect(await lancarApuracao(a, semVariavel, { competencia: mesAtual, horas: "1" })).toMatchObject({
      erro: "contratos.apuracoes.erros.semVariavel",
    });
    expect(await listarApuracoes(a, semVariavel)).toBeNull();

    // Contrato avulso do administrador, sem lista de acesso: outro usuário não vê nem lança.
    const id = await novoContrato({
      honorarioVariavel: true,
      variavelCriterio: "horas",
      variavelValorHora: "100",
    });
    const o = acessoDe(outroId, false);
    expect(await lancarApuracao(o, id, { competencia: mesAtual, horas: "1" })).toMatchObject({
      erro: "contratos.erros.naoEncontrado",
    });
    expect(await listarApuracoes(o, id)).toBeNull();
    await expect(lancarApuracao(null, id, { competencia: mesAtual, horas: "1" })).rejects.toBeDefined();

    await lancarApuracao(a, id, { competencia: mesAtual, horas: "1" });
    expect(await excluirContrato(a, id)).toEqual({ ok: true });
    const sobra = await dono.query(`select 1 from contrato_apuracao where contrato_id = $1`, [id]);
    expect(sobra.rowCount).toBe(0);
  });
});

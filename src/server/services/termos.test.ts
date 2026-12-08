import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { comTenant } from "@/server/db/cliente";
import { hashDosTermos, textoDosTermos, VERSAO_DOS_TERMOS } from "@/config/termos";
import { aceitouTermos, AcessoNegado, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { aceitarTermos, aceitesDosUsuarios, usuariosDoTenantComAceite } from "./termos";

/** Aceite dos termos de uso (v0), contra o banco de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
const ten = { id: "", slug: `termos-${sufixo}`, nome: "Tenant Termos" };
let admin = "";
let pessoa = "";
const anterior = process.env.TERMOS_DE_USO;

async function criarConta(nome: string, administrador = false): Promise<string> {
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: nome, email: email(nome), emailVerified: true },
    { method: "admin" },
  );
  await dono.query(
    `insert into vinculo_tenant (tenant_id, usuario_id, situacao, administrador) values ($1, $2, 'ativo', $3)`,
    [ten.id, u.id, administrador],
  );
  return u.id;
}

function acesso(usuarioId: string, extra: Partial<AcessoTenant> = {}): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      ...ten,
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Escritório Exemplo",
      logo: null,
    },
    usuario: {
      id: usuarioId,
      nome: "Pessoa Exemplo",
      email: email("pessoa"),
      temAutenticador: false,
      temPasskey: true,
      doisFatoresAtivo: true,
    },
    administrador: false,
    exigeDoisFatores: false,
    sessaoId: "sessao-de-teste",
    segundoFatorNaSessao: true,
    ...extra,
  };
}

const cabecalhos = () =>
  new Headers({
    "x-real-ip": "203.0.113.7",
    "user-agent": "Navegador de Teste/1.0 " + "x".repeat(800),
    host: `${ten.slug}.localhost:3000`,
  });

beforeAll(async () => {
  process.env.TERMOS_DE_USO = "exigir";
  const r = await dono.query<{ id: string }>(`insert into tenant (slug, nome) values ($1, $2) returning id`, [
    ten.slug,
    ten.nome,
  ]);
  ten.id = r.rows[0].id;
  admin = await criarConta("admin", true);
  pessoa = await criarConta("pessoa");
});

afterAll(async () => {
  process.env.TERMOS_DE_USO = anterior;
  await dono.query(`delete from tenant where id = $1`, [ten.id]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("texto dos termos", () => {
  it("troca o nome do produto e do escritório e gera o mesmo hash para o mesmo texto", () => {
    const t = textoDosTermos("Escritório Exemplo");
    const tudo = JSON.stringify(t);
    expect(tudo).toContain("Escritório Exemplo");
    expect(tudo).not.toContain("{tenant}");
    expect(tudo).not.toContain("{produto}");
    expect(hashDosTermos("Escritório Exemplo")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDosTermos("Escritório Exemplo")).toBe(hashDosTermos("Escritório Exemplo"));
    expect(hashDosTermos("Outro")).not.toBe(hashDosTermos("Escritório Exemplo"));
  });
});

describe("aceite", () => {
  it("sem aceite, a pessoa fica pendente e nada do tenant pode ser usado", async () => {
    expect(await comTenant(ten.id, (tx) => aceitouTermos(tx, pessoa))).toBe(false);
    expect(() => exigirTenant(acesso(pessoa, { termosPendentes: true }))).toThrow(AcessoNegado);
  });

  it("exige marcar a caixa; recusa chave de API, 2FA pendente e fora da rede", async () => {
    const pendente = acesso(pessoa, { termosPendentes: true });
    expect(await aceitarTermos(pendente, cabecalhos(), { concordo: false })).toEqual({
      erro: "termos.tela.erros.marque",
    });
    await expect(
      aceitarTermos({ ...pendente, sessaoId: "chave:1" }, cabecalhos(), { concordo: true }),
    ).rejects.toThrow(AcessoNegado);
    await expect(
      aceitarTermos({ ...pendente, segundoFatorNaSessao: false, exigeDoisFatores: true }, cabecalhos(), {
        concordo: true,
      }),
    ).rejects.toThrow(AcessoNegado);
    await expect(
      aceitarTermos({ ...pendente, foraDaRede: { ip: null } }, cabecalhos(), { concordo: true }),
    ).rejects.toThrow(AcessoNegado);
    await expect(aceitarTermos(null, cabecalhos(), { concordo: true })).rejects.toThrow(AcessoNegado);
  });

  it("grava o aceite com o contexto, audita sem dados pessoais e não duplica", async () => {
    const pendente = acesso(pessoa, { termosPendentes: true });
    expect(await aceitarTermos(pendente, cabecalhos(), { concordo: true, idioma: "pt-BR" })).toEqual({
      ok: true,
    });
    expect(await aceitarTermos(pendente, cabecalhos(), { concordo: true })).toEqual({ ok: true });
    const linhas = await dono.query(
      `select * from aceite_de_termos where tenant_id = $1 and usuario_id = $2`,
      [ten.id, pessoa],
    );
    expect(linhas.rows).toHaveLength(1);
    const a = linhas.rows[0];
    expect(a.versao).toBe(VERSAO_DOS_TERMOS);
    expect(a.hash_do_texto).toBe(hashDosTermos("Escritório Exemplo"));
    expect(a.email).toBe(email("pessoa"));
    expect(a.nome).toBe("Pessoa Exemplo");
    expect(a.ip).toBe("203.0.113.7");
    expect(a.navegador).toHaveLength(500);
    expect(a.idioma).toBe("pt-BR");
    expect(a.endereco).toBe(`${ten.slug}.localhost:3000`);
    expect(a.sessao_id).toBe("sessao-de-teste");
    const ev = await dono.query(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'termos.aceitos'`,
      [ten.id],
    );
    expect(ev.rows).toHaveLength(1);
    expect(ev.rows[0].detalhes).toEqual({ versao: VERSAO_DOS_TERMOS, hash: a.hash_do_texto });
    expect(JSON.stringify(ev.rows[0].detalhes)).not.toContain("203.0.113.7");
    expect(await comTenant(ten.id, (tx) => aceitouTermos(tx, pessoa))).toBe(true);
  });

  it("a aplicação não altera nem apaga o aceite (prova imutável)", async () => {
    await expect(
      comTenant(ten.id, (tx) => tx.execute(`update aceite_de_termos set ip = '0.0.0.0'` as never)),
    ).rejects.toThrow();
  });

  it("desligado, ninguém fica pendente", async () => {
    process.env.TERMOS_DE_USO = "nao";
    expect(await comTenant(ten.id, (tx) => aceitouTermos(tx, admin))).toBe(true);
    process.env.TERMOS_DE_USO = "exigir";
  });
});

describe("consultas", () => {
  it("administrador do tenant vê os aceites; quem não é administrador, não", async () => {
    const r = await aceitesDosUsuarios(acesso(admin, { administrador: true }), [admin, pessoa]);
    expect(r.exigido).toBe(true);
    expect(r.aceites.get(pessoa)?.ip).toBe("203.0.113.7");
    expect(r.aceites.has(admin)).toBe(false);
    await expect(aceitesDosUsuarios(acesso(pessoa), [pessoa])).rejects.toThrow(AcessoNegado);
  });

  it("o console lista os usuários com o aceite e registra a consulta", async () => {
    const consoleAcesso = {
      area: "console",
      usuario: {
        id: admin,
        nome: "",
        email: "",
        temAutenticador: true,
        temPasskey: true,
        doisFatoresAtivo: true,
      },
      sessaoId: "x",
      segundoFatorNaSessao: true,
    } as Acesso;
    const r = await usuariosDoTenantComAceite(consoleAcesso, ten.id);
    expect(r?.usuarios.map((u) => [u.nome, Boolean(u.aceite)])).toEqual([
      ["admin", false],
      ["pessoa", true],
    ]);
    const ev = await dono.query(
      `select 1 from evento_plataforma where alvo_id = $1 and tipo = 'tenant.usuarios_consultados'`,
      [ten.id],
    );
    expect(ev.rows).toHaveLength(1);
    await expect(usuariosDoTenantComAceite(acesso(admin), ten.id)).rejects.toThrow();
    await dono.query(`delete from evento_plataforma where alvo_id = $1`, [ten.id]);
  });
});

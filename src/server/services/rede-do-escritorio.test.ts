import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import type { Acesso, AcessoTenant } from "./acesso";
import { criarPerfil, definirPerfisDoUsuario, definirRedeDoPerfil } from "./perfis";
import {
  foraDaRede,
  ipNaRede,
  normalizarIp,
  redeDoEscritorio,
  registrarBloqueioPorRede,
  salvarRedeDoEscritorio,
  validarEndereco,
} from "./rede-do-escritorio";
import { limparRedeDoEscritorio } from "./console";

/** Lista de IPs do escritório com marcação por perfil (ADR-0033), contra o banco de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
const ten = { id: "", slug: `rede-${sufixo}`, nome: "Tenant Rede" };
let admin = "";
let interno = "";
let externo = "";
let perfilInterno = "";
let perfilExterno = "";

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

function acesso(usuarioId: string, administrador = false): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      ...ten,
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "X",
      logo: null,
    },
    usuario: {
      id: usuarioId,
      nome: "Pessoa",
      email: "",
      temAutenticador: false,
      temPasskey: true,
      doisFatoresAtivo: true,
    },
    administrador,
    exigeDoisFatores: false,
    sessaoId: "00000000-0000-0000-0000-000000000000",
    segundoFatorNaSessao: true,
  };
}

const ESCRITORIO = "203.0.113.10";
const VPN = "198.51.100.77";

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(`insert into tenant (slug, nome) values ($1, $2) returning id`, [
    ten.slug,
    ten.nome,
  ]);
  ten.id = r.rows[0].id;
  admin = await criarConta("admin", true);
  interno = await criarConta("interno");
  externo = await criarConta("externo");
  const adm = acesso(admin, true);
  const a = await criarPerfil(adm, { nome: "Equipe interna", descricao: "", camada: "tenant" });
  const b = await criarPerfil(adm, { nome: "Assessor externo", descricao: "", camada: "tenant" });
  if (!("id" in a) || !("id" in b)) throw new Error("perfis não criados");
  perfilInterno = a.id;
  perfilExterno = b.id;
  await definirPerfisDoUsuario(adm, interno, [perfilInterno]);
  await definirPerfisDoUsuario(adm, externo, [perfilExterno]);
  await definirPerfisDoUsuario(adm, admin, [perfilInterno]);
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [ten.id]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("endereços e faixas", () => {
  it("valida IPv4, IPv6 e faixas; recusa faixas largas demais e lixo", () => {
    expect(validarEndereco(" 203.0.113.10 ")).toBe("203.0.113.10");
    expect(validarEndereco("203.0.113.0/24")).toBe("203.0.113.0/24");
    expect(validarEndereco("2001:db8::/48")).toBe("2001:db8::/48");
    expect(validarEndereco("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(validarEndereco("0.0.0.0/0")).toBeNull();
    expect(validarEndereco("10.0.0.0/7")).toBeNull();
    expect(validarEndereco("2001:db8::/8")).toBeNull();
    expect(validarEndereco("203.0.113.300")).toBeNull();
    expect(validarEndereco("escritorio")).toBeNull();
    expect(validarEndereco("1.2.3.4/24/1")).toBeNull();
  });

  it("confere endereço, faixa, IPv6 e o formato ::ffff: do IPv4", () => {
    const itens = [
      { endereco: "203.0.113.0/24", descricao: "Escritório" },
      { endereco: VPN, descricao: "VPN" },
      { endereco: "2001:db8::/48", descricao: "IPv6" },
    ];
    expect(ipNaRede("203.0.113.200", itens)).toBe(true);
    expect(ipNaRede(`::ffff:${VPN}`, itens)).toBe(true);
    expect(ipNaRede("2001:db8:0:1::5", itens)).toBe(true);
    expect(ipNaRede("203.0.114.1", itens)).toBe(false);
    expect(ipNaRede(null, itens)).toBe(false);
    expect(normalizarIp("[::1]")).toBe("::1");
  });
});

describe("lista de IPs por perfil (ADR-0033)", () => {
  it("sem lista nada muda; com lista, só quem tem perfil marcado fica preso à rede", async () => {
    const adm = acesso(admin, true);
    expect(await definirRedeDoPerfil(adm, perfilInterno, true, ESCRITORIO)).toEqual({ ok: true });
    // Marcado, mas sem lista: ninguém é barrado.
    expect(await foraDaRede(ten.id, interno, "192.0.2.1")).toBe(false);

    expect(
      await salvarRedeDoEscritorio(
        adm,
        [
          { endereco: ESCRITORIO, descricao: "Escritório" },
          { endereco: VPN, descricao: "VPN" },
          { endereco: "", descricao: "" },
          { endereco: ESCRITORIO, descricao: "repetido" },
        ],
        ESCRITORIO,
      ),
    ).toEqual({ ok: true });
    const tela = await redeDoEscritorio(adm, `::ffff:${ESCRITORIO}`);
    expect(tela.itens.map((i) => i.endereco)).toEqual([ESCRITORIO, VPN]);
    expect(tela.seuIp).toBe(ESCRITORIO);
    expect(tela.voceRestrito).toBe(true);
    expect(tela.perfisMarcados.map((p) => p.nome)).toEqual(["Equipe interna"]);

    expect(await foraDaRede(ten.id, interno, ESCRITORIO)).toBe(false);
    expect(await foraDaRede(ten.id, interno, VPN)).toBe(false);
    expect(await foraDaRede(ten.id, interno, "192.0.2.1")).toBe(true);
    expect(await foraDaRede(ten.id, interno, null)).toBe(true);
    // Perfil sem marcação (pessoa de fora): entra de qualquer lugar.
    expect(await foraDaRede(ten.id, externo, "192.0.2.1")).toBe(false);

    const ev = await dono.query(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'tenant.rede_do_escritorio_alterada'`,
      [ten.id],
    );
    expect(ev.rows.at(-1).detalhes).toEqual({ itens: 2 });
  });

  it("não deixa salvar lista nem marcar perfil que tire de dentro quem salva", async () => {
    const adm = acesso(admin, true);
    expect(await salvarRedeDoEscritorio(adm, [{ endereco: VPN, descricao: "" }], ESCRITORIO)).toEqual({
      erro: "configuracoes.rede.erros.voceFicariaDeFora",
    });
    expect(
      await salvarRedeDoEscritorio(adm, [{ endereco: "escritorio", descricao: "" }], ESCRITORIO),
    ).toEqual({
      erro: "configuracoes.rede.erros.enderecoInvalido",
      parametros: { endereco: "escritorio" },
    });
    // Desmarcar e marcar de novo de fora da rede: marcar tiraria o próprio administrador.
    expect(await definirRedeDoPerfil(adm, perfilInterno, false, "192.0.2.1")).toEqual({ ok: true });
    expect(await definirRedeDoPerfil(adm, perfilInterno, true, "192.0.2.1")).toEqual({
      erro: "configuracoes.rede.erros.voceFicariaDeFora",
    });
    // Perfil que o administrador não tem pode ser marcado de qualquer lugar.
    expect(await definirRedeDoPerfil(adm, perfilExterno, true, "192.0.2.1")).toEqual({ ok: true });
    expect(await foraDaRede(ten.id, externo, "192.0.2.1")).toBe(true);
    expect(await definirRedeDoPerfil(adm, perfilExterno, false, "192.0.2.1")).toEqual({ ok: true });
    expect(await definirRedeDoPerfil(adm, perfilInterno, true, ESCRITORIO)).toEqual({ ok: true });
    // Só administradores.
    await expect(salvarRedeDoEscritorio(acesso(interno), [], ESCRITORIO)).rejects.toThrow();
  });

  it("bloqueio vai para a auditoria no máximo uma vez por hora, sem o IP", async () => {
    await registrarBloqueioPorRede(acesso(interno));
    await registrarBloqueioPorRede(acesso(interno));
    const ev = await dono.query(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'acesso.fora_da_rede'`,
      [ten.id],
    );
    expect(ev.rowCount).toBe(1);
    expect(ev.rows[0].detalhes).toBeNull();
  });

  it("o console limpa a lista (socorro) e ninguém fica mais preso", async () => {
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
    expect(await limparRedeDoEscritorio(consoleAcesso, ten.id)).toEqual({ ok: true });
    expect(await foraDaRede(ten.id, interno, "192.0.2.1")).toBe(false);
    const ev = await dono.query(
      `select 1 from evento_auditoria where tenant_id = $1 and tipo = 'tenant.rede_do_escritorio_limpa_pela_plataforma'`,
      [ten.id],
    );
    expect(ev.rowCount).toBe(1);
  });
});

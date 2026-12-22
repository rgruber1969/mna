import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

// Provedor simulado: o Google "existe" só neste arquivo, antes de carregar a autenticação.
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "cliente-google-de-teste";
  process.env.GOOGLE_CLIENT_SECRET = "segredo-google-de-teste";
});

import { auth } from "@/server/auth/auth";
import { atenderPedidoDeAutenticacao } from "./oauth-mcp";
import {
  avisoDoSegredoMicrosoft,
  botoesDeLoginSocial,
  iniciarLoginSocial,
  situacaoDoLoginSocial,
  situacaoDoLoginSocialNoConsole,
  vencimentoDoSegredoMicrosoft,
} from "./login-social";
import { AcessoNegado, type Acesso, type AcessoTenant } from "./acesso";

/**
 * Login com Google e Microsoft (item 3) contra o banco de testes, com o
 * Google simulado (a troca do código devolve um id_token montado aqui):
 * só entra quem já tem acesso ao endereço; e-mail desconhecido nunca vira
 * conta; o 2FA continua exigido.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
const sufixo = Date.now().toString(36);
const slugA = `sa-${sufixo}`;
const slugB = `sb-${sufixo}`;
const hostA = `${slugA}.${dominio}`;
const emails = {
  convidada: `convidada-social-${sufixo}@exemplo.test`,
  outroTenant: `outro-social-${sufixo}@exemplo.test`,
  desconhecido: `desconhecido-social-${sufixo}@exemplo.test`,
  comCodigo: `codigo-social-${sufixo}@exemplo.test`,
};
let tenantA = "";
let tenantB = "";
let emailDaVez = "";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fetchOriginal = globalThis.fetch;

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Social A'), ($2, 'Social B') returning id`,
    [slugA, slugB],
  );
  [tenantA, tenantB] = t.rows.map((x) => x.id);
  const ctx = await auth.$context;
  const criar = async (email: string) =>
    (
      await ctx.internalAdapter.createUser(
        { name: "Pessoa Social", email, emailVerified: true },
        { method: "admin" },
      )
    ).id;
  const convidada = await criar(emails.convidada);
  const outro = await criar(emails.outroTenant);
  const comCodigo = await criar(emails.comCodigo);
  await dono.query(
    `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo'), ($3, $4, 'ativo'), ($1, $5, 'ativo')`,
    [tenantA, convidada, tenantB, outro, comCodigo],
  );
  await dono.query(`update usuario set dois_fatores_ativo = true where id = $1`, [comCodigo]);

  // Simula o endpoint de token do Google.
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, init) => {
    const endereco =
      typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    if (!endereco.startsWith("https://oauth2.googleapis.com/token")) return fetchOriginal(entrada, init);
    const agora = Math.floor(Date.now() / 1000);
    const idToken = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
      iss: "https://accounts.google.com",
      aud: process.env.GOOGLE_CLIENT_ID,
      sub: `google-${emailDaVez}`,
      email: emailDaVez,
      email_verified: true,
      name: "Pessoa Social",
      iat: agora,
      exp: agora + 3600,
    })}.assinatura`;
    return Response.json({
      access_token: "token-google",
      id_token: idToken,
      expires_in: 3600,
      token_type: "Bearer",
    });
  });
});

afterEach(() => {
  emailDaVez = "";
});

afterAll(async () => {
  vi.restoreAllMocks();
  await dono.query(`delete from tenant where slug in ($1, $2)`, [slugA, slugB]);
  await dono.query(`delete from usuario where email like $1`, [`%-social-${sufixo}@exemplo.test`]);
  await dono.end();
});

/** Começa o login no endereço A e simula a volta do Google com o e-mail dado. */
async function voltarDoGoogle(email: string): Promise<Response> {
  const inicio = await auth.api.signInSocial({
    body: {
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: "/entrar?erro=social",
      disableRedirect: true,
    },
    headers: new Headers({ host: hostA }),
    returnHeaders: true,
  });
  const estado = new URL(inicio.response.url!).searchParams.get("state")!;
  const cookie = inicio.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  emailDaVez = email;
  return atenderPedidoDeAutenticacao(
    new Request(`http://${hostA}/api/auth/callback/google?code=codigo-de-teste&state=${estado}`, {
      headers: { host: hostA, cookie, accept: "text/html" },
      redirect: "manual",
    }),
  );
}

describe("login com Google e Microsoft", () => {
  it("mostra os botões conforme a configuração e a regra das funcionalidades simuladas", () => {
    expect(botoesDeLoginSocial({ NODE_ENV: "development" }, ["google"])).toEqual([
      { id: "google", real: true },
      { id: "microsoft", real: false },
    ]);
    expect(botoesDeLoginSocial({ NODE_ENV: "production" }, ["google"])).toEqual([
      { id: "google", real: true },
    ]);
    expect(botoesDeLoginSocial({ NODE_ENV: "production" }, [])).toEqual([]);
    expect(
      botoesDeLoginSocial({ NODE_ENV: "development", FUNCIONALIDADES: "loginSocial:desligada" }, ["google"]),
    ).toEqual([]);
  });

  it("mostra ao administrador do tenant só a situação dos provedores; nega aos demais", () => {
    const acesso = (administrador: boolean) =>
      ({
        area: "tenant",
        tenant: { slug: slugA },
        usuario: { doisFatoresAtivo: true },
        administrador,
        exigeDoisFatores: true,
        segundoFatorNaSessao: true,
      }) as unknown as AcessoTenant;
    const s = situacaoDoLoginSocial(acesso(true), { NODE_ENV: "development" }, ["google"]);
    expect(s.modo).toBe("real");
    expect(s.provedores.map((p) => [p.id, p.configurado])).toEqual([
      ["google", true],
      ["microsoft", false],
    ]);
    expect(s.provedores[0]).not.toHaveProperty("retorno");
    expect(
      situacaoDoLoginSocial(acesso(true), { FUNCIONALIDADES: "loginSocial:simulada" }, ["google"])
        .provedores[0]!.configurado,
    ).toBe(false);
    expect(() => situacaoDoLoginSocial(acesso(false))).toThrow(AcessoNegado);
    expect(() => situacaoDoLoginSocial(null)).toThrow(AcessoNegado);
  });

  it("calcula o vencimento do segredo da Microsoft (aviso a partir de 45 dias)", () => {
    const hoje = new Date("2028-11-06T15:00:00Z");
    expect(vencimentoDoSegredoMicrosoft(undefined, hoje)).toEqual({ situacao: "sem-data" });
    expect(vencimentoDoSegredoMicrosoft("  ", hoje)).toEqual({ situacao: "sem-data" });
    expect(vencimentoDoSegredoMicrosoft("21/12/2028", hoje)).toEqual({ situacao: "data-invalida" });
    expect(vencimentoDoSegredoMicrosoft("2028-02-30", hoje)).toEqual({ situacao: "data-invalida" });
    expect(vencimentoDoSegredoMicrosoft("2028-12-22", hoje)).toEqual({
      situacao: "em-dia",
      data: "2028-12-22",
      dias: 46,
    });
    expect(vencimentoDoSegredoMicrosoft("2028-12-21", hoje)).toEqual({
      situacao: "perto",
      data: "2028-12-21",
      dias: 45,
    });
    expect(vencimentoDoSegredoMicrosoft("2028-11-06", hoje)).toMatchObject({ situacao: "perto", dias: 0 });
    expect(vencimentoDoSegredoMicrosoft("2028-11-05", hoje)).toMatchObject({ situacao: "vencido", dias: -1 });
  });

  it("avisa no início do console só com a Microsoft configurada e o segredo perto de vencer", () => {
    const consoleComDoisFatores = { area: "console", segundoFatorNaSessao: true } as unknown as Acesso;
    const hoje = new Date("2028-11-06T15:00:00Z");
    const amb = (v?: string) => ({ NODE_ENV: "development", MICROSOFT_CLIENT_SECRET_VENCIMENTO: v });
    expect(
      avisoDoSegredoMicrosoft(consoleComDoisFatores, amb("2028-12-21"), ["microsoft"], hoje),
    ).toMatchObject({
      situacao: "perto",
    });
    expect(avisoDoSegredoMicrosoft(consoleComDoisFatores, amb("2028-12-21"), ["google"], hoje)).toBeNull();
    expect(avisoDoSegredoMicrosoft(consoleComDoisFatores, amb("2029-12-21"), ["microsoft"], hoje)).toBeNull();
    expect(avisoDoSegredoMicrosoft(consoleComDoisFatores, amb(undefined), ["microsoft"], hoje)).toBeNull();
    expect(avisoDoSegredoMicrosoft(consoleComDoisFatores, amb("2028-13-01"), ["microsoft"], hoje)).toEqual({
      situacao: "data-invalida",
    });
    expect(() => avisoDoSegredoMicrosoft(null)).toThrow(AcessoNegado);
    expect(() =>
      avisoDoSegredoMicrosoft({ area: "console", segundoFatorNaSessao: false } as unknown as Acesso),
    ).toThrow(AcessoNegado);
  });

  it("mostra ao console a situação e os endereços de retorno dos tenants ativos; nega ao tenant", async () => {
    const consoleComDoisFatores = { area: "console", segundoFatorNaSessao: true } as unknown as Acesso;
    const s = await situacaoDoLoginSocialNoConsole(
      consoleComDoisFatores,
      { NODE_ENV: "development", MICROSOFT_TENANT_ID: "" },
      ["microsoft"],
    );
    expect(s.provedores.map((p) => [p.id, p.configurado])).toEqual([
      ["google", false],
      ["microsoft", true],
    ]);
    expect(s.microsoftRestrito).toBe(false);
    expect(s.microsoftVencimento).toEqual({ situacao: "sem-data" });
    const a = s.tenants.find((t) => t.slug === slugA);
    expect(a?.retornos.google).toMatch(new RegExp(`://${hostA}/api/auth/callback/google$`));
    expect(a?.retornos.microsoft).toMatch(new RegExp(`://${hostA}/api/auth/callback/microsoft$`));
    await expect(
      situacaoDoLoginSocialNoConsole({ area: "console", segundoFatorNaSessao: false } as unknown as Acesso),
    ).rejects.toThrow(AcessoNegado);
    await expect(situacaoDoLoginSocialNoConsole(null)).rejects.toThrow(AcessoNegado);
  });

  it("leva ao Google só no endereço de um tenant e só para provedor configurado", async () => {
    const r = await iniciarLoginSocial("google", new Headers({ host: hostA }));
    expect("url" in r && new URL(r.url).host).toBe("accounts.google.com");
    expect(await iniciarLoginSocial("microsoft", new Headers({ host: hostA }))).toHaveProperty("erro");
    expect(await iniciarLoginSocial("google", new Headers({ host: `admin.${dominio}` }))).toHaveProperty(
      "erro",
    );
  });

  it("aceita e-mail com convite aceito (vínculo ativo) e abre a sessão no tenant, com auditoria", async () => {
    const r = await voltarDoGoogle(emails.convidada);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/");
    expect(
      r.headers.getSetCookie().some((c) => c.includes("app.session_token=") && !c.includes("Max-Age=0")),
    ).toBe(true);
    const s = await dono.query(
      `select s.area from sessao s join usuario u on u.id = s.usuario_id where u.email = $1`,
      [emails.convidada],
    );
    expect(s.rows.map((x) => x.area)).toContain(`tenant:${tenantA}`);
    const conta = await dono.query(
      `select c.provedor from conta c join usuario u on u.id = c.usuario_id where u.email = $1`,
      [emails.convidada],
    );
    expect(conta.rows.map((x) => x.provedor)).toContain("google");
    const ev = await dono.query<{ detalhes: { metodo: string } }>(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'sessao.entrada'`,
      [tenantA],
    );
    expect(ev.rows.some((e) => e.detalhes.metodo === "google")).toBe(true);
  });

  it("recusa e-mail sem conta e nunca cria conta sozinho", async () => {
    const r = await voltarDoGoogle(emails.desconhecido);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toMatch(/^\/entrar\?erro=social/);
    const u = await dono.query(`select 1 from usuario where email = $1`, [emails.desconhecido]);
    expect(u.rowCount).toBe(0);
  });

  it("recusa conta sem vínculo neste tenant com a mesma mensagem (não revela que a conta existe)", async () => {
    const r = await voltarDoGoogle(emails.outroTenant);
    expect(r.headers.get("location")).toMatch(/^\/entrar\?erro=social/);
    const s = await dono.query(
      `select 1 from sessao s join usuario u on u.id = s.usuario_id where u.email = $1`,
      [emails.outroTenant],
    );
    expect(s.rowCount).toBe(0);
  });

  it("quem tem aplicativo autenticador ainda precisa do código depois do Google", async () => {
    const r = await voltarDoGoogle(emails.comCodigo);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/dois-fatores");
    const s = await dono.query(
      `select 1 from sessao s join usuario u on u.id = s.usuario_id where u.email = $1`,
      [emails.comCodigo],
    );
    expect(s.rowCount).toBe(0);
  });
});

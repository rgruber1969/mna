import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";

// Provedor simulado: o Google "existe" só neste arquivo, antes de carregar a autenticação.
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "cliente-google-de-teste";
  process.env.GOOGLE_CLIENT_SECRET = "segredo-google-de-teste";
});

import { auth } from "@/server/auth/auth";
import { atenderPedidoDeAutenticacao } from "./oauth-mcp";
import { iniciarAceiteDeConviteSocial } from "./login-social";
import { mesmoEmail } from "./convites";
import { gerarToken } from "./acesso";

/**
 * Aceitar o convite entrando com Google ou Microsoft, contra o banco de
 * testes e com o Google simulado (a troca do código devolve um id_token
 * montado aqui): só aceita com o mesmo e-mail do convite, confirmado pelo
 * provedor; convite usado ou expirado é recusado; fora do convite, nada de
 * conta nova.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
const sufixo = Date.now().toString(36);
const slug = `cs-${sufixo}`;
const host = `${slug}.${dominio}`;
const email = (nome: string) => `${nome}-cvsocial-${sufixo}@exemplo.test`;
let tenantId = "";
let emailDaVez = "";
let verificadoDaVez = true;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fetchOriginal = globalThis.fetch;
const cabecalhos = () => new Headers({ host });

async function criarConvite(
  para: string,
  opcoes: { expirado?: boolean; exigeDoisFatores?: boolean } = {},
): Promise<{ token: string; id: string }> {
  const { token, hash } = gerarToken();
  const r = await dono.query<{ id: string }>(
    `insert into convite (tenant_id, email, nome, exige_2fa, token_hash, expira_em)
     values ($1, $2, 'Pessoa Convidada', $3, $4, now() + $5::interval) returning id`,
    [tenantId, para, opcoes.exigeDoisFatores ?? true, hash, opcoes.expirado ? "-1 hour" : "3 days"],
  );
  return { token, id: r.rows[0]!.id };
}

/** Começa o aceite pelo Google no endereço do tenant e devolve o pedido de volta do provedor. */
async function iniciar(token: string): Promise<{ estado: string; cookie: string }> {
  const inicio = await auth.api.signInSocial({
    body: {
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: `/convite/${token}?erro=social`,
      requestSignUp: true,
      additionalData: { convite: token },
      disableRedirect: true,
    },
    headers: cabecalhos(),
    returnHeaders: true,
  });
  return {
    estado: new URL(inicio.response.url!).searchParams.get("state")!,
    cookie: inicio.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  };
}

async function voltarDoGoogle(
  { estado, cookie }: { estado: string; cookie: string },
  emailDoProvedor: string,
  verificado = true,
): Promise<Response> {
  emailDaVez = emailDoProvedor;
  verificadoDaVez = verificado;
  return atenderPedidoDeAutenticacao(
    new Request(`http://${host}/api/auth/callback/google?code=codigo-de-teste&state=${estado}`, {
      headers: { host, cookie, accept: "text/html" },
      redirect: "manual",
    }),
  );
}

const temSessao = (r: Response) =>
  r.headers.getSetCookie().some((c) => c.includes("app.session_token=") && !c.includes("Max-Age=0"));

/** Volta para a tela do convite com o motivo da recusa (código, sem dados pessoais). */
function recusa(r: Response): { pagina: string; motivo: string | null } {
  const destino = new URL(r.headers.get("location") ?? "", "http://x");
  expect(destino.searchParams.get("erro")).toBe("social");
  return { pagina: destino.pathname, motivo: destino.searchParams.get("error") };
}

async function situacaoDoConvite(id: string): Promise<{ aceito: boolean }> {
  const r = await dono.query(`select aceito_em from convite where id = $1`, [id]);
  return { aceito: r.rows[0]?.aceito_em != null };
}

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Convite Social') returning id`,
    [slug],
  );
  tenantId = t.rows[0]!.id;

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
      email_verified: verificadoDaVez,
      name: "Pessoa Convidada",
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
  verificadoDaVez = true;
});

afterAll(async () => {
  vi.restoreAllMocks();
  await dono.query(`delete from tenant where slug = $1`, [slug]);
  await dono.query(`delete from usuario where email like $1`, [`%-cvsocial-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("aceitar o convite com Google ou Microsoft", () => {
  it("compara e-mails sem diferenciar maiúsculas, espaços e forma Unicode", () => {
    expect(mesmoEmail(" Ana@Exemplo.TEST ", "ana@exemplo.test")).toBe(true);
    expect(mesmoEmail("josé@exemplo.test", "josé@exemplo.test")).toBe(true);
    expect(mesmoEmail("ana@exemplo.test", "ana2@exemplo.test")).toBe(false);
    expect(mesmoEmail("", "")).toBe(false);
  });

  it("leva ao Google só com convite válido do tenant e provedor configurado", async () => {
    const { token } = await criarConvite(email("inicio"));
    const r = await iniciarAceiteDeConviteSocial(token, "google", cabecalhos());
    expect("url" in r && new URL(r.url).host).toBe("accounts.google.com");
    expect(await iniciarAceiteDeConviteSocial(token, "microsoft", cabecalhos())).toHaveProperty("erro");
    expect(await iniciarAceiteDeConviteSocial("token-qualquer", "google", cabecalhos())).toEqual({
      erro: "acesso.erros.conviteInvalido",
    });
    expect(
      await iniciarAceiteDeConviteSocial(token, "google", new Headers({ host: `admin.${dominio}` })),
    ).toHaveProperty("erro");
  });

  it("e-mail igual: cria a conta sem senha, liga o Google, ativa o vínculo e usa o convite", async () => {
    const para = email("igual");
    const c = await criarConvite(para, { exigeDoisFatores: true });
    // O provedor devolve o e-mail com outra caixa: a comparação é normalizada.
    const r = await voltarDoGoogle(await iniciar(c.token), para.toUpperCase());
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/");
    expect(temSessao(r)).toBe(true);

    const u = await dono.query<{ id: string; verificado: boolean }>(
      `select id, email_verificado as verificado from usuario where email = $1`,
      [para],
    );
    expect(u.rows[0]?.verificado).toBe(true);
    const usuarioId = u.rows[0]!.id;
    const contas = await dono.query(`select provedor, senha_hash as senha from conta where usuario_id = $1`, [
      usuarioId,
    ]);
    expect(contas.rows).toEqual([{ provedor: "google", senha: null }]);
    const v = await dono.query(
      `select situacao, exige_2fa from vinculo_tenant where tenant_id = $1 and usuario_id = $2`,
      [tenantId, usuarioId],
    );
    expect(v.rows).toEqual([{ situacao: "ativo", exige_2fa: true }]);
    expect(await situacaoDoConvite(c.id)).toEqual({ aceito: true });
    const ev = await dono.query<{ ator_id: string; detalhes: Record<string, unknown> }>(
      `select ator_id, detalhes from evento_auditoria where tenant_id = $1 and tipo = 'convite.aceito' and alvo_id = $2`,
      [tenantId, c.id],
    );
    expect(ev.rows).toEqual([{ ator_id: usuarioId, detalhes: { metodo: "google" } }]);
    const s = await dono.query(`select area from sessao where usuario_id = $1`, [usuarioId]);
    expect(s.rows.map((x) => x.area)).toEqual([`tenant:${tenantId}`]);

    // O convite não é reutilizável.
    expect(await iniciarAceiteDeConviteSocial(c.token, "google", cabecalhos())).toEqual({
      erro: "acesso.erros.conviteInvalido",
    });
  });

  it("e-mail igual com conta já existente: liga o Google e ativa o vínculo", async () => {
    const para = email("existente");
    const ctx = await auth.$context;
    const existente = await ctx.internalAdapter.createUser(
      { name: "Pessoa Existente", email: para, emailVerified: true },
      { method: "admin" },
    );
    const c = await criarConvite(para);
    const r = await voltarDoGoogle(await iniciar(c.token), para);
    expect(r.headers.get("location")).toBe("/");
    expect(temSessao(r)).toBe(true);
    const v = await dono.query(
      `select situacao from vinculo_tenant where tenant_id = $1 and usuario_id = $2`,
      [tenantId, existente.id],
    );
    expect(v.rows).toEqual([{ situacao: "ativo" }]);
    expect(await situacaoDoConvite(c.id)).toEqual({ aceito: true });
  });

  it("e-mail diferente: recusa com o motivo, sem criar conta e sem usar o convite", async () => {
    const c = await criarConvite(email("convidado"));
    const outro = email("outro");
    const r = await voltarDoGoogle(await iniciar(c.token), outro);
    expect(r.status).toBe(302);
    expect(recusa(r)).toEqual({ pagina: `/convite/${c.token}`, motivo: "email_diferente_do_convite" });
    expect(temSessao(r)).toBe(false);
    expect((await dono.query(`select 1 from usuario where email = $1`, [outro])).rowCount).toBe(0);
    expect(await situacaoDoConvite(c.id)).toEqual({ aceito: false });
    const ev = await dono.query<{ detalhes: Record<string, unknown> }>(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'convite.aceite_recusado' and alvo_id = $2`,
      [tenantId, c.id],
    );
    expect(ev.rows).toEqual([{ detalhes: { metodo: "google", motivo: "email_diferente_do_convite" } }]);
  });

  it("e-mail igual mas não confirmado pelo provedor: recusa", async () => {
    const para = email("naoverificado");
    const c = await criarConvite(para);
    const r = await voltarDoGoogle(await iniciar(c.token), para, false);
    expect(recusa(r).motivo).toBe("email_diferente_do_convite");
    expect((await dono.query(`select 1 from usuario where email = $1`, [para])).rowCount).toBe(0);
    expect(await situacaoDoConvite(c.id)).toEqual({ aceito: false });
  });

  it("e-mail diferente de uma conta que já tem acesso ao tenant: recusa sem abrir sessão", async () => {
    const ativo = email("ativo");
    const ctx = await auth.$context;
    const u = await ctx.internalAdapter.createUser(
      { name: "Pessoa Ativa", email: ativo, emailVerified: true },
      { method: "admin" },
    );
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`,
      [tenantId, u.id],
    );
    const c = await criarConvite(email("paraoutra"));
    const r = await voltarDoGoogle(await iniciar(c.token), ativo);
    expect(recusa(r).motivo).toBe("email_diferente_do_convite");
    expect(temSessao(r)).toBe(false);
    expect(await situacaoDoConvite(c.id)).toEqual({ aceito: false });
  });

  it("convite expirado ou usado: recusa no início e também na volta do provedor", async () => {
    const expirado = await criarConvite(email("expirado"), { expirado: true });
    expect(await iniciarAceiteDeConviteSocial(expirado.token, "google", cabecalhos())).toEqual({
      erro: "acesso.erros.conviteInvalido",
    });

    // Expira (ou é usado) entre a ida ao Google e a volta.
    const para = email("expiranavolta");
    const c = await criarConvite(para);
    const inicio = await iniciar(c.token);
    await dono.query(`update convite set expira_em = now() - interval '1 minute' where id = $1`, [c.id]);
    const r = await voltarDoGoogle(inicio, para);
    expect(recusa(r).motivo).toBe("convite_invalido");
    expect((await dono.query(`select 1 from usuario where email = $1`, [para])).rowCount).toBe(0);

    const usadoPara = email("usadonavolta");
    const usado = await criarConvite(usadoPara);
    const inicioUsado = await iniciar(usado.token);
    await dono.query(`update convite set aceito_em = now() where id = $1`, [usado.id]);
    const r2 = await voltarDoGoogle(inicioUsado, usadoPara);
    expect(recusa(r2).motivo).toBe("convite_invalido");
    expect(temSessao(r2)).toBe(false);
  });

  it("fora do convite, o login social continua sem criar conta (pedido de cadastro recusado)", async () => {
    await expect(
      auth.api.signInSocial({
        body: { provider: "google", callbackURL: "/", requestSignUp: true, disableRedirect: true },
        headers: cabecalhos(),
      }),
    ).rejects.toThrow();
    await expect(
      auth.api.signInSocial({
        body: {
          provider: "google",
          callbackURL: "/",
          additionalData: { convite: "token-inventado" },
          disableRedirect: true,
        },
        headers: cabecalhos(),
      }),
    ).rejects.toThrow();
  });
});

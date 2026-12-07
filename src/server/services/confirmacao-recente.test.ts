import { createHash, createSign, generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { totp } from "@/testes/apoio";
import { CONFIRMACAO_NECESSARIA, JANELA_DA_CONFIRMACAO_S } from "@/config/confirmacao";
import { MUITAS_TENTATIVAS, obterAcesso, type AcessoTenant } from "./acesso";
import {
  confirmarOperacaoSensivel,
  exigirConfirmacaoRecente,
  iniciarConfirmacao,
  salvarMinutosDaConfirmacao,
} from "./confirmacao-recente";
import { excluirEmpresa } from "./empresas";

/**
 * Confirmação recente de operações sensíveis (autenticacao-e-sessao.md), contra o banco de testes.
 * A exigência é ligada aqui (o ambiente de testes a desliga para os demais arquivos). Usa a exclusão de
 * empresa como operação sensível de exemplo: com um id que não existe, passar da confirmação devolve
 * "empresa não encontrada".
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
const sufixo = Date.now().toString(36);
const slug = `cr-${sufixo}`;
const senha = "senha-de-teste-123";
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
let tenantId = "";

const host = () => new Headers({ host: `${slug}.${dominio}` });

function comCookies(resposta: Headers, anterior?: Headers): Headers {
  const h = host();
  const novos = resposta.getSetCookie().map((c) => c.split(";")[0]);
  h.set("cookie", [anterior?.get("cookie"), ...novos].filter(Boolean).join("; "));
  return h;
}

async function criarUsuario(nome: string): Promise<string> {
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: nome, email: email(nome), emailVerified: true },
    { method: "admin" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: u.id,
    providerId: "credential",
    accountId: u.id,
    password: await ctx.password.hash(senha),
  });
  await dono.query(`insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`, [
    tenantId,
    u.id,
  ]);
  // Usuário comum (administrador exigiria 2FA) com permissão de excluir empresas.
  const perfil = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, descricao, matriz)
     values ($1, 'tenant', $2, '', '{"painel":["ver"],"empresas":["ver","excluir"]}'::jsonb) returning id`,
    [tenantId, `Perfil ${nome}`],
  );
  await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
    tenantId,
    u.id,
    perfil.rows[0].id,
  ]);
  return u.id;
}

/** Entra com a senha e devolve o acesso do tenant da sessão aberta. */
async function entrarComSenha(nome: string): Promise<{ h: Headers; a: AcessoTenant }> {
  const r = await auth.api.signInEmail({
    body: { email: email(nome), password: senha },
    headers: host(),
    returnHeaders: true,
  });
  return acessoDe(comCookies(r.headers));
}

async function acessoDe(h: Headers): Promise<{ h: Headers; a: AcessoTenant }> {
  const a = await obterAcesso(h);
  if (a?.area !== "tenant") throw new Error("sessão do tenant esperada");
  return { h, a };
}

const tentarExcluir = (a: AcessoTenant) => excluirEmpresa(a, randomUUID());
const NAO_ENCONTRADA = { erro: "cadastros.erros.empresaNaoEncontrada" };
const eventos = async (usuarioId: string, tipo: string) =>
  (
    await dono.query<{ n: number }>(
      `select count(*)::int n from evento_auditoria where tenant_id = $1 and alvo_id = $2 and tipo = $3`,
      [tenantId, usuarioId, tipo],
    )
  ).rows[0].n;
const voltarConfirmacao = (sessaoId: string, segundos: number) =>
  dono.query(`update sessao set confirmado_em = now() - make_interval(secs => $2) where id = $1`, [
    sessaoId,
    segundos,
  ]);

beforeAll(async () => {
  vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "nao");
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Tenant CR') returning id`,
    [slug],
  );
  tenantId = t.rows[0].id;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await dono.query(`delete from tenant where slug = $1`, [slug]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("exigência no serviço", () => {
  it("sem confirmação recente o serviço recusa com o código próprio; a permissão vem antes", async () => {
    await criarUsuario("ana");
    const { a } = await entrarComSenha("ana");
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
    expect(await exigirConfirmacaoRecente(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
  });

  it("senha: errada recusa e audita; certa confirma, passa por 5 minutos e depois volta a pedir", async () => {
    const id = await criarUsuario("bia");
    const { h, a } = await entrarComSenha("bia");
    expect(await iniciarConfirmacao(a, h)).toEqual({ metodo: "senha", minutos: 5 });

    expect(await confirmarOperacaoSensivel(a, h, { senha: "errada-errada-1" })).toEqual({
      erro: "confirmacao.erros.senhaIncorreta",
    });
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
    expect(await eventos(id, "confirmacao.recusada")).toBe(1);

    expect(await confirmarOperacaoSensivel(a, h, { senha })).toEqual({ ok: true });
    expect(await eventos(id, "confirmacao.confirmada")).toBe(1);
    expect(await tentarExcluir(a)).toEqual(NAO_ENCONTRADA);

    // Dentro da janela ainda vale; passada a janela, volta a pedir.
    await voltarConfirmacao(a.sessaoId, JANELA_DA_CONFIRMACAO_S - 20);
    expect(await tentarExcluir(a)).toEqual(NAO_ENCONTRADA);
    await voltarConfirmacao(a.sessaoId, JANELA_DA_CONFIRMACAO_S + 20);
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
  });

  it("o prazo segue o que o administrador do tenant escolheu (1 a 15 minutos)", async () => {
    await criarUsuario("rui");
    const { h, a } = await entrarComSenha("rui");
    const admin = { ...a, administrador: true };
    expect(await salvarMinutosDaConfirmacao(admin, "0")).toMatchObject({ campo: "minutosConfirmacao" });
    expect(await salvarMinutosDaConfirmacao(admin, "16")).toMatchObject({ campo: "minutosConfirmacao" });
    await expect(salvarMinutosDaConfirmacao(a, "2")).rejects.toThrow();
    expect(await salvarMinutosDaConfirmacao(admin, "2")).toEqual({ ok: true });
    expect(await iniciarConfirmacao(a, h)).toMatchObject({ minutos: 2 });
    await confirmarOperacaoSensivel(a, h, { senha });
    await voltarConfirmacao(a.sessaoId, 2 * 60 - 20);
    expect(await tentarExcluir(a)).toEqual(NAO_ENCONTRADA);
    await voltarConfirmacao(a.sessaoId, 2 * 60 + 20);
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
    expect(await salvarMinutosDaConfirmacao(admin, "5")).toEqual({ ok: true });
  });

  it("a confirmação vale só na sessão que a fez (nova sessão pede de novo)", async () => {
    const { h, a } = await entrarComSenha("bia");
    await confirmarOperacaoSensivel(a, h, { senha });
    expect(await tentarExcluir(a)).toEqual(NAO_ENCONTRADA);
    const nova = await entrarComSenha("bia");
    expect(await tentarExcluir(nova.a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
  });

  it("credencial sem pessoa para perguntar (chave de API, token do MCP) não pede confirmação", async () => {
    const { a } = await entrarComSenha("ana");
    expect(await exigirConfirmacaoRecente({ ...a, sessaoId: "chave:abc" })).toBeNull();
    expect(await exigirConfirmacaoRecente({ ...a, sessaoId: "oauth:abc" })).toBeNull();
    expect(await exigirConfirmacaoRecente({ ...a, sessaoId: "editor:abc" })).toBeNull();
  });

  it("falhas contam no limite de tentativas e o bloqueio vale até para a senha certa", async () => {
    await criarUsuario("duda");
    const { h, a } = await entrarComSenha("duda");
    h.set("x-forwarded-for", `198.51.100.${Math.floor(Math.random() * 200) + 1}-${sufixo}`);
    for (let i = 0; i < 5; i++)
      expect(await confirmarOperacaoSensivel(a, h, { senha: `errada-${i}-xyz` })).toEqual({
        erro: "confirmacao.erros.senhaIncorreta",
      });
    expect(await confirmarOperacaoSensivel(a, h, { senha: "errada-6-xyz" })).toEqual({
      erro: MUITAS_TENTATIVAS,
    });
    expect(await confirmarOperacaoSensivel(a, h, { senha })).toEqual({ erro: MUITAS_TENTATIVAS });
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
  });
});

describe("autenticador (TOTP)", () => {
  it("quem tem o aplicativo confirma com o código, não com a senha", async () => {
    await criarUsuario("edu");
    const inicial = await auth.api.signInEmail({
      body: { email: email("edu"), password: senha },
      headers: host(),
      returnHeaders: true,
    });
    const h0 = comCookies(inicial.headers);
    const r = await auth.api.enableTwoFactor({ body: { password: senha }, headers: h0 });
    if (r.method !== "totp") throw new Error("esperado TOTP");
    const segredo = new URL(r.totpURI).searchParams.get("secret")!;
    await auth.api.verifyTOTP({ body: { code: totp(segredo) }, headers: h0 });
    // Novo login, agora com a segunda etapa.
    const etapa1 = await auth.api.signInEmail({
      body: { email: email("edu"), password: senha },
      headers: host(),
      returnHeaders: true,
    });
    const etapa2 = await auth.api.verifyTOTP({
      body: { code: totp(segredo) },
      headers: comCookies(etapa1.headers),
      returnHeaders: true,
    });
    const { h, a } = await acessoDe(comCookies(etapa2.headers));

    expect(await iniciarConfirmacao(a, h)).toEqual({ metodo: "totp", minutos: 5 });
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });
    expect(await confirmarOperacaoSensivel(a, h, { senha })).toEqual({
      erro: "confirmacao.erros.codigoInvalido",
    });
    expect(await confirmarOperacaoSensivel(a, h, { codigo: "000000" })).toEqual({
      erro: "confirmacao.erros.codigoInvalido",
    });
    expect(await confirmarOperacaoSensivel(a, h, { codigo: totp(segredo) })).toEqual({ ok: true });
    expect(await tentarExcluir(a)).toEqual(NAO_ENCONTRADA);
  });
});

/** Autenticador de software (ES256) para responder ao desafio como um aparelho faria. */
function criarAutenticador(rpID: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  // Chave pública COSE: {1: 2 (EC2), 3: -7 (ES256), -1: 1 (P-256), -2: x, -3: y}.
  const cose = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);
  const credentialId = Buffer.from(randomUUID()).toString("base64url");
  const responder = (challenge: string, origem: string, contador: number, chave: KeyObject = privateKey) => {
    const contadorBytes = Buffer.alloc(4);
    contadorBytes.writeUInt32BE(contador);
    const authData = Buffer.concat([
      createHash("sha256").update(rpID).digest(),
      Buffer.from([0x05]), // presença do usuário + verificação do usuário (rosto, digital ou PIN)
      contadorBytes,
    ]);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin: origem }));
    const assinatura = createSign("sha256")
      .update(Buffer.concat([authData, createHash("sha256").update(clientDataJSON).digest()]))
      .sign(chave);
    return {
      id: credentialId,
      rawId: credentialId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        authenticatorData: authData.toString("base64url"),
        clientDataJSON: clientDataJSON.toString("base64url"),
        signature: assinatura.toString("base64url"),
      },
    };
  };
  return { cose, credentialId, responder };
}

describe("passkey", () => {
  it("quem tem passkey confirma com ela: desafio de uso único, só a chave da própria pessoa", async () => {
    const id = await criarUsuario("fabi");
    const base = dominio.split(":")[0];
    const rpID = base === "localhost" ? `${slug}.localhost` : base;
    const origem = `http://${slug}.${dominio}`;
    const aparelho = criarAutenticador(rpID);
    await dono.query(
      `insert into chave_de_acesso (usuario_id, nome, chave_publica, id_credencial, contador, tipo_dispositivo, com_copia)
       values ($1, 'Teste', $2, $3, 0, 'multiDevice', true)`,
      [id, aparelho.cose.toString("base64"), aparelho.credentialId],
    );
    const { h, a } = await entrarComSenha("fabi");
    expect(a.usuario.temPasskey).toBe(true);
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });

    // Sem desafio pedido, nada vale.
    expect(await confirmarOperacaoSensivel(a, h, { resposta: aparelho.responder("x", origem, 1) })).toEqual({
      erro: "confirmacao.erros.passkeyNaoReconhecida",
    });

    // Chave de outro aparelho (assinatura que não é da credencial cadastrada): recusada.
    let pedido = await iniciarConfirmacao(a, h);
    if (!("opcoes" in pedido)) throw new Error("esperadas opções da passkey");
    const desafio = String(pedido.opcoes.challenge);
    const impostor = criarAutenticador(rpID).responder(desafio, origem, 1);
    expect(
      await confirmarOperacaoSensivel(a, h, {
        resposta: { ...impostor, id: aparelho.credentialId, rawId: aparelho.credentialId },
      }),
    ).toEqual({ erro: "confirmacao.erros.passkeyNaoReconhecida" });
    expect(await tentarExcluir(a)).toEqual({ erro: CONFIRMACAO_NECESSARIA });

    // O desafio é de uso único: a resposta certa ao desafio já gasto também é recusada.
    expect(
      await confirmarOperacaoSensivel(a, h, { resposta: aparelho.responder(desafio, origem, 2) }),
    ).toEqual({
      erro: "confirmacao.erros.passkeyNaoReconhecida",
    });

    // Desafio novo, resposta certa.
    pedido = await iniciarConfirmacao(a, h);
    if (!("opcoes" in pedido)) throw new Error("esperadas opções da passkey");
    const certa = aparelho.responder(String(pedido.opcoes.challenge), origem, 3);
    expect(await confirmarOperacaoSensivel(a, h, { resposta: certa })).toEqual({ ok: true });
    expect(await tentarExcluir(a)).toEqual(NAO_ENCONTRADA);
    expect(await eventos(id, "confirmacao.confirmada")).toBe(1);
    const gravado = await dono.query<{ contador: number }>(
      `select contador from chave_de_acesso where usuario_id = $1`,
      [id],
    );
    expect(gravado.rows[0].contador).toBe(3);
  });
});

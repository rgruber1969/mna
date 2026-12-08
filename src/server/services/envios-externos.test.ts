import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { AcessoNegado, type AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { criarEmpresa } from "./empresas";
import { adicionarVinculo } from "./pessoas";
import {
  adicionarEmpresaAoNegocio,
  adicionarParticipante,
  criarNegocio,
  opcoesParaNovoNegocio,
} from "./negocios";
import { concluirEnvio, iniciarEnvio } from "./documentos";
import { criarPedido } from "./pedidos";
import {
  aprovarEnvioExterno,
  baixarPeloLink,
  criarEnvioExterno,
  enviosDoNegocio,
  pedirCodigoDoLink,
  recusarEnvioExterno,
  revogarEnvioExterno,
  situacaoDoLink,
  verificarCodigoDoLink,
} from "./envios-externos";
import { pdfComTexto } from "@/testes/pdf-de-teste";

const emails: { para: string; assunto: string; texto: string; anexos?: unknown }[] = [];
vi.mock("@/server/email/enviar", () => ({
  enviarEmail: async (m: { para: string; assunto: string; texto: string; anexos?: unknown }) => {
    emails.push(m);
  },
}));
vi.mock("@/server/tarefas/eventos", () => ({
  EVENTO_AVISO_DE_MENSAGEM: "mensagens/aviso-por-email",
  EVENTO_OCR_DA_VERSAO: "documentos/ocr-da-versao",
  EVENTO_VETORES_DA_VERSAO: "documentos/vetores-da-versao",
  agendarOcrDaVersao: async () => undefined,
  agendarVetoresDaVersao: async () => undefined,
  agendarAvisoDeMensagemPorEmail: async () => undefined,
  EVENTO_DOCUMENTO_DISPONIVEL: "documentos/disponivel",
  agendarAvisoDeDocumento: async () => undefined,
}));

/**
 * Envio para fora do sistema (link com prazo, decisão de 2026-12-02): aprovação de um coordenador do
 * vendedor, página pública com código de 6 dígitos, revogação, expiração e limite de tentativas.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `ev-${sufixo}`;
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
const destinatario = `fora-${sufixo}@exemplo.test`;
let tenantId = "";
let negocioId = "";
const contas: Record<string, string> = {};
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

const empresaVazia = {
  cnpj: "",
  identificadorEstrangeiro: "",
  razaoSocial: "",
  nomeFantasia: "",
  cnae: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
  pais: "",
  site: "",
  telefone: "",
  email: "",
  observacoes: "",
  grupoId: "",
};

function acesso(nome: string, administrador = false): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug,
      nome: "Envios",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Escritório Envios",
      logo: null,
    },
    usuario: {
      id: contas[nome],
      nome,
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

async function criarConta(nome: string) {
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: nome, email: email(nome), emailVerified: true },
    { method: "admin" },
  );
  contas[nome] = u.id;
  await dono.query(`insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`, [
    tenantId,
    u.id,
  ]);
  await dono.query(`insert into pessoa (tenant_id, nome, email, usuario_id) values ($1, $2, $3, $4)`, [
    tenantId,
    nome,
    email(nome),
    u.id,
  ]);
}

const pessoaDe = async (nome: string) =>
  (await dono.query<{ id: string }>(`select id from pessoa where usuario_id = $1`, [contas[nome]])).rows[0]
    .id;
const papel = async (codigo: string) =>
  (
    await dono.query<{ id: string }>(`select id from papel_empresa where tenant_id = $1 and padrao = $2`, [
      tenantId,
      codigo,
    ])
  ).rows[0].id;
const perfilDeDeal = async (codigo: string) =>
  (
    await dono.query<{ id: string }>(
      `select id from perfil where tenant_id = $1 and padrao = $2 and camada = 'deal'`,
      [tenantId, codigo],
    )
  ).rows[0].id;

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Envios') returning id`,
    [slug],
  );
  tenantId = r.rows[0].id;
  await completarCadastrosPadrao(tenantId);
  for (const nome of ["admin", "gestor", "coord2", "env", "a1"]) await criarConta(nome);
  await dono.query(
    `insert into perfil_usuario (tenant_id, usuario_id, perfil_id)
     select $1, $2, id from perfil where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
    [tenantId, contas.gestor],
  );
  // Perfil que monta o envio mas não baixa (prova que item sem "baixar" é recusado).
  await dono.query(
    `insert into perfil (tenant_id, camada, nome, matriz)
     values ($1, 'deal', 'So enviar', '{"deal":["ver"],"documentos":["ver","enviarFora"]}')`,
    [tenantId],
  );
  const adm = acesso("admin", true);
  const id = async (nome: string) => {
    const e = await criarEmpresa(adm, { ...empresaVazia, razaoSocial: nome });
    if (!("id" in e)) throw new Error(e.erro);
    return e.id;
  };
  const vendedora = await id("Vendedora Ficticia Ltda");
  const compradora = await id("Compradora Alfa S.A.");
  const [{ id: contato }] = (
    await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
  ).rows as { id: string }[];
  const [{ id: contratante }] = (
    await dono.query(`select id from empresa where tenant_id = $1 and do_contratante`, [tenantId])
  ).rows as { id: string }[];
  for (const [nome, empresaId] of [
    ["coord2", contratante],
    ["env", contratante],
    ["a1", compradora],
  ] as const)
    await adicionarVinculo(adm, {
      pessoaId: await pessoaDe(nome),
      empresaId,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
  const g = acesso("gestor");
  const { tipos } = await opcoesParaNovoNegocio(g);
  const n = await criarNegocio(g, {
    codinome: "Projeto Fora",
    nomeInterno: "Venda da Vendedora Ficticia",
    tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
    percentual: "",
    papelContratanteId: await papel("escritorio-vendedora"),
    objeto: "empresas",
    vendedoras: [vendedora],
    grupoId: "",
    dataInicio: "2026-12-02",
  });
  if (!("id" in n)) throw new Error(n.erro);
  negocioId = n.id;
  expect(
    await adicionarEmpresaAoNegocio(g, negocioId, {
      empresaId: compradora,
      papelId: await papel("compradora"),
    }),
  ).toEqual({ ok: true });
  const incluir = async (nome: string, perfilId: string) =>
    expect(
      await adicionarParticipante(g, negocioId, {
        pessoaId: await pessoaDe(nome),
        perfilId,
        empresaId: "",
        lado: "",
        prazo: "",
      }),
    ).toEqual({ ok: true });
  await incluir("coord2", await perfilDeDeal("coordenador-deal"));
  await incluir("a1", await perfilDeDeal("advogado"));
  const [{ id: soEnviar }] = (
    await dono.query(`select id from perfil where tenant_id = $1 and nome = 'So enviar'`, [tenantId])
  ).rows as { id: string }[];
  await incluir("env", soEnviar);
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

/** Envia um PDF ao data room; devolve o id da versão. */
async function enviarDocumento(quem: AcessoTenant, titulo: string, usuarios: string[]) {
  const pdf = pdfComTexto([titulo.toUpperCase()]);
  const r = await iniciarEnvio(quem, negocioId, {
    titulo,
    etapaId: null,
    nomeArquivo: `${titulo}.pdf`,
    tamanho: pdf.length,
    perfis: [],
    usuarios,
  });
  if (!("url" in r)) throw new Error(r.erro);
  const put = await fetch(r.url, {
    method: "PUT",
    body: Buffer.from(pdf),
    headers: { "content-type": "application/octet-stream" },
  });
  expect(put.ok).toBe(true);
  expect(await concluirEnvio(quem, r.versaoId)).toMatchObject({ ok: true });
  return r.versaoId;
}

const dadosDoEnvio = (versaoIds: string[], extra: Record<string, unknown> = {}) => ({
  versaoIds,
  nome: "Fulana de Tal",
  email: destinatario,
  mensagem: "Seguem os documentos combinados.",
  prazoDias: 7,
  ...extra,
});

async function montar(quem: AcessoTenant, versaoIds: string[], extra: Record<string, unknown> = {}) {
  const r = await criarEnvioExterno(quem, negocioId, dadosDoEnvio(versaoIds, extra));
  if (!("id" in r)) throw new Error(r.erro);
  return r.id;
}

/** Aprova e devolve o token do link, lido do e-mail enviado. */
async function aprovarEPegarToken(quem: AcessoTenant, envioId: string) {
  const antes = emails.length;
  expect(await aprovarEnvioExterno(quem, envioId)).toEqual({ ok: true });
  const m = emails.slice(antes).find((e) => e.para === destinatario)!;
  const token = /\/e\/([A-Za-z0-9_-]+)/.exec(m.texto)![1];
  return { token, email: m };
}

async function pedirCodigo(token: string) {
  const antes = emails.length;
  expect(await pedirCodigoDoLink(slug, token, null)).toEqual({ ok: true });
  const m = emails.slice(antes).find((e) => e.para === destinatario)!;
  return /(\d{6})/.exec(m.assunto)![1];
}

describe("montar o envio", () => {
  it("o lado comprador não envia, mesmo com a permissão marcada no perfil", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Para negar", [contas.coord2]);
    await expect(criarEnvioExterno(acesso("a1"), negocioId, dadosDoEnvio([v]))).rejects.toBeInstanceOf(
      AcessoNegado,
    );
    await dono.query(
      `update perfil set matriz = jsonb_set(matriz, '{documentos}', '["ver","baixar","enviarFora"]') where tenant_id = $1 and padrao = 'advogado'`,
      [tenantId],
    );
    await expect(criarEnvioExterno(acesso("a1"), negocioId, dadosDoEnvio([v]))).rejects.toBeInstanceOf(
      AcessoNegado,
    );
    expect(await enviosDoNegocio(acesso("a1"), negocioId)).toBeNull();
  });

  it("item sem permissão de baixar é recusado; versão que a pessoa não vê também", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Sem baixar", [contas.env, contas.coord2]);
    expect(await criarEnvioExterno(acesso("env"), negocioId, dadosDoEnvio([v]))).toEqual({
      erro: "envios.erros.itemSemPermissao",
    });
    const interno = await enviarDocumento(acesso("gestor"), "Interno do gestor", []);
    expect(await criarEnvioExterno(acesso("coord2"), negocioId, dadosDoEnvio([interno]))).toEqual({
      erro: "envios.erros.itemInvalido",
    });
  });

  it("e-book e OnePager só depois de liberados", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Ebook teaser v1", [contas.coord2]);
    const [{ id: ebookId }] = (
      await dono.query(
        `insert into ebook_versao (tenant_id, deal_id, material, numero, situacao, documento_versao_id)
         values ($1, $2, 'ebook_teaser', 1, 'aprovada', $3) returning id`,
        [tenantId, negocioId, v],
      )
    ).rows as { id: string }[];
    expect(await criarEnvioExterno(acesso("coord2"), negocioId, dadosDoEnvio([v]))).toEqual({
      erro: "envios.erros.itemSemPermissao",
    });
    await dono.query(`update ebook_versao set situacao = 'disponivel' where id = $1`, [ebookId]);
    expect(await criarEnvioExterno(acesso("coord2"), negocioId, dadosDoEnvio([v]))).toHaveProperty("id");
  });

  it("valida destinatário, prazo (1 a 30) e itens", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Validacao", [contas.coord2]);
    const quem = acesso("coord2");
    expect(await criarEnvioExterno(quem, negocioId, dadosDoEnvio([v], { email: "nao-e-email" }))).toEqual({
      erro: "envios.erros.emailInvalido",
    });
    expect(await criarEnvioExterno(quem, negocioId, dadosDoEnvio([v], { prazoDias: 31 }))).toEqual({
      erro: "envios.erros.prazoInvalido",
    });
    expect(await criarEnvioExterno(quem, negocioId, dadosDoEnvio([]))).toEqual({
      erro: "envios.erros.escolhaItens",
    });
  });
});

describe("aprovação", () => {
  it("precisa de aprovação, quem montou não aprova, o coordenador aprova e nenhum arquivo vai anexado", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Contrato social", [contas.coord2]);
    const id = await montar(acesso("coord2"), [v]);
    const [antes] = (await dono.query(`select situacao, token_hash from envio_externo where id = $1`, [id]))
      .rows;
    expect(antes).toEqual({ situacao: "aguardando_aprovacao", token_hash: null });
    expect(emails.some((e) => e.para === destinatario)).toBe(false);
    // O aprovador é avisado; quem montou não.
    const avisos = await dono.query<{ usuario_id: string }>(
      `select usuario_id from notificacao where tenant_id = $1 and tipo = 'envio_externo_aguardando'`,
      [tenantId],
    );
    expect(avisos.rows.map((a) => a.usuario_id)).toContain(contas.gestor);
    expect(avisos.rows.map((a) => a.usuario_id)).not.toContain(contas.coord2);
    // Também por e-mail, sem o nome do documento nem o destinatário.
    const aoAprovador = emails.find((e) => e.assunto.includes("aguardando a sua aprovação"));
    expect(aoAprovador).toBeDefined();
    expect(aoAprovador!.texto).not.toContain("Contrato social");
    expect(aoAprovador!.texto).not.toContain(destinatario);
    // Quem montou não decide; quem não é coordenador também não.
    expect(await aprovarEnvioExterno(acesso("coord2"), id)).toEqual({ erro: "envios.erros.proprioEnvio" });
    expect(await recusarEnvioExterno(acesso("coord2"), id)).toEqual({ erro: "envios.erros.proprioEnvio" });
    expect(await aprovarEnvioExterno(acesso("env"), id)).toEqual({ erro: "envios.erros.soCoordenador" });
    const { token, email: m } = await aprovarEPegarToken(acesso("gestor"), id);
    expect(m.anexos).toBeUndefined();
    expect(m.texto).toContain(`${slug}.`);
    expect(m.texto).toContain("Seguem os documentos combinados.");
    expect(m.texto).not.toMatch(/Contrato social/);
    const [depois] = (
      await dono.query(
        `select situacao, token_hash, expira_em, decidido_por from envio_externo where id = $1`,
        [id],
      )
    ).rows;
    expect(depois.token_hash).toBe(sha(token));
    expect(depois.token_hash).not.toBe(token);
    expect(depois.decidido_por).toBe(contas.gestor);
    const dias = (new Date(depois.expira_em).getTime() - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(6.9);
    expect(dias).toBeLessThan(7.1);
    expect(await aprovarEnvioExterno(acesso("gestor"), id)).toEqual({
      erro: "envios.erros.situacaoNaoPermite",
    });
    // A auditoria não leva e-mail nem nome do destinatário.
    const eventos = await dono.query(
      `select detalhes::text as d from evento_auditoria where tenant_id = $1 and tipo like 'envio_externo.%'`,
      [tenantId],
    );
    for (const e of eventos.rows) {
      expect(e.d).not.toContain(destinatario);
      expect(e.d).not.toContain("Fulana");
    }
  });

  it("o administrador aprova o próprio envio; a recusa não gera link", async () => {
    const v = await enviarDocumento(acesso("admin", true), "Do administrador", []);
    const id = await montar(acesso("admin", true), [v]);
    const { token } = await aprovarEPegarToken(acesso("admin", true), id);
    expect(token.length).toBeGreaterThan(20);
    const v2 = await enviarDocumento(acesso("gestor"), "Para recusar", [contas.coord2]);
    const id2 = await montar(acesso("coord2"), [v2]);
    expect(await recusarEnvioExterno(acesso("gestor"), id2)).toEqual({ ok: true });
    const [r] = (await dono.query(`select situacao, token_hash from envio_externo where id = $1`, [id2]))
      .rows;
    expect(r).toEqual({ situacao: "recusado", token_hash: null });
  });
});

describe("página pública", () => {
  it("pede o código, abre com ele e baixa só arquivo disponível; registra e audita o download", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Balanco 2025", []);
    const id = await montar(acesso("gestor"), [v]);
    const { token } = await aprovarEPegarToken(acesso("admin", true), id);
    const antes = await situacaoDoLink(slug, token);
    expect(antes).toMatchObject({ estado: "codigo", escritorio: "Envios" });
    expect(JSON.stringify(antes)).not.toContain("Balanco");
    expect(JSON.stringify(antes)).not.toContain("Ficticia");
    const codigo = await pedirCodigo(token);
    const errado = codigo === "000000" ? "111111" : "000000";
    expect(await verificarCodigoDoLink(slug, token, errado, null)).toEqual({
      erro: "envios.publico.erros.codigoErrado",
    });
    const certo = await verificarCodigoDoLink(slug, token, codigo, null);
    if (!("sessao" in certo)) throw new Error(certo.erro);
    // O código vale uma vez só.
    expect(await verificarCodigoDoLink(slug, token, codigo, null)).toEqual({
      erro: "envios.publico.erros.codigoErrado",
    });
    const aberto = await situacaoDoLink(slug, token, certo.sessao);
    if (aberto.estado !== "liberado") throw new Error("não liberou");
    expect(aberto.itens.map((i) => i.nomeArquivo)).toEqual(["Balanco 2025.pdf"]);
    expect(aberto.mensagem).toBe("Seguem os documentos combinados.");
    expect(await baixarPeloLink(slug, token, "sessao-falsa", aberto.itens[0].id)).toEqual({
      erro: "envios.publico.erros.invalido",
    });
    expect(await baixarPeloLink(slug, token, certo.sessao, aberto.itens[0].id)).toHaveProperty("url");
    const lista = (await enviosDoNegocio(acesso("gestor"), negocioId))!.envios.find((e) => e.id === id)!;
    expect(lista.situacao).toBe("enviado");
    expect(lista.itens[0].downloads).toBe(1);
    expect(lista.downloads).toHaveLength(1);
    const baixado = await dono.query(
      `select ator_id from evento_auditoria where tenant_id = $1 and tipo = 'envio_externo.baixado' and detalhes->>'envioId' = $2`,
      [tenantId, id],
    );
    expect(baixado.rowCount).toBe(1);
    expect(baixado.rows[0].ator_id).toBeNull();
    // Arquivo que deixou de estar disponível (antivírus) não baixa.
    await dono.query(`update documento_versao set situacao = 'bloqueado' where id = $1`, [v]);
    expect(await baixarPeloLink(slug, token, certo.sessao, aberto.itens[0].id)).toEqual({
      erro: "envios.publico.erros.indisponivel",
    });
  });

  it("pedido de documentos vai como planilha respondida, guardada ao montar (2026-12-08)", async () => {
    const adm = acesso("admin", true);
    const pd = await criarPedido(adm, negocioId, { titulo: "Lista da diligencia", data: "2026-12-08" });
    if (!("id" in pd)) throw new Error(pd.erro);
    // Quem não pode exportar pedidos não os vê na montagem nem consegue incluí-los.
    expect((await enviosDoNegocio(acesso("env"), negocioId))!.pedidos).toEqual([]);
    expect(
      await criarEnvioExterno(acesso("env"), negocioId, { ...dadosDoEnvio([]), pedidoIds: [pd.id] }),
    ).toEqual({ erro: "envios.erros.itemSemPermissao" });

    const opcoes = (await enviosDoNegocio(adm, negocioId))!.pedidos;
    expect(opcoes.map((o) => o.titulo)).toContain("Lista da diligencia");
    const r = await criarEnvioExterno(adm, negocioId, { ...dadosDoEnvio([]), pedidoIds: [pd.id] });
    if (!("id" in r)) throw new Error(r.erro);
    const naTela = (await enviosDoNegocio(adm, negocioId))!.envios.find((e) => e.id === r.id)!;
    expect(naTela.itens).toEqual([expect.objectContaining({ titulo: "Lista da diligencia", numero: null })]);
    // Mudança no pedido depois de montar não entra no arquivo aprovado.
    await dono.query(`update pedido_documentos set titulo = 'Mudou depois' where id = $1`, [pd.id]);

    const { token } = await aprovarEPegarToken(adm, r.id);
    const codigo = await pedirCodigo(token);
    const certo = await verificarCodigoDoLink(slug, token, codigo, null);
    if (!("sessao" in certo)) throw new Error(certo.erro);
    const aberto = await situacaoDoLink(slug, token, certo.sessao);
    if (aberto.estado !== "liberado") throw new Error("não liberou");
    expect(aberto.itens).toHaveLength(1);
    expect(aberto.itens[0].nomeArquivo).toBe("lista-da-diligencia-respondido.xlsx");
    expect(aberto.itens[0].tamanho).toBeGreaterThan(0);
    expect(await baixarPeloLink(slug, token, certo.sessao, aberto.itens[0].id)).toHaveProperty("url");
  });

  it("código errado é limitado: depois de 5 erros nem o código certo passa", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Limite", []);
    const id = await montar(acesso("gestor"), [v]);
    const { token } = await aprovarEPegarToken(acesso("admin", true), id);
    const codigo = await pedirCodigo(token);
    const errado = codigo === "123456" ? "654321" : "123456";
    for (let i = 0; i < 5; i++)
      expect(await verificarCodigoDoLink(slug, token, errado, null)).toEqual({
        erro: "envios.publico.erros.codigoErrado",
      });
    expect(await verificarCodigoDoLink(slug, token, codigo, null)).toMatchObject({
      erro: "envios.publico.erros.limite",
    });
  });

  it("o pedido de códigos também é limitado", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Pedidos", []);
    const id = await montar(acesso("gestor"), [v]);
    const { token } = await aprovarEPegarToken(acesso("admin", true), id);
    for (let i = 0; i < 5; i++) expect(await pedirCodigoDoLink(slug, token, null)).toEqual({ ok: true });
    expect(await pedirCodigoDoLink(slug, token, null)).toMatchObject({ erro: "envios.publico.erros.limite" });
  });

  it("link expirado ou revogado é recusado, inclusive para quem já abriu", async () => {
    const v = await enviarDocumento(acesso("gestor"), "Expira", []);
    const id = await montar(acesso("gestor"), [v]);
    const { token } = await aprovarEPegarToken(acesso("admin", true), id);
    const codigo = await pedirCodigo(token);
    const aberto = await verificarCodigoDoLink(slug, token, codigo, null);
    if (!("sessao" in aberto)) throw new Error(aberto.erro);
    const item = (await situacaoDoLink(slug, token, aberto.sessao)) as { itens: { id: string }[] };
    expect(await revogarEnvioExterno(acesso("coord2"), id)).toEqual({ ok: true });
    expect(await situacaoDoLink(slug, token, aberto.sessao)).toEqual({ estado: "invalido" });
    expect(await baixarPeloLink(slug, token, aberto.sessao, item.itens[0].id)).toEqual({
      erro: "envios.publico.erros.invalido",
    });
    expect(await pedirCodigoDoLink(slug, token, null)).toEqual({ erro: "envios.publico.erros.invalido" });
    expect(await revogarEnvioExterno(acesso("coord2"), id)).toEqual({
      erro: "envios.erros.situacaoNaoPermite",
    });
    // Expirado: pela data.
    const v2 = await enviarDocumento(acesso("gestor"), "Expira 2", []);
    const id2 = await montar(acesso("gestor"), [v2]);
    const { token: t2 } = await aprovarEPegarToken(acesso("admin", true), id2);
    await dono.query(`update envio_externo set expira_em = now() - interval '1 minute' where id = $1`, [id2]);
    expect(await situacaoDoLink(slug, t2)).toEqual({ estado: "invalido" });
    expect(await pedirCodigoDoLink(slug, t2, null)).toEqual({ erro: "envios.publico.erros.invalido" });
    const lista = (await enviosDoNegocio(acesso("gestor"), negocioId))!.envios;
    expect(lista.find((e) => e.id === id2)!.situacao).toBe("expirado");
    expect(lista.find((e) => e.id === id)!.situacao).toBe("revogado");
    expect(await situacaoDoLink(slug, "x".repeat(32))).toEqual({ estado: "invalido" });
    expect(await situacaoDoLink("outro-tenant", t2)).toEqual({ estado: "invalido" });
  });
});

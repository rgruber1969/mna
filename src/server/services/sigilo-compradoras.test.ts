import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import type { AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { criarEmpresa } from "./empresas";
import { adicionarVinculo } from "./pessoas";
import {
  adicionarEmpresaAoNegocio,
  adicionarParticipante,
  criarNegocio,
  obterNegocio,
  opcoesParaNovoNegocio,
  paginaDeNegocios,
} from "./negocios";
import { quadroDeNegocios } from "./negocios-kanban";
import {
  acessoDaUltimaVersao,
  alterarAcessoDaVersao,
  concluirEnvio,
  dataRoomDoNegocio,
  iniciarEnvio,
} from "./documentos";
import { enviarEmailsDeDocumentosNovos } from "./documentos-avisos";
import { decidirLiberacao } from "./liberacao-ao-comprador";
import { criarTarefa, tarefasDoNegocio } from "./tarefas";
import { enviarMensagem, mensagemParaTarefa, obterConversa } from "./mensagens";
import { criarOferta, ofertasDoNegocio } from "./ofertas";
import { criarPedido, obterPedido, pedidosDoNegocio } from "./pedidos";
import { pdfComTexto } from "@/testes/pdf-de-teste";
import { etapasDoNegocio } from "./etapas";
import { andamentoDoNegocio } from "./negocios-andamento";
import { decidirLiberacaoDoEbook, ebookDoNegocio, liberarVersaoDoEbook } from "./ebook";

vi.mock("@/server/email/enviar", () => ({ enviarEmail: async () => undefined }));
vi.mock("@/server/tarefas/eventos", () => ({
  EVENTO_AVISO_DE_MENSAGEM: "mensagens/aviso-por-email",
  EVENTO_OCR_DA_VERSAO: "documentos/ocr-da-versao",
  EVENTO_VETORES_DA_VERSAO: "documentos/vetores-da-versao",
  EVENTO_DOCUMENTO_DISPONIVEL: "documentos/disponivel",
  agendarOcrDaVersao: async () => undefined,
  agendarVetoresDaVersao: async () => undefined,
  agendarAvisoDeMensagemPorEmail: async (d: unknown, naHora: (d: unknown) => Promise<unknown>) => {
    await naHora(d);
  },
  agendarAvisoDeDocumento: async (d: unknown, naHora: (d: unknown) => Promise<unknown>) => {
    await naHora(d);
  },
}));

/**
 * Sigilo do lado comprador: uma compradora (ela e quem trabalha para ela) só vê o que ela mesma
 * gerou e o que o vendedor liberou explicitamente a ela; nunca nada de outra compradora nem o que
 * é interno do vendedor.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
let tenantId = "";
const contas: Record<string, string> = {};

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
      slug: `sg-${sufixo}`,
      nome: "Sigilo",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Sigilo",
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

async function criarConta(nome: string, perfilDoTenant: string | null) {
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
  if (perfilDoTenant)
    await dono.query(
      `insert into perfil_usuario (tenant_id, usuario_id, perfil_id)
       select $1, $2, id from perfil where tenant_id = $1 and padrao = $3 and camada = 'tenant'`,
      [tenantId, u.id, perfilDoTenant],
    );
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

let compradoraA = "";
let compradoraB = "";
let negocioId = "";
const geral = { tipo: "deal" as const, id: null };

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Sigilo') returning id`,
    [`sg-${sufixo}`],
  );
  tenantId = r.rows[0].id;
  await completarCadastrosPadrao(tenantId);
  await criarConta("admin", null);
  await criarConta("gestor", "gestor-contratante");
  for (const nome of ["advv", "a1", "a2", "b1"]) await criarConta(nome, "usuario-externo");
  const adm = acesso("admin", true);
  const id = async (nome: string) => {
    const e = await criarEmpresa(adm, { ...empresaVazia, razaoSocial: nome });
    if (!("id" in e)) throw new Error(e.erro);
    return e.id;
  };
  const vendedora = await id("Vendedora Fictícia Ltda");
  compradoraA = await id("Compradora Alfa S.A.");
  compradoraB = await id("Compradora Beta S.A.");
  const [{ id: contato }] = (
    await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
  ).rows as { id: string }[];
  const [{ id: contratante }] = (
    await dono.query(`select id from empresa where tenant_id = $1 and do_contratante`, [tenantId])
  ).rows as { id: string }[];
  const vinculos: [string, string][] = [
    ["advv", contratante],
    ["a1", compradoraA],
    ["a2", compradoraA],
    ["b1", compradoraB],
  ];
  for (const [nome, empresaId] of vinculos)
    await adicionarVinculo(adm, {
      pessoaId: await pessoaDe(nome),
      empresaId,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
  // Aprovador da liberação ao lado comprador (dupla checagem): o administrador.
  await dono.query(
    `update vinculo_tenant set alcada_liberacao = 'dupla', administrador = true where tenant_id = $1 and usuario_id = $2`,
    [tenantId, contas.admin],
  );
  const g = acesso("gestor");
  const { tipos } = await opcoesParaNovoNegocio(g);
  const n = await criarNegocio(g, {
    codinome: "Projeto Sigilo",
    nomeInterno: "Venda da Vendedora Fictícia",
    tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
    percentual: "",
    papelContratanteId: await papel("escritorio-vendedora"),
    objeto: "empresas",
    vendedoras: [vendedora],
    grupoId: "",
    dataInicio: "2026-11-19",
  });
  if (!("id" in n)) throw new Error(n.erro);
  negocioId = n.id;
  await dono.query(`update deal set descricao = 'Venda da Vendedora Fictícia ao mercado' where id = $1`, [
    negocioId,
  ]);
  for (const c of [compradoraA, compradoraB])
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, { empresaId: c, papelId: await papel("compradora") }),
    ).toEqual({ ok: true });
  const advogado = await perfilDeDeal("advogado");
  for (const nome of ["advv", "a1", "a2", "b1"])
    expect(
      await adicionarParticipante(g, negocioId, {
        pessoaId: await pessoaDe(nome),
        perfilId: advogado,
        empresaId: "",
        lado: "",
        prazo: "",
      }),
    ).toEqual({ ok: true });
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

async function enviar(quem: AcessoTenant, titulo: string, dados: Record<string, unknown> = {}) {
  const pdf = pdfComTexto([titulo.toUpperCase()]);
  const r = await iniciarEnvio(quem, negocioId, {
    titulo,
    etapaId: null,
    nomeArquivo: "doc.pdf",
    tamanho: pdf.length,
    perfis: [],
    usuarios: [],
    ...dados,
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

/** O aprovador (administrador) aprova a liberação ao lado comprador. */
const aprovar = async (versaoId: string) =>
  expect(await decidirLiberacao(acesso("admin", true), versaoId, true)).toEqual({ ok: true });

const docDe = async (nome: string, titulo: string) =>
  (await dataRoomDoNegocio(acesso(nome), negocioId))!.documentos.find((d) => d.titulo === titulo);

describe("negócio visto pelo lado comprador", () => {
  it("antes do NDA, sem descrição; coordenadores e pessoas só da própria compradora", async () => {
    const deA = await obterNegocio(acesso("a1"), negocioId);
    expect(deA?.descricao).toBeNull();
    expect((await obterNegocio(acesso("gestor"), negocioId))?.descricao).toContain("Vendedora Fictícia");
    const lista = await paginaDeNegocios(
      acesso("a1"),
      {},
      { pagina: 1, porPagina: 25, ordem: "numero", direcao: "asc" },
    );
    expect(lista.itens.find((x) => x.id === negocioId)?.coordenadores).toEqual([]);
    // Depois do NDA, o cartão do quadro mostra só a equipe da própria compradora.
    await dono.query(
      `update deal_empresa set situacao_funil = 'nda' where deal_id = $1 and empresa_id in ($2, $3)`,
      [negocioId, compradoraA, compradoraB],
    );
    const quadro = await quadroDeNegocios(acesso("a1"), {});
    const nomes = quadro.cartoes
      .find((c) => c.id === negocioId)!
      .pessoas.map((p) => p.nome)
      .sort();
    expect(nomes).toEqual(["a1", "a2"]);
  });
});

describe("documentos", () => {
  it("'Todos os participantes' vindo de uma compradora não abre para a outra", async () => {
    await enviar(acesso("a1"), "Proposta da Alfa", { todos: true });
    expect(await docDe("a2", "Proposta da Alfa")).toBeDefined(); // mesma compradora
    expect(await docDe("gestor", "Proposta da Alfa")).toBeDefined(); // lado vendedor
    expect(await docDe("b1", "Proposta da Alfa")).toBeUndefined(); // outra compradora
  });

  it("uma compradora não inclui pessoas de outra na lista de acesso", async () => {
    await enviar(acesso("a1"), "Nota da Alfa", { usuarios: [contas.b1, contas.a2] });
    expect(await docDe("a2", "Nota da Alfa")).toBeDefined();
    expect(await docDe("b1", "Nota da Alfa")).toBeUndefined();
  });

  it("documento de administrador sem participação conta como do contratante (vendedor) no acesso por perfil", async () => {
    await enviar(acesso("admin", true), "Memorando interno", { perfis: [await perfilDeDeal("advogado")] });
    expect(await docDe("advv", "Memorando interno")).toBeDefined();
    expect(await docDe("a1", "Memorando interno")).toBeUndefined();
    expect(await docDe("b1", "Memorando interno")).toBeUndefined();
  });

  it("liberado pelo vendedor às duas: cada uma vê, sem os nomes nem ids da outra", async () => {
    const v = await enviar(acesso("gestor"), "Contrato social", { usuarios: [contas.a1, contas.b1] });
    await aprovar(v);
    const deA = (await docDe("a1", "Contrato social"))!;
    expect(deA).toBeDefined();
    expect(deA.versoes[0].acesso).toEqual(["a1"]);
    expect(deA.versoes[0].acessoIds.usuarios).toEqual([]);
    const ultima = await acessoDaUltimaVersao(acesso("a1"), deA.id);
    expect(ultima.usuarios).not.toContain(contas.b1);
    expect((await docDe("b1", "Contrato social"))!.versoes[0].acesso).toEqual(["b1"]);
    // Interno do vendedor (sem lista): nenhuma compradora vê.
    await enviar(acesso("gestor"), "Laudo interno");
    expect(await docDe("a1", "Laudo interno")).toBeUndefined();
  });
});

describe("aviso de documento disponível (pedido de 2026-12-07)", () => {
  const avisados = async (versaoId: string) =>
    (
      await dono.query<{ usuario_id: string }>(
        `select usuario_id from notificacao where tenant_id = $1 and tipo = 'documento_disponivel'
           and parametros->>'versaoId' = $2`,
        [tenantId, versaoId],
      )
    ).rows
      .map((r) => r.usuario_id)
      .sort();

  it("avisa no sino só quem passou a ver; quem é incluído depois recebe o seu; e-mail agrupado", async () => {
    const v = await enviar(acesso("gestor"), "Balanço auditado", { usuarios: [contas.a1] });
    // Antes da aprovação, o comprador não vê nem é avisado.
    expect(await avisados(v)).toEqual([]);
    await aprovar(v);
    // Nem quem enviou, nem a outra compradora, nem o administrador que não participa.
    expect(await avisados(v)).toEqual([contas.a1]);
    expect(
      await alterarAcessoDaVersao(acesso("gestor"), v, {
        todos: false,
        perfis: [],
        usuarios: [contas.a1, contas.b1],
      }),
    ).toEqual({ ok: true });
    expect(await avisados(v)).toEqual([contas.a1]);
    await aprovar(v);
    expect(await avisados(v)).toEqual([contas.a1, contas.b1].sort());
    // Mudar a lista de novo não repete o aviso.
    await alterarAcessoDaVersao(acesso("gestor"), v, { todos: false, perfis: [], usuarios: [contas.b1] });
    expect(await avisados(v)).toHaveLength(2);
    // Lido no sino: não vai por e-mail; não lido: um e-mail por pessoa e negócio.
    await dono.query(
      `update notificacao set lida_em = now() where tenant_id = $1 and usuario_id = $2 and tipo = 'documento_disponivel'`,
      [tenantId, contas.a1],
    );
    await enviarEmailsDeDocumentosNovos(new Date(Date.now() + 11 * 60_000));
    const email = await dono.query<{ usuario_id: string; email_em: Date | null }>(
      `select usuario_id, email_em from notificacao where tenant_id = $1 and tipo = 'documento_disponivel'
         and parametros->>'versaoId' = $2`,
      [tenantId, v],
    );
    expect(email.rows.find((r) => r.usuario_id === contas.b1)?.email_em).not.toBeNull();
    expect(email.rows.find((r) => r.usuario_id === contas.a1)?.email_em).toBeNull();
  });
});

describe("liberação ao lado comprador com dupla checagem (2026-12-07)", () => {
  const notificados = async (tipo: string, versaoId: string) =>
    (
      await dono.query<{ usuario_id: string }>(
        `select usuario_id from notificacao where tenant_id = $1 and tipo = $2 and parametros->>'versaoId' = $3`,
        [tenantId, tipo, versaoId],
      )
    ).rows.map((r) => r.usuario_id);

  it("espera um aprovador; quem pediu não aprova; recusa mantém fechado; remoção vale na hora", async () => {
    const v = await enviar(acesso("gestor"), "Laudo de avaliação", { usuarios: [contas.a1, contas.advv] });
    // O lado vendedor vê na hora, com a situação; o comprador ainda não.
    expect((await docDe("advv", "Laudo de avaliação"))!.versoes[0].liberacao).toBe("pendente");
    expect(await docDe("a1", "Laudo de avaliação")).toBeUndefined();
    // Aprovadores que veem o documento são avisados (o administrador).
    expect(await notificados("liberacao_pendente", v)).toEqual([contas.admin]);
    // Sem a marcação de aprovador: recusado.
    expect(await decidirLiberacao(acesso("advv"), v, true)).toEqual({
      erro: "documentos.erros.liberacao.semPermissao",
    });
    // Quem pediu não aprova o próprio pedido, mesmo marcado.
    await dono.query(`update vinculo_tenant set alcada_liberacao = 'dupla' where usuario_id = $1`, [
      contas.gestor,
    ]);
    expect(await decidirLiberacao(acesso("gestor"), v, true)).toEqual({
      erro: "documentos.erros.liberacao.quemPediuNaoAprova",
    });
    // Recusa: continua fechado ao comprador; quem pediu é avisado.
    expect(await decidirLiberacao(acesso("admin", true), v, false)).toEqual({ ok: true });
    expect(await docDe("a1", "Laudo de avaliação")).toBeUndefined();
    expect(await notificados("liberacao_recusada", v)).toEqual([contas.gestor]);
    // Novo pedido ao alterar quem vê; aprovado, o comprador passa a ver e é avisado.
    await alterarAcessoDaVersao(acesso("gestor"), v, {
      todos: false,
      perfis: [],
      usuarios: [contas.a1, contas.a2],
    });
    await aprovar(v);
    expect(await docDe("a1", "Laudo de avaliação")).toBeDefined();
    expect(await notificados("liberacao_aprovada", v)).toEqual([contas.gestor]);
    // Remoção vale na hora, sem aprovação.
    await alterarAcessoDaVersao(acesso("gestor"), v, { todos: false, perfis: [], usuarios: [contas.a2] });
    expect(await docDe("a1", "Laudo de avaliação")).toBeUndefined();
    expect(await docDe("a2", "Laudo de avaliação")).toBeDefined();
    const eventos = await dono.query<{ tipo: string }>(
      `select tipo from evento_auditoria where tenant_id = $1 and tipo like 'documento.liberacao_%'`,
      [tenantId],
    );
    expect(new Set(eventos.rows.map((e) => e.tipo))).toEqual(
      new Set(["documento.liberacao_pedida", "documento.liberacao_aprovada", "documento.liberacao_recusada"]),
    );
    await dono.query(`update vinculo_tenant set alcada_liberacao = null where usuario_id = $1`, [
      contas.gestor,
    ]);
  });

  it("'Todos os participantes' do vendedor também espera a aprovação", async () => {
    const v = await enviar(acesso("gestor"), "Apresentação geral", { todos: true });
    expect(await docDe("b1", "Apresentação geral")).toBeUndefined();
    await aprovar(v);
    expect(await docDe("b1", "Apresentação geral")).toBeDefined();
  });

  it("alçada simples libera sozinha o próprio pedido, com pedido e aprovação na auditoria", async () => {
    await dono.query(`update vinculo_tenant set alcada_liberacao = 'simples' where usuario_id = $1`, [
      contas.gestor,
    ]);
    const v = await enviar(acesso("gestor"), "Balanço resumido", { usuarios: [contas.a1] });
    expect(await docDe("a1", "Balanço resumido")).toBeDefined();
    expect((await docDe("gestor", "Balanço resumido"))!.versoes[0].liberacao).toBe("aprovada");
    // Nenhum aprovador é chamado: já está liberado.
    expect(await notificados("liberacao_pendente", v)).toEqual([]);
    const eventos = await dono.query<{ tipo: string; detalhes: { alcada?: string } }>(
      `select tipo, detalhes from evento_auditoria where tenant_id = $1 and tipo like 'documento.liberacao_%' and detalhes->>'titulo' = 'Balanço resumido'`,
      [tenantId],
    );
    expect(eventos.rows.map((e) => e.tipo).sort()).toEqual([
      "documento.liberacao_aprovada",
      "documento.liberacao_pedida",
    ]);
    expect(eventos.rows.find((e) => e.tipo === "documento.liberacao_aprovada")?.detalhes.alcada).toBe(
      "simples",
    );
    await dono.query(`update vinculo_tenant set alcada_liberacao = null where usuario_id = $1`, [
      contas.gestor,
    ]);
  });
});

describe("pedidos e ofertas", () => {
  it("pedido da Compradora A: B não vê nem abre", async () => {
    const p = await criarPedido(acesso("a1"), negocioId, {
      titulo: "Diligência da Alfa",
      data: "2026-11-01",
      compradoraId: compradoraA,
    });
    if (!("id" in p)) throw new Error(p.erro);
    const ve = async (nome: string) =>
      Boolean((await pedidosDoNegocio(acesso(nome), negocioId))?.pedidos.some((x) => x.id === p.id));
    expect(await ve("a2")).toBe(true);
    expect(await ve("gestor")).toBe(true);
    expect(await ve("b1")).toBe(false);
    expect(await obterPedido(acesso("b1"), p.id)).toBeNull();
    // Interno do vendedor (sem compradora): nenhuma compradora vê.
    const interno = await criarPedido(acesso("gestor"), negocioId, {
      titulo: "Checklist interno",
      data: "2026-11-01",
    });
    if (!("id" in interno)) throw new Error(interno.erro);
    expect((await pedidosDoNegocio(acesso("a1"), negocioId))?.pedidos.some((x) => x.id === interno.id)).toBe(
      false,
    );
  });

  it("oferta da Compradora A: B não vê nem fica sabendo que existe", async () => {
    const r = await criarOferta(acesso("gestor"), negocioId, {
      compradoraId: compradoraA,
      data: "2026-11-01",
      instrumento: "loi",
      parcelaVista: "10.000.000,00",
      parcelas: [],
      perfis: [],
      usuarios: [contas.a1, contas.b1],
    });
    if (!("id" in r)) throw new Error(r.erro);
    expect((await ofertasDoNegocio(acesso("a1"), negocioId))!.ofertas.some((o) => o.id === r.id)).toBe(true);
    const deB = (await ofertasDoNegocio(acesso("b1"), negocioId))!;
    expect(deB.ofertas.some((o) => o.id === r.id)).toBe(false);
    expect(deB.completa).toBe(true);
  });
});

describe("mensagens e tarefas", () => {
  it("conversa da equipe A: B não lê; marcar como tarefa fica só com a equipe A", async () => {
    const m = await enviarMensagem(acesso("a1"), negocioId, geral, `equipe:${compradoraA}`, {
      texto: "Estratégia interna da Alfa",
    });
    if (!("id" in m)) throw new Error(m.erro);
    const textos = async (nome: string, canal: string) =>
      ((await obterConversa(acesso(nome), negocioId, geral, canal))?.mensagens ?? []).map((x) => x.texto);
    expect(await textos("a2", `equipe:${compradoraA}`)).toContain("Estratégia interna da Alfa");
    expect(await textos("b1", `equipe:${compradoraA}`)).not.toContain("Estratégia interna da Alfa");
    // O administrador (sem participar) marca como tarefa: a tarefa leva o texto e fica com a equipe A.
    const t = await mensagemParaTarefa(acesso("admin", true), m.id);
    if (!("tarefaId" in t)) throw new Error(t.erro);
    const ve = async (nome: string) =>
      Boolean((await tarefasDoNegocio(acesso(nome), negocioId))?.tarefas.some((x) => x.id === t.tarefaId));
    expect(await ve("a2")).toBe(true);
    expect(await ve("b1")).toBe(false);
    expect(await ve("advv")).toBe(false);
  });

  it("tarefa de administrador sem participação é do lado do contratante; responsáveis da outra compradora ocultos", async () => {
    const interna = await criarTarefa(acesso("admin", true), negocioId, {
      titulo: "Tarefa interna do escritório",
      descricao: "",
      etapaId: "",
      prazo: "",
    });
    if (!("id" in interna)) throw new Error(interna.erro);
    const ve = async (nome: string, id: string) =>
      Boolean((await tarefasDoNegocio(acesso(nome), negocioId))?.tarefas.some((x) => x.id === id));
    expect(await ve("advv", interna.id)).toBe(true);
    expect(await ve("a1", interna.id)).toBe(false);
    expect(await ve("b1", interna.id)).toBe(false);
    // O vendedor dá a mesma tarefa às duas: cada uma vê só o próprio nome entre os responsáveis.
    const dupla = await criarTarefa(acesso("gestor"), negocioId, {
      titulo: "Enviar comprovantes",
      descricao: "",
      etapaId: "",
      prazo: "",
      usuarios: [contas.a1, contas.b1],
    });
    if (!("id" in dupla)) throw new Error(dupla.erro);
    const deA = (await tarefasDoNegocio(acesso("a1"), negocioId))!.tarefas.find((x) => x.id === dupla.id)!;
    expect(deA.responsaveis).toEqual(["a1"]);
    expect(deA.responsavelIds.usuarios).toEqual([contas.a1]);
    // Tarefa da Compradora A (criada por ela): B não vê.
    const daA = await criarTarefa(acesso("a1"), negocioId, {
      titulo: "Revisar minuta",
      descricao: "",
      etapaId: "",
      prazo: "",
    });
    if (!("id" in daA)) throw new Error(daA.erro);
    expect(await ve("a2", daA.id)).toBe(true);
    expect(await ve("b1", daA.id)).toBe(false);
  });
});

describe("dados internos do vendedor (decisão de 2026-12-01)", () => {
  it("negócio e etapas: o comprador vê só codinome, descrição depois do NDA e nomes das etapas", async () => {
    await dono.query(
      `update deal set valor_estimado = 1000000, previsao_fechamento = '2027-06-30' where id = $1`,
      [negocioId],
    );
    const [etapa] = (
      await dono.query<{ id: string; nome: string }>(
        `update deal_etapa set observacoes = 'Nota interna do vendedor', responsaveis = '["Pessoa do vendedor"]'::jsonb
         where id = (select id from deal_etapa where deal_id = $1 and pai_id is null order by ordem limit 1)
         returning id, nome`,
        [negocioId],
      )
    ).rows;
    const deA = (await obterNegocio(acesso("a1"), negocioId))!;
    expect(deA).toMatchObject({
      valorEstimado: null,
      previsaoFechamento: null,
      percentual: null,
      objeto: null,
    });
    expect(deA.descricao).toContain("Vendedora Fictícia"); // depois do NDA
    const doVendedor = (await obterNegocio(acesso("gestor"), negocioId))!;
    expect(doVendedor.valorEstimado).not.toBeNull();
    expect(doVendedor.objeto).toBe("empresas");
    const etapasA = await etapasDoNegocio(acesso("a1"), negocioId);
    const vistaA = etapasA?.etapas.find((e) => e.id === etapa.id);
    if (vistaA) expect(vistaA).toMatchObject({ nome: etapa.nome, observacoes: null, responsaveis: [] });
    const vistaV = (await etapasDoNegocio(acesso("gestor"), negocioId))!.etapas.find(
      (e) => e.id === etapa.id,
    )!;
    expect(vistaV.observacoes).toBe("Nota interna do vendedor");
    const cartaoA = (await quadroDeNegocios(acesso("a1"), {})).cartoes.find((c) => c.id === negocioId)!;
    expect(cartaoA).toMatchObject({ valorEstimado: null, previsaoFechamento: null });
  });

  it("nomes do vendedor viram 'Lado vendedor' no histórico, no data room e no e-book", async () => {
    const historico = (await andamentoDoNegocio(acesso("a1"), negocioId))!.historico;
    const criado = historico.find((e) => e.tipo === "negocio.criado")!;
    expect(criado.ator).toBe("Lado vendedor");
    expect(
      (await andamentoDoNegocio(acesso("gestor"), negocioId))!.historico.find(
        (e) => e.tipo === "negocio.criado",
      )!.ator,
    ).toBe("gestor");
    expect((await docDe("a1", "Contrato social"))!.versoes[0].enviadoPor).toBe("Lado vendedor");
    expect((await docDe("gestor", "Contrato social"))!.versoes[0].enviadoPor).toBe("gestor");
    // Documento da própria compradora: o nome de quem enviou continua.
    expect((await docDe("a2", "Proposta da Alfa"))!.versoes[0].enviadoPor).toBe("a1");
  });

  it("canal 'Lado vendedor e compradora': o comprador menciona só os coordenadores do vendedor", async () => {
    const pessoas = (await obterConversa(
      acesso("a1"),
      negocioId,
      geral,
      `entre:${compradoraA}`,
    ))!.pessoas.map((p) => p.nome);
    expect(pessoas).toContain("gestor"); // coordenador
    expect(pessoas).not.toContain("advv");
    expect(pessoas).toContain("a2");
    const doVendedor = (await obterConversa(acesso("gestor"), negocioId, geral, `entre:${compradoraA}`))!
      .pessoas;
    expect(doVendedor.map((p) => p.nome)).toContain("advv");
  });
});

describe("e-book liberado por compradora", () => {
  it("cada compradora vê só as versões liberadas para ela; liberar depois para outra", async () => {
    const g = acesso("gestor");
    // Versão aprovada gravada direto (sem arquivo no data room), para testar só a liberação.
    const [v] = (
      await dono.query<{ id: string }>(
        `insert into ebook_versao (tenant_id, deal_id, material, numero, situacao, criado_por)
         values ($1, $2, 'ebook_teaser', 1, 'aprovada', $3) returning id`,
        [tenantId, negocioId, contas.gestor],
      )
    ).rows;
    const deV = (await ebookDoNegocio(g, negocioId))!.materiais
      .flatMap((m) => m.versoes)
      .find((x) => x.id === v.id)!;
    expect(deV.compradoras.map((c) => c.id).sort()).toEqual([compradoraA, compradoraB].sort());
    expect(await liberarVersaoDoEbook(g, v.id, [])).toMatchObject({ erro: "ebook.erros.semCompradoras" });
    // Sem alçada simples, liberar abre o pedido; o administrador (alçada dupla) aprova.
    expect(await liberarVersaoDoEbook(g, v.id, [compradoraA])).toEqual({
      ok: true,
      avisados: 0,
      pendente: true,
    });
    expect(await decidirLiberacaoDoEbook(acesso("admin", true), v.id, true)).toMatchObject({ ok: true });
    const ve = async (nome: string) =>
      Boolean(
        (await ebookDoNegocio(acesso(nome), negocioId))?.materiais.some((m) =>
          m.versoes.some((x) => x.id === v.id),
        ),
      );
    expect(await ve("a2")).toBe(true);
    expect(await ve("b1")).toBe(false);
    const vistaA = (await ebookDoNegocio(acesso("a1"), negocioId))!.materiais
      .flatMap((m) => m.versoes)
      .find((x) => x.id === v.id)!;
    expect(vistaA.liberadoPor).toBe("Lado vendedor");
    expect(vistaA.criadoPor).toBe("Lado vendedor");
    expect(vistaA.compradoras).toEqual([]);
    // Depois, o vendedor libera também para a Compradora B.
    expect(await liberarVersaoDoEbook(g, v.id, [compradoraB])).toMatchObject({ ok: true, pendente: true });
    expect(await ve("b1")).toBe(false);
    expect(await decidirLiberacaoDoEbook(acesso("admin", true), v.id, true)).toMatchObject({ ok: true });
    expect(await ve("b1")).toBe(true);
  });

  it("alçadas na liberação do e-book: pedido, aprovação, recusa e alçada simples (2026-12-08)", async () => {
    const g = acesso("gestor");
    const adm = acesso("admin", true);
    const [v] = (
      await dono.query<{ id: string }>(
        `insert into ebook_versao (tenant_id, deal_id, material, numero, situacao, criado_por)
         values ($1, $2, 'onepager_teaser', 7, 'aprovada', $3) returning id`,
        [tenantId, negocioId, contas.gestor],
      )
    ).rows;
    const ve = async (nome: string) =>
      Boolean(
        (await ebookDoNegocio(acesso(nome), negocioId))?.materiais.some((m) =>
          m.versoes.some((x) => x.id === v.id),
        ),
      );
    const naTela = async (quem: AcessoTenant) =>
      (await ebookDoNegocio(quem, negocioId))!.materiais
        .flatMap((m) => m.versoes)
        .find((x) => x.id === v.id)!;

    // Pedido sem alçada: ninguém do lado comprador vê; os aprovadores são avisados no sino.
    expect(await liberarVersaoDoEbook(g, v.id, [compradoraA])).toMatchObject({ pendente: true });
    expect(await ve("a1")).toBe(false);
    expect(await liberarVersaoDoEbook(g, v.id, [compradoraB])).toEqual({
      erro: "ebook.erros.liberacaoPendente",
    });
    const pelaTela = await naTela(adm);
    expect(pelaTela.liberacao).toMatchObject({ situacao: "pendente", compradoras: ["Compradora Alfa S.A."] });
    expect(pelaTela.podeDecidirLiberacao).toBe(true);
    expect(pelaTela.podeLiberar).toBe(false);
    expect((await naTela(g)).podeDecidirLiberacao).toBe(false);
    const avisos = await dono.query(
      `select usuario_id from notificacao where tenant_id = $1 and tipo = 'ebook_liberacao_pendente'`,
      [tenantId],
    );
    expect(avisos.rows.map((r) => r.usuario_id)).toContain(contas.admin);
    expect(avisos.rows.map((r) => r.usuario_id)).not.toContain(contas.gestor);
    // Quem pediu sem alçada não decide; o lado comprador nem encontra a versão.
    expect(await decidirLiberacaoDoEbook(g, v.id, true)).toEqual({
      erro: "documentos.erros.liberacao.semPermissao",
    });
    expect(await decidirLiberacaoDoEbook(acesso("a1"), v.id, true)).toEqual({
      erro: "ebook.erros.naoEncontrado",
    });

    // Recusa: continua sem ver; quem pediu é avisado e pode pedir de novo.
    expect(await decidirLiberacaoDoEbook(adm, v.id, false)).toEqual({ ok: true, avisados: 0 });
    expect(await ve("a1")).toBe(false);
    expect((await naTela(g)).liberacao).toMatchObject({ situacao: "recusada" });
    const recusa = await dono.query(
      `select 1 from notificacao where tenant_id = $1 and usuario_id = $2 and tipo = 'ebook_liberacao_recusada'`,
      [tenantId, contas.gestor],
    );
    expect(recusa.rowCount).toBe(1);

    // Alçada dupla: o próprio pedido precisa de outro aprovador.
    await dono.query(`update vinculo_tenant set alcada_liberacao = 'dupla' where usuario_id = $1`, [
      contas.gestor,
    ]);
    expect(await liberarVersaoDoEbook(g, v.id, [compradoraA])).toMatchObject({ pendente: true });
    expect(await decidirLiberacaoDoEbook(g, v.id, true)).toEqual({
      erro: "documentos.erros.liberacao.quemPediuNaoAprova",
    });
    expect(await decidirLiberacaoDoEbook(adm, v.id, true)).toMatchObject({ ok: true });
    expect(await ve("a1")).toBe(true);
    expect(await ve("b1")).toBe(false);

    // Alçada simples: libera sozinha, na hora; a auditoria mostra pedido e aprovação.
    await dono.query(`update vinculo_tenant set alcada_liberacao = 'simples' where usuario_id = $1`, [
      contas.gestor,
    ]);
    const r = await liberarVersaoDoEbook(g, v.id, [compradoraB]);
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("pendente");
    expect(await ve("b1")).toBe(true);
    const eventos = await dono.query(
      `select tipo, detalhes->>'alcada' as alcada from evento_auditoria
        where tenant_id = $1 and tipo like 'ebook.liberacao_%' order by ocorrido_em, tipo`,
      [tenantId],
    );
    expect(eventos.rows.at(-1)).toEqual({ tipo: "ebook.liberacao_aprovada", alcada: "simples" });
    expect(eventos.rows.filter((e) => e.tipo === "ebook.liberacao_recusada")).toHaveLength(1);
    await dono.query(`update vinculo_tenant set alcada_liberacao = null where usuario_id = $1`, [
      contas.gestor,
    ]);
  });
});

describe("migração 0077 (dados antigos)", () => {
  const comandos = () =>
    readFileSync(join(process.cwd(), "src/server/db/migracoes/0077_sigilo_comprador.sql"), "utf8")
      .split("--> statement-breakpoint")
      .map((c) => c.trim());

  it("tarefa antiga do lado comprador sem compradora fica com a compradora de quem criou", async () => {
    const [t] = (
      await dono.query<{ id: string }>(
        `insert into tarefa (tenant_id, deal_id, titulo, lado, criado_por)
         values ($1, $2, 'Tarefa antiga', 'comprador', $3) returning id`,
        [tenantId, negocioId, contas.a1],
      )
    ).rows;
    expect(
      await tarefasDoNegocio(acesso("b1"), negocioId).then((q) => q?.tarefas.some((x) => x.id === t.id)),
    ).toBe(false);
    // Só neste tenant (o banco de teste é compartilhado com outros arquivos em paralelo).
    await dono.query(comandos()[2].replace(/;$/, "") + ` AND t."tenant_id" = '${tenantId}'`);
    const [depois] = (await dono.query(`select compradora_id from tarefa where id = $1`, [t.id])).rows;
    expect(depois.compradora_id).toBe(compradoraA);
    expect((await tarefasDoNegocio(acesso("a2"), negocioId))?.tarefas.some((x) => x.id === t.id)).toBe(true);
    expect((await tarefasDoNegocio(acesso("b1"), negocioId))?.tarefas.some((x) => x.id === t.id)).toBe(false);
  });

  it("versão já liberada passa a valer para as compradoras atuais (completo só depois do NDA)", async () => {
    await dono.query(
      `update deal_empresa set situacao_funil = 'teaser' where deal_id = $1 and empresa_id = $2`,
      [negocioId, compradoraB],
    );
    const [v] = (
      await dono.query<{ id: string }>(
        `insert into ebook_versao (tenant_id, deal_id, material, numero, situacao)
         values ($1, $2, 'ebook_completo', 7, 'disponivel') returning id`,
        [tenantId, negocioId],
      )
    ).rows;
    await dono.query(comandos()[1].replace(/;$/, "") + ` AND v."tenant_id" = '${tenantId}'`);
    const [depois] = (await dono.query(`select compradoras from ebook_versao where id = $1`, [v.id])).rows;
    expect(depois.compradoras).toEqual([compradoraA]);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { AcessoNegado, type AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { salvarContaBancaria } from "./contas-bancarias";
import { criarEmpresa } from "./empresas";
import { criarNegocio, opcoesParaNovoNegocio } from "./negocios";
import { hojeEmSaoPaulo, somarDias } from "./negocios-andamento";
import { adicionarVinculo, criarPessoa, pessoaVazia } from "./pessoas";
import {
  alertasDosPedidosDoTitular,
  atenderPedidoDoTitular,
  listarPedidosDoTitular,
  pedidosDaPessoa,
  previaDoAtendimento,
  recusarPedidoDoTitular,
  registrarPedidoDoTitular,
} from "./titulares";
import { apagarArquivo } from "@/server/arquivos/armazenamento";

vi.mock("@/server/arquivos/armazenamento", async (original) => ({
  ...(await original<typeof import("@/server/arquivos/armazenamento")>()),
  apagarArquivo: vi.fn(async () => undefined),
}));
vi.mock("@/server/email/enviar", () => ({ enviarEmail: async () => undefined }));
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
 * Pedido do titular (LGPD, decisão de 2026-12-02: anonimizar no lugar): registro com prazo de 15 dias,
 * recusa, anonimização irreversível com confirmação do nome, exceções por obrigação legal, permissão
 * e auditoria sem o nome.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `ti-${sufixo}`;
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
let tenantId = "";
const contas: Record<string, string> = {};
const hoje = hojeEmSaoPaulo();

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
      nome: "Titulares",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Escritório Titulares",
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

const pessoaDaConta = async (nome: string) =>
  (await dono.query<{ id: string }>(`select id from pessoa where usuario_id = $1`, [contas[nome]])).rows[0]
    .id;
const linhaDaPessoa = async (id: string) =>
  (await dono.query(`select * from pessoa where id = $1`, [id])).rows[0] as Record<string, unknown>;

async function perfilDoTenant(nome: string, matriz: object) {
  const r = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, matriz) values ($1, 'tenant', $2, $3) returning id`,
    [tenantId, nome, JSON.stringify(matriz)],
  );
  return r.rows[0].id;
}

let negocioId = "";
let maria = ""; // titular com todos os dados, anexos, contrato e assinatura
let joao = ""; // titular sem nenhum registro ligado
let empresaComContrato = "";
let empresaSemContrato = "";
const MARIA_EMAIL = `maria.silva-${sufixo}@exemplo.test`;

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Titulares') returning id`,
    [slug],
  );
  tenantId = r.rows[0].id;
  await completarCadastrosPadrao(tenantId);
  for (const nome of ["admin", "atendente", "comum", "gestor"]) await criarConta(nome);
  const atendente = await perfilDoTenant("Atende titular", { empresas: ["ver", "atenderTitular"] });
  await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
    tenantId,
    contas.atendente,
    atendente,
  ]);
  await dono.query(
    `insert into perfil_usuario (tenant_id, usuario_id, perfil_id)
     select $1, $2, id from perfil where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
    [tenantId, contas.comum],
  );
  await dono.query(
    `insert into perfil_usuario (tenant_id, usuario_id, perfil_id)
     select $1, $2, id from perfil where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
    [tenantId, contas.gestor],
  );
  const adm = acesso("admin", true);
  const empresa = async (nome: string) => {
    const e = await criarEmpresa(adm, { ...empresaVazia, razaoSocial: nome });
    if (!("id" in e)) throw new Error(e.erro);
    return e.id;
  };
  empresaComContrato = await empresa("Empresa Com Contrato Ltda");
  empresaSemContrato = await empresa("Empresa Sem Contrato Ltda");
  const vendedora = await empresa("Vendedora Ficticia Ltda");
  const p = await criarPessoa(adm, {
    ...pessoaVazia,
    nome: "Maria da Silva Santos",
    email: MARIA_EMAIL,
    telefone: "(11) 91234-5678",
    nacionalidade: "brasileira",
    estadoCivil: "casada",
    profissao: "médica",
    dataNascimento: "1980-05-17",
    cep: "01310-100",
    logradouro: "Avenida Paulista",
    numero: "1000",
    cidade: "São Paulo",
    uf: "SP",
    cpf: "52998224725",
    rg: "123456789",
    rgOrgao: "SSP",
    rgUf: "SP",
    conjugeNome: "Carlos Santos",
    conjugeEmail: `carlos-${sufixo}@exemplo.test`,
    conjugeCpf: "11144477735",
    conjugeRg: "987654321",
    conjugeRegime: "comunhão parcial de bens",
  });
  if (!("id" in p)) throw new Error(p.erro);
  maria = p.id;
  const j = await criarPessoa(adm, { ...pessoaVazia, nome: "Joao Pereira Lima", email: email("joao") });
  if (!("id" in j)) throw new Error(j.erro);
  joao = j.id;
  const [{ id: contato }] = (
    await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
  ).rows as { id: string }[];
  for (const empresaId of [empresaComContrato, empresaSemContrato])
    expect(
      await adicionarVinculo(adm, {
        pessoaId: maria,
        empresaId,
        tipoId: contato,
        cargo: "Sócia",
        percentual: "",
      }),
    ).toEqual({ ok: true });
  // Conta bancária e anexos (arquivos de mentira: o armazenamento é simulado).
  const conta = await salvarContaBancaria(adm, { tipo: "pessoa", id: maria }, {
    bancoCodigo: "237",
    bancoNome: "Bradesco",
    agencia: "0026",
    conta: "471538-1",
    tipoConta: "corrente",
    chavePix: "",
    tipoChavePix: "",
    principal: true,
  } as never);
  if (!("id" in conta)) throw new Error(conta.erro);
  for (const n of [1, 2])
    await dono.query(
      `insert into anexo_cadastro (tenant_id, pessoa_id, categoria, nome_arquivo_cifrado, tipo_de_conteudo, tamanho, chave, situacao)
       values ($1, $2, 'rg', 'cifrado', 'application/pdf', 10, $3, 'disponivel')`,
      [tenantId, maria, `anexo-${sufixo}-${n}`],
    );
  // Contrato assinado em que a empresa da Maria é parte; assinatura eletrônica com o e-mail dela.
  const c = await dono.query<{ id: string }>(
    `insert into contrato (tenant_id, tipo, titulo, data_assinatura) values ($1, 'mandato', 'Mandato', '2026-01-10') returning id`,
    [tenantId],
  );
  await dono.query(
    `insert into contrato_parte (tenant_id, contrato_id, empresa_id, papel) values ($1, $2, $3, 'contratante')`,
    [tenantId, c.rows[0].id, empresaComContrato],
  );
  // Negócio criado pelo gestor (a pessoa dele participa, tem conta e vira titular nos testes).
  const g = acesso("gestor");
  const { tipos } = await opcoesParaNovoNegocio(g);
  const papel = (
    await dono.query<{ id: string }>(
      `select id from papel_empresa where tenant_id = $1 and padrao = 'escritorio-vendedora'`,
      [tenantId],
    )
  ).rows[0].id;
  const n = await criarNegocio(g, {
    codinome: "Projeto Titular",
    nomeInterno: "Venda da Vendedora Ficticia",
    tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
    percentual: "",
    papelContratanteId: papel,
    objeto: "empresas",
    vendedoras: [vendedora],
    grupoId: "",
    dataInicio: "2026-12-02",
  });
  if (!("id" in n)) throw new Error(n.erro);
  negocioId = n.id;
  const doc = await dono.query<{ id: string }>(
    `insert into documento (tenant_id, deal_id, titulo) values ($1, $2, 'Contrato') returning id`,
    [tenantId, negocioId],
  );
  const versao = await dono.query<{ id: string }>(
    `insert into documento_versao (tenant_id, documento_id, numero, nome_arquivo, tamanho, chave)
     values ($1, $2, 1, 'contrato.pdf', 10, $3) returning id`,
    [tenantId, doc.rows[0].id, `versao-${sufixo}`],
  );
  await dono.query(
    `insert into assinatura (tenant_id, deal_id, versao_id, plataforma, ambiente, externo_id, situacao, signatarios)
     values ($1, $2, $3, 'zapsign', 'teste', 'ext-1', 'assinado', $4::jsonb)`,
    [
      tenantId,
      negocioId,
      versao.rows[0].id,
      JSON.stringify([
        {
          nome: "Maria",
          email: MARIA_EMAIL.toUpperCase(),
          situacao: "assinado",
          assinadoEm: null,
          link: null,
        },
      ]),
    ],
  );
  await dono.query(
    `insert into envio_externo (tenant_id, deal_id, destinatario_nome, destinatario_email) values ($1, $2, 'Maria da Silva Santos', $3)`,
    [tenantId, negocioId, MARIA_EMAIL.toUpperCase()],
  );
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

const pedido = async (pessoaId: string, recebidoEm = hoje) => {
  const r = await registrarPedidoDoTitular(acesso("admin", true), { pessoaId, recebidoEm, canal: "email" });
  if (!("id" in r)) throw new Error(r.erro);
  return r.id;
};

describe("permissão", () => {
  it("só administrador ou quem tem 'atender titular' registra, lista e atende", async () => {
    const comum = acesso("comum");
    await expect(
      registrarPedidoDoTitular(comum, { pessoaId: joao, recebidoEm: hoje, canal: "email" }),
    ).rejects.toBeInstanceOf(AcessoNegado);
    await expect(listarPedidosDoTitular(comum)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(atenderPedidoDoTitular(comum, joao, "x")).rejects.toBeInstanceOf(AcessoNegado);
    await expect(recusarPedidoDoTitular(comum, joao, "motivo qualquer longo")).rejects.toBeInstanceOf(
      AcessoNegado,
    );
    expect(await alertasDosPedidosDoTitular(comum)).toEqual({ abertos: 0, comAlerta: 0 });
    await expect(listarPedidosDoTitular(acesso("atendente"))).resolves.toBeDefined();
    await expect(listarPedidosDoTitular(acesso("admin", true))).resolves.toBeDefined();
    // As negações ficam na auditoria.
    const n = await dono.query(
      `select count(*)::int as n from evento_auditoria where tenant_id = $1 and tipo = 'acesso.negado' and detalhes->>'acao' = 'atenderTitular'`,
      [tenantId],
    );
    expect(n.rows[0].n).toBeGreaterThanOrEqual(4);
  });
});

describe("registro, prazo e recusa", () => {
  it("valida os dados, calcula o prazo de 15 dias e não aceita dois pedidos abertos", async () => {
    const a = acesso("atendente");
    expect(
      await registrarPedidoDoTitular(a, { pessoaId: joao, recebidoEm: somarDias(hoje, 2), canal: "email" }),
    ).toEqual({
      erro: "titulares.erros.dataInvalida",
    });
    expect(
      await registrarPedidoDoTitular(a, { pessoaId: joao, recebidoEm: hoje, canal: "pombo" as never }),
    ).toMatchObject({ erro: "titulares.erros.canalInvalido" });
    expect(
      await registrarPedidoDoTitular(a, { pessoaId: crypto.randomUUID(), recebidoEm: hoje, canal: "carta" }),
    ).toEqual({
      erro: "titulares.erros.pessoaNaoEncontrada",
    });
    const registrado = await registrarPedidoDoTitular(a, {
      pessoaId: joao,
      recebidoEm: hoje,
      canal: "telefone",
    });
    if (!("id" in registrado)) throw new Error(registrado.erro);
    const [p] = await pedidosDaPessoa(a, joao);
    expect(p).toMatchObject({
      situacao: "recebido",
      canal: "telefone",
      recebidoEm: hoje,
      prazoEm: somarDias(hoje, 15),
      diasRestantes: 15,
      alerta: null,
    });
    expect(await registrarPedidoDoTitular(a, { pessoaId: joao, recebidoEm: hoje, canal: "email" })).toEqual({
      erro: "titulares.erros.jaTemPedidoAberto",
    });
    // Recusa exige motivo e não mexe no cadastro.
    expect(await recusarPedidoDoTitular(a, registrado.id, "curto")).toEqual({
      erro: "titulares.erros.motivoCurto",
    });
    expect(
      await recusarPedidoDoTitular(a, registrado.id, "Pedido de outra pessoa; identidade não confirmada"),
    ).toEqual({
      ok: true,
    });
    expect(
      await recusarPedidoDoTitular(a, registrado.id, "Pedido de outra pessoa; identidade não confirmada"),
    ).toEqual({
      erro: "titulares.erros.naoEncontradoOuDecidido",
    });
    expect(await linhaDaPessoa(joao)).toMatchObject({ nome: "Joao Pereira Lima", email: email("joao") });
    expect((await pedidosDaPessoa(a, joao))[0]).toMatchObject({ situacao: "recusado", alerta: null });
  });

  it("alerta quando o prazo está perto ou vencido", async () => {
    const adm = acesso("admin", true);
    const [{ id: ana }] = (
      await dono.query(
        `insert into pessoa (tenant_id, nome) values ($1, 'Ana Alerta'), ($1, 'Bia Vencida') returning id`,
        [tenantId],
      )
    ).rows as { id: string }[];
    const bia = (
      await dono.query<{ id: string }>(
        `select id from pessoa where nome = 'Bia Vencida' and tenant_id = $1`,
        [tenantId],
      )
    ).rows[0].id;
    await pedido(ana, somarDias(hoje, -12));
    await pedido(bia, somarDias(hoje, -20));
    const lista = await listarPedidosDoTitular(adm);
    expect(lista.find((p) => p.pessoaId === ana)).toMatchObject({ diasRestantes: 3, alerta: "perto" });
    expect(lista.find((p) => p.pessoaId === bia)).toMatchObject({ diasRestantes: -5, alerta: "vencido" });
    // Os abertos vêm antes dos decididos.
    expect(lista[0].situacao).toBe("recebido");
    expect((await alertasDosPedidosDoTitular(adm)).comAlerta).toBeGreaterThanOrEqual(2);
  });
});

describe("atendimento: anonimizar no lugar", () => {
  let pedidoMaria = "";
  it("pede a confirmação com o nome certo e mostra a prévia sem alterar nada", async () => {
    const a = acesso("atendente");
    pedidoMaria = await pedido(maria);
    const previa = await previaDoAtendimento(a, pedidoMaria);
    if ("erro" in previa) throw new Error(previa.erro);
    expect(previa).toMatchObject({ anexosApagados: 2, contasApagadas: 1, vinculosApagados: 1 });
    expect(previa.excecoes.map((e) => e.tipo)).toEqual(["contratos", "assinaturas"]);
    expect(await atenderPedidoDoTitular(a, pedidoMaria, "Outro Nome")).toMatchObject({
      erro: "titulares.erros.confirmacaoNaoConfere",
    });
    expect(await linhaDaPessoa(maria)).toMatchObject({ nome: "Maria da Silva Santos", email: MARIA_EMAIL });
    expect(apagarArquivo).not.toHaveBeenCalled();
  });

  it("apaga os dados pessoais (inclusive os criptografados), os anexos e as contas; mantém as exceções", async () => {
    const a = acesso("atendente");
    const r = await atenderPedidoDoTitular(a, pedidoMaria, "  maria da  SILVA santos ");
    if ("erro" in r) throw new Error(r.erro);
    expect(r).toMatchObject({ numeroTitular: 1, situacao: "atendido_com_excecoes" });
    const p = await linhaDaPessoa(maria);
    expect(p.nome).toBe("Titular anonimizado nº 1");
    for (const campo of [
      "email",
      "telefone",
      "nacionalidade",
      "estado_civil",
      "profissao",
      "data_nascimento",
      "cep",
      "logradouro",
      "numero",
      "complemento",
      "bairro",
      "cidade",
      "uf",
      "cpf_cifrado",
      "cpf_indice",
      "rg_cifrado",
      "rg_orgao",
      "rg_uf",
      "documento_estrangeiro_cifrado",
      "conjuge_nome",
      "conjuge_email",
      "conjuge_cpf_cifrado",
      "conjuge_rg_cifrado",
      "conjuge_regime_cifrado",
    ])
      expect(p[campo], campo).toBeNull();
    expect(p.inativa_em).not.toBeNull();
    // Anexos, conta bancária e o vínculo sem contrato saem; os arquivos também.
    const conta = await dono.query(`select count(*)::int as n from conta_bancaria where pessoa_id = $1`, [
      maria,
    ]);
    const anexos = await dono.query(`select count(*)::int as n from anexo_cadastro where pessoa_id = $1`, [
      maria,
    ]);
    expect([conta.rows[0].n, anexos.rows[0].n]).toEqual([0, 0]);
    expect(apagarArquivo).toHaveBeenCalledTimes(2);
    expect(apagarArquivo).toHaveBeenCalledWith(`anexo-${sufixo}-1`);
    // Exceção: o vínculo com a empresa do contrato assinado fica; o outro é apagado.
    const vinculos = await dono.query<{ empresa_id: string }>(
      `select empresa_id from vinculo_pessoa_empresa where pessoa_id = $1`,
      [maria],
    );
    expect(vinculos.rows.map((v) => v.empresa_id)).toEqual([empresaComContrato]);
    expect(empresaSemContrato).not.toBe(empresaComContrato);
    expect(r.excecoes).toEqual([
      { tipo: "contratos", quantidade: 1 },
      { tipo: "assinaturas", quantidade: 1 },
    ]);
    // Quem recebeu envio para fora com este e-mail (maiúsculas incluídas) deixa de ser identificável.
    const envio = await dono.query(
      `select destinatario_nome, destinatario_email from envio_externo where tenant_id = $1`,
      [tenantId],
    );
    expect(envio.rows[0].destinatario_nome).toBe("Titular anonimizado nº 1");
    expect(envio.rows[0].destinatario_email).not.toContain("maria");
    // O pedido guarda o resultado, e a pessoa aparece só pelo número.
    expect((await pedidosDaPessoa(a, maria))[0]).toMatchObject({
      situacao: "atendido_com_excecoes",
      numeroTitular: 1,
      titular: "Titular anonimizado nº 1",
    });
  });

  it("a auditoria do pedido e do atendimento não tem o nome nem o e-mail, só o número", async () => {
    const ev = await dono.query<{ tipo: string; detalhes: unknown; alvo_id: string }>(
      `select tipo, detalhes, alvo_id from evento_auditoria where tenant_id = $1 and tipo like 'pedido_titular.%'`,
      [tenantId],
    );
    expect(ev.rows.map((e) => e.tipo)).toEqual(
      expect.arrayContaining(["pedido_titular.registrado", "pedido_titular.atendido"]),
    );
    const texto = JSON.stringify(ev.rows).toLowerCase();
    for (const proibido of ["maria", "silva", "santos", "joao", "pereira", "exemplo.test", "52998224725"])
      expect(texto).not.toContain(proibido);
    const atendido = ev.rows.find((e) => e.tipo === "pedido_titular.atendido");
    expect(atendido?.detalhes).toMatchObject({ numeroTitular: 1, situacao: "atendido_com_excecoes" });
  });

  it("não anonimiza duas vezes nem aceita novo pedido para quem já foi anonimizado", async () => {
    const a = acesso("admin", true);
    expect(await atenderPedidoDoTitular(a, pedidoMaria, "Titular anonimizado nº 1")).toEqual({
      erro: "titulares.erros.naoEncontradoOuDecidido",
    });
    expect(await registrarPedidoDoTitular(a, { pessoaId: maria, recebidoEm: hoje, canal: "email" })).toEqual({
      erro: "titulares.erros.jaAnonimizada",
    });
  });

  it("titular sem registros ligados vira 'atendido' sem exceções, com número sequencial", async () => {
    const a = acesso("admin", true);
    const id = await pedido(joao);
    const r = await atenderPedidoDoTitular(a, id, "Joao Pereira Lima");
    expect(r).toMatchObject({ numeroTitular: 2, situacao: "atendido", excecoes: [], avisos: [] });
    expect(await linhaDaPessoa(joao)).toMatchObject({ nome: "Titular anonimizado nº 2", email: null });
  });

  it("quem tem conta e participa de negócio: a conta não é apagada (aviso) e o negócio continua", async () => {
    const a = acesso("admin", true);
    const gestor = await pessoaDaConta("gestor");
    const id = await pedido(gestor);
    const r = await atenderPedidoDoTitular(a, id, "gestor");
    if ("erro" in r) throw new Error(r.erro);
    expect(r.numeroTitular).toBe(3);
    expect(r.avisos).toEqual(["conta_de_usuario"]);
    expect(r.excecoes.map((e) => e.tipo)).toContain("documentos_do_negocio");
    const p = await linhaDaPessoa(gestor);
    expect(p).toMatchObject({ nome: "Titular anonimizado nº 3", email: null, inativa_em: null });
    expect(p.usuario_id).toBe(contas.gestor);
    const conta = await dono.query(`select id from usuario where id = $1`, [contas.gestor]);
    expect(conta.rows).toHaveLength(1);
    // O registro de negócio continua (participação e o próprio negócio).
    const part = await dono.query(
      `select count(*)::int as n from participacao_deal where pessoa_id = $1 and deal_id = $2`,
      [gestor, negocioId],
    );
    expect(part.rows[0].n).toBeGreaterThan(0);
    const neg = await dono.query(`select codinome from deal where id = $1`, [negocioId]);
    expect(neg.rows[0].codinome).toBe("Projeto Titular");
    // Os números não se repetem e a lista mostra tudo.
    const lista = await listarPedidosDoTitular(a);
    const numeros = lista.filter((p) => p.numeroTitular).map((p) => p.numeroTitular);
    expect(new Set(numeros).size).toBe(numeros.length);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { perguntarComIa, type ChamadaDaIa } from "./assistente-ia";
import { melhorarRespostaComIa, responderPergunta } from "./assistente";
import {
  assinaturasDaVersao,
  cancelarAssinatura,
  candidatosASignatario,
  configuracaoDaAssinatura,
  enviarParaAssinatura,
  linkDoArquivoAssinado,
  receberAvisoDaPlataforma,
  salvarConfiguracaoDaAssinatura,
  usarBuscaDaPlataforma,
} from "./assinaturas";
import { AcessoNegado, type AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { criarEmpresa, criarGrupo, excluirEmpresa } from "./empresas";
import {
  avisarFinanceiro,
  concluirArquivoDoContrato,
  criarContrato,
  editarContrato,
  excluirContrato,
  iniciarArquivoDoContrato,
  linkDoArquivoDoContrato,
  listarContratos,
  obterContrato,
  successFeeEstimado,
} from "./contratos";
import { criarOferta, excluirOferta, ofertasDoNegocio, salvarRateioDoNegocio } from "./ofertas";
import { ratear, totalNominal, valorPresente } from "@/config/ofertas";
import { adicionarVinculo } from "./pessoas";
import {
  adicionarEmpresaAoNegocio,
  adicionarParticipante,
  criarNegocio,
  editarNegocio,
  excluirNegocio,
  excluirTipoDeOperacao,
  listarTiposDeOperacao,
  obterNegocio,
  opcoesParaNovoNegocio,
  paginaDeNegocios,
  removerEmpresaDoNegocio,
  removerParticipante,
} from "./negocios";
import {
  alterarSituacaoDoNegocio,
  alterarSituacaoNoFunil,
  andamentoDoNegocio,
  definirExclusividade,
  enviarAvisosDePrazo,
  funilDoNegocio,
  obterDiasDeAviso,
  obterDiasDeAvisoDoPrazo,
  salvarDiasDeAvisoDoPrazo,
  prorrogarExclusividade,
  salvarDiasDeAviso,
} from "./negocios-andamento";
import {
  editarEtapa,
  etapasDoNegocio,
  excluirEtapaPadrao,
  incluirEtapa,
  listarEtapasPadrao,
  mudarSituacaoDaEtapa,
  removerEtapa,
  reordenarEtapas,
  reordenarEtapasPadrao,
  salvarEtapaPadrao,
} from "./etapas";
import { moverNegocioParaEtapa, quadroDeNegocios } from "./negocios-kanban";
import {
  acessoDoUltimoEnvio,
  alterarAcessoDaVersao,
  concluirEnvio,
  dataRoomDoNegocio,
  editarComentarioDaVersao,
  editarDocumento,
  zipDeVersoes,
  excluirVersao,
  iniciarEnvio,
  linkDeDownload,
} from "./documentos";
import { pdfComTexto } from "@/testes/pdf-de-teste";
import { painelDoUsuario } from "./painel";
import { criarTarefa, marcarItem, mudarSituacaoDaTarefa, tarefasDoNegocio } from "./tarefas";
import {
  conversasDoNegocio,
  enviarMensagem,
  enviarResumosDeMensagens,
  mensagemParaTarefa,
  minhasMensagens,
  obterConversa,
} from "./mensagens";
import { eq } from "drizzle-orm";
import { comTenant } from "@/server/db/cliente";
import { mensagem } from "@/server/db/esquema";
import { buscarDocumentos } from "./busca-de-documentos";
import { DIMENSOES, definirGeradorDeEmbeddings } from "@/server/arquivos/embeddings";
import { indexarVetoresDaVersao } from "./vetores-de-documentos";
import { resumoDasMensagens, resumoDoDocumento } from "./resumos";
import { anexoParaDocumento, concluirAnexo, iniciarAnexo, linkDoAnexo } from "./mensagens-anexos";
import { criarChave, listarChaves, revogarChave } from "./chaves-api";
import { api } from "@/server/api/app";
import { unzipSync } from "fflate";

/** E-mails presos aqui (nada vai ao Mailpit); a tarefa em segundo plano roda na hora. */
const emails = vi.hoisted(() => [] as { para: string; assunto: string; texto: string; html?: string }[]);
vi.mock("@/server/email/enviar", () => ({
  enviarEmail: async (m: { para: string; assunto: string; texto: string; html?: string }) => {
    emails.push(m);
  },
}));
vi.mock("@/server/tarefas/eventos", () => ({
  EVENTO_AVISO_DE_MENSAGEM: "mensagens/aviso-por-email",
  EVENTO_OCR_DA_VERSAO: "documentos/ocr-da-versao",
  EVENTO_VETORES_DA_VERSAO: "documentos/vetores-da-versao",
  agendarOcrDaVersao: async () => undefined,
  agendarVetoresDaVersao: async () => undefined,
  agendarAvisoDeMensagemPorEmail: async (d: unknown, naHora: (d: unknown) => Promise<unknown>) => {
    await naHora(d);
  },
  EVENTO_DOCUMENTO_DISPONIVEL: "documentos/disponivel",
  agendarAvisoDeDocumento: async () => undefined,
}));

/** Negócios (item 8): criação, visibilidade por participação, lados e sigilo do lado comprador. */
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
const pedido = { pagina: 1, porPagina: 25, ordem: "numero" as const, direcao: "asc" as const };

/** Dupla checagem (2026-12-07): o administrador do teste aprova a liberação ao lado comprador. */
async function aprovarLiberacao(versaoId: string) {
  await dono.query(
    `update vinculo_tenant set alcada_liberacao = 'dupla', administrador = true where tenant_id = $1 and usuario_id = $2`,
    [tenantId, contas.admin],
  );
  const { decidirLiberacao } = await import("./liberacao-ao-comprador");
  expect(await decidirLiberacao(acesso("admin", true), versaoId, true)).toEqual({ ok: true });
}

function acesso(nome: string, administrador = false): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: `ng-${sufixo}`,
      nome: "Negócios",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Negócios",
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

async function criarConta(nome: string, perfilDoTenant: string | null): Promise<void> {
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

let vendedora = "";
let compradoraA = "";
let compradoraB = "";
let negocioId = "";

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Negócios') returning id`,
    [`ng-${sufixo}`],
  );
  tenantId = r.rows[0].id;
  await completarCadastrosPadrao(tenantId);
  await criarConta("admin", null);
  await criarConta("gestor", "gestor-contratante");
  await criarConta("externo", "usuario-externo");
  await criarConta("compradorb", "usuario-externo");
  await criarConta("curioso", "equipe-contratante");
  const a = acesso("admin", true);
  const id = async (nome: string) => {
    const e = await criarEmpresa(a, { ...empresaVazia, razaoSocial: nome });
    if (!("id" in e)) throw new Error(e.erro);
    return e.id;
  };
  vendedora = await id("Vendedora Exemplo Ltda");
  compradoraA = await id("Compradora A S.A.");
  compradoraB = await id("Compradora B S.A.");
  const [{ id: socio }] = (
    await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
  ).rows as { id: string }[];
  await adicionarVinculo(a, {
    pessoaId: await pessoaDe("externo"),
    empresaId: compradoraA,
    tipoId: socio,
    cargo: "",
    percentual: "",
  });
  await adicionarVinculo(a, {
    pessoaId: await pessoaDe("compradorb"),
    empresaId: compradoraB,
    tipoId: socio,
    cargo: "",
    percentual: "",
  });
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("cadastros do negócio", () => {
  it("tipos de operação padrão; papéis com lado", async () => {
    const tipos = await listarTiposDeOperacao(acesso("gestor"));
    expect(tipos.map((t) => t.nome)).toContain("Aquisição parcial");
    expect(tipos.find((t) => t.nome === "Aquisição parcial")?.comPercentual).toBe(true);
    const { papeis } = await opcoesParaNovoNegocio(acesso("gestor"));
    expect(papeis.find((p) => p.nome === "Escritório de advocacia da vendedora")?.lado).toBe("vendedor");
    expect(papeis.find((p) => p.nome === "Compradora")?.lado).toBe("comprador");
  });
});

describe("criação e visibilidade", () => {
  it("cria com número sequencial; quem criou é Coordenador representando o contratante", async () => {
    const g = acesso("gestor");
    const { tipos } = await opcoesParaNovoNegocio(g);
    const base = {
      codinome: "Projeto Gadol",
      nomeInterno: "Venda da Vendedora Exemplo",
      tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas" as const,
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-11-19",
    };
    const parcial = await criarNegocio(g, {
      ...base,
      tipoOperacaoId: tipos.find((t) => t.comPercentual)!.id,
    });
    expect(parcial).toMatchObject({ erro: "negocios.erros.percentualObrigatorio", campo: "percentual" });
    const r = await criarNegocio(g, base);
    if (!("id" in r)) throw new Error(r.erro);
    negocioId = r.id;
    const d = await obterNegocio(g, negocioId);
    expect(d?.nome).toBe("N-0001 Projeto Gadol");
    expect(d?.nomeInterno).toBe("Venda da Vendedora Exemplo");
    expect(d?.participantes).toMatchObject([
      { nome: "gestor", perfil: "Coordenador do negócio", coordenador: true, lado: "vendedor" },
    ]);
    expect(d?.empresas.map((e) => [e.papel, e.lado]).sort()).toEqual([
      ["Escritório de advocacia da vendedora", "vendedor"],
      ["Vendedora", "vendedor"],
    ]);
    const outro = await criarNegocio(g, { ...base, codinome: "Projeto Dois" });
    if (!("id" in outro)) throw new Error(outro.erro);
    expect((await obterNegocio(g, outro.id))?.numero).toBe(2);
    expect(await excluirNegocio(g, outro.id)).toEqual({ ok: true });
  });

  it("grupo econômico: as empresas do grupo entram como vendedoras", async () => {
    const a = acesso("admin", true);
    const grupo = await criarGrupo(a, "Grupo Exemplo");
    if (!("id" in grupo)) throw new Error(grupo.erro);
    const vazio = await criarNegocio(acesso("gestor"), {
      codinome: "Projeto Grupo",
      nomeInterno: "Grupo",
      tipoOperacaoId: (await listarTiposDeOperacao(a)).find((t) => !t.comPercentual)!.id,
      percentual: "",
      papelContratanteId: await papel("advisor-vendedora"),
      objeto: "grupo",
      vendedoras: [],
      grupoId: grupo.id,
      dataInicio: "2026-11-19",
    });
    expect(vazio).toMatchObject({ erro: "negocios.erros.grupoSemEmpresas" });
    await dono.query(`update empresa set grupo_id = $1 where id = $2`, [grupo.id, vendedora]);
    const comGrupo = await criarNegocio(acesso("gestor"), {
      codinome: "Projeto Grupo",
      nomeInterno: "Grupo",
      tipoOperacaoId: (await listarTiposDeOperacao(a)).find((t) => !t.comPercentual)!.id,
      percentual: "",
      papelContratanteId: await papel("advisor-vendedora"),
      objeto: "grupo",
      vendedoras: [],
      grupoId: grupo.id,
      dataInicio: "2026-11-19",
    });
    if (!("id" in comGrupo)) throw new Error(comGrupo.erro);
    const d = await obterNegocio(acesso("gestor"), comGrupo.id);
    expect(d?.grupo).toBe("Grupo Exemplo");
    expect(d?.empresas.find((e) => e.papel === "Vendedora")?.nome).toBe("Vendedora Exemplo Ltda");
    expect(await excluirNegocio(acesso("gestor"), comGrupo.id)).toEqual({ ok: true });
  });

  it("quem não participa não vê; administrador vê tudo, com auditoria", async () => {
    expect((await paginaDeNegocios(acesso("curioso"), {}, pedido)).total).toBe(0);
    await expect(obterNegocio(acesso("curioso"), negocioId)).rejects.toBeInstanceOf(AcessoNegado);
    expect((await paginaDeNegocios(acesso("admin", true), {}, pedido)).itens.map((n) => n.nome)).toEqual([
      "N-0001 Projeto Gadol",
    ]);
    await obterNegocio(acesso("admin", true), negocioId);
    const ev = await dono.query(
      `select count(*)::int n from evento_auditoria where tipo = 'negocio.visualizado' and alvo_id = $1`,
      [negocioId],
    );
    expect(ev.rows[0].n).toBe(1);
  });
});

describe("lados e sigilo", () => {
  it("uma empresa só fica num lado do negócio", async () => {
    const g = acesso("gestor");
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, {
        empresaId: compradoraA,
        papelId: await papel("compradora"),
      }),
    ).toEqual({
      ok: true,
    });
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, {
        empresaId: compradoraB,
        papelId: await papel("compradora"),
      }),
    ).toEqual({
      ok: true,
    });
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, {
        empresaId: compradoraA,
        papelId: await papel("socios-vendedora"),
      }),
    ).toMatchObject({ erro: "negocios.erros.mesmaEmpresaNosDoisLados" });
  });

  it("compradora antes do NDA: só número e codinome, sem vendedora nem outras compradoras", async () => {
    const g = acesso("gestor");
    const r = await adicionarParticipante(g, negocioId, {
      pessoaId: await pessoaDe("externo"),
      perfilId: await perfilDeDeal("representante"),
      empresaId: "",
      lado: "",
      prazo: "",
    });
    expect(r).toEqual({ ok: true });
    await adicionarParticipante(g, negocioId, {
      pessoaId: await pessoaDe("compradorb"),
      perfilId: await perfilDeDeal("representante"),
      empresaId: "",
      lado: "",
      prazo: "",
    });
    const visto = await obterNegocio(acesso("externo"), negocioId);
    expect(visto?.nome).toBe("N-0001 Projeto Gadol");
    expect(visto?.nomeInterno).toBeNull();
    expect(visto?.empresas.map((e) => e.nome)).toEqual(["Compradora A S.A."]);
    expect(visto?.participantes.map((p) => p.nome)).toEqual(["externo"]);
    expect(visto?.podeEditar).toBe(false);
    const lista = await paginaDeNegocios(acesso("externo"), { busca: "Vendedora Exemplo" }, pedido);
    expect(lista.total).toBe(0);
    await expect(
      editarNegocio(acesso("externo"), negocioId, {
        codinome: "X",
        nomeInterno: "X",
        tipoOperacaoId: "",
        percentual: "",
        dataInicio: "",
        previsaoFechamento: "",
        valorEstimado: "",
        descricao: "",
      }),
    ).rejects.toBeInstanceOf(AcessoNegado);
    // Depois do NDA, a compradora passa a ver quem vende.
    await dono.query(
      `update deal_empresa set situacao_funil = 'nda' where deal_id = $1 and empresa_id = $2`,
      [negocioId, compradoraA],
    );
    const depois = await obterNegocio(acesso("externo"), negocioId);
    expect(depois?.nomeInterno).toBe("Venda da Vendedora Exemplo");
    expect(depois?.empresas.map((e) => e.nome).sort()).toEqual([
      "Compradora A S.A.",
      "Negócios",
      "Vendedora Exemplo Ltda",
    ]);
  });

  it("prazo vencido tira o acesso; o último coordenador não sai; a empresa com representante não sai", async () => {
    const g = acesso("gestor");
    await dono.query(
      `update participacao_deal set prazo = current_date - 1 where deal_id = $1 and pessoa_id = $2`,
      [negocioId, await pessoaDe("compradorb")],
    );
    await expect(obterNegocio(acesso("compradorb"), negocioId)).rejects.toBeInstanceOf(AcessoNegado);
    const d = await obterNegocio(g, negocioId);
    const coord = d!.participantes.find((p) => p.coordenador)!;
    expect(await removerParticipante(g, negocioId, coord.id)).toMatchObject({
      erro: "negocios.erros.ultimoCoordenador",
    });
    const papelA = d!.empresas.find((e) => e.nome === "Compradora A S.A.")!;
    expect(await removerEmpresaDoNegocio(g, negocioId, papelA.id)).toMatchObject({
      erro: "negocios.erros.empresaComParticipantes",
    });
    const externo = d!.participantes.find((p) => p.nome === "externo")!;
    expect(await removerParticipante(g, negocioId, externo.id)).toEqual({ ok: true });
    await expect(obterNegocio(acesso("externo"), negocioId)).rejects.toBeInstanceOf(AcessoNegado);
    const n = await dono.query(`select tipo from notificacao where usuario_id = $1 order by criado_em`, [
      contas.externo,
    ]);
    expect(n.rows.map((x) => x.tipo)).toEqual(["negocio_incluido", "negocio_removido"]);
  });

  it("tipo de operação em uso não pode ser excluído", async () => {
    const d = await obterNegocio(acesso("gestor"), negocioId);
    expect(await excluirTipoDeOperacao(acesso("admin", true), d!.tipoOperacaoId!)).toMatchObject({
      erro: "negocios.erros.tipoEmUso",
    });
  });
});

describe("equipe da compradora (escritório, advisor)", () => {
  it("com várias compradoras, escolhe para qual trabalha e vê o negócio como ela", async () => {
    const g = acesso("gestor");
    const a = acesso("admin", true);
    await criarConta("adva", "usuario-externo");
    const esc = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Escritório da Compradora A" });
    if (!("id" in esc)) throw new Error(esc.erro);
    const [{ id: contato }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
    ).rows as { id: string }[];
    await adicionarVinculo(a, {
      pessoaId: await pessoaDe("adva"),
      empresaId: esc.id,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
    const papelEsc = await papel("escritorio-compradora");
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, { empresaId: esc.id, papelId: papelEsc }),
    ).toMatchObject({
      erro: "negocios.erros.escolhaCompradora",
    });
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, {
        empresaId: esc.id,
        papelId: papelEsc,
        atuaParaId: compradoraA,
      }),
    ).toEqual({ ok: true });
    await adicionarParticipante(g, negocioId, {
      pessoaId: await pessoaDe("adva"),
      perfilId: await perfilDeDeal("advogado"),
      empresaId: "",
      lado: "",
      prazo: "",
    });
    // A Compradora A já assinou o NDA: o escritório dela vê a vendedora, mas não a Compradora B.
    const visto = await obterNegocio(acesso("adva"), negocioId);
    expect(visto?.nomeInterno).toBe("Venda da Vendedora Exemplo");
    const nomes = visto!.empresas.map((e) => e.nome);
    expect(nomes).toEqual(
      expect.arrayContaining(["Compradora A S.A.", "Escritório da Compradora A", "Vendedora Exemplo Ltda"]),
    );
    expect(nomes).not.toContain("Compradora B S.A.");
    expect(visto!.empresas.find((e) => e.nome === "Escritório da Compradora A")?.atuaPara).toBe(
      "Compradora A S.A.",
    );
    // A compradora não sai antes da equipe dela.
    const d = await obterNegocio(g, negocioId);
    const papelA = d!.empresas.find((e) => e.nome === "Compradora A S.A." && e.papel === "Compradora")!;
    expect(await removerEmpresaDoNegocio(g, negocioId, papelA.id)).toMatchObject({
      erro: "negocios.erros.compradoraComEquipe",
    });
  });

  it("com uma compradora só, a ligação é automática, inclusive para quem entrou antes dela", async () => {
    const g = acesso("gestor");
    const a = acesso("admin", true);
    const r = await criarNegocio(g, {
      codinome: "Projeto Simples",
      nomeInterno: "Bilateral",
      tipoOperacaoId: (await listarTiposDeOperacao(a)).find((t) => !t.comPercentual)!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas",
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-11-19",
    });
    if (!("id" in r)) throw new Error(r.erro);
    const esc = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Assessoria Financeira Ltda" });
    if (!("id" in esc)) throw new Error(esc.erro);
    // Entra antes de haver compradora: fica sem ligação...
    expect(
      await adicionarEmpresaAoNegocio(g, r.id, {
        empresaId: esc.id,
        papelId: await papel("advisor-compradora"),
      }),
    ).toEqual({ ok: true });
    // ...e é ligada sozinha quando a primeira compradora entra.
    await adicionarEmpresaAoNegocio(g, r.id, { empresaId: compradoraB, papelId: await papel("compradora") });
    const d = await obterNegocio(g, r.id);
    expect(d?.empresas.find((e) => e.nome === "Assessoria Financeira Ltda")?.atuaPara).toBe(
      "Compradora B S.A.",
    );
    const outro = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Banca Jurídica Ltda" });
    if (!("id" in outro)) throw new Error(outro.erro);
    await adicionarEmpresaAoNegocio(g, r.id, {
      empresaId: outro.id,
      papelId: await papel("escritorio-compradora"),
    });
    const d2 = await obterNegocio(g, r.id);
    expect(d2?.empresas.find((e) => e.nome === "Banca Jurídica Ltda")?.atuaPara).toBe("Compradora B S.A.");
  });
});

describe("andamento: funil, exclusividade, situação e histórico", () => {
  const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const linhaDe = async (empresaId: string) =>
    (
      await dono.query<{ id: string; situacao_funil: string }>(
        `select id, situacao_funil from deal_empresa where deal_id = $1 and empresa_id = $2 and situacao_funil is not null`,
        [negocioId, empresaId],
      )
    ).rows[0];

  it("escolher descarta as outras (se pedido); descartada perde o acesso e o recupera ao voltar", async () => {
    const g = acesso("gestor");
    const a = await linhaDe(compradoraA);
    expect(
      await alterarSituacaoNoFunil(g, negocioId, {
        dealEmpresaId: a.id,
        situacao: "escolhida",
        descartarOutras: true,
      }),
    ).toEqual({ ok: true });
    expect((await linhaDe(compradoraB)).situacao_funil).toBe("descartada");
    expect(
      await alterarSituacaoNoFunil(g, negocioId, { dealEmpresaId: a.id, situacao: "descartada" }),
    ).toEqual({ ok: true });
    await expect(obterNegocio(acesso("adva"), negocioId)).rejects.toBeInstanceOf(AcessoNegado);
    await alterarSituacaoNoFunil(g, negocioId, { dealEmpresaId: a.id, situacao: "escolhida" });
    expect((await obterNegocio(acesso("adva"), negocioId))?.nome).toBe("N-0001 Projeto Gadol");
  });

  it("exclusividade: avisos ao lado vendedor uma vez só; prorrogação recomeça os avisos", async () => {
    const g = acesso("gestor");
    expect(await definirExclusividade(g, negocioId, { inicio: hoje(), dias: "10" })).toEqual({ ok: true });
    const t = { id: tenantId, slug: `ng-${sufixo}` };
    await enviarAvisosDePrazo(t);
    const tipos = async (u: string) =>
      (
        await dono.query(
          `select tipo from notificacao where usuario_id = $1 and tipo like 'exclusividade%' order by tipo`,
          [u],
        )
      ).rows.map((r) => r.tipo);
    // Lado vendedor: início e o aviso de antecedência mais próximo (faltam 10 dias: o de 15).
    expect(await tipos(contas.gestor)).toEqual(["exclusividade_aviso", "exclusividade_inicio"]);
    await enviarAvisosDePrazo(t);
    expect(await tipos(contas.gestor)).toHaveLength(2); // sem repetir
    expect(await tipos(contas.adva)).toEqual([]); // lado comprador nunca
    expect(await definirExclusividade(g, negocioId, { inicio: hoje(), dias: "5" })).toMatchObject({
      erro: "negocios.erros.exclusividadeJaDefinida",
    });
    const fim = (await dono.query(`select exclusividade_fim from deal where id = $1`, [negocioId])).rows[0]
      .exclusividade_fim;
    expect(await prorrogarExclusividade(g, negocioId, { novoFim: "2020-01-01" })).toMatchObject({
      erro: "negocios.erros.prorrogacaoAntes",
    });
    expect(
      await prorrogarExclusividade(g, negocioId, { novoFim: "2099-12-31", motivo: "pedido da compradora" }),
    ).toEqual({
      ok: true,
    });
    const and = await andamentoDoNegocio(g, negocioId);
    expect(and?.exclusividade?.prorrogacoes).toHaveLength(1);
    expect(and?.exclusividade?.fim).toBe("2099-12-31");
    void fim;
  });

  it("concluído fica só para consulta; só administrador reabre; histórico respeita o lado", async () => {
    const g = acesso("gestor");
    expect(await alterarSituacaoDoNegocio(g, negocioId, { situacao: "encerrado" })).toMatchObject({
      erro: "negocios.erros.motivoObrigatorio",
    });
    expect(await alterarSituacaoDoNegocio(g, negocioId, { situacao: "concluido" })).toEqual({ ok: true });
    expect(
      await adicionarEmpresaAoNegocio(g, negocioId, {
        empresaId: compradoraB,
        papelId: await papel("compradora"),
      }),
    ).toMatchObject({ erro: "negocios.erros.negocioFechado" });
    expect((await obterNegocio(g, negocioId))?.podeEditar).toBe(false);
    expect(await alterarSituacaoDoNegocio(g, negocioId, { situacao: "andamento" })).toMatchObject({
      erro: "negocios.erros.soAdministradorReabre",
    });
    expect(
      await alterarSituacaoDoNegocio(acesso("admin", true), negocioId, { situacao: "andamento" }),
    ).toEqual({ ok: true });
    const n = await dono.query(
      `select count(*)::int n from notificacao where usuario_id = $1 and tipo = 'negocio_situacao'`,
      [contas.adva],
    );
    expect(n.rows[0].n).toBe(2);
    const historico = (await andamentoDoNegocio(g, negocioId))!.historico;
    // Identificadores dos detalhes viram o nome atual (empresaId → empresa).
    expect(historico.find((h) => h.tipo === "negocio.funil")?.parametros.empresa).toMatch(
      /S\.A\.|Ltda|[A-Z]/,
    );
    expect(historico.find((h) => h.tipo === "negocio.funil")?.parametros.empresa).not.toMatch(/registro/);
    const doVendedor = historico.map((h) => h.tipo);
    expect(doVendedor).toEqual(
      expect.arrayContaining(["negocio.funil", "negocio.exclusividade_definida", "negocio.situacao"]),
    );
    const doComprador = (await andamentoDoNegocio(acesso("adva"), negocioId))!.historico.map((h) => h.tipo);
    expect(doComprador).not.toContain("negocio.funil");
    expect(doComprador).toContain("negocio.situacao");
  });

  it("configurações: dias de aviso da exclusividade (administradores)", async () => {
    expect(await salvarDiasDeAviso(acesso("admin", true), "0")).toMatchObject({
      erro: "negocios.erros.diasDeAvisoInvalidos",
    });
    expect(await salvarDiasDeAviso(acesso("admin", true), "3, 10")).toEqual({ ok: true });
    expect(await obterDiasDeAviso(acesso("gestor"))).toEqual([10, 3]);
  });

  it("auditoria: consulta com filtros, só com a permissão; limpeza simulada exporta PDF e XLSX sem apagar", async () => {
    const { paginaDaAuditoria, opcoesDaAuditoria, exportarLimpezaDaAuditoria, retencaoDaAuditoria } =
      await import("./auditoria");
    const pedido = { pagina: 1, porPagina: 25, ordem: "ocorridoEm" as const, direcao: "desc" as const };
    const tudo = await paginaDaAuditoria(acesso("admin", true), {}, pedido);
    expect(tudo.total).toBeGreaterThan(0);
    const doNegocio = await paginaDaAuditoria(acesso("admin", true), { negocio: negocioId }, pedido);
    expect(doNegocio.itens.length).toBeGreaterThan(0);
    expect(doNegocio.itens.every((e) => e.alvoId === negocioId && e.negocio)).toBe(true);
    const deNegocios = await paginaDaAuditoria(acesso("admin", true), { assunto: "negocio" }, pedido);
    expect(deNegocios.itens.every((e) => e.tipo.startsWith("negocio."))).toBe(true);
    // Busca por termo (tipo, detalhes, pessoa ou negócio) e ordenação por coluna.
    const porTermo = await paginaDaAuditoria(acesso("admin", true), { busca: "NEGOCIO.CRIADO" }, pedido);
    expect(porTermo.total).toBeGreaterThan(0);
    expect(porTermo.itens.every((e) => e.tipo === "negocio.criado")).toBe(true);
    const nada = await paginaDaAuditoria(acesso("admin", true), { busca: "%_inexistente_%" }, pedido);
    expect(nada.total).toBe(0);
    const porTipo = await paginaDaAuditoria(
      acesso("admin", true),
      {},
      { ...pedido, ordem: "tipo", direcao: "asc" },
    );
    const tipos = porTipo.itens.map((e) => e.tipo);
    expect(tipos).toEqual([...tipos].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)));
    for (const ordem of ["ator", "sobre"] as const) {
      const p = await paginaDaAuditoria(acesso("admin", true), {}, { ...pedido, ordem });
      expect(p.total).toBe(tudo.total);
    }
    expect((await opcoesDaAuditoria(acesso("admin", true))).assuntos).toContain("negocio");
    expect((await retencaoDaAuditoria(acesso("admin", true))).meses).toBe(60);
    const pdf = await exportarLimpezaDaAuditoria(acesso("admin", true), "pdf");
    if ("erro" in pdf) throw new Error(pdf.erro);
    expect(Buffer.from(pdf.conteudo, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    const xlsx = await exportarLimpezaDaAuditoria(acesso("admin", true), "xlsx");
    if ("erro" in xlsx) throw new Error(xlsx.erro);
    expect(Buffer.from(xlsx.conteudo, "base64").subarray(0, 2).toString()).toBe("PK");
    expect((await paginaDaAuditoria(acesso("admin", true), {}, pedido)).total).toBeGreaterThanOrEqual(
      tudo.total,
    );
    await expect(exportarLimpezaDaAuditoria(acesso("gestor"), "pdf")).rejects.toThrow();
  });

  // Exportação do negócio na versão futura (desligada em 2026-11-30): volta quando for feita por completo.
  it.skip("exportação do negócio em PDF (simulada): só administradores, auditada", async () => {
    const { exportarNegocio } = await import("./exportacao-do-negocio");
    const r = await exportarNegocio(acesso("admin", true), negocioId);
    if ("erro" in r) throw new Error(r.erro);
    expect(Buffer.from(r.conteudo, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(r.nome).toMatch(/demonstracao.pdf$/);
    await expect(exportarNegocio(acesso("gestor"), negocioId)).rejects.toThrow();
  });

  it("configurações: dias do amarelo no semáforo dos prazos (administradores salvam, todos leem)", async () => {
    expect(await obterDiasDeAvisoDoPrazo(acesso("gestor"))).toBe(7);
    expect(await salvarDiasDeAvisoDoPrazo(acesso("admin", true), "0")).toMatchObject({
      erro: "negocios.erros.diasDeAvisoDoPrazoInvalidos",
    });
    expect(await salvarDiasDeAvisoDoPrazo(acesso("admin", true), "31")).toHaveProperty("erro");
    await expect(salvarDiasDeAvisoDoPrazo(acesso("gestor"), "5")).rejects.toThrow();
    expect(await salvarDiasDeAvisoDoPrazo(acesso("admin", true), "10")).toEqual({ ok: true });
    expect(await obterDiasDeAvisoDoPrazo(acesso("gestor"))).toBe(10);
    await salvarDiasDeAvisoDoPrazo(acesso("admin", true), "7");
  });
});

describe("permissão do funil de compradoras", () => {
  it("advogado do lado vendedor move o funil; o da compradora nem vê", async () => {
    const a = acesso("admin", true);
    const g = acesso("gestor");
    await criarConta("advv", "usuario-externo");
    const [{ id: contratante }] = (
      await dono.query(`select id from empresa where tenant_id = $1 and do_contratante`, [tenantId])
    ).rows as { id: string }[];
    const [{ id: contato }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
    ).rows as { id: string }[];
    await adicionarVinculo(a, {
      pessoaId: await pessoaDe("advv"),
      empresaId: contratante,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
    expect(
      await adicionarParticipante(g, negocioId, {
        pessoaId: await pessoaDe("advv"),
        perfilId: await perfilDeDeal("advogado"),
        empresaId: "",
        lado: "",
        prazo: "",
      }),
    ).toEqual({ ok: true });
    const funil = await funilDoNegocio(acesso("advv"), negocioId);
    expect(funil?.podeEditar).toBe(true);
    const b = funil!.cartoes.find((c) => c.nome === "Compradora B S.A.")!;
    expect(b.historico.length).toBeGreaterThan(0);
    expect(
      await alterarSituacaoNoFunil(acesso("advv"), negocioId, { dealEmpresaId: b.id, situacao: "proposta" }),
    ).toEqual({
      ok: true,
    });
    // Advogado da compradora (mesmo perfil, outro lado): sem funil.
    expect(await funilDoNegocio(acesso("adva"), negocioId)).toBeNull();
    await expect(
      alterarSituacaoNoFunil(acesso("adva"), negocioId, { dealEmpresaId: b.id, situacao: "descartada" }),
    ).rejects.toBeInstanceOf(AcessoNegado);
  });
});

describe("etapas do negócio", () => {
  it("copiadas do padrão; dependência só avisa; etapa principal; aviso de troca", async () => {
    const g = acesso("gestor");
    const r = await etapasDoNegocio(g, negocioId);
    expect(r?.etapas.map((e) => e.nome)).toEqual([
      "Prospecção",
      "Negociação informal",
      "Term Sheet",
      "Diligência",
      "QPA",
      "QPA → Closing",
      "Closing",
      "Pós-closing",
    ]);
    expect(r?.etapas.find((e) => e.nome === "Diligência")?.subetapas).toHaveLength(4);
    const id = (nome: string) => r!.etapas.find((e) => e.nome === nome)!.id;
    expect(await mudarSituacaoDaEtapa(g, negocioId, id("Negociação informal"), "andamento")).toEqual({
      aviso: "dependencia",
      etapa: "Prospecção",
    });
    expect(await mudarSituacaoDaEtapa(g, negocioId, id("Negociação informal"), "andamento", true)).toEqual({
      ok: true,
    });
    await mudarSituacaoDaEtapa(g, negocioId, id("Prospecção"), "andamento");
    const depois = await etapasDoNegocio(g, negocioId);
    expect(depois?.principal).toEqual({ nome: "Negociação informal", paralelas: 1 });
    expect(depois?.etapas.find((e) => e.nome === "Prospecção")?.inicioReal).not.toBeNull();
    const n = await dono.query(
      `select count(*)::int n from notificacao where usuario_id = $1 and tipo = 'negocio_etapa'`,
      [contas.adva],
    );
    expect(n.rows[0].n).toBe(1);
  });

  it("alcance só numa subetapa: vê só ela; incluir e remover etapas", async () => {
    const g = acesso("gestor");
    const r = await etapasDoNegocio(g, negocioId);
    const dil = r!.etapas.find((e) => e.nome === "Diligência")!;
    const juridica = dil.subetapas.find((s) => s.nome === "Diligência jurídica")!;
    await criarConta("audj", "usuario-externo");
    expect(
      await adicionarParticipante(g, negocioId, {
        pessoaId: await pessoaDe("audj"),
        perfilId: await perfilDeDeal("auditor"),
        empresaId: "",
        lado: "vendedor",
        prazo: "",
        alcance: "etapas",
        etapaIds: [juridica.id],
      }),
    ).toEqual({ ok: true });
    const visto = await etapasDoNegocio(acesso("audj"), negocioId);
    expect(visto?.etapas.map((e) => [e.nome, e.subetapas.map((s) => s.nome)])).toEqual([
      ["Diligência", ["Diligência jurídica"]],
    ]);
    await expect(
      editarEtapa(acesso("audj"), negocioId, juridica.id, {
        nome: "X",
        inicioPrevisto: "",
        fimPrevisto: "",
        inicioReal: "",
        fimReal: "",
        dependeDeId: "",
        observacoes: "",
      }),
    ).rejects.toBeInstanceOf(AcessoNegado);
    expect(await incluirEtapa(g, negocioId, { nome: "Assinatura" })).toEqual({ ok: true });
    const comNova = await etapasDoNegocio(g, negocioId);
    const nova = comNova!.etapas.find((e) => e.nome === "Assinatura")!;
    expect(await removerEtapa(g, negocioId, nova.id)).toEqual({ ok: true });
    const prospeccao = comNova!.etapas.find((e) => e.nome === "Prospecção")!;
    expect(await removerEtapa(g, negocioId, prospeccao.id)).toMatchObject({
      erro: "etapas.erros.soNaoIniciada",
    });
    // Arrastar: nova ordem das etapas principais (só com o conjunto completo das irmãs).
    const principais = (await etapasDoNegocio(g, negocioId))!.etapas.map((e) => e.id);
    const invertida = [...principais].reverse();
    expect(await reordenarEtapas(g, negocioId, null, invertida.slice(1))).toMatchObject({
      erro: "etapas.erros.ordemInvalida",
    });
    expect(await reordenarEtapas(g, negocioId, null, invertida)).toEqual({ ok: true });
    expect((await etapasDoNegocio(g, negocioId))!.etapas.map((e) => e.id)).toEqual(invertida);
    expect(await reordenarEtapas(g, negocioId, null, principais)).toEqual({ ok: true });
  });
});

describe("etapas padrão", () => {
  it("pós-closing com escala 20%; etapa criada por engano pode ser excluída", async () => {
    const a = acesso("admin", true);
    expect((await listarEtapasPadrao(a)).find((e) => e.nome === "Pós-closing")?.escala).toBe(20);
    expect(await salvarEtapaPadrao(a, { nome: "Diligência → QPA" })).toEqual({ ok: true });
    const criada = (await listarEtapasPadrao(a)).find((e) => e.nome === "Diligência → QPA")!;
    expect(await salvarEtapaPadrao(a, { id: criada.id, nome: criada.nome, escala: "3" })).toMatchObject({
      erro: "etapas.erros.escalaInvalida",
    });
    expect(await excluirEtapaPadrao(a, criada.id)).toEqual({ ok: true });
    expect((await listarEtapasPadrao(a)).some((e) => e.nome === "Diligência → QPA")).toBe(false);
    // Arrastar em Configurações: troca a ordem das principais e volta.
    const ids = (await listarEtapasPadrao(a)).map((e) => e.id);
    const trocada = [ids[1], ids[0], ...ids.slice(2)];
    expect(await reordenarEtapasPadrao(a, null, trocada)).toEqual({ ok: true });
    expect((await listarEtapasPadrao(a)).map((e) => e.id)).toEqual(trocada);
    expect(await reordenarEtapasPadrao(a, null, [ids[0]])).toMatchObject({
      erro: "etapas.erros.ordemInvalida",
    });
    expect(await reordenarEtapasPadrao(a, null, ids)).toEqual({ ok: true });
    // Nova escala no padrão vale nos negócios em que a etapa não foi ajustada à mão.
    const pos = (await listarEtapasPadrao(a)).find((e) => e.nome === "Pós-closing")!;
    expect(await salvarEtapaPadrao(a, { id: pos.id, nome: pos.nome, escala: "10" })).toEqual({ ok: true });
    const doNegocio = (await etapasDoNegocio(acesso("gestor"), negocioId))!.etapas.find(
      (e) => e.nome === "Pós-closing",
    );
    expect(doNegocio?.escala).toBe(10);
  });
});

describe("kanban de negócios", () => {
  it("cartão na coluna da etapa atual; mover conclui a atual e inicia a nova", async () => {
    const g = acesso("gestor");
    const q = await quadroDeNegocios(g, { situacao: "abertos" });
    const coluna = (nome: string) => q.colunas.find((c) => c.nome === nome)!.id;
    const cartao = q.cartoes.find((c) => c.id === negocioId)!;
    expect(cartao.colunaId).toBe(coluna("Negociação informal"));
    expect(cartao.podeMover).toBe(true);
    expect(cartao.funil?.escolhida).toEqual(["Compradora A S.A."]);
    expect(await moverNegocioParaEtapa(g, negocioId, coluna("Term Sheet"))).toEqual({ ok: true });
    const depois = await quadroDeNegocios(g, { situacao: "abertos" });
    expect(depois.cartoes.find((c) => c.id === negocioId)?.colunaId).toBe(coluna("Term Sheet"));
    const etapas = (await etapasDoNegocio(g, negocioId))!.etapas;
    expect(etapas.find((e) => e.nome === "Negociação informal")?.situacao).toBe("concluida");
    // Quem não pode editar etapas não move.
    await expect(moverNegocioParaEtapa(acesso("audj"), negocioId, coluna("QPA"))).rejects.toBeInstanceOf(
      AcessoNegado,
    );
  });
});

describe("etapas: proteção do lado comprador", () => {
  it("advogado da compradora não altera etapas, salvo com 'Alterar (lado comprador)' no perfil", async () => {
    const g = acesso("gestor");
    const r = await etapasDoNegocio(acesso("adva"), negocioId);
    expect(r?.podeIncluir).toBe(false);
    expect(r?.etapas.every((e) => !e.podeEditar)).toBe(true);
    const qpa = (await etapasDoNegocio(g, negocioId))!.etapas.find((e) => e.nome === "QPA")!;
    await expect(
      mudarSituacaoDaEtapa(acesso("adva"), negocioId, qpa.id, "andamento", true),
    ).rejects.toBeInstanceOf(AcessoNegado);
    await dono.query(
      `update perfil set matriz = jsonb_set(matriz, '{etapas}', '["ver","editar","alterarComprador"]'::jsonb)
       where tenant_id = $1 and padrao = 'advogado'`,
      [tenantId],
    );
    expect((await etapasDoNegocio(acesso("adva"), negocioId))?.etapas.some((e) => e.podeEditar)).toBe(true);
  });
});

describe("data room", () => {
  const enviar = async (
    nome: string,
    conteudo: Uint8Array,
    quem: string,
    dados: Record<string, unknown> = {},
  ) => {
    const r = await iniciarEnvio(acesso(quem), negocioId, {
      titulo: "Contrato social",
      etapaId: null,
      nomeArquivo: nome,
      tamanho: conteudo.length,
      perfis: [],
      usuarios: [],
      ...dados,
    });
    if (!("url" in r)) return r;
    const put = await fetch(r.url, {
      method: "PUT",
      body: Buffer.from(conteudo),
      headers: { "content-type": "application/octet-stream" },
    });
    expect(put.ok).toBe(true);
    const fim = await concluirEnvio(acesso(quem), r.versaoId);
    return "erro" in fim ? fim : { versaoId: r.versaoId };
  };

  it("versões, lista de acesso por versão, download e exclusão em 24 h", async () => {
    const pdf = pdfComTexto(["CONTRATO SOCIAL DE TESTE"]);
    const v1 = await enviar("contrato.pdf", pdf, "gestor");
    if (!("versaoId" in v1)) throw new Error(v1.erro);
    const doGestor = await dataRoomDoNegocio(acesso("gestor"), negocioId);
    const doc = doGestor!.documentos.find((d) => d.titulo === "Contrato social")!;
    expect(doc.versoes).toHaveLength(1);
    // Sem lista de acesso, outro participante do mesmo lado não vê.
    expect(
      (await dataRoomDoNegocio(acesso("advv"), negocioId))!.documentos.some((d) => d.id === doc.id),
    ).toBe(false);
    const v2 = await enviar("contrato-v2.pdf", pdf, "gestor", {
      documentoId: doc.id,
      usuarios: [contas.advv],
    });
    if (!("versaoId" in v2)) throw new Error(v2.erro);
    const doAdvv = (await dataRoomDoNegocio(acesso("advv"), negocioId))!.documentos.find(
      (d) => d.id === doc.id,
    )!;
    expect(doAdvv.versoes.map((v) => v.numero)).toEqual([2]);
    expect(await linkDeDownload(acesso("advv"), v2.versaoId)).toMatchObject({
      url: expect.stringContaining("http"),
    });
    expect(await excluirVersao(acesso("gestor"), v2.versaoId)).toMatchObject({
      erro: "documentos.erros.naoExcluivel",
    });
    expect(await excluirVersao(acesso("gestor"), v1.versaoId)).toEqual({ ok: true });
  });

  it("mesmas permissões do último documento enviado no negócio, com os nomes", async () => {
    const pdf = pdfComTexto(["PERMISSOES DO ULTIMO ENVIO"]);
    const advogado = await perfilDeDeal("advogado");
    const v = await enviar("ultimo.pdf", pdf, "gestor", {
      titulo: "Último enviado (fictício)",
      perfis: [advogado],
      usuarios: [contas.advv],
    });
    if (!("versaoId" in v)) throw new Error(v.erro);
    // Envio começado e não concluído não conta.
    await iniciarEnvio(acesso("gestor"), negocioId, {
      titulo: "Envio interrompido",
      etapaId: null,
      nomeArquivo: "x.pdf",
      tamanho: 10,
      perfis: [],
      usuarios: [],
      todos: true,
    });
    const u = await acessoDoUltimoEnvio(acesso("gestor"), negocioId);
    expect(u).toMatchObject({ titulo: "Último enviado (fictício)", numero: 1, todos: false });
    expect(u!.perfis.map((p) => p.id)).toEqual([advogado]);
    expect(u!.perfis[0].nome).toBeTruthy();
    expect(u!.usuarios.map((x) => x.id)).toEqual([contas.advv]);
    expect(u!.usuarios[0].nome).toBeTruthy();
    expect(await acessoDoUltimoEnvio(acesso("gestor"), "nao-e-uuid")).toBeNull();
  });

  it("assinatura eletrônica (ADR-0024): token criptografado, envio, aviso automático e PDF assinado", async () => {
    const pedidos: { url: string; metodo: string; corpo: string; autorizacao: string }[] = [];
    usarBuscaDaPlataforma((async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const h = new Headers(init?.headers);
      pedidos.push({
        url: u,
        metodo: init?.method ?? "GET",
        corpo: String(init?.body ?? ""),
        autorizacao: h.get("authorization") ?? "",
      });
      const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
      if (u.endsWith("/docs/?page=1")) return json([]);
      if (u.endsWith("/docs/") && init?.method === "POST")
        return json({
          token: "doc-teste-123",
          status: "pending",
          signers: [
            {
              name: "Signatária",
              email: "sig@exemplo.test",
              status: "new",
              sign_url: "https://exemplo.test/assinar/1",
            },
          ],
        });
      if (u.endsWith("/docs/doc-teste-123/"))
        return json({
          token: "doc-teste-123",
          status: "signed",
          signed_file: "https://exemplo.test/assinado.pdf",
          signers: [
            {
              name: "Signatária",
              email: "sig@exemplo.test",
              status: "signed",
              signed_at: "2026-11-29T12:00:00Z",
            },
          ],
        });
      return new Response(null, { status: 404 });
    }) as typeof fetch);
    try {
      const adm = acesso("admin", true);
      expect(
        await salvarConfiguracaoDaAssinatura(adm, { plataforma: "zapsign", ambiente: "teste", token: "" }),
      ).toEqual({
        erro: "assinatura.erros.tokenObrigatorio",
      });
      expect(
        await salvarConfiguracaoDaAssinatura(adm, {
          plataforma: "zapsign",
          ambiente: "teste",
          token: "tok-fake-123",
        }),
      ).toEqual({ ok: true });
      const cfg = await configuracaoDaAssinatura(adm);
      expect(cfg).toMatchObject({ plataforma: "zapsign", ambiente: "teste", tokenConfigurado: true });
      expect(JSON.stringify(cfg)).not.toContain("tok-fake-123");
      const gravado = (await dono.query(`select assinatura_token from tenant where id = $1`, [tenantId]))
        .rows[0];
      expect(gravado.assinatura_token).not.toContain("tok-fake-123");

      const v = await enviar("para-assinar.pdf", pdfComTexto(["MINUTA PARA ASSINAR"]), "gestor", {
        titulo: "Minuta",
      });
      if (!("versaoId" in v)) throw new Error(v.erro);
      expect(
        await enviarParaAssinatura(acesso("gestor"), v.versaoId, [{ nome: "x", email: "nao-e-email" }]),
      ).toEqual({
        erro: "assinatura.erros.signatariosInvalidos",
      });
      const envio = await enviarParaAssinatura(acesso("gestor"), v.versaoId, [
        { nome: "Signatária", email: "sig@exemplo.test" },
      ]);
      expect(envio).toMatchObject({ id: expect.any(String) });
      const post = pedidos.find((p) => p.metodo === "POST")!;
      expect(post.autorizacao).toBe("Bearer tok-fake-123");
      expect(post.url).toContain("sandbox.api.zapsign.com.br");
      expect(JSON.parse(post.corpo)).toMatchObject({
        name: "Minuta (v1)",
        signers: [{ email: "sig@exemplo.test" }],
      });

      const cand = await candidatosASignatario(acesso("gestor"), v.versaoId);
      if ("erro" in cand) throw new Error(cand.erro);
      expect(cand.candidatos[0]).toMatchObject({ nome: "gestor", usuario: true, veDocumento: true });
      let lista = await assinaturasDaVersao(acesso("gestor"), v.versaoId);
      expect(lista).toMatchObject({
        configurada: true,
        podeEnviar: true,
        assinaturas: [{ situacao: "pendente" }],
      });
      // Aviso automático: só o identificador importa; a situação vem da consulta à plataforma.
      await receberAvisoDaPlataforma(`ng-${sufixo}`, { token: "doc-teste-123", status: "qualquer coisa" });
      lista = await assinaturasDaVersao(acesso("gestor"), v.versaoId);
      expect(lista).toMatchObject({ assinaturas: [{ situacao: "assinado" }] });
      const id = "assinaturas" in lista ? lista.assinaturas[0].id : "";
      expect(await linkDoArquivoAssinado(acesso("gestor"), id)).toEqual({
        url: "https://exemplo.test/assinado.pdf",
      });
      expect(await cancelarAssinatura(acesso("gestor"), id)).toEqual({
        erro: "assinatura.erros.naoPendente",
      });
    } finally {
      usarBuscaDaPlataforma(undefined);
      await dono.query(
        `update tenant set assinatura_plataforma = null, assinatura_ambiente = null, assinatura_token = null where id = $1`,
        [tenantId],
      );
    }
  });

  it("recusa formato falso e bloqueia vírus (EICAR); alcance por etapa limita onde enviar", async () => {
    expect(await enviar("falso.pdf", new TextEncoder().encode("isto não é um PDF"), "gestor")).toMatchObject({
      erro: "documentos.erros.formato",
    });
    const eicar = new TextEncoder().encode(
      "X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
    );
    expect(await enviar("teste.txt", eicar, "gestor", { titulo: "Vírus" })).toMatchObject({
      erro: "documentos.erros.bloqueado",
    });
    const juridica = (await etapasDoNegocio(acesso("audj"), negocioId))!.etapas[0].subetapas[0];
    const ok = await enviar("relatorio.pdf", pdfComTexto(["RELATÓRIO"]), "audj", {
      titulo: "Relatório jurídico",
      etapaId: juridica.id,
    });
    expect(ok).toMatchObject({ versaoId: expect.any(String) });
    await expect(enviar("geral.pdf", pdfComTexto(["X"]), "audj", { titulo: "Geral" })).rejects.toBeInstanceOf(
      AcessoNegado,
    );
  });
});

describe("tarefas", () => {
  it("responsável por perfil só do mesmo lado; checklist; concluir registra quem; lembrete; sem responsável ao remover", async () => {
    const g = acesso("gestor");
    const amanha = new Date(Date.now() + 86_400_000).toLocaleDateString("sv-SE", {
      timeZone: "America/Sao_Paulo",
    });
    const advogado = await perfilDeDeal("advogado");
    const r = await criarTarefa(g, negocioId, {
      titulo: "Revisar minuta do QPA",
      descricao: "",
      etapaId: "",
      prioridade: "alta",
      prazo: amanha,
      perfis: [advogado],
      checklist: ["Revisar cláusulas", "Enviar comentários"],
    });
    if (!("id" in r)) throw new Error(r.erro);
    const doAdvv = (await tarefasDoNegocio(acesso("advv"), negocioId))!.tarefas.find((x) => x.id === r.id)!;
    expect(doAdvv.souResponsavel).toBe(true);
    // O advogado da compradora tem o mesmo perfil, mas a tarefa é do lado vendedor.
    expect((await tarefasDoNegocio(acesso("adva"), negocioId))!.tarefas.some((x) => x.id === r.id)).toBe(
      false,
    );
    expect(await marcarItem(acesso("advv"), doAdvv.checklist[0].id, true)).toEqual({ ok: true });
    expect(await mudarSituacaoDaTarefa(acesso("advv"), r.id, "concluida")).toEqual({ ok: true });
    const concluida = (await tarefasDoNegocio(g, negocioId))!.tarefas.find((x) => x.id === r.id)!;
    expect(concluida.concluidaPor).toBe("advv");
    expect(concluida.checklist.map((i) => i.feito)).toEqual([true, false]);
    // Lembrete: tarefa aberta com prazo amanhã, responsável advv (antecedência padrão 2 e 0 dias).
    const r2 = await criarTarefa(g, negocioId, {
      titulo: "Enviar certidões",
      descricao: "",
      etapaId: "",
      prioridade: "normal",
      prazo: amanha,
      usuarios: [contas.advv],
    });
    if (!("id" in r2)) throw new Error(r2.erro);
    await enviarAvisosDePrazo({ id: tenantId, slug: `ng-${sufixo}` });
    const lembretes = async (u: string) =>
      (
        await dono.query(
          `select count(*)::int n from notificacao where usuario_id = $1 and tipo = 'tarefa_prazo'`,
          [u],
        )
      ).rows[0].n;
    expect(await lembretes(contas.advv)).toBe(1);
    expect(await lembretes(contas.adva)).toBe(0);
    // Removido do negócio, deixa de ser responsável: a tarefa fica "sem responsável".
    const part = (await obterNegocio(g, negocioId))!.participantes.find((p) => p.nome === "advv")!;
    expect(await removerParticipante(g, negocioId, part.id)).toEqual({ ok: true });
    expect((await tarefasDoNegocio(g, negocioId))!.tarefas.find((x) => x.id === r2.id)?.semResponsavel).toBe(
      true,
    );
  });
});

describe("tela principal", () => {
  it("números, meus negócios, prazos (tarefas e exclusividade) e negócios por etapa", async () => {
    const g = acesso("gestor");
    const amanha = new Date(Date.now() + 86_400_000).toLocaleDateString("sv-SE", {
      timeZone: "America/Sao_Paulo",
    });
    await criarTarefa(g, negocioId, {
      titulo: "Ligar para a compradora",
      descricao: "",
      etapaId: "",
      prioridade: "normal",
      prazo: amanha,
      usuarios: [contas.gestor],
    });
    const p = await painelDoUsuario(g);
    expect(p.numeros.negocios).toBeGreaterThanOrEqual(1);
    expect(p.numeros.minhasTarefas).toBeGreaterThanOrEqual(1);
    expect(p.negocios.map((n) => n.nome)).toContain("N-0001 Projeto Gadol");
    expect(p.prazos.some((z) => z.tipo === "tarefa" && z.texto === "Ligar para a compradora")).toBe(true);
    expect(p.porEtapa.reduce((s, e) => s + e.total, 0)).toBe(p.numeros.negocios);
    // Quem não participa de negócio nenhum vê o painel vazio.
    expect((await painelDoUsuario(acesso("curioso"))).numeros.negocios).toBe(0);
  });
});

describe("IA externa, etapa 1 (ADR-0023)", () => {
  it("desligada no tenant: não chama a IA", async () => {
    let chamou = false;
    const r = await perguntarComIa(acesso("gestor"), "quem coordena o Gadol?", {
      chamar: async () => {
        chamou = true;
        throw new Error("não deveria chamar");
      },
    });
    expect(r).toEqual({ semIa: "desligada" });
    expect(chamou).toBe(false);
  });

  it("ligada: só apelidos e campos permitidos saem; os nomes voltam na resposta", async () => {
    await dono.query(`update tenant set ia_externa = true where id = $1`, [tenantId]);
    const enviados: string[] = [];
    let rodada = 0;
    const r = await perguntarComIa(
      acesso("gestor"),
      "Quem coordena o Gadol? Meu CPF é 123.456.789-09 e o e-mail gestor@exemplo.test",
      {
        ignorarLimite: true,
        chamar: async (p) => {
          enviados.push(JSON.stringify(p.messages));
          rodada++;
          if (rodada === 1)
            return {
              stop_reason: "tool_use",
              content: [{ type: "tool_use", id: "t1", name: "negocios_em_aberto", input: {} }],
            } as never;
          return {
            stop_reason: "end_turn",
            content: [{ type: "text", text: "O [Pessoa 1] coordena o Projeto Gadol.", citations: null }],
          } as never;
        },
      },
    );
    await dono.query(`update tenant set ia_externa = false where id = $1`, [tenantId]);
    // A pergunta sai sem CPF e e-mail; o resultado da consulta, com apelidos e sem o nome interno.
    expect(enviados[0]).not.toContain("123.456.789-09");
    expect(enviados[0]).not.toContain("gestor@exemplo.test");
    expect(enviados[1]).toContain("Projeto Gadol");
    expect(enviados[1]).toContain("[Pessoa 1]");
    expect(enviados[1]).not.toContain('\\"gestor\\"');
    expect(enviados[1]).not.toContain("Venda da Vendedora Exemplo");
    expect(enviados[1]).not.toContain("Vendedora Exemplo Ltda");
    expect(r).toMatchObject({
      texto: "O gestor coordena o Projeto Gadol.",
      ferramentas: ["negocios_em_aberto"],
    });
    expect("negocios" in r && r.negocios.map((n) => n.id)).toEqual([negocioId]);
  });

  it("IA sob demanda: resposta local primeiro; só o clique em Melhorar chama a IA e grava consumo", async () => {
    const g = acesso("gestor");
    const usosDoAssistente = async () =>
      (
        await dono.query(
          `select count(*)::int n from uso_da_ia where tenant_id = $1 and funcionalidade = 'assistente'`,
          [tenantId],
        )
      ).rows[0].n as number;
    let chamou = 0;
    const chamar: ChamadaDaIa = async () => {
      chamou++;
      return {
        stop_reason: "end_turn",
        model: "claude-opus-5-5",
        usage: { input_tokens: 500, output_tokens: 80 },
        content: [{ type: "text", text: "O Projeto Gadol está em andamento.", citations: null }],
      } as never;
    };
    // IA desligada: resposta local, sem o botão.
    const desligada = await responderPergunta(g, "Quais negócios estão atrasados?");
    if ("erro" in desligada) throw new Error(desligada.erro);
    expect(desligada).toMatchObject({ motor: "local", podeMelhorar: false });

    const antes = await usosDoAssistente();
    await dono.query(`update tenant set ia_externa = true where id = $1`, [tenantId]);
    // Chave simulada só para "IA ativa"; a IA real nunca é chamada (o cliente simulado é injetado).
    vi.stubEnv("ANTHROPIC_API_KEY", "chave-simulada-dos-testes");
    try {
      // Pergunta sem clicar: resposta local com o botão; nada vai à IA nem ao consumo.
      const local = await responderPergunta(g, "Como está o Gadol?");
      if ("erro" in local) throw new Error(local.erro);
      expect(local).toMatchObject({ motor: "local", tipo: "negocio", podeMelhorar: true });
      expect(chamou).toBe(0);
      expect(await usosDoAssistente()).toBe(antes);

      // Clique em "Melhorar resposta com IA": chama a IA e grava o consumo.
      const ia = await melhorarRespostaComIa(g, "Como está o Gadol?", { chamar, ignorarLimite: true });
      expect(ia).toMatchObject({ motor: "ia", tipo: "ia", texto: "O Projeto Gadol está em andamento." });
      expect(chamou).toBe(1);
      expect(await usosDoAssistente()).toBe(antes + 1);

      // IA falhou: devolve o motivo (a tela mantém a resposta local, com aviso).
      const falha = await melhorarRespostaComIa(g, "Como está o Gadol?", {
        ignorarLimite: true,
        chamar: async () => {
          throw new Error("fora do ar");
        },
      });
      expect(falha).toEqual({ semIa: "falha" });
    } finally {
      vi.unstubAllEnvs();
      await dono.query(`update tenant set ia_externa = false where id = $1`, [tenantId]);
    }
    // Desligada no tenant: Melhorar não chama a IA.
    expect(await melhorarRespostaComIa(g, "Como está o Gadol?", { chamar })).toEqual({ semIa: "desligada" });
    expect(chamou).toBe(1);
    // Auditoria sem o texto da pergunta nem da resposta.
    const { rows: eventos } = await dono.query(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'assistente.pergunta'`,
      [tenantId],
    );
    expect(eventos.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(eventos)).not.toMatch(/Gadol est|atrasados\?/);
  });
});

describe("administrador dentro do negócio", () => {
  it("vê e envia documentos e vê as tarefas, mesmo sem participar", async () => {
    const dr = await dataRoomDoNegocio(acesso("admin", true), negocioId);
    expect(dr?.destinos.length).toBeGreaterThan(0);
    expect(dr?.documentos.some((d) => d.titulo === "Relatório jurídico")).toBe(true);
    expect(dr?.etapas.length).toBeGreaterThan(8);
    const tarefas = await tarefasDoNegocio(acesso("admin", true), negocioId);
    expect(tarefas?.etapas.map((e) => e.nome)).toContain("Diligência › Diligência jurídica");
  });
});

describe("data room: quem vê", () => {
  it("todos os participantes (os dois lados) e liberar depois com 'Alterar quem vê'", async () => {
    const g = acesso("gestor");
    const pdf = pdfComTexto(["QPA ASSINADO"]);
    const r = await iniciarEnvio(g, negocioId, {
      titulo: "QPA assinado",
      etapaId: null,
      nomeArquivo: "qpa.pdf",
      tamanho: pdf.length,
      perfis: [],
      usuarios: [],
      todos: true,
    });
    if (!("url" in r)) throw new Error(r.erro);
    await fetch(r.url, {
      method: "PUT",
      body: Buffer.from(pdf),
      headers: { "content-type": "application/octet-stream" },
    });
    expect(await concluirEnvio(g, r.versaoId)).toEqual({ ok: true });
    const veAdva = async () =>
      (await dataRoomDoNegocio(acesso("adva"), negocioId))!.documentos.some(
        (d) => d.titulo === "QPA assinado",
      );
    expect(await veAdva()).toBe(false); // espera a aprovação
    await aprovarLiberacao(r.versaoId);
    expect(await veAdva()).toBe(true); // lado comprador vê
    expect(await alterarAcessoDaVersao(g, r.versaoId, { todos: false, perfis: [], usuarios: [] })).toEqual({
      ok: true,
    });
    expect(await veAdva()).toBe(false);
    expect(
      await alterarAcessoDaVersao(g, r.versaoId, { todos: false, perfis: [], usuarios: [contas.adva] }),
    ).toEqual({
      ok: true,
    });
    // "Todos" aprovado cobre a pessoa do outro lado (já estava liberado a ela).
    expect(await veAdva()).toBe(true); // liberado à pessoa do outro lado
    // Só quem enviou (ou administrador) altera.
    await expect(
      alterarAcessoDaVersao(acesso("adva"), r.versaoId, { todos: true, perfis: [], usuarios: [] }),
    ).rejects.toBeInstanceOf(AcessoNegado);
  });
});

describe("mensageria", () => {
  const geral = { tipo: "deal" as const, id: null };

  it("canais por lado: compradoras nunca veem os canais umas das outras", async () => {
    const a = acesso("admin", true);
    const g = acesso("gestor");
    await criarConta("compb2", "usuario-externo");
    const [{ id: contato }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
    ).rows as { id: string }[];
    await adicionarVinculo(a, {
      pessoaId: await pessoaDe("compb2"),
      empresaId: compradoraB,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
    expect(
      await adicionarParticipante(g, negocioId, {
        pessoaId: await pessoaDe("compb2"),
        perfilId: await perfilDeDeal("representante"),
        empresaId: "",
        lado: "",
        prazo: "",
      }),
    ).toEqual({ ok: true });
    const canais = async (nome: string) =>
      (await obterConversa(acesso(nome), negocioId, geral))!.canais.map((c) => c.id).sort();
    expect(await canais("gestor")).toEqual(
      ["entre:" + compradoraA, "entre:" + compradoraB, "vendedor"].sort(),
    );
    expect(await canais("adva")).toEqual(["entre:" + compradoraA, "equipe:" + compradoraA].sort());
    expect(await canais("compb2")).toEqual(["entre:" + compradoraB, "equipe:" + compradoraB].sort());
  });

  it("envia, menciona só quem está no canal, conta não lidas e é imutável", async () => {
    const g = acesso("gestor");
    const canalB = "entre:" + compradoraB;
    const r = await enviarMensagem(g, negocioId, geral, canalB, {
      texto: "Favor enviar a proposta revisada",
      mencoes: [contas.compb2, contas.adva],
    });
    if (!("id" in r)) throw new Error(r.erro);
    const [m] = (await dono.query(`select mencoes from mensagem where id = $1`, [r.id])).rows;
    expect(m.mencoes).toEqual([contas.compb2]); // adva não está no canal da Compradora B
    const avisos = await dono.query(
      `select tipo from notificacao where usuario_id = $1 and tipo = 'mensagem_mencao'`,
      [contas.compb2],
    );
    expect(avisos.rowCount).toBe(1);
    // A equipe da Compradora A não vê nem escreve no canal da B.
    const vistoA = await obterConversa(acesso("adva"), negocioId, geral, canalB);
    expect(vistoA?.canal).not.toBe(canalB);
    expect(vistoA?.mensagens.some((x) => x.id === r.id)).toBe(false);
    expect(await enviarMensagem(acesso("adva"), negocioId, geral, canalB, { texto: "oi" })).toMatchObject({
      erro: "mensagens.erros.naoEncontrada",
    });
    expect((await minhasMensagens(acesso("adva"))).conversas.some((c) => c.canal.id === canalB)).toBe(false);
    // Não lidas da Compradora B: some ao abrir a conversa.
    expect((await minhasMensagens(acesso("compb2"))).naoLidas).toBe(1);
    const aberta = await obterConversa(acesso("compb2"), negocioId, geral, canalB);
    expect(aberta?.mensagens.map((x) => x.texto)).toEqual(["Favor enviar a proposta revisada"]);
    expect((await minhasMensagens(acesso("compb2"))).naoLidas).toBe(0);
    // Imutável: o banco recusa editar o texto (só a ligação com tarefa muda).
    await expect(
      comTenant(tenantId, (tx) => tx.update(mensagem).set({ texto: "editado" }).where(eq(mensagem.id, r.id))),
    ).rejects.toThrow();
    const lista = await conversasDoNegocio(g, negocioId);
    expect(lista?.[0]).toMatchObject({ alvo: geral, total: 1 });
  });

  it("marca como tarefa uma vez; resumo por e-mail com as não lidas", async () => {
    const g = acesso("gestor");
    const canalA = "entre:" + compradoraA;
    const r = await enviarMensagem(g, negocioId, geral, canalA, {
      texto: "Revisar a cláusula 7\nDetalhes...",
    });
    if (!("id" in r)) throw new Error(r.erro);
    const t = await mensagemParaTarefa(g, r.id);
    if (!("tarefaId" in t)) throw new Error(t.erro);
    const [tarefa] = (await dono.query(`select titulo from tarefa where id = $1`, [t.tarefaId])).rows;
    expect(tarefa.titulo).toBe("Revisar a cláusula 7");
    expect(await mensagemParaTarefa(g, r.id)).toMatchObject({ erro: "mensagens.erros.jaVirouTarefa" });
    await dono.query(`update vinculo_tenant set resumo_mensagens_em = null where tenant_id = $1`, [tenantId]);
    expect(await enviarResumosDeMensagens()).toBeGreaterThanOrEqual(1); // adva tem não lida
    const [v] = (
      await dono.query(`select resumo_mensagens_em from vinculo_tenant where usuario_id = $1`, [contas.adva])
    ).rows;
    expect(v.resumo_mensagens_em).not.toBeNull();
    expect(await excluirNegocio(acesso("admin", true), negocioId)).toMatchObject({
      erro: "negocios.erros.temConteudo",
    });
  });

  it("enviar também por e-mail: permissão própria, sigilo entre compradoras e aviso sem o texto", async () => {
    const g = acesso("gestor"); // Coordenador: tem "Mensagens × enviar por e-mail" por padrão
    const canalB = "entre:" + compradoraB;
    const total = async () =>
      Number((await dono.query(`select count(*) n from mensagem where deal_id = $1`, [negocioId])).rows[0].n);
    // Sem a permissão nova (Representante): a opção some e o serviço recusa sem gravar nada.
    expect((await obterConversa(acesso("compb2"), negocioId, geral, canalB))?.podeEnviarPorEmail).toBe(false);
    expect((await obterConversa(g, negocioId, geral, canalB))?.podeEnviarPorEmail).toBe(true);
    const antes = await total();
    expect(
      await enviarMensagem(acesso("compb2"), negocioId, geral, canalB, { texto: "Sigilosa", porEmail: true }),
    ).toMatchObject({ erro: "mensagens.erros.semPermissaoEmail" });
    expect(await total()).toBe(antes);
    const negada = await dono.query(
      `select 1 from evento_auditoria where tipo = 'acesso.negado' and ator_id = $1
         and detalhes->>'acao' = 'enviarEmail'`,
      [contas.compb2],
    );
    expect(negada.rowCount).toBe(1);
    // Sem pedir e-mail, nada sai (fora menções).
    emails.length = 0;
    const sem = await enviarMensagem(g, negocioId, geral, canalB, { texto: "Só no sistema" });
    if (!("id" in sem)) throw new Error(sem.erro);
    expect(emails).toHaveLength(0);
    // Com e-mail: só quem vê o canal da Compradora B; quem desligou os e-mails não recebe.
    const doCanal = (await obterConversa(g, negocioId, geral, canalB))!.pessoas.map((p) => p.id);
    expect(doCanal).toContain(contas.compb2);
    expect(doCanal).not.toContain(contas.adva);
    const desligado = doCanal.find((id) => id !== contas.compb2);
    if (desligado)
      await dono.query(`update vinculo_tenant set resumo_mensagens = false where usuario_id = $1`, [
        desligado,
      ]);
    const r = await enviarMensagem(g, negocioId, geral, canalB, {
      texto: "Texto confidencial da proposta 123",
      porEmail: true,
    });
    if (!("id" in r)) throw new Error(r.erro);
    const emailDe = async (id: string) =>
      (await dono.query<{ email: string }>(`select email from usuario where id = $1`, [id])).rows[0].email;
    const esperados = await Promise.all(doCanal.filter((id) => id !== desligado).map(emailDe));
    expect(emails.map((e) => e.para).sort()).toEqual(esperados.sort());
    expect(emails.map((e) => e.para)).not.toContain(await emailDe(contas.adva));
    for (const e of emails) {
      expect(`${e.assunto} ${e.texto} ${e.html ?? ""}`).not.toContain("confidencial");
      expect(e.assunto).toContain("gestor");
      expect(e.texto).toContain(`/negocios/${negocioId}?aba=mensagens`);
      expect(e.texto).toContain("Geral do negócio");
    }
    const [aud] = (
      await dono.query(
        `select detalhes from evento_auditoria where tipo = 'mensagem.aviso_por_email' and alvo_id = $1`,
        [negocioId],
      )
    ).rows;
    expect(aud.detalhes).toMatchObject({ destinatarios: esperados.length, canal: canalB });
    expect(JSON.stringify(aud.detalhes)).not.toContain("confidencial");
    if (desligado)
      await dono.query(`update vinculo_tenant set resumo_mensagens = true where usuario_id = $1`, [
        desligado,
      ]);
  });
});

describe("tarefas: sigilo entre compradoras", () => {
  it("tarefa da equipe da Compradora A não aparece para a Compradora B, nem por perfil", async () => {
    const representante = await perfilDeDeal("representante");
    const r = await criarTarefa(acesso("adva"), negocioId, {
      titulo: "Tarefa interna da Compradora A",
      descricao: "",
      etapaId: "",
      prazo: "",
      perfis: [representante],
    });
    if (!("id" in r)) throw new Error(r.erro);
    const [t] = (await dono.query(`select compradora_id from tarefa where id = $1`, [r.id])).rows;
    expect(t.compradora_id).toBe(compradoraA);
    const deB = await tarefasDoNegocio(acesso("compb2"), negocioId);
    expect(deB?.tarefas.some((x) => x.id === r.id)).toBe(false);
    expect(deB?.opcoes.usuarios.some((u) => u.id === contas.adva)).toBe(false);
    const deA = await tarefasDoNegocio(acesso("adva"), negocioId);
    expect(deA?.tarefas.some((x) => x.id === r.id)).toBe(true);
    expect(deA?.opcoes.usuarios.some((u) => u.id === contas.compb2)).toBe(false);
    expect((await tarefasDoNegocio(acesso("gestor"), negocioId))?.tarefas.some((x) => x.id === r.id)).toBe(
      false,
    );
  });
});

describe("data room: sigilo entre lados e compradoras", () => {
  it("acesso por perfil fica no grupo de quem enviou; listas sem as outras compradoras", async () => {
    const g = acesso("gestor");
    const adm = acesso("admin", true);
    // Advogado do lado vendedor (o "advv" saiu do negócio no teste de tarefas).
    await criarConta("advv2", "usuario-externo");
    const [{ id: contratante }] = (
      await dono.query(`select id from empresa where tenant_id = $1 and do_contratante`, [tenantId])
    ).rows as { id: string }[];
    const [{ id: contato }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
    ).rows as { id: string }[];
    await adicionarVinculo(adm, {
      pessoaId: await pessoaDe("advv2"),
      empresaId: contratante,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
    await adicionarParticipante(g, negocioId, {
      pessoaId: await pessoaDe("advv2"),
      perfilId: await perfilDeDeal("advogado"),
      empresaId: "",
      lado: "",
      prazo: "",
    });
    const pdf = pdfComTexto(["MEMORANDO INTERNO"]);
    const r = await iniciarEnvio(g, negocioId, {
      titulo: "Memorando dos advogados",
      etapaId: null,
      nomeArquivo: "memo.pdf",
      tamanho: pdf.length,
      perfis: [await perfilDeDeal("advogado")],
      usuarios: [],
    });
    if (!("url" in r)) throw new Error(r.erro);
    await fetch(r.url, {
      method: "PUT",
      body: Buffer.from(pdf),
      headers: { "content-type": "application/octet-stream" },
    });
    expect(await concluirEnvio(g, r.versaoId)).toEqual({ ok: true });
    const ve = async (nome: string) =>
      (await dataRoomDoNegocio(acesso(nome), negocioId))!.documentos.some(
        (d) => d.titulo === "Memorando dos advogados",
      );
    expect(await ve("advv2")).toBe(true); // advogado do lado vendedor
    expect(await ve("adva")).toBe(false); // advogado da compradora: mesmo perfil, outro lado
    const deA = await dataRoomDoNegocio(acesso("adva"), negocioId);
    expect(deA!.opcoesDeAcesso.usuarios.some((u) => u.id === contas.compb2)).toBe(false);
    expect(deA!.meuLado).not.toContain(contas.compb2);
    const deB = await dataRoomDoNegocio(acesso("compb2"), negocioId);
    expect(deB!.opcoesDeAcesso.usuarios.some((u) => u.id === contas.adva)).toBe(false);
  });
});

describe("busca de documentos", () => {
  it("acha pelo nome e pelo conteúdo, sem acentos, só o que a pessoa vê", async () => {
    const achou = async (nome: string, termo: string) => {
      const r = await buscarDocumentos(acesso(nome), { termo });
      if ("erro" in r) throw new Error(r.erro);
      return r.resultados.find((x) => x.titulo === "Memorando dos advogados");
    };
    const conteudo = await achou("advv2", "memorando interno");
    expect(conteudo?.noConteudo).toBe(true);
    expect(conteudo?.trecho).toContain("«");
    expect((await achou("advv2", "ADVOGADOS"))?.noNome).toBe(true);
    expect(await achou("advv2", "memorándo")).toBeDefined(); // acento não atrapalha
    expect(await achou("adva", "memorando interno")).toBeUndefined(); // outro lado não vê
    const noNegocio = await buscarDocumentos(acesso("advv2"), { termo: "memorando", dealId: negocioId });
    expect("resultados" in noNegocio && noNegocio.resultados.length).toBeGreaterThan(0);
    expect(await buscarDocumentos(acesso("advv2"), { termo: "m" })).toMatchObject({
      erro: "busca.erros.termoCurto",
    });
  });
});

describe("busca por assunto (ADR-0031)", () => {
  // Gerador falso (o modelo real não é baixado nos testes): cada grupo de palavras
  // de mesmo sentido acende uma dimensão, então "concorrência" e "ramo" se parecem.
  const grupos = [/concorr|ramo|atuar/i, /pagament|parcela/i, /memorando|interno/i];
  const falso = async (textos: string[]) =>
    textos.map((t) => {
      const v: number[] = grupos.map((g): number => (g.test(t) ? 1 : 0)).concat([0.01]);
      const n = Math.hypot(...v);
      return [...v.map((x) => x / n), ...new Array(DIMENSOES - v.length).fill(0)];
    });
  beforeAll(() => definirGeradorDeEmbeddings(falso));
  afterAll(() => definirGeradorDeEmbeddings(null));

  it("acha pelo sentido sem a palavra exata, mostra o trecho e só devolve versões visíveis", async () => {
    const versoes = await dono.query<{ id: string }>(
      `select v.id from documento_versao v join documento d on d.id = v.documento_id
       where d.titulo = 'Memorando dos advogados' and d.tenant_id = $1`,
      [tenantId],
    );
    expect(versoes.rows).toHaveLength(1);
    expect(await indexarVetoresDaVersao(tenantId, versoes.rows[0].id)).toBe("gravados");
    // Idempotente: rodar de novo troca os trechos, sem duplicar.
    await indexarVetoresDaVersao(tenantId, versoes.rows[0].id);
    const qtd = await dono.query<{ n: string }>(
      `select count(*) as n from documento_trecho where versao_id = $1`,
      [versoes.rows[0].id],
    );
    expect(Number(qtd.rows[0].n)).toBe(1);

    const por = async (nome: string, termo: string) => {
      const r = await buscarDocumentos(acesso(nome), { termo, modo: "assunto" });
      if ("erro" in r) throw new Error(r.erro);
      return r.resultados.find((x) => x.titulo === "Memorando dos advogados");
    };
    const achou = await por("advv2", "memorando");
    expect(achou).toMatchObject({ noAssunto: true, noConteudo: false });
    expect(achou?.trecho).toContain("MEMORANDO INTERNO");
    expect(await por("adva", "memorando")).toBeUndefined(); // outro lado: versão invisível
    expect(await por("advv2", "pagamento em parcelas")).toBeUndefined(); // assunto sem relação

    const ambos = await buscarDocumentos(acesso("advv2"), { termo: "memorando interno", modo: "ambos" });
    if ("erro" in ambos) throw new Error(ambos.erro);
    const x = ambos.resultados.filter((r) => r.titulo === "Memorando dos advogados");
    expect(x).toHaveLength(1); // sem repetir
    expect(x[0]).toMatchObject({ noConteudo: true, noAssunto: true });
  });

  it("a tabela de vetores respeita o isolamento por tenant (RLS)", async () => {
    const total = await dono.query<{ n: string }>(
      `select count(*) as n from documento_trecho where tenant_id = $1`,
      [tenantId],
    );
    expect(Number(total.rows[0].n)).toBeGreaterThan(0); // o dono vê os trechos do tenant do teste
    const outro = await dono.query<{ id: string }>(
      `insert into tenant (slug, nome) values ($1, 'Outro vetor') returning id`,
      [`vet-${sufixo}`],
    );
    const app = new pg.Pool({ connectionString: process.env.DATABASE_URL_TESTE });
    try {
      const ver = async (id: string) => {
        const c = await app.connect();
        try {
          await c.query("begin");
          await c.query("select set_config('app.tenant_id', $1, true)", [id]);
          const r = await c.query("select 1 from documento_trecho");
          await c.query("rollback");
          return r.rowCount;
        } finally {
          c.release();
        }
      };
      expect(await ver(outro.rows[0].id)).toBe(0); // outro tenant: nada
      expect(await ver(tenantId)).toBeGreaterThan(0); // o próprio tenant vê
    } finally {
      await app.end();
      await dono.query(`delete from tenant where id = $1`, [outro.rows[0].id]);
    }
  });
});

describe("data room: editar título, categoria e comentário", () => {
  it("quem enviou edita; quem não vê não acha; comentário só de quem enviou", async () => {
    const g = acesso("gestor");
    const dr = await dataRoomDoNegocio(g, negocioId);
    const memo = dr!.documentos.find((d) => d.titulo === "Memorando dos advogados")!;
    expect(memo.podeEditar).toBe(true);
    expect(await editarDocumento(g, memo.id, { titulo: "Memorando revisado", categoriaId: "" })).toEqual({
      ok: true,
    });
    expect(await editarDocumento(acesso("adva"), memo.id, { titulo: "X" })).toMatchObject({
      erro: "documentos.erros.naoEncontrado",
    });
    expect(await editarDocumento(g, memo.id, { titulo: " " })).toMatchObject({ campo: "titulo" });
    const v = memo.versoes[0].id;
    expect(await editarComentarioDaVersao(g, v, "Versão para os advogados")).toEqual({ ok: true });
    await expect(editarComentarioDaVersao(acesso("advv2"), v, "outro")).rejects.toBeInstanceOf(AcessoNegado);
    const depois = (await dataRoomDoNegocio(g, negocioId))!.documentos.find((d) => d.id === memo.id)!;
    expect(depois.titulo).toBe("Memorando revisado");
    expect(depois.versoes[0].comentario).toBe("Versão para os advogados");
  });

  it("arquivo verificado não pode ser trocado com o link de envio antigo (A2)", async () => {
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    const g = acesso("gestor");
    const pdf = pdfComTexto(["ORIGINAL VERIFICADO"]);
    const r = await iniciarEnvio(g, negocioId, {
      titulo: "Arquivo que não se troca",
      etapaId: null,
      nomeArquivo: "original.pdf",
      tamanho: pdf.length,
      perfis: [],
      usuarios: [],
    });
    if (!("url" in r)) throw new Error(r.erro);
    const put = (corpo: Uint8Array) =>
      fetch(r.url, {
        method: "PUT",
        body: Buffer.from(corpo),
        headers: { "content-type": "application/octet-stream" },
      });
    await put(pdf);
    expect(await concluirEnvio(g, r.versaoId)).toEqual({ ok: true });
    // Novo PUT com o mesmo link depois de "Disponível": não chega à chave da versão.
    await put(new TextEncoder().encode("MZ executável trocado"));
    const [{ chave, documento_id }] = (
      await dono.query(`select chave, documento_id from documento_versao where id = $1`, [r.versaoId])
    ).rows as { chave: string; documento_id: string }[];
    expect(Buffer.from((await lerArquivo(chave))!).equals(Buffer.from(pdf))).toBe(true);
    // E concluir de novo não reabre a verificação.
    expect(await concluirEnvio(g, r.versaoId)).toHaveProperty("erro");
    await dono.query(`delete from documento where id = $1`, [documento_id]);
  });

  it("categoria de outro tenant é ignorada no envio (B2)", async () => {
    const outro = await dono.query(`insert into tenant (slug, nome) values ($1, 'Outro') returning id`, [
      `outro-cat-${sufixo}`,
    ]);
    const cat = await dono.query(
      `insert into categoria_documento (tenant_id, nome) values ($1, 'Alheia') returning id`,
      [outro.rows[0].id],
    );
    const r = await iniciarEnvio(acesso("gestor"), negocioId, {
      titulo: "Com categoria alheia",
      etapaId: null,
      categoriaId: cat.rows[0].id,
      nomeArquivo: "alheia.pdf",
      tamanho: 10,
      perfis: [],
      usuarios: [],
    });
    if (!("versaoId" in r)) throw new Error(r.erro);
    const doc = await dono.query(
      `select d.categoria_id from documento d join documento_versao v on v.documento_id = d.id where v.id = $1`,
      [r.versaoId],
    );
    expect(doc.rows[0].categoria_id).toBeNull();
    // Não deixa o documento "enviando" no data room dos testes seguintes.
    await dono.query(
      `delete from documento where id = (select documento_id from documento_versao where id = $1)`,
      [r.versaoId],
    );
  });
});

describe("API com chave de API", () => {
  it("só administrador cria; a chave vê o que o perfil e a participação permitem; revogar corta na hora", async () => {
    const adm = acesso("admin", true);
    await expect(criarChave(acesso("gestor"), { nome: "X", perfilId: "", expiraEm: "" })).rejects.toThrow();
    const [{ id: perfilGestor }] = (
      await dono.query(
        `select id from perfil where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
        [tenantId],
      )
    ).rows as { id: string }[];
    const r = await criarChave(adm, { nome: "Integração de teste", perfilId: perfilGestor, expiraEm: "" });
    if (!("segredo" in r)) throw new Error(r.erro);
    expect(r.segredo.startsWith("chv_")).toBe(true);
    const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
    const chamar = (caminho: string, segredo = r.segredo, host = `ng-${sufixo}.${dominio}`) =>
      api.request(`/api${caminho}`, { headers: { host, authorization: `Bearer ${segredo}` } });
    // Sem participação: a lista de negócios vem vazia e o negócio não abre.
    const vazia = await chamar("/v1/negocios");
    expect(vazia.status).toBe(200);
    expect(((await vazia.json()) as { total: number }).total).toBe(0);
    expect((await chamar(`/v1/negocios/${negocioId}`)).status).toBe(403);
    // Incluída como participante (pessoa "Chave de API: …"), passa a ver o negócio.
    const [{ id: pessoaDaChave }] = (
      await dono.query(
        `select id from pessoa where tenant_id = $1 and nome = 'Chave de API: Integração de teste'`,
        [tenantId],
      )
    ).rows as { id: string }[];
    expect(
      await adicionarParticipante(acesso("gestor"), negocioId, {
        pessoaId: pessoaDaChave,
        perfilId: await perfilDeDeal("coordenador-deal"),
        empresaId: "",
        lado: "vendedor",
        prazo: "",
      }),
    ).toEqual({ ok: true });
    const negocio = await chamar(`/v1/negocios/${negocioId}`);
    expect(negocio.status).toBe(200);
    expect(((await negocio.json()) as { nome: string }).nome).toBe("N-0001 Projeto Gadol");
    expect((await chamar(`/v1/negocios/${negocioId}/documentos`)).status).toBe(200);
    // Chave inválida, de outro endereço ou revogada: 401.
    expect((await chamar("/v1/negocios", "chv_invalida")).status).toBe(401);
    expect((await chamar("/v1/negocios", r.segredo, `outro-${sufixo}.${dominio}`)).status).toBe(401);
    const [{ id: chaveId }] = (await dono.query(`select id from chave_api where tenant_id = $1`, [tenantId]))
      .rows as { id: string }[];
    expect(await revogarChave(adm, chaveId)).toEqual({ ok: true });
    expect((await chamar("/v1/negocios")).status).toBe(401);
    expect((await listarChaves(adm))[0].situacao).toBe("revogada");
  });
});

describe("data room: vários documentos num ZIP", () => {
  it("inclui só o que a pessoa pode baixar, com auditoria por versão", async () => {
    const g = acesso("gestor");
    const dr = await dataRoomDoNegocio(g, negocioId);
    const ids = dr!.documentos.map((d) => d.versoes[0].id);
    const r = await zipDeVersoes(g, ids);
    if (!("conteudo" in r)) throw new Error(r.erro);
    const nomes = Object.keys(unzipSync(r.conteudo));
    expect(nomes.length).toBe(r.incluidas);
    expect(nomes.some((n) => n.startsWith("Memorando revisado (v1)"))).toBe(true);
    // A equipe da compradora não vê o memorando do lado vendedor: fica de fora.
    const memo = dr!.documentos.find((d) => d.titulo === "Memorando revisado")!.versoes[0].id;
    expect(await zipDeVersoes(acesso("adva"), [memo])).toMatchObject({
      erro: "documentos.erros.nadaParaBaixar",
    });
    expect(await zipDeVersoes(g, [])).toMatchObject({ erro: "documentos.erros.escolhaDocumentos" });
  });
});

describe("resumos automáticos (local, sem IA)", () => {
  it("resume as não lidas de quem as tem e o histórico de um documento visível", async () => {
    const r = await resumoDasMensagens(acesso("adva"));
    expect(r.naoLidas).toBeGreaterThan(0);
    expect(r.trechos[0].trecho).toContain("cláusula 7");
    const dr = await dataRoomDoNegocio(acesso("gestor"), negocioId);
    const memo = dr!.documentos.find((d) => d.titulo === "Memorando revisado")!;
    const h = await resumoDoDocumento(acesso("gestor"), memo.id);
    expect(h).toMatchObject({ versoes: 1, autores: ["gestor"] });
    expect(await resumoDoDocumento(acesso("adva"), memo.id)).toBeNull(); // não vê o documento
  });
});

describe("anexos das mensagens", () => {
  it("envia com antivírus, liga à mensagem, só quem vê o canal baixa e vira documento", async () => {
    const g = acesso("gestor");
    const pdf = pdfComTexto(["MINUTA ANEXADA NA CONVERSA"]);
    const i = await iniciarAnexo(g, negocioId, { nomeArquivo: "minuta.pdf", tamanho: pdf.length });
    if (!("url" in i)) throw new Error(i.erro);
    await fetch(i.url, {
      method: "PUT",
      body: Buffer.from(pdf),
      headers: { "content-type": "application/octet-stream" },
    });
    expect(await concluirAnexo(g, i.anexoId)).toEqual({ ok: true });
    const geral = { tipo: "deal" as const, id: null };
    const m = await enviarMensagem(g, negocioId, geral, "vendedor", {
      texto: "Segue a minuta",
      anexos: [i.anexoId],
    });
    if (!("id" in m)) throw new Error(m.erro);
    const conversa = await obterConversa(g, negocioId, geral, "vendedor");
    expect(conversa?.mensagens.at(-1)?.anexos.map((x) => x.nome)).toEqual(["minuta.pdf"]);
    expect("url" in (await linkDoAnexo(acesso("advv2"), i.anexoId))).toBe(true); // lado vendedor
    expect(await linkDoAnexo(acesso("adva"), i.anexoId)).toMatchObject({
      erro: "mensagens.erros.naoEncontrada",
    });
    const doc = await anexoParaDocumento(g, i.anexoId);
    if (!("versaoId" in doc)) throw new Error(doc.erro);
    const dr = await dataRoomDoNegocio(g, negocioId);
    expect(dr!.documentos.some((d) => d.titulo === "minuta" && d.versoes[0].id === doc.versaoId)).toBe(true);
  });
});

describe("contratos de serviço", () => {
  it("success fee estimado: percentual, mínimo e retainer descontado", () => {
    const c = { successFeePercentual: "2", successFeeMinimo: "150000", retainerDescontado: false };
    expect(successFeeEstimado(c, 10_000_000)).toBe(200_000);
    expect(successFeeEstimado(c, 1_000_000)).toBe(150_000);
    expect(successFeeEstimado({ ...c, retainerDescontado: true }, 10_000_000, 50_000)).toBe(150_000);
    expect(successFeeEstimado({ ...c, successFeePercentual: null, successFeeMinimo: null }, 1)).toBeNull();
  });

  it("no negócio: lista de acesso por perfil só no lado de quem criou; arquivo com antivírus e download auditado", async () => {
    const g = acesso("gestor");
    const adm = acesso("admin", true);
    const [{ id: contratante }] = (
      await dono.query(`select id from empresa where tenant_id = $1 and do_contratante`, [tenantId])
    ).rows as { id: string }[];
    const base = {
      dealId: negocioId,
      tipo: "mandato" as const,
      titulo: "Mandato de venda",
      contratantes: [vendedora],
      contratadas: [contratante],
      inicio: "2026-01-01",
      fim: "2026-12-31",
      honorarioFixo: "20.000,00",
      periodicidade: "mensal" as const,
      retainerDescontado: true,
      successFeePercentual: "3,5",
      successFeeMinimo: "500000",
      perfis: [await perfilDeDeal("advogado")],
    };
    expect(await criarContrato(g, { ...base, contratadas: [] })).toMatchObject({
      erro: "contratos.erros.contratadaObrigatoria",
    });
    expect(await criarContrato(g, { ...base, fim: "2025-12-31" })).toMatchObject({
      erro: "contratos.erros.fimAntesDoInicio",
    });
    const r = await criarContrato(g, base);
    if (!("id" in r)) throw new Error(r.erro);
    const c = await obterContrato(g, r.id);
    expect(c).toMatchObject({ honorarioFixo: "20000.00", successFeePercentual: "3.5000", podeEditar: true });
    // Honorários variáveis apurados por mês, combinados com os fixos.
    expect(await criarContrato(g, { ...base, honorarioVariavel: true })).toMatchObject({
      erro: "contratos.erros.criterioObrigatorio",
    });
    expect(
      await criarContrato(g, { ...base, honorarioVariavel: true, variavelCriterio: "horas" }),
    ).toMatchObject({ erro: "contratos.erros.valorHoraObrigatorio" });
    expect(
      await criarContrato(g, {
        ...base,
        honorarioVariavel: true,
        variavelCriterio: "percentual",
        variavelPercentual: "2",
      }),
    ).toMatchObject({ erro: "contratos.erros.baseObrigatoria" });
    const comVariavel = await criarContrato(g, {
      ...base,
      honorarioVariavel: true,
      variavelCriterio: "horas",
      variavelValorHora: "850,00",
      variavelBase: "ignorada",
      variavelTeto: "40.000,00",
      variavelDiaApuracao: "25",
    });
    if (!("id" in comVariavel)) throw new Error(comVariavel.erro);
    expect(await obterContrato(g, comVariavel.id)).toMatchObject({
      honorarioFixo: "20000.00",
      honorarioVariavel: true,
      variavelCriterio: "horas",
      variavelValorHora: "850.00",
      variavelBase: null,
      variavelTeto: "40000.00",
      variavelDiaApuracao: 25,
      meioRecebimento: "conta",
    });
    expect(
      await criarContrato(g, { ...base, variavelDiaApuracao: "31", honorarioVariavel: true }),
    ).toHaveProperty("erro");
    // PIX: só com uma conta da contratada que tenha chave PIX.
    const [{ id: semPix }] = (
      await dono.query(
        `insert into conta_bancaria (tenant_id, empresa_id, banco_nome) values ($1, $2, 'Banco Exemplo') returning id`,
        [tenantId, contratante],
      )
    ).rows as { id: string }[];
    expect(
      await criarContrato(g, { ...base, contaBancariaId: semPix, meioRecebimento: "pix" }),
    ).toMatchObject({ erro: "contratos.erros.contaSemPix" });
    await excluirContrato(g, comVariavel.id);
    expect(c!.contratantes).toEqual(["Vendedora Exemplo Ltda"]);
    const ve = async (nome: string) =>
      (await listarContratos(acesso(nome), { dealId: negocioId })).some((x) => x.id === r.id);
    expect(await ve("advv2")).toBe(true); // advogado do lado vendedor
    expect(await ve("adva")).toBe(false); // advogado da compradora: mesmo perfil, outro lado
    expect(await obterContrato(acesso("adva"), r.id)).toBeNull();
    // Arquivo
    const pdf = pdfComTexto(["CONTRATO DE MANDATO"]);
    const i = await iniciarArquivoDoContrato(g, r.id, { nomeArquivo: "mandato.pdf", tamanho: pdf.length });
    if (!("url" in i)) throw new Error(i.erro);
    await fetch(i.url, {
      method: "PUT",
      body: Buffer.from(pdf),
      headers: { "content-type": "application/octet-stream" },
    });
    expect(await concluirArquivoDoContrato(g, i.arquivoId)).toEqual({ ok: true });
    expect((await obterContrato(g, r.id))!.arquivosLista.map((x) => x.numero)).toEqual([1]);
    expect("url" in (await linkDoArquivoDoContrato(acesso("advv2"), i.arquivoId))).toBe(true);
    expect(await linkDoArquivoDoContrato(acesso("adva"), i.arquivoId)).toMatchObject({
      erro: "contratos.erros.naoEncontrado",
    });
    const baixados = await dono.query(
      `select count(*)::int as n from evento_auditoria where tenant_id = $1 and tipo = 'contrato.arquivo_baixado'`,
      [tenantId],
    );
    expect(baixados.rows[0].n).toBe(1);
    // Empresa parte de contrato não pode ser excluída.
    expect(await excluirEmpresa(adm, vendedora)).toMatchObject({ erro: "cadastros.erros.empresaEmContrato" });
    // Financeiro: sem e-mail no cadastro, avisa; com e-mail, envia.
    expect(await avisarFinanceiro(g, r.id)).toMatchObject({ erro: "contratos.erros.semEmailFinanceiro" });
    await dono.query(`update empresa set email_financeiro = $1 where id = $2`, [
      email("financeiro"),
      contratante,
    ]);
    expect(await avisarFinanceiro(g, r.id)).toEqual({ enviados: 1 });
    expect((await obterContrato(g, r.id))!.financeiroAvisadoEm).not.toBeNull();
  }, 20_000);

  it("avulso: só quem pode criar negócios cria; vê quem criou e a lista; depois é ligado a um negócio", async () => {
    const g = acesso("gestor");
    const [{ id: contratante }] = (
      await dono.query(`select id from empresa where tenant_id = $1 and do_contratante`, [tenantId])
    ).rows as { id: string }[];
    const dados = {
      tipo: "honorarios" as const,
      titulo: "Honorários do escritório",
      contratantes: [vendedora],
      contratadas: [contratante],
    };
    expect(await criarContrato(acesso("advv2"), dados)).toMatchObject({ erro: "erros.acessoNegado" });
    const r = await criarContrato(g, dados);
    if (!("id" in r)) throw new Error(r.erro);
    expect((await listarContratos(g, { dealId: null })).some((x) => x.id === r.id)).toBe(true);
    expect(await obterContrato(acesso("advv2"), r.id)).toBeNull();
    expect(await obterContrato(acesso("admin", true), r.id)).not.toBeNull();
    // Liga ao negócio, liberando para os advogados do lado vendedor.
    expect(
      await editarContrato(g, r.id, {
        ...dados,
        dealId: negocioId,
        perfis: [await perfilDeDeal("advogado")],
      }),
    ).toEqual({ ok: true });
    expect((await obterContrato(acesso("advv2"), r.id))?.dealId).toBe(negocioId);
    expect(await editarContrato(g, r.id, { ...dados, dealId: null })).toMatchObject({
      erro: "contratos.erros.negocioNaoMuda",
    });
    expect(await excluirContrato(acesso("advv2"), r.id)).toMatchObject({ erro: "erros.acessoNegado" });
    expect(await excluirContrato(g, r.id)).toEqual({ ok: true });
  });
});

describe("ofertas recebidas", () => {
  it("cálculos: total, valor presente e rateio com arredondamento", () => {
    const o = {
      data: "2026-01-01",
      enterpriseValue: null,
      equityValue: "5000",
      parcelaVista: "1000",
      parcelas: [{ valor: "1100", data: "2027-01-01" }],
      earnoutValor: null,
    };
    expect(totalNominal(o)).toBe(2100);
    expect(valorPresente(o, 10)).toBe(2000);
    expect(totalNominal({ ...o, parcelaVista: null, parcelas: [] })).toBe(5000);
    expect(
      ratear(100, [
        { empresaId: "a", percentual: "33.33" },
        { empresaId: "b", percentual: "66.67" },
      ]).map((x) => x.valor),
    ).toEqual([33.33, 66.67]);
  });

  it("lista de acesso, sigilo entre compradoras, rodadas, funil e rateio", async () => {
    const g = acesso("gestor");
    await dono.query(
      `update deal_empresa set situacao_funil = 'nda' where deal_id = $1 and empresa_id = $2 and situacao_funil is not null`,
      [negocioId, compradoraB],
    );
    const base = {
      compradoraId: compradoraA,
      data: "2026-11-01",
      instrumento: "loi" as const,
      parcelaVista: "10.000.000,00",
      parcelas: [{ valor: "5.000.000,00", data: "2027-11-01" }],
      perfis: [await perfilDeDeal("advogado")],
      usuarios: [contas.compb2],
    };
    expect(await criarOferta(g, negocioId, { ...base, parcelas: [{ valor: "1", data: "" }] })).toMatchObject({
      erro: "ofertas.erros.parcelaIncompleta",
    });
    const r = await criarOferta(g, negocioId, base);
    if (!("id" in r)) throw new Error(r.erro);
    const ve = async (nome: string, id: string) =>
      Boolean((await ofertasDoNegocio(acesso(nome), negocioId))?.ofertas.some((o) => o.id === id));
    expect(await ve("advv2", r.id)).toBe(true); // advogado do lado vendedor
    expect(await ve("adva", r.id)).toBe(false); // mesmo perfil, lado da compradora
    expect(await ve("compb2", r.id)).toBe(false); // outra compradora, mesmo na lista
    // Contraproposta: rodada 2 da mesma compradora.
    const r2 = await criarOferta(g, negocioId, { ...base, anteriorId: r.id, parcelaVista: "12.000.000" });
    if (!("id" in r2)) throw new Error(r2.erro);
    const lista = await ofertasDoNegocio(g, negocioId);
    expect(lista!.ofertas.find((o) => o.id === r2.id)?.rodada).toBe(2);
    expect(lista!.completa).toBe(true);
    expect(
      await criarOferta(g, negocioId, { ...base, compradoraId: compradoraB, anteriorId: r.id }),
    ).toMatchObject({ erro: "ofertas.erros.anteriorInvalida" });
    // Oferta da Compradora B: ela vê a sua; o funil vai a "Proposta recebida".
    const rb = await criarOferta(g, negocioId, {
      ...base,
      compradoraId: compradoraB,
      perfis: [],
      observacoes: "Anotação interna fictícia do lado vendedor",
    });
    if (!("id" in rb)) throw new Error(rb.erro);
    expect(await ve("compb2", rb.id)).toBe(true);
    // A compradora vê a própria oferta, sem observações, lista de acesso e rateio do lado vendedor.
    const daCompradora = (await ofertasDoNegocio(acesso("compb2"), negocioId))!;
    const vistaB = daCompradora.ofertas.find((o) => o.id === rb.id)!;
    expect(vistaB).toMatchObject({
      internoOculto: true,
      observacoes: null,
      acesso: [],
      acessoIds: { perfis: [], usuarios: [] },
      rateio: [],
      criterioRateio: null,
    });
    expect(daCompradora.ladoVendedor).toBe(false);
    expect(daCompradora.rateioDoNegocio).toBeNull();
    const vistaG = (await ofertasDoNegocio(g, negocioId))!.ofertas.find((o) => o.id === rb.id)!;
    expect(vistaG.internoOculto).toBe(false);
    expect(vistaG.observacoes).toBe("Anotação interna fictícia do lado vendedor");
    expect(vistaG.acesso.length).toBeGreaterThan(0);
    const funil = await dono.query(
      `select situacao_funil from deal_empresa where deal_id = $1 and empresa_id = $2 and situacao_funil is not null`,
      [negocioId, compradoraB],
    );
    expect(funil.rows[0]?.situacao_funil).toBe("proposta");
    // "Completa" conta só as ofertas da própria compradora: não revela que a A tem ofertas.
    expect((await ofertasDoNegocio(acesso("compb2"), negocioId))!.completa).toBe(true);
    // Rateio do negócio: soma 100.
    expect(
      await salvarRateioDoNegocio(g, negocioId, {
        percentuais: [{ empresaId: vendedora, percentual: "90" }],
        criterio: "faturamento",
      }),
    ).toMatchObject({ erro: "ofertas.erros.rateioInvalido" });
    expect(
      await salvarRateioDoNegocio(g, negocioId, {
        percentuais: [{ empresaId: vendedora, percentual: "100" }],
        criterio: "faturamento",
      }),
    ).toEqual({ ok: true });
    const comRateio = await ofertasDoNegocio(g, negocioId);
    expect(comRateio!.ofertas[0].rateio[0]).toMatchObject({ empresaId: vendedora, percentual: "100.0000" });
    expect(comRateio!.criterioDoNegocio).toBe("faturamento");
    expect(
      await salvarRateioDoNegocio(acesso("adva"), negocioId, { percentuais: [], criterio: "" }),
    ).toMatchObject({
      erro: expect.any(String),
    });
    expect(await excluirOferta(acesso("adva"), r2.id)).toMatchObject({ erro: "ofertas.erros.naoEncontrada" });
    expect(await excluirOferta(g, r2.id)).toEqual({ ok: true });
  });
});

describe("API: contratos e ofertas", () => {
  it("a chave participante lê ofertas e contratos do negócio e registra uma oferta", async () => {
    const adm = acesso("admin", true);
    const [{ id: perfilGestor }] = (
      await dono.query(
        `select id from perfil where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
        [tenantId],
      )
    ).rows as { id: string }[];
    const r = await criarChave(adm, { nome: "Integração 2", perfilId: perfilGestor, expiraEm: "" });
    if (!("segredo" in r)) throw new Error(r.erro);
    const [{ id: pessoaDaChave }] = (
      await dono.query(`select id from pessoa where tenant_id = $1 and nome = 'Chave de API: Integração 2'`, [
        tenantId,
      ])
    ).rows as { id: string }[];
    await adicionarParticipante(acesso("gestor"), negocioId, {
      pessoaId: pessoaDaChave,
      perfilId: await perfilDeDeal("coordenador-deal"),
      empresaId: "",
      lado: "vendedor",
      prazo: "",
    });
    const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
    const host = `ng-${sufixo}.${dominio}`;
    const chamar = (caminho: string, corpo?: unknown) =>
      api.request(`/api${caminho}`, {
        method: corpo ? "POST" : "GET",
        headers: { host, authorization: `Bearer ${r.segredo}`, "content-type": "application/json" },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
    const criada = await chamar(`/v1/negocios/${negocioId}/ofertas`, {
      compradoraId: compradoraB,
      data: "2026-11-20",
      instrumento: "term_sheet",
      parcelaVista: "1000000",
    });
    expect(criada.status).toBe(200);
    const { id } = (await criada.json()) as { id: string };
    const lista = await chamar(`/v1/negocios/${negocioId}/ofertas`);
    expect(lista.status).toBe(200);
    expect(((await lista.json()) as { ofertas: { id: string }[] }).ofertas.some((o) => o.id === id)).toBe(
      true,
    );
    const contratos = await chamar(`/v1/contratos?negocio=${negocioId}`);
    expect(contratos.status).toBe(200);
    expect(Array.isArray(((await contratos.json()) as { contratos: unknown[] }).contratos)).toBe(true);
    const pedidos = await chamar(`/v1/negocios/${negocioId}/pedidos`);
    expect(pedidos.status).toBe(200);
    const novoPedido = await chamar(`/v1/negocios/${negocioId}/pedidos`, {
      titulo: "Pela API",
      data: "2026-11-22",
    });
    expect(novoPedido.status).toBe(200);
    const { id: pedidoId } = (await novoPedido.json()) as { id: string };
    const detalhe = await chamar(`/v1/pedidos/${pedidoId}`);
    expect(((await detalhe.json()) as { titulo: string }).titulo).toBe("Pela API");
  });
});

describe("pedidos de documentos", () => {
  it("sigilo entre compradoras, rodadas, situação por período, data room, conversa, planilha e rediligência", async () => {
    const {
      criarPedido,
      criarPedidoPorRediligencia,
      criarRodada,
      definirSituacaoDoItem,
      excluirPedido,
      exportarPedido,
      importarPlanilhaDoPedido,
      ligarDocumentoAoItem,
      obterPedido,
      pedidosDoNegocio,
      salvarItem,
    } = await import("./pedidos");
    const { planilhaComAbas } = await import("@/server/arquivos/planilha-simples");
    const { lerPlanilha } = await import("@/server/arquivos/planilha-leitura");
    const g = acesso("gestor");
    // Pedido da Compradora A, criado pelo advogado dela (do lado comprador, só a própria compradora).
    expect(
      await criarPedido(acesso("adva"), negocioId, {
        titulo: "Diligência jurídica",
        data: "2026-11-01",
        compradoraId: compradoraB,
      }),
    ).toMatchObject({ erro: "pedidos.erros.compradoraInvalida" });
    const pa = await criarPedido(acesso("adva"), negocioId, {
      titulo: "Diligência jurídica",
      data: "2026-11-01",
      compradoraId: compradoraA,
      periodos: "2024, 2025",
    });
    if (!("id" in pa)) throw new Error(pa.erro);
    const ve = async (nome: string) =>
      Boolean((await pedidosDoNegocio(acesso(nome), negocioId))?.pedidos.some((p) => p.id === pa.id));
    expect(await ve("gestor")).toBe(true);
    expect(await ve("adva")).toBe(true);
    expect(await ve("compb2")).toBe(false);
    expect(await obterPedido(acesso("compb2"), pa.id)).toBeNull();
    // Item com situação por período: a geral é derivada.
    const d0 = await obterPedido(g, pa.id);
    const rodada1 = d0!.rodadas[0].id;
    expect(d0!.rodadas[0].nome).toBe("Lista inicial");
    const item = await salvarItem(acesso("adva"), pa.id, null, {
      rodadaId: rodada1,
      assunto: "Contencioso",
      codigo: "3.1",
      descricao: "Relação de processos judiciais",
      dataPedido: "2026-11-01",
      situacoes: { "2024": "entregue", "2030": "aprovado" },
    });
    if (!("id" in item)) throw new Error(item.erro);
    let d = await obterPedido(g, pa.id);
    expect(d!.itens[0]).toMatchObject({ situacao: "parcial", situacoes: { "2024": "entregue" } });
    expect(await definirSituacaoDoItem(g, item.id, "2025", "nao_aplicavel")).toEqual({ ok: true });
    d = await obterPedido(g, pa.id);
    expect(d!.itens[0].situacao).toBe("entregue");
    expect(d!.itens[0].dataEntrega).not.toBeNull();
    expect(d!.painel.porAssunto.Contencioso.entregue).toBe(1);
    // Data room: só documentos que a pessoa vê.
    const docs = (await dataRoomDoNegocio(g, negocioId))!.documentos;
    expect(docs.length).toBeGreaterThan(0);
    expect(await ligarDocumentoAoItem(g, item.id, docs[0].id, true)).toEqual({ ok: true });
    expect((await obterPedido(g, pa.id))!.itens[0].documentos.map((x) => x.id)).toEqual([docs[0].id]);
    // Conversa do item na mensageria: a Compradora B não abre.
    const alvo = { tipo: "pedidoItem" as const, id: item.id };
    expect((await obterConversa(acesso("adva"), negocioId, alvo))?.rotulo).toContain("3.1");
    expect(await obterConversa(acesso("compb2"), negocioId, alvo)).toBeNull();
    expect(
      await enviarMensagem(acesso("adva"), negocioId, alvo, "entre:" + compradoraA, { texto: "Falta 2025?" }),
    ).toMatchObject({ id: expect.any(String) });
    // Rodada complementar e importação da planilha do solicitante.
    const r2 = await criarRodada(g, pa.id, "Complementar 1", "2026-11-10");
    if (!("id" in r2)) throw new Error(r2.erro);
    const xlsx = planilhaComAbas([
      { nome: "Capa", linhas: [["Lista de diligência"], ["Projeto"]] },
      {
        nome: "Fiscal",
        linhas: [
          ["Pedido de documentos"],
          [],
          ["Item", "Documento solicitado", "Prioridade", "2024", "2025", "Comentários"],
          ["A - Tributos federais", "", "", "", "", ""],
          ["A.1", "DCTF dos últimos 5 anos", "Alta", "Entregue", "Pendente", "Enviar recibos"],
          ["A.2", "Há autuações fiscais?", "Média", "N/A", "N/A", ""],
        ],
      },
      {
        nome: "Contencioso",
        linhas: [
          ["Item", "Documento solicitado"],
          ["3.1", "Repetido"],
          ["3.2", "Acordos"],
        ],
      },
    ]);
    const base64 = Buffer.from(xlsx).toString("base64");
    const simulada = await importarPlanilhaDoPedido(g, pa.id, base64, { simular: true, rodada: "nova" });
    if (!("abas" in simulada)) throw new Error(simulada.erro);
    expect(simulada.total).toBe(3);
    expect(simulada.abas.find((x) => x.aba === "Capa")?.ignorada).toBe(true);
    expect(simulada.abas.find((x) => x.aba === "Contencioso")?.existentes).toBe(1);
    expect((await obterPedido(g, pa.id))!.itens).toHaveLength(1);
    const imp = await importarPlanilhaDoPedido(g, pa.id, base64, { simular: false, rodada: r2.id });
    if (!("abas" in imp)) throw new Error(imp.erro);
    d = await obterPedido(g, pa.id);
    const a1 = d!.itens.find((i) => i.codigo === "A.1")!;
    expect(a1).toMatchObject({
      assunto: "Fiscal",
      grupo: "A - Tributos federais",
      prioridade: "Alta",
      situacao: "parcial",
    });
    expect(a1.rodadaId).toBe(r2.id);
    expect(d!.itens.find((i) => i.codigo === "A.2")).toMatchObject({
      tipo: "pergunta",
      situacao: "nao_aplicavel",
    });
    // Exportação: a planilha volta no formato do solicitante, respondida.
    const exp = await exportarPedido(g, pa.id);
    if (!("conteudo" in exp)) throw new Error(exp.erro);
    const abas = lerPlanilha(new Uint8Array(Buffer.from(exp.conteudo, "base64")));
    expect(abas.map((x) => x.nome)).toEqual(["Painel", "Contencioso", "Fiscal"]);
    const fiscal = abas.find((x) => x.nome === "Fiscal")!;
    expect(fiscal.linhas[0].slice(0, 6)).toEqual([
      "Item",
      "Documento solicitado",
      "Prioridade",
      "2024",
      "2025",
      "Comentários",
    ]);
    expect(fiscal.linhas[1].slice(0, 5)).toEqual([
      "A.1",
      "DCTF dos últimos 5 anos",
      "Alta",
      "Entregue",
      "Pendente",
    ]);
    expect(await exportarPedido(acesso("compb2"), pa.id)).toMatchObject({
      erro: "pedidos.erros.naoEncontrado",
    });
    // Rediligência: outro negócio da mesma vendedora começa do pedido anterior.
    const { tipos } = await opcoesParaNovoNegocio(g);
    const outro = await criarNegocio(g, {
      codinome: "Projeto Rediligência",
      nomeInterno: "Rediligência da vendedora",
      tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas",
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-11-20",
    });
    if (!("id" in outro)) throw new Error(outro.erro);
    const lista = await pedidosDoNegocio(g, outro.id);
    expect(lista!.anteriores.some((p) => p.id === pa.id)).toBe(true);
    const novo = await criarPedidoPorRediligencia(g, outro.id, pa.id, {
      titulo: "Rediligência",
      data: "2026-11-21",
    });
    if (!("id" in novo)) throw new Error(novo.erro);
    const copia = await obterPedido(g, novo.id);
    expect(copia!.itens).toHaveLength(4);
    expect(copia!.periodos).toEqual(["2024", "2025"]);
    expect(copia!.itens.every((i) => i.situacao === "pendente" && i.documentos.length === 0)).toBe(true);
    expect(copia!.itens.find((i) => i.codigo === "3.1")!.resposta).toContain(docs[0].titulo);
    expect(copia!.origem).toContain("Diligência jurídica");
    expect(await excluirNegocio(g, outro.id)).toEqual({ ok: true });
    expect(await excluirPedido(acesso("compb2"), pa.id)).toMatchObject({
      erro: "pedidos.erros.naoEncontrado",
    });
  });
});

describe("pedidos: compradora sem NDA (2026-11-26)", () => {
  it("só categorias liberadas, envio espera o Coordenador e a aprovação dá acesso ao documento", async () => {
    const { aprovarEnvioSemNda, criarPedido, ligarDocumentoAoItem, obterPedido, salvarItem } =
      await import("./pedidos");
    const g = acesso("gestor", true);
    await dono.query(
      `update deal_empresa set situacao_funil = 'teaser' where deal_id = $1 and empresa_id = $2`,
      [negocioId, compradoraB],
    );
    const p = await criarPedido(g, negocioId, {
      titulo: "Pedido inicial",
      data: "2026-11-26",
      compradoraId: compradoraB,
    });
    if (!("id" in p)) throw new Error(p.erro);
    const d0 = await obterPedido(g, p.id);
    const item = await salvarItem(g, p.id, null, {
      rodadaId: d0!.rodadas[0].id,
      assunto: "Geral",
      codigo: "1.1",
      descricao: "Apresentação institucional",
      dataPedido: "2026-11-26",
    });
    if (!("id" in item)) throw new Error(item.erro);
    const doc = (await dataRoomDoNegocio(g, negocioId))!.documentos[0];
    // Categoria comum: recusado para compradora sem NDA.
    await dono.query(`update documento set categoria_id = null where id = $1`, [doc.id]);
    expect(await ligarDocumentoAoItem(g, item.id, doc.id, true)).toEqual({
      erro: "pedidos.erros.categoriaSemNda",
    });
    // Categoria "pode ir sem NDA": ligado, mas aguardando o Coordenador; a compradora ainda não vê.
    const cat = await dono.query<{ id: string }>(
      `insert into categoria_documento (tenant_id, nome, sem_nda) values ($1, $2, true) returning id`,
      [tenantId, `Pública ${sufixo}`],
    );
    await dono.query(`update documento set categoria_id = $1 where id = $2`, [cat.rows[0].id, doc.id]);
    expect(await ligarDocumentoAoItem(g, item.id, doc.id, true)).toEqual({ ok: true });
    expect((await obterPedido(g, p.id))!.itens[0].documentos[0]).toMatchObject({ aguardandoAprovacao: true });
    expect((await obterPedido(acesso("compb2"), p.id))!.itens[0].documentos).toEqual([]);
    // Quem não é Coordenador nem administrador não aprova.
    expect(await aprovarEnvioSemNda(acesso("compb2"), item.id, doc.id)).toHaveProperty("erro");
    expect(await aprovarEnvioSemNda(g, item.id, doc.id)).toEqual({ ok: true });
    // A inclusão da compradora passa pela dupla checagem da liberação.
    const [ultima] = (
      await dono.query<{ id: string }>(
        `select id from documento_versao where documento_id = $1 order by numero desc limit 1`,
        [doc.id],
      )
    ).rows;
    await aprovarLiberacao(ultima.id);
    expect((await obterPedido(acesso("compb2"), p.id))!.itens[0].documentos.map((x) => x.id)).toEqual([
      doc.id,
    ]);
  });
});

describe("templates de documentos (ADR-0027)", () => {
  it("envio com proposta de tags (genérica e por registro), revisão e gravação, com permissões e auditoria", async () => {
    const tp = await import("./templates");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { paragrafosDoModelo } = await import("@/server/templates/motor");
    const g = acesso("gestor");
    const n = await obterNegocio(g, negocioId);
    const docx = docxDeParagrafos([
      { texto: `Acordo de confidencialidade do ${n!.codinome}` },
      { texto: "Vendedora: CNPJ 11.222.333/0001-81, valor R$ 1.500.000,00, em 10/12/2026." },
    ]);
    // Quem só consulta os cadastros gerais não envia modelos.
    expect(
      await tp.previaDoTemplate(acesso("curioso"), { alvo: "negocio", modo: "generico" }, docx, "nda.docx"),
    ).toEqual({ erro: "erros.acessoNegado" });
    // Genérico: CNPJ, valor e data, com a sugestão pelo contexto (o que não está no cadastro vira campo livre).
    const gen = await tp.previaDoTemplate(g, { alvo: "negocio", modo: "generico" }, docx, "nda.docx");
    if ("erro" in gen) throw new Error(gen.erro);
    expect(gen.achados.map((o) => [o.tipo, o.valor, o.sugestao])).toEqual([
      ["cnpj", "11.222.333/0001-81", "{{vendedora.cnpj}}"],
      ["valor", "R$ 1.500.000,00", "{{livre.valor_geral}}"],
      ["data", "10/12/2026", "{{livre.data_geral}}"],
    ]);
    // Registro de base: o codinome do negócio vira tag proposta.
    const reg = await tp.previaDoTemplate(
      g,
      { alvo: "negocio", modo: "registro", baseId: negocioId },
      docx,
      "nda.docx",
    );
    if ("erro" in reg) throw new Error(reg.erro);
    const doCodinome = reg.achados.find((a) => a.valor === n!.codinome);
    expect(doCodinome).toMatchObject({ sugestao: "{{negocio.codinome}}", origem: "registro", paragrafo: 0 });
    const doValor = gen.achados.find((a) => a.tipo === "valor")!;
    const daData = gen.achados.find((a) => a.tipo === "data")!;
    const pos = (a: { paragrafo: number; inicio: number; fim: number; valor: string }, tag: string) => ({
      paragrafo: a.paragrafo,
      inicio: a.inicio,
      fim: a.fim,
      valor: a.valor,
      tag,
    });
    // Registro que a pessoa não vê não serve de base.
    expect(
      await tp.previaDoTemplate(
        acesso("curioso", true),
        { alvo: "negocio", modo: "registro", baseId: "00000000-0000-4000-8000-000000000000" },
        docx,
        "nda.docx",
      ),
    ).toEqual({ erro: "templates.erros.negocioObrigatorio" });
    // Tag fora do catálogo é recusada; só as confirmadas são trocadas.
    expect(
      await tp.criarTemplate(
        g,
        { nome: "NDA", alvo: "negocio", trocas: [pos(daData, "{{negocio.inventada}}")] },
        docx,
        "nda.docx",
      ),
    ).toMatchObject({ erro: "templates.erros.tagInvalida" });
    // Trecho com cara de CPF só vira tag de CPF ou é apagado, mesmo que a tela mande outra tag.
    expect(
      await tp.criarTemplate(
        g,
        {
          nome: "NDA",
          alvo: "negocio",
          trocas: [{ paragrafo: 1, inicio: 0, fim: 14, valor: "123.456.789-09", tag: "{{data.hoje}}" }],
        },
        docx,
        "nda.docx",
      ),
    ).toEqual({ erro: "templates.erros.cpf" });
    const criado = await tp.criarTemplate(
      g,
      {
        nome: "NDA padrão",
        alvo: "negocio",
        trocas: [
          pos(doCodinome!, "{{negocio.codinome}}"),
          pos(daData, "{{data.hoje}}"),
          pos(doValor, "{{livre.valor_geral}}"),
        ],
        livres: [
          { nome: "valor_geral", rotulo: "Valor da multa", exemplo: "R$ 1.500.000,00", tipo: "valor" },
        ],
      },
      docx,
      "nda.docx",
    );
    if ("erro" in criado) throw new Error(criado.erro);
    expect(criado).toMatchObject({ trocadas: 3, foraDoCatalogo: [] });
    const tela = await tp.telaDeTemplates(g);
    if ("erro" in tela) throw new Error(tela.erro);
    expect(tela.templates).toContainEqual(
      expect.objectContaining({
        id: criado.id,
        nome: "NDA padrão",
        alvo: "negocio",
        nomeArquivo: "nda.docx",
        camposLivres: [
          { nome: "valor_geral", rotulo: "Valor da multa", exemplo: "R$ 1.500.000,00", tipo: "valor" },
        ],
      }),
    );
    const [ev] = (
      await dono.query(
        `select alvo_tipo, detalhes from evento_auditoria where tenant_id = $1 and tipo = 'template.criado' and alvo_id = $2`,
        [tenantId, criado.id],
      )
    ).rows;
    expect(ev).toMatchObject({
      alvo_tipo: "template",
      detalhes: { alvo: "negocio", trocadas: 3, livres: 1 },
    });

    // Gerar: vai para o data room com os dados do negócio.
    expect(await tp.gerarDoTemplate(acesso("curioso"), criado.id, negocioId)).toEqual({
      erro: "templates.erros.negocioObrigatorio",
    });
    // Campo livre informado ao gerar (valor em reais com extenso automático).
    const gerado = await tp.gerarDoTemplate(g, criado.id, negocioId, {
      campos: { valor_geral: "2.000.000,00" },
    });
    if ("erro" in gerado) throw new Error(gerado.erro);
    if (gerado.alvo !== "negocio") throw new Error("destino");
    // Origem "gerado de template": guardada na versão (id e nome da hora de gerar) e vista no data room.
    const origemGerada = async () =>
      (
        await dono.query(
          `select template_origem_id as id, template_origem_nome as nome from documento_versao where id = $1`,
          [gerado.versaoId],
        )
      ).rows[0] as { id: string | null; nome: string | null };
    const nomeNaGeracao = (await origemGerada()).nome;
    expect(await origemGerada()).toEqual({ id: criado.id, nome: expect.any(String) });
    const { dataRoomDoNegocio: salaDeDocumentos } = await import("./documentos");
    const sala = await salaDeDocumentos(g, negocioId);
    const naSala = sala?.documentos.flatMap((d) => d.versoes).find((v) => v.id === gerado.versaoId);
    expect(naSala?.templateOrigem).toBe(nomeNaGeracao);
    const [versao] = (
      await dono.query(`select chave, situacao from documento_versao where id = $1`, [gerado.versaoId])
    ).rows as { chave: string; situacao: string }[];
    expect(versao.situacao).toBe("disponivel");
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    const texto = paragrafosDoModelo((await lerArquivo(versao.chave))!).join("\n");
    expect(texto).toContain(`Acordo de confidencialidade do ${n!.codinome}`);
    expect(texto).toContain(new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }));
    expect(texto).not.toContain("{{");
    expect(texto).toContain("valor R$ 2.000.000,00, em");

    // Renomear, baixar e excluir: só com a permissão de cadastros.
    expect(await tp.editarTemplate(acesso("curioso"), criado.id, { nome: "X", alvo: "negocio" })).toEqual({
      erro: "erros.acessoNegado",
    });
    expect(await tp.editarTemplate(g, criado.id, { nome: "NDA revisado", alvo: "negocio" })).toEqual({
      ok: true,
    });
    expect(await tp.linkDoTemplate(g, criado.id)).toHaveProperty("url");
    expect(await tp.excluirTemplate(acesso("curioso"), criado.id)).toEqual({ erro: "erros.acessoNegado" });
    expect(await tp.excluirTemplate(g, criado.id)).toEqual({ ok: true });
    // Excluído o template, a versão perde o vínculo mas guarda o nome.
    expect(await origemGerada()).toEqual({ id: null, nome: nomeNaGeracao });
    expect(await tp.gerarDoTemplate(g, criado.id, negocioId)).toEqual({
      erro: "templates.erros.templateInexistente",
    });
  });

  it("contrato: gera nos arquivos do contrato com as listas de partes", async () => {
    const tp = await import("./templates");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { paragrafosDoModelo } = await import("@/server/templates/motor");
    const g = acesso("gestor");
    const modelo = docxDeParagrafos([
      { texto: "Contrato: {{contrato.titulo}} ({{contrato.tipo}}), success fee {{contrato.successFee}}." },
      { texto: "{{#contratantes}}" },
      { texto: "Contratante: {{nome}}" },
      { texto: "{{/contratantes}}" },
    ]);
    const criado = await tp.criarTemplate(g, { nome: "Carta", alvo: "contrato" }, modelo, "carta.docx");
    if ("erro" in criado) throw new Error(criado.erro);
    const tela = await tp.telaDeTemplates(g);
    if ("erro" in tela) throw new Error(tela.erro);
    const contrato = tela.contratos.find((c) => c.nome.startsWith("Mandato de venda"));
    if (!contrato) throw new Error("sem contrato");
    // Template de contrato não aceita negócio.
    expect(await tp.gerarDoTemplate(g, criado.id, negocioId)).toEqual({
      erro: "templates.erros.contratoObrigatorio",
    });
    const gerado = await tp.gerarDoTemplate(g, criado.id, contrato.id);
    if ("erro" in gerado) throw new Error(gerado.erro);
    if (gerado.alvo !== "contrato") throw new Error("destino");
    const [arq] = (
      await dono.query(`select chave, situacao, template_origem_id from contrato_arquivo where id = $1`, [
        gerado.arquivoId,
      ])
    ).rows as { chave: string; situacao: string; template_origem_id: string }[];
    expect(arq.template_origem_id).toBe(criado.id);
    expect(arq.situacao).toBe("disponivel");
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    const linhas = paragrafosDoModelo((await lerArquivo(arq.chave))!);
    expect(linhas[0].replace(/ /g, " ")).toBe(
      "Contrato: Mandato de venda (Mandato do advisor), success fee 3,50%, mín. R$ 500.000,00.",
    );
    expect(linhas.filter((l) => l.startsWith("Contratante: "))).toHaveLength(1);
    await tp.excluirTemplate(g, criado.id);
  });

  it("CPF em template de contrato (ADR-0007, adendos de 2026-12-02 e 2026-12-12): só com permissão, auditado e restrito; materiais recusam", async () => {
    const tp = await import("./templates");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { paragrafosDoModelo } = await import("@/server/templates/motor");
    const { criarPessoa, pessoaVazia } = await import("./pessoas");
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    const g = acesso("gestor");
    const adm = acesso("admin", true);
    const CPF = "529.982.247-25";
    const [{ id: tipoId }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'socio'`, [tenantId])
    ).rows as { id: string }[];
    const pessoa = await criarPessoa(adm, { ...pessoaVazia, nome: "Socio Representante", cpf: CPF });
    if (!("id" in pessoa)) throw new Error(pessoa.erro);
    await adicionarVinculo(adm, {
      pessoaId: pessoa.id,
      empresaId: vendedora,
      tipoId,
      cargo: "Sócio administrador",
      percentual: "",
    });
    const modelo = docxDeParagrafos([
      { texto: "{{#representantesContratantes}}" },
      { texto: "Representante: {{nome}}, CPF {{cpf}}" },
      { texto: "{{/representantesContratantes}}" },
    ]);
    // Nos materiais para as compradoras a tag de CPF é recusada (prévia e cadastro).
    expect(await tp.criarTemplate(g, { nome: "CPF fora", alvo: "ebook_completo" }, modelo, "x.docx")).toEqual(
      {
        erro: "templates.erros.cpfForaDeContrato",
      },
    );
    expect(
      await tp.previaDoTemplate(g, { alvo: "onepager_teaser", modo: "generico" }, modelo, "x.docx"),
    ).toEqual({
      erro: "templates.erros.cpfForaDeContrato",
    });
    const criado = await tp.criarTemplate(g, { nome: "Procuração", alvo: "contrato" }, modelo, "p.docx");
    if ("erro" in criado) throw new Error(criado.erro);
    expect(criado.foraDoCatalogo).toEqual([]);
    // Trocar o destino para um material também é recusado.
    expect(await tp.editarTemplate(g, criado.id, { nome: "Procuração", alvo: "ebook_teaser" })).toEqual({
      erro: "templates.erros.cpfForaDeContrato",
    });
    const tela = await tp.telaDeTemplates(g);
    if ("erro" in tela) throw new Error(tela.erro);
    const contrato = tela.contratos.find((c) => c.nome.startsWith("Mandato de venda"));
    if (!contrato) throw new Error("sem contrato");
    const auditorias = async () =>
      (
        await dono.query(
          `select detalhes::text as d from evento_auditoria where tenant_id = $1 and tipo = 'pessoa.dados_sensiveis.vistos' and alvo_id = $2 and detalhes->>'templateId' = $3`,
          [tenantId, pessoa.id, criado.id],
        )
      ).rows as { d: string }[];
    const textoDe = async (arquivoId: string) => {
      const [arq] = (await dono.query("select chave from contrato_arquivo where id = $1", [arquivoId]))
        .rows as { chave: string }[];
      return paragrafosDoModelo((await lerArquivo(arq.chave))!).join("\n");
    };

    // Preencher CPF pede "Confirme que é você": sem a confirmação recente, nada é gerado nem auditado.
    vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "nao");
    try {
      expect(await tp.gerarDoTemplate(g, criado.id, contrato.id)).toEqual({
        erro: "confirmacao.erros.necessaria",
      });
      expect(await auditorias()).toHaveLength(0);
    } finally {
      vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "sim");
    }

    // Com a permissão: preenche, audita (sem o valor) e restringe o arquivo a quem gerou.
    expect(await tp.avisosDaGeracao(g, criado.id)).toEqual({ cpfEmBranco: false });
    const gerado = await tp.gerarDoTemplate(g, criado.id, contrato.id);
    if ("erro" in gerado || gerado.alvo !== "contrato") throw new Error("gerar");
    expect(gerado).toMatchObject({ restrito: true, cpfEmBranco: false });
    expect(await textoDe(gerado.arquivoId)).toContain(`Representante: Socio Representante, CPF ${CPF}`);
    const vistos = await auditorias();
    expect(vistos).toHaveLength(1);
    expect(vistos[0].d).not.toContain("529");
    const [arquivo] = (
      await dono.query("select acesso_restrito, enviado_por from contrato_arquivo where id = $1", [
        gerado.arquivoId,
      ])
    ).rows;
    expect(arquivo).toEqual({ acesso_restrito: true, enviado_por: contas.gestor });
    // Só quem gerou vê, baixa e edita; outro participante do contrato não vê o arquivo.
    const idsDe = async (nome: string) =>
      ((await obterContrato(acesso(nome), contrato.id))?.arquivosLista ?? []).map((x) => x.id);
    expect(await idsDe("gestor")).toContain(gerado.arquivoId);
    expect(await idsDe("advv2")).not.toContain(gerado.arquivoId);
    expect(await linkDoArquivoDoContrato(acesso("advv2"), gerado.arquivoId)).toEqual({
      erro: "contratos.erros.naoEncontrado",
    });
    expect(await linkDoArquivoDoContrato(g, gerado.arquivoId)).toHaveProperty("url");

    // Sem a permissão de ver dado sensível: o CPF fica em branco, a tela avisa e nada é restrito nem auditado.
    const tirarEditar = async (editar: boolean) =>
      dono.query(
        `update perfil set matriz = jsonb_set(matriz, '{empresas}', $2::jsonb) where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
        [
          tenantId,
          JSON.stringify(
            editar ? ["ver", "criar", "editar", "excluir", "baixar"] : ["ver", "criar", "excluir", "baixar"],
          ),
        ],
      );
    await tirarEditar(false);
    // Acesso novo: a matriz de permissões fica guardada no objeto de acesso durante a requisição.
    const semEditar = acesso("gestor");
    try {
      expect(await tp.avisosDaGeracao(semEditar, criado.id)).toEqual({ cpfEmBranco: true });
      // Sem CPF preenchido não há o que confirmar: gera mesmo sem confirmação recente.
      vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "nao");
      const semPermissao = await tp.gerarDoTemplate(semEditar, criado.id, contrato.id);
      vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "sim");
      if ("erro" in semPermissao || semPermissao.alvo !== "contrato") throw new Error("gerar sem permissão");
      expect(semPermissao).toMatchObject({ restrito: false, cpfEmBranco: true });
      const texto = await textoDe(semPermissao.arquivoId);
      expect(texto).toContain("Representante: Socio Representante, CPF");
      expect(texto).not.toContain("529");
      expect(await auditorias()).toHaveLength(1);
    } finally {
      await tirarEditar(true);
    }

    // Excluir a versão: o restrito só quem gerou (os outros nem o acham), com "Confirme que é você".
    const { excluirArquivoDoContrato } = await import("./contratos");
    expect(await excluirArquivoDoContrato(adm, gerado.arquivoId)).toEqual({
      erro: "contratos.erros.naoEncontrado",
    });
    vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "nao");
    try {
      expect(await excluirArquivoDoContrato(g, gerado.arquivoId)).toEqual({
        erro: "confirmacao.erros.necessaria",
      });
    } finally {
      vi.stubEnv("CONFIRMACAO_RECENTE_DESLIGADA", "sim");
    }
    expect(await excluirArquivoDoContrato(g, gerado.arquivoId)).toEqual({ ok: true });
    expect(await idsDe("gestor")).not.toContain(gerado.arquivoId);
    const [{ n: excluidos }] = (
      await dono.query(
        `select count(*)::int as n from evento_auditoria where tenant_id = $1 and tipo = 'contrato.arquivo_excluido' and detalhes->>'arquivoId' = $2`,
        [tenantId, gerado.arquivoId],
      )
    ).rows as { n: number }[];
    expect(excluidos).toBe(1);
    await tp.excluirTemplate(g, criado.id);
  });

  it("CPF achado no modelo (ADR-0007, adendo de 2026-12-12): proposto e marcado, pessoa reconhecida, salvar bloqueado, materiais só apagam", async () => {
    const tp = await import("./templates");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { paragrafosDoModelo } = await import("@/server/templates/motor");
    const { APAGAR_TRECHO } = await import("@/config/templates");
    const { criarPessoa, pessoaVazia } = await import("./pessoas");
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    const g = acesso("gestor");
    const adm = acesso("admin", true);
    const CPF = "111.444.777-35";
    const [{ id: tipoId }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'socio'`, [tenantId])
    ).rows as { id: string }[];
    const pessoa = await criarPessoa(adm, { ...pessoaVazia, nome: "Socia Signataria", cpf: CPF });
    if (!("id" in pessoa)) throw new Error(pessoa.erro);
    await adicionarVinculo(adm, {
      pessoaId: pessoa.id,
      empresaId: vendedora,
      tipoId,
      cargo: "Sócia",
      percentual: "",
    });
    const docx = docxDeParagrafos([
      { texto: `Sócia: Socia Signataria, CPF ${CPF}, RG nº 4.567.890 SSP/SC.` },
      { texto: "Testemunha: CPF 390.533.447-05." },
    ]);
    const sensiveis = <T extends { sensivel?: string }>(achados: T[]) => achados.filter((a) => a.sensivel);

    // Genérico (negócio): todo CPF vem marcado, sem tag escolhida; o RG só pode ser apagado.
    const gen = await tp.previaDoTemplate(g, { alvo: "negocio", modo: "generico" }, docx, "c.docx");
    if ("erro" in gen) throw new Error(gen.erro);
    const [cpf1, rg, cpf2] = sensiveis(gen.achados);
    expect(cpf1).toMatchObject({ valor: CPF, sensivel: "cpf", sugestao: "", assunto: "sensiveis" });
    expect(cpf1.opcoes).toEqual(expect.arrayContaining(["{{socios.0.cpf}}", APAGAR_TRECHO]));
    expect(rg).toMatchObject({
      valor: "4.567.890",
      sensivel: "rg",
      sugestao: APAGAR_TRECHO,
      opcoes: [APAGAR_TRECHO],
    });
    expect(cpf2).toMatchObject({ valor: "390.533.447-05", sugestao: "" });

    // Registro de base (quem vê dado sensível): reconhece a pessoa e propõe a tag dela, sem devolver o CPF do cadastro.
    const reg = await tp.previaDoTemplate(
      g,
      { alvo: "negocio", modo: "registro", baseId: negocioId },
      docx,
      "c.docx",
    );
    if ("erro" in reg) throw new Error(reg.erro);
    const reconhecido = sensiveis(reg.achados).find((a) => a.valor === CPF)!;
    expect(reconhecido).toMatchObject({ reconhecido: true, origem: "registro" });
    expect(reconhecido.sugestao).toMatch(/^\{\{socios\.\d+\.cpf\}\}$/);
    // CPF que não é de ninguém do registro: sem tag escolhida.
    expect(sensiveis(reg.achados).find((a) => a.valor === "390.533.447-05")).toMatchObject({ sugestao: "" });
    const doRegistro = await dono.query(
      `select detalhes::text as d from evento_auditoria where tenant_id = $1 and tipo = 'pessoa.dados_sensiveis.vistos' and alvo_id = $2 and detalhes ? 'revisaoDeTemplate'`,
      [tenantId, pessoa.id],
    );
    expect(doRegistro.rows).toHaveLength(1);
    expect(JSON.stringify(doRegistro.rows)).not.toContain("111");

    const pos = (a: { paragrafo: number; inicio: number; fim: number; valor: string }, tag: string) => ({
      paragrafo: a.paragrafo,
      inicio: a.inicio,
      fim: a.fim,
      valor: a.valor,
      tag,
    });
    // Salvar com CPF ou RG no texto é recusado (inclusive o Word que já vem com tags).
    expect(
      await tp.criarTemplate(
        g,
        {
          nome: "Com CPF",
          alvo: "negocio",
          trocas: [pos(cpf1, reconhecido.sugestao), pos(rg, APAGAR_TRECHO)],
        },
        docx,
        "c.docx",
      ),
    ).toEqual({ erro: "templates.erros.cpfNoTexto", parametros: { n: 1 } });
    expect(await tp.criarTemplate(g, { nome: "Pronto", alvo: "contrato" }, docx, "c.docx")).toEqual({
      erro: "templates.erros.cpfNoTexto",
      parametros: { n: 3 },
    });
    // CPF trocado por outra tag que não é de CPF continua recusado.
    expect(
      await tp.criarTemplate(
        g,
        { nome: "Outra tag", alvo: "negocio", trocas: [pos(cpf2, "{{negocio.codinome}}")] },
        docx,
        "c.docx",
      ),
    ).toEqual({ erro: "templates.erros.cpf" });
    // Materiais: a tag de CPF não existe; só apagar.
    const mat = await tp.previaDoTemplate(g, { alvo: "ebook_completo", modo: "generico" }, docx, "c.docx");
    if ("erro" in mat) throw new Error(mat.erro);
    expect(sensiveis(mat.achados).every((a) => a.sugestao === APAGAR_TRECHO && a.opcoes?.length === 1)).toBe(
      true,
    );
    expect(
      await tp.criarTemplate(
        g,
        { nome: "Material", alvo: "ebook_completo", trocas: [pos(cpf1, "{{socios.0.cpf}}")] },
        docx,
        "c.docx",
      ),
    ).toMatchObject({ erro: "templates.erros.tagInvalida" });

    // Tudo resolvido: CPF da pessoa vira a tag, o outro CPF e o RG são apagados.
    const criado = await tp.criarTemplate(
      g,
      {
        nome: "Qualificação",
        alvo: "negocio",
        trocas: [pos(cpf1, reconhecido.sugestao), pos(rg, APAGAR_TRECHO), pos(cpf2, APAGAR_TRECHO)],
      },
      docx,
      "c.docx",
    );
    if ("erro" in criado) throw new Error(criado.erro);
    const [t] = (await dono.query("select chave from template_documento where id = $1", [criado.id]))
      .rows as {
      chave: string;
    }[];
    const modelo = paragrafosDoModelo((await lerArquivo(t.chave))!).join("\n");
    expect(modelo).toContain(`CPF ${reconhecido.sugestao}, RG nº ______________ SSP/SC.`);
    expect(modelo).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}|4\.567\.890/);

    // Gerar no negócio: preenche, audita (sem o valor) e restringe a versão a quem gerou.
    const auditorias = async (templateId: string) =>
      (
        await dono.query(
          `select detalhes::text as d from evento_auditoria where tenant_id = $1 and tipo = 'pessoa.dados_sensiveis.vistos' and alvo_id = $2 and detalhes->>'templateId' = $3`,
          [tenantId, pessoa.id, templateId],
        )
      ).rows as { d: string }[];
    expect(await tp.avisosDaGeracao(g, criado.id)).toEqual({ cpfEmBranco: false });
    const gerado = await tp.gerarDoTemplate(g, criado.id, negocioId);
    if ("erro" in gerado || gerado.alvo !== "negocio") throw new Error("gerar");
    expect(gerado).toMatchObject({ restrito: true, cpfEmBranco: false });
    const [versao] = (
      await dono.query("select chave, acesso_restrito, enviado_por from documento_versao where id = $1", [
        gerado.versaoId,
      ])
    ).rows as { chave: string; acesso_restrito: boolean; enviado_por: string }[];
    expect(versao).toMatchObject({ acesso_restrito: true, enviado_por: contas.gestor });
    expect(paragrafosDoModelo((await lerArquivo(versao.chave))!).join("\n")).toContain(`CPF ${CPF}, RG`);
    const vistos = await auditorias(criado.id);
    expect(vistos).toHaveLength(1);
    expect(vistos[0].d).not.toContain("111");
    // Só quem gerou vê: nem administrador, nem a lista de acesso; a lista não pode ser alterada.
    const { dataRoomDoNegocio, alterarAcessoDaVersao } = await import("./documentos");
    const ve = async (a: AcessoTenant, versaoId: string) =>
      Boolean(
        (await dataRoomDoNegocio(a, negocioId).catch(() => null))?.documentos.some((d) =>
          d.versoes.some((v) => v.id === versaoId),
        ),
      );
    expect(await ve(g, gerado.versaoId)).toBe(true);
    expect(await ve(adm, gerado.versaoId)).toBe(false);
    expect(await ve(acesso("advv2"), gerado.versaoId)).toBe(false);
    expect(
      await alterarAcessoDaVersao(g, gerado.versaoId, { todos: true, perfis: [], usuarios: [] }),
    ).toEqual({ erro: "documentos.erros.acessoRestrito" });

    // Gerar na oferta: também restrito, sem ligar à oferta (quem vê a oferta baixaria o arquivo).
    await tp.editarTemplate(g, criado.id, { nome: "Qualificação", alvo: "oferta" });
    const oferta = await criarOferta(g, negocioId, {
      compradoraId: compradoraA,
      data: "2026-12-12",
      instrumento: "loi" as const,
      enterpriseValue: "1.000.000,00",
      perfis: [await perfilDeDeal("advogado")],
    });
    if (!("id" in oferta)) throw new Error(oferta.erro);
    try {
      const naOferta = await tp.gerarDoTemplate(g, criado.id, oferta.id);
      if ("erro" in naOferta || naOferta.alvo !== "oferta") throw new Error("gerar na oferta");
      expect(naOferta).toMatchObject({ restrito: true, cpfEmBranco: false });
      expect(await ve(g, naOferta.versaoId)).toBe(true);
      expect(await ve(adm, naOferta.versaoId)).toBe(false);
      const daOferta = (await ofertasDoNegocio(g, negocioId))!.ofertas.find((x) => x.id === oferta.id)!;
      expect(daOferta.arquivos.map((x) => x.nomeArquivo)).not.toContain(naOferta.nomeArquivo);
      expect(await auditorias(criado.id)).toHaveLength(2);
    } finally {
      await excluirOferta(g, oferta.id);
    }

    // Sem a permissão de ver dado sensível: CPF em branco, aviso, nada restrito nem auditado.
    await tp.editarTemplate(g, criado.id, { nome: "Qualificação", alvo: "negocio" });
    const tirarEditar = async (editar: boolean) =>
      dono.query(
        `update perfil set matriz = jsonb_set(matriz, '{empresas}', $2::jsonb) where tenant_id = $1 and padrao = 'gestor-contratante' and camada = 'tenant'`,
        [
          tenantId,
          JSON.stringify(
            editar ? ["ver", "criar", "editar", "excluir", "baixar"] : ["ver", "criar", "excluir", "baixar"],
          ),
        ],
      );
    await tirarEditar(false);
    const semEditar = acesso("gestor");
    try {
      expect(await tp.avisosDaGeracao(semEditar, criado.id)).toEqual({ cpfEmBranco: true });
      const semPermissao = await tp.gerarDoTemplate(semEditar, criado.id, negocioId);
      if ("erro" in semPermissao || semPermissao.alvo !== "negocio") throw new Error("gerar sem permissão");
      expect(semPermissao).toMatchObject({ restrito: false, cpfEmBranco: true });
      const [v2] = (
        await dono.query("select chave, acesso_restrito from documento_versao where id = $1", [
          semPermissao.versaoId,
        ])
      ).rows as { chave: string; acesso_restrito: boolean }[];
      expect(v2.acesso_restrito).toBe(false);
      expect(paragrafosDoModelo((await lerArquivo(v2.chave))!).join("\n")).not.toContain("111");
      expect(await auditorias(criado.id)).toHaveLength(2);
      // Registro de base sem a permissão: o CPF não é comparado (nada reconhecido).
      const semReconhecer = await tp.previaDoTemplate(
        semEditar,
        { alvo: "negocio", modo: "registro", baseId: negocioId },
        docx,
        "c.docx",
      );
      if ("erro" in semReconhecer) throw new Error(semReconhecer.erro);
      expect(sensiveis(semReconhecer.achados).some((a) => (a as { reconhecido?: boolean }).reconhecido)).toBe(
        false,
      );
    } finally {
      await tirarEditar(true);
    }
    await tp.excluirTemplate(g, criado.id);
  });

  it("PDF é recusado sem o servidor de edição configurado", async () => {
    const tp = await import("./templates");
    const { pdfComTexto } = await import("@/testes/pdf-de-teste");
    const antes = { url: process.env.EDITOR_DOCX_URL, segredo: process.env.EDITOR_DOCX_SEGREDO };
    delete process.env.EDITOR_DOCX_URL;
    delete process.env.EDITOR_DOCX_SEGREDO;
    try {
      expect(
        await tp.previaDoTemplate(
          acesso("gestor"),
          { alvo: "negocio", modo: "generico" },
          pdfComTexto(["Acordo de confidencialidade"]),
          "nda.pdf",
        ),
      ).toEqual({ erro: "templates.erros.pdfSemEditor" });
    } finally {
      if (antes.url !== undefined) process.env.EDITOR_DOCX_URL = antes.url;
      if (antes.segredo !== undefined) process.env.EDITOR_DOCX_SEGREDO = antes.segredo;
    }
  });
});

describe("e-book e OnePager (item 19, simulado: fluxo real)", () => {
  it("advisor cria, vendedora comenta e aprova, liberação ao comprador respeita o NDA", async () => {
    const eb = await import("./ebook");
    const g = acesso("gestor");
    const adm = acesso("admin", true);
    const { tipos } = await opcoesParaNovoNegocio(g);
    const novo = await criarNegocio(g, {
      codinome: "Projeto Ebook",
      nomeInterno: "Venda com e-book",
      tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas",
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-11-23",
    });
    if (!("id" in novo)) throw new Error(novo.erro);
    const dealId = novo.id;
    for (const c of [compradoraA, compradoraB])
      await adicionarEmpresaAoNegocio(g, dealId, { empresaId: c, papelId: await papel("compradora") });
    await criarConta("repv", "usuario-externo");
    const [{ id: contato }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'contato'`, [tenantId])
    ).rows as { id: string }[];
    await adicionarVinculo(adm, {
      pessoaId: await pessoaDe("repv"),
      empresaId: vendedora,
      tipoId: contato,
      cargo: "",
      percentual: "",
    });
    const representante = await perfilDeDeal("representante");
    for (const [nome, empresaId] of [
      ["repv", vendedora],
      ["externo", compradoraA],
      ["compradorb", compradoraB],
    ])
      expect(
        await adicionarParticipante(g, dealId, {
          pessoaId: await pessoaDe(nome),
          perfilId: representante,
          empresaId,
          lado: "",
          prazo: "",
        }),
      ).toEqual({ ok: true });
    const funil = await funilDoNegocio(g, dealId);
    const cartaoA = funil!.cartoes.find((c) => c.nome === "Compradora A S.A.")!;
    await alterarSituacaoNoFunil(g, dealId, { dealEmpresaId: cartaoA.id, situacao: "nda" });

    // O coordenador (lado vendedor) cria versões numeradas por material.
    const v1 = await eb.criarVersaoDoEbook(g, dealId, { material: "ebook_teaser", identidade: "vendedora" });
    const v2 = await eb.criarVersaoDoEbook(g, dealId, { material: "ebook_teaser" });
    if ("erro" in v1 || "erro" in v2) throw new Error("versão não criada");
    expect([v1.numero, v2.numero]).toEqual([1, 2]);
    expect(await eb.criarVersaoDoEbook(g, dealId, { material: "outro" as never })).toMatchObject({
      erro: "ebook.erros.materialInvalido",
    });
    // A compradora não vê nada antes da liberação; quem não participa nem vê a aba.
    expect((await eb.ebookDoNegocio(acesso("externo"), dealId))!.materiais).toEqual([]);
    expect(await eb.ebookDoNegocio(acesso("curioso"), dealId)).toBeNull();
    expect(await eb.comentarVersaoDoEbook(acesso("externo"), v1.id, "Quero ver")).toMatchObject({
      erro: "ebook.erros.naoEncontrado",
    });
    // Revisão: a vendedora comenta e aprova; o coordenador não comenta nem libera antes da aprovação.
    expect(await eb.comentarVersaoDoEbook(acesso("repv"), v1.id, "Ajustar os números do sumário")).toEqual({
      ok: true,
    });
    expect(await eb.comentarVersaoDoEbook(g, v1.id, "Feito")).toMatchObject({
      erro: "ebook.erros.semPermissao",
    });
    expect(await eb.liberarVersaoDoEbook(g, v1.id)).toMatchObject({ erro: "ebook.erros.situacaoNaoPermite" });
    expect(await eb.aprovarVersaoDoEbook(acesso("repv"), v1.id)).toEqual({ ok: true });
    expect(await eb.liberarVersaoDoEbook(acesso("repv"), v1.id)).toMatchObject({
      erro: "ebook.erros.semPermissao",
    });
    // Teaser liberado por quem tem alçada simples (2026-12-08): as duas compradoras são avisadas.
    await dono.query(
      `update vinculo_tenant set alcada_liberacao = 'simples' where tenant_id = $1 and usuario_id = $2`,
      [tenantId, contas.gestor],
    );
    expect(await eb.liberarVersaoDoEbook(g, v1.id)).toEqual({ ok: true, avisados: 2 });
    const vistoA = await eb.ebookDoNegocio(acesso("externo"), dealId);
    expect(vistoA!.materiais.map((m) => [m.material, m.versoes.map((v) => v.numero)])).toEqual([
      ["ebook_teaser", [1]],
    ]);
    expect(vistoA!.materiais[0].versoes[0].comentarios).toEqual([]);
    // A versão é um documento do data room (categoria do material): liberar dá acesso ao lado comprador.
    const pdf = await eb.pdfDaVersaoDoEbook(acesso("externo"), v1.id);
    if ("erro" in pdf) throw new Error(pdf.erro);
    expect(pdf).toHaveProperty("url");
    const drExterno = await dataRoomDoNegocio(acesso("externo"), dealId);
    expect(drExterno!.documentos.map((d) => [d.titulo, d.categoria])).toContainEqual([
      "E-book teaser",
      "E-book teaser",
    ]);
    expect(await eb.pdfDaVersaoDoEbook(acesso("externo"), v2.id)).toMatchObject({
      erro: "ebook.erros.naoEncontrado",
    });
    // Completo: só a compradora que passou do NDA recebe.
    const c1 = await eb.criarVersaoDoEbook(g, dealId, { material: "ebook_completo", incluiValuation: true });
    if ("erro" in c1) throw new Error(c1.erro);
    await eb.aprovarVersaoDoEbook(acesso("repv"), c1.id);
    expect(await eb.liberarVersaoDoEbook(g, c1.id)).toEqual({ ok: true, avisados: 1 });
    expect((await eb.ebookDoNegocio(acesso("externo"), dealId))!.materiais.map((m) => m.material)).toEqual([
      "ebook_teaser",
      "ebook_completo",
    ]);
    expect((await eb.ebookDoNegocio(acesso("compradorb"), dealId))!.materiais.map((m) => m.material)).toEqual(
      ["ebook_teaser"],
    );
    const avisos = (
      await dono.query(
        `select usuario_id from notificacao where tenant_id = $1 and tipo = 'ebook_liberado'`,
        [tenantId],
      )
    ).rows.map((r) => r.usuario_id);
    expect(avisos.filter((u) => u === contas.externo)).toHaveLength(2);
    expect(avisos.filter((u) => u === contas.compradorb)).toHaveLength(1);
    // Lado vendedor vê tudo, com os comentários; só se exclui versão em revisão.
    const doVendedor = await eb.ebookDoNegocio(acesso("repv"), dealId);
    expect(doVendedor!.materiais).toHaveLength(4);
    expect(doVendedor!.materiais[0].versoes.find((v) => v.numero === 1)!.comentarios[0].texto).toBe(
      "Ajustar os números do sumário",
    );
    // Prévia na tela: versão com arquivo usa a do data room; sem arquivo (demonstração), o PDF de exemplo.
    expect(vistoA!.materiais[0].versoes[0].podeBaixar).toBe(true);
    expect(await eb.pdfDaVersaoParaVisualizar(acesso("externo"), v1.id)).toBeNull();
    expect(await eb.pdfDaVersaoParaVisualizar(acesso("externo"), v2.id)).toBeNull();
    const demo = await eb.criarVersaoDoEbook(g, dealId, { material: "onepager_teaser" });
    if ("erro" in demo) throw new Error(demo.erro);
    await dono.query(`update ebook_versao set documento_versao_id = null where id = $1`, [demo.id]);
    const previa = await eb.pdfDaVersaoParaVisualizar(g, demo.id);
    expect(Buffer.from(previa!.conteudo).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await eb.pdfDaVersaoParaVisualizar(acesso("externo"), demo.id)).toBeNull();
    expect(await eb.pdfDaVersaoParaVisualizar(acesso("curioso"), demo.id)).toBeNull();
    expect(await eb.excluirVersaoDoEbook(g, v1.id)).toMatchObject({ erro: "ebook.erros.situacaoNaoPermite" });
    expect(await eb.excluirVersaoDoEbook(g, v2.id)).toEqual({ ok: true });
    const tiposAuditados = (
      await dono.query(
        `select distinct tipo from evento_auditoria where tenant_id = $1 and alvo_id = $2 and tipo like 'ebook.%'`,
        [tenantId, dealId],
      )
    ).rows.map((r) => r.tipo);
    expect(tiposAuditados.sort()).toEqual([
      "ebook.aprovado",
      "ebook.baixado",
      "ebook.comentado",
      "ebook.excluido",
      "ebook.liberacao_aprovada",
      "ebook.liberacao_pedida",
      "ebook.liberado",
      "ebook.versao_criada",
    ]);
  });
});

describe("e-book e OnePager montados no sistema (item 7 da V2)", () => {
  it("modelo padrão com textos do negócio, versão a partir das seções e reaproveitamento na próxima", async () => {
    const eb = await import("./ebook");
    const g = acesso("gestor");
    const { tipos } = await opcoesParaNovoNegocio(g);
    const novo = await criarNegocio(g, {
      codinome: "Projeto Montado",
      nomeInterno: "Venda com material montado",
      tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas",
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-11-29",
    });
    if (!("id" in novo)) throw new Error(novo.erro);
    const teaser = await eb.modeloDoMaterial(g, novo.id, "ebook_teaser");
    if ("erro" in teaser) throw new Error(teaser.erro);
    expect(teaser.origem).toBe("padrao");
    expect(teaser.secoes[0].texto).toContain("Projeto Montado");
    expect(teaser.secoes.some((x) => x.titulo === "Estrutura societária")).toBe(false);
    expect(teaser.secoes.find((x) => x.titulo === "Estrutura da transação proposta")?.texto).toContain(
      "Aquisição total",
    );
    const onepager = await eb.modeloDoMaterial(g, novo.id, "onepager_completo");
    if ("erro" in onepager) throw new Error(onepager.erro);
    expect(onepager.secoes).toHaveLength(3);
    expect(await eb.modeloDoMaterial(acesso("externo"), novo.id, "ebook_teaser")).toHaveProperty("erro");
    // Versão a partir das seções editadas: grava o conteúdo e a próxima começa dele.
    const secoes = [
      { titulo: "Capa", texto: "Projeto Montado" },
      { titulo: "Tese de investimento", texto: "Crescimento recorrente e margens acima do setor." },
    ];
    expect(
      await eb.criarVersaoDoEbook(g, novo.id, { material: "ebook_teaser", conteudo: { secoes: [] } }),
    ).toHaveProperty("erro", "ebook.erros.semSecoes");
    const v = await eb.criarVersaoDoEbook(g, novo.id, { material: "ebook_teaser", conteudo: { secoes } });
    if ("erro" in v) throw new Error(v.erro);
    expect(v.url).toBeUndefined(); // PDF gerado no servidor, sem envio pelo navegador
    const proximo = await eb.modeloDoMaterial(g, novo.id, "ebook_teaser");
    if ("erro" in proximo) throw new Error(proximo.erro);
    expect(proximo).toMatchObject({ origem: "versaoAnterior", secoes });
    // Editar a própria versão em revisão: o conteúdo muda nela mesma (sem nova versão).
    const editadas = [...secoes, { titulo: "Mercado", texto: "Mercado em expansão." }];
    expect(await eb.editarVersaoDoEbook(g, v.id, { conteudo: { secoes: editadas } })).toEqual({ ok: true });
    const depois = await eb.ebookDoNegocio(g, novo.id);
    const teasers = depois?.materiais.find((x) => x.material === "ebook_teaser")?.versoes ?? [];
    expect(teasers).toHaveLength(1);
    expect(teasers[0]).toMatchObject({ numero: 1, podeEditar: true, conteudo: { secoes: editadas } });
    // Outros formatos: PPTX da versão montada; link privado só depois de liberada.
    const formatos = await import("./ebook-formatos");
    const pptx = await formatos.pptxDaVersao(g, v.id);
    if ("erro" in pptx) throw new Error(pptx.erro);
    expect(Buffer.from(pptx.base64, "base64").subarray(0, 2).toString()).toBe("PK");
    expect(await formatos.criarLinkPrivado(g, v.id)).toEqual({ erro: "ebook.erros.linkSoLiberada" });
    expect(await formatos.materialPorLink("nao-existe", "x".repeat(32))).toBeNull();
  });

  it("OnePager a partir do e-book: proposta pelo resumo local; teaser sem o nome da vendedora", async () => {
    const eb = await import("./ebook");
    const g = acesso("gestor");
    const { tipos } = await opcoesParaNovoNegocio(g);
    const novo = await criarNegocio(g, {
      codinome: "Projeto Resumido",
      nomeInterno: "Venda com OnePager do e-book",
      tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas",
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-11-30",
    });
    if (!("id" in novo)) throw new Error(novo.erro);
    // Sem e-book montado, não há o que resumir.
    expect(await eb.propostaDoOnePagerPeloEbook(g, novo.id, "onepager_teaser")).toEqual({
      erro: "ebook.erros.semEbookTeaser",
    });
    expect(await eb.propostaDoOnePagerPeloEbook(g, novo.id, "ebook_teaser")).toEqual({
      erro: "ebook.erros.materialInvalido",
    });
    const secoes = [
      { titulo: "Capa com codinome do projeto", texto: "Projeto Resumido" },
      {
        titulo: "Sumário executivo e grandes números",
        texto:
          "A Vendedora Exemplo Ltda fatura R$ 80 mi. Atua em 3 países. Tem 400 funcionários. Outra frase.",
      },
      {
        titulo: "Tese de investimento",
        texto: "A vendedora exemplo lidera o nicho. Receita recorrente de 70%.",
      },
      { titulo: "Próximos passos e contatos do advisor", texto: "Assinar o NDA com o advisor." },
    ];
    for (const material of ["ebook_teaser", "ebook_completo"] as const) {
      const v = await eb.criarVersaoDoEbook(g, novo.id, { material, conteudo: { secoes } });
      if ("erro" in v) throw new Error(v.erro);
    }
    const teaser = await eb.propostaDoOnePagerPeloEbook(g, novo.id, "onepager_teaser");
    if ("erro" in teaser) throw new Error(teaser.erro);
    expect(teaser.versaoDoEbook).toBe(1);
    expect(teaser.secoes.map((s) => s.titulo)).toEqual([
      "Sumário executivo e grandes números",
      "Tese de investimento",
      "Próximos passos e contatos do advisor",
    ]);
    const textoTeaser = teaser.secoes.map((s) => s.texto).join(" ");
    expect(textoTeaser.toLowerCase()).not.toContain("vendedora exemplo");
    expect(textoTeaser).toContain(
      "A Projeto Resumido fatura R$ 80 mi. Atua em 3 países. Tem 400 funcionários.",
    );
    expect(textoTeaser).not.toContain("Outra frase");
    // Completo: depois do NDA, o nome real pode aparecer.
    const completo = await eb.propostaDoOnePagerPeloEbook(g, novo.id, "onepager_completo");
    if ("erro" in completo) throw new Error(completo.erro);
    expect(completo.secoes[0].texto).toContain("Vendedora Exemplo Ltda");
    // Só quem pode criar versões do material (lado vendedor).
    expect(await eb.propostaDoOnePagerPeloEbook(acesso("externo"), novo.id, "onepager_teaser")).toEqual({
      erro: "ebook.erros.semPermissao",
    });
  });

  it("OnePager com IA (etapa 1,5): só o teaser, confirmado, sem nomes reais; consumo gravado", async () => {
    const eb = await import("./ebook");
    const { consumoDaIa } = await import("./uso-da-ia");
    const g = acesso("gestor");
    const { tipos } = await opcoesParaNovoNegocio(g);
    const novo = await criarNegocio(g, {
      codinome: "Projeto Sintetico",
      nomeInterno: "Venda com OnePager pela IA",
      tipoOperacaoId: tipos.find((t) => t.nome === "Aquisição total")!.id,
      percentual: "",
      papelContratanteId: await papel("escritorio-vendedora"),
      objeto: "empresas",
      vendedoras: [vendedora],
      grupoId: "",
      dataInicio: "2026-12-01",
    });
    if (!("id" in novo)) throw new Error(novo.erro);
    const secoes = [
      {
        titulo: "Sumário executivo e grandes números",
        texto: "A VENDEDORA EXEMPLO fatura R$ 80 mi. Contato: socio@exemplo.test, CPF 123.456.789-09.",
      },
      { titulo: "Tese de investimento", texto: "A Vendedora Exemplo Ltda lidera o nicho." },
    ];
    const v = await eb.criarVersaoDoEbook(g, novo.id, { material: "ebook_teaser", conteudo: { secoes } });
    if ("erro" in v) throw new Error(v.erro);
    let chamou = 0;
    const enviados: string[] = [];
    const chamar: ChamadaDaIa = async (p) => {
      chamou++;
      enviados.push(JSON.stringify(p.messages));
      expect(p.output_config?.format?.type).toBe("json_schema");
      return {
        stop_reason: "end_turn",
        model: "claude-opus-5-5",
        usage: {
          input_tokens: 1200,
          output_tokens: 300,
          cache_read_input_tokens: null,
          cache_creation_input_tokens: 0,
        },
        content: [
          {
            type: "text",
            text: JSON.stringify({
              sumario: "O Projeto Sintetico fatura R$ 80 mi.",
              tese: "• Liderança no nicho.",
              proximos: "• Assinar o NDA.",
            }),
            citations: null,
          },
        ],
      } as never;
    };
    // O completo nunca vai à IA; sem confirmação, não gera.
    expect(await eb.propostaDoOnePagerComIa(g, novo.id, "onepager_completo", true, { chamar })).toEqual({
      erro: "ebook.erros.iaSoNoTeaser",
    });
    expect(await eb.propostaDoOnePagerComIa(g, novo.id, "onepager_teaser", false, { chamar })).toEqual({
      erro: "ebook.erros.iaSemConfirmacao",
    });
    // IA desligada no tenant: proposta local, com o motivo, sem chamar a IA.
    const desligada = await eb.propostaDoOnePagerComIa(g, novo.id, "onepager_teaser", true, { chamar });
    expect(desligada).toMatchObject({ motor: "local", semIa: "desligada", versaoDoEbook: 1 });
    expect(chamou).toBe(0);

    await dono.query(`update tenant set ia_externa = true where id = $1`, [tenantId]);
    try {
      const r = await eb.propostaDoOnePagerComIa(g, novo.id, "onepager_teaser", true, {
        chamar,
        ignorarLimite: true,
      });
      if ("erro" in r) throw new Error(r.erro);
      expect(r.motor).toBe("ia");
      expect(r.secoes.map((s) => s.titulo)).toEqual([
        "Sumário executivo e grandes números",
        "Tese de investimento",
        "Próximos passos e contatos do advisor",
      ]);
      expect(r.secoes[0].texto).toBe("O Projeto Sintetico fatura R$ 80 mi.");
      // O que saiu: codinome no lugar da vendedora; sem e-mail e CPF.
      expect(enviados[0].toLowerCase()).not.toContain("vendedora exemplo");
      expect(enviados[0]).toContain("Projeto Sintetico");
      expect(enviados[0]).not.toContain("socio@exemplo.test");
      expect(enviados[0]).not.toContain("123.456.789-09");
      // IA falhou: volta a proposta local, com aviso.
      const falha = await eb.propostaDoOnePagerComIa(g, novo.id, "onepager_teaser", true, {
        ignorarLimite: true,
        chamar: async () => {
          throw new Error("fora do ar");
        },
      });
      expect(falha).toMatchObject({ motor: "local", semIa: "falha" });
    } finally {
      await dono.query(`update tenant set ia_externa = false where id = $1`, [tenantId]);
    }
    // Consumo gravado sem conteúdo; auditoria sem o texto.
    const { rows: usos } = await dono.query(
      `select funcionalidade, modelo, tokens_entrada, tokens_saida, ok from uso_da_ia
        where tenant_id = $1 and funcionalidade = 'onepager' order by criado_em`,
      [tenantId],
    );
    expect(usos).toContainEqual({
      funcionalidade: "onepager",
      modelo: "claude-opus-5-5",
      tokens_entrada: 1200,
      tokens_saida: 300,
      ok: true,
    });
    const { rows: eventos } = await dono.query(
      `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'ebook.onepager_proposto'`,
      [tenantId],
    );
    expect(eventos.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(eventos)).not.toContain("80 mi");
    // Ícone de consumo: administrador vê tokens e custo; os demais, só o que resta.
    const adm = await consumoDaIa(acesso("admin", true));
    if (!adm.administrador) throw new Error("esperava administrador");
    expect(adm.hoje.tokens.entrada).toBeGreaterThanOrEqual(1200);
    expect(adm.mes.usos).toBeGreaterThanOrEqual(adm.hoje.usos);
    expect(adm.hoje.custo).toBeGreaterThan(0);
    const comum = await consumoDaIa(g);
    expect(Object.keys(comum).sort()).toEqual(["administrador", "limiteDiario", "restamHoje"]);
  });
});

describe("busca do cabeçalho em registros (item 8 da V2)", () => {
  it("acha negócios e empresas que a pessoa vê; termo curto não busca", async () => {
    const { buscarRegistros } = await import("./busca-geral");
    expect(await buscarRegistros(acesso("gestor"), "P")).toEqual([]);
    const r = await buscarRegistros(acesso("gestor"), "Projeto Montado");
    expect(r.some((x) => x.tipo === "negocio" && x.href.startsWith("/negocios/"))).toBe(true);
    // Quem não participa do negócio não o encontra pela busca.
    const deFora = await buscarRegistros(acesso("externo"), "Projeto Montado");
    expect(deFora.some((x) => x.tipo === "negocio")).toBe(false);
  });
});

describe("busca no texto das mensagens (V2)", () => {
  it("acha a mensagem de quem vê o canal; outra compradora não acha", async () => {
    const { buscarMensagens } = await import("./mensagens");
    const minhas = await buscarMensagens(acesso("adva"), "Falta 2025");
    expect(minhas.length).toBeGreaterThan(0);
    expect(minhas[0].trecho).toContain("Falta 2025");
    expect(await buscarMensagens(acesso("compb2"), "Falta 2025")).toEqual([]);
    expect(await buscarMensagens(acesso("adva"), "F")).toEqual([]);
  });
});

describe("notas internas do negócio (V2, áreas restritas)", () => {
  it("só o lado de quem criou vê; restrita, só as pessoas escolhidas; a outra parte nunca vê", async () => {
    const { notasDoNegocio, salvarNota, excluirNota } = await import("./notas-internas");
    const ids = async (nome: string) =>
      ((await notasDoNegocio(acesso(nome), negocioId))?.notas ?? []).map((n) => n.id);
    const daA = await salvarNota(acesso("adva"), negocioId, null, {
      titulo: "Estratégia da Compradora A",
      texto: "Teto de preço interno.",
      restrita: false,
      pessoas: [],
    });
    if (!("id" in daA) || !daA.id) throw new Error("não criou");
    expect(await ids("adva")).toContain(daA.id);
    expect(await ids("compb2")).not.toContain(daA.id);
    expect(await ids("gestor")).not.toContain(daA.id);
    // Só quem criou altera.
    expect(await excluirNota(acesso("compb2"), negocioId, daA.id)).toHaveProperty("erro");
    expect(await excluirNota(acesso("adva"), negocioId, daA.id)).toEqual({ ok: true });
    expect(await ids("adva")).not.toContain(daA.id);
  });
});

describe("valuation (item 18, simulado)", () => {
  it("valuation fictício para quem tem Valuations × ver; comparação só com as ofertas que a pessoa vê", async () => {
    const { telaDoValuation } = await import("./valuation");
    const adm = acesso("admin", true);
    const tela = await telaDoValuation(adm, negocioId);
    if ("erro" in tela) throw new Error(tela.erro);
    expect(tela.resultado.somaDosPesos).toBe(100);
    expect(tela.comparacao?.dealId).toBe(negocioId);
    const { ofertas } = (await ofertasDoNegocio(adm, negocioId))!;
    expect(tela.comparacao!.ofertas.map((o) => o.id).sort()).toEqual(ofertas.map((o) => o.id).sort());
    // Quem não vê o negócio recebe o valuation, mas sem comparação; sem a permissão, nada.
    const curioso = await telaDoValuation(acesso("curioso"), negocioId);
    if ("erro" in curioso) throw new Error(curioso.erro);
    expect(curioso.comparacao).toBeNull();
    await expect(telaDoValuation(acesso("externo"))).rejects.toBeInstanceOf(AcessoNegado);
    const [{ n }] = (
      await dono.query(
        `select count(*)::int n from evento_auditoria where tenant_id = $1 and tipo = 'valuation.visualizado'`,
        [tenantId],
      )
    ).rows;
    expect(n).toBe(2);
  });
});

describe("oferta escolhida e condições da oferta", () => {
  it("parcelas em meses após o closing, escolha da oferta, condições ajustáveis e original congelada", async () => {
    const { somarMeses, vencimento } = await import("@/config/ofertas");
    expect(somarMeses("2027-01-31", 1)).toBe("2027-02-28");
    expect(vencimento({ data: "", meses: 12 }, "2027-06-06")).toBe("2028-06-06");
    // Valor presente no closing: 1.100 em 12 meses a 10% a.a. vale ~1.000.
    expect(
      Math.round(
        valorPresente(
          {
            data: "2026-01-01",
            enterpriseValue: null,
            equityValue: null,
            parcelaVista: "0",
            parcelas: [{ valor: "1100", data: "", meses: 12 }],
            earnoutValor: null,
          },
          10,
          "2027-01-01",
        ),
      ),
    ).toBe(1000);
    const { aceitarOferta, condicoesDaOferta, salvarCondicoesDaOferta } = await import("./ofertas");
    const g = acesso("gestor");
    expect(
      await criarOferta(g, negocioId, {
        compradoraId: compradoraA,
        data: "2026-11-23",
        instrumento: "loi",
        parcelas: [{ valor: "1000", data: "" }],
      }),
    ).toMatchObject({ erro: "ofertas.erros.parcelaIncompleta" });
    const r = await criarOferta(g, negocioId, {
      compradoraId: compradoraA,
      data: "2026-11-23",
      instrumento: "loi",
      parcelaVista: "5.000.000",
      parcelas: [
        { valor: "1.000.000", data: "", meses: 12 },
        { valor: "1.000.000", data: "2028-12-31" },
      ],
      perfis: [await perfilDeDeal("advogado")],
    });
    if (!("id" in r)) throw new Error(r.erro);
    // Só o lado vendedor com "Ofertas × editar" escolhe.
    expect(await aceitarOferta(acesso("adva"), r.id)).toMatchObject({ erro: expect.any(String) });
    expect(await aceitarOferta(g, r.id)).toMatchObject({ ok: true });
    const c = await condicoesDaOferta(g, negocioId);
    expect(c?.condicoes.parcelas.map((p) => ({ ...p, valor: Number(p.valor) }))).toEqual([
      { valor: 1000000, data: "", meses: 12 },
      { valor: 1000000, data: "2028-12-31" },
    ]);
    expect(c?.alterada).toBe(false);
    expect(await condicoesDaOferta(acesso("compb2"), negocioId)).toBeNull();
    // Ajuste das condições: a original continua como estava na escolha.
    expect(
      await salvarCondicoesDaOferta(g, negocioId, {
        instrumento: "loi",
        parcelaVista: "5.500.000",
        parcelas: [{ valor: "500.000", data: "", meses: 24 }],
      }),
    ).toEqual({ ok: true });
    const depois = await condicoesDaOferta(g, negocioId);
    expect(Number(depois?.condicoes.parcelaVista)).toBe(5500000);
    expect(Number(depois?.original.parcelaVista)).toBe(5000000);
    expect(depois?.alterada).toBe(true);
    const lista = await ofertasDoNegocio(g, negocioId);
    expect(lista!.ofertas.filter((o) => o.aceita).map((o) => o.id)).toEqual([r.id]);
  });
});

describe("templates: dados do negócio para as tags (LOI)", () => {
  it("monta compradora escolhida, vendedoras, condições com parcelas e valores por extenso, e gera o DOCX", async () => {
    const { aceitarOferta } = await import("./ofertas");
    const { dadosDoNegocio, valoresDoRegistro } = await import("./templates-dados");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { acharValores, paragrafosDoModelo, preencherModelo } = await import("@/server/templates/motor");
    const g = acesso("gestor");
    await dono.query(
      `update empresa set logradouro = 'Rua das Palmeiras', numero = '100', complemento = 'Sala 12', bairro = 'Centro',
       cidade = 'Cidade Exemplo', uf = 'SC', cep = '89000000', nome_fantasia = 'Compradora A' where id = $1`,
      [compradoraA],
    );
    await dono.query(
      `update empresa set cnpj = '11222333000181', cidade = 'Vila Teste', uf = 'PR' where id = $1`,
      [vendedora],
    );
    const [{ id: tipoSocio }] = (
      await dono.query(`select id from tipo_vinculo where tenant_id = $1 and padrao = 'socio'`, [tenantId])
    ).rows as { id: string }[];
    await adicionarVinculo(acesso("admin", true), {
      pessoaId: await pessoaDe("curioso"),
      empresaId: vendedora,
      tipoId: tipoSocio,
      cargo: "Sócia administradora",
      percentual: "",
    });
    await dono.query(
      `update pessoa set logradouro = 'Av. Central', numero = '45', bairro = 'Centro', cidade = 'Vila Teste', uf = 'PR', cep = '80000000' where id = $1`,
      [await pessoaDe("curioso")],
    );
    // Sócio da compradora (lista própria, só da compradora escolhida ou a da oferta).
    await adicionarVinculo(acesso("admin", true), {
      pessoaId: await pessoaDe("compb2"),
      empresaId: compradoraA,
      tipoId: tipoSocio,
      cargo: "Diretor da compradora",
      percentual: "",
    });
    const r = await criarOferta(g, negocioId, {
      compradoraId: compradoraA,
      data: "2026-11-25",
      instrumento: "loi",
      enterpriseValue: "8.500.000,00",
      parcelaVista: "4.250.000,00",
      parcelas: [
        { valor: "1.700.000,00", data: "", meses: 12 },
        { valor: "1.700.000,00", data: "2028-06-30" },
      ],
      earnoutValor: "850.000,00",
      correcaoParcelas: "100% do CDI",
      perfis: [await perfilDeDeal("advogado")],
    });
    if (!("id" in r)) throw new Error(r.erro);
    expect(await aceitarOferta(g, r.id)).toMatchObject({ ok: true });

    const reg = await dadosDoNegocio(g, negocioId);
    if (!reg) throw new Error("sem dados");
    const d = reg.dados as Record<string, Record<string, string> & Record<string, string>[]>;
    expect(d.compradora).toMatchObject({
      razaoSocial: "Compradora A S.A.",
      nomeFantasia: "Compradora A",
      cidadeUf: "Cidade Exemplo/SC",
      endereco: "Rua das Palmeiras, 100, Sala 12, Centro, Cidade Exemplo/SC, CEP 89000-000",
    });
    expect(d.vendedora).toMatchObject({ razaoSocial: "Vendedora Exemplo Ltda", cnpj: "11.222.333/0001-81" });
    expect(d.negocio.vendedorasComCnpj).toContain(
      "Vendedora Exemplo Ltda, inscrita no CNPJ sob o nº 11.222.333/0001-81",
    );
    expect(d.condicoes).toMatchObject({
      instrumento: "LOI",
      valuation: "R$ 8.500.000,00",
      valuationExtenso: "oito milhões e quinhentos mil reais",
      vista: "R$ 4.250.000,00",
      vistaPercentual: "50,00%",
      vistaPercentualExtenso: "cinquenta por cento",
      quantidadeParcelas: "2",
      parcelado: "R$ 3.400.000,00",
      parceladoPercentual: "40,00%",
      earnoutValorExtenso: "oitocentos e cinquenta mil reais",
      earnoutPercentual: "10,00%",
      correcao: "100% do CDI",
    });
    expect(d.parcelas).toEqual([
      expect.objectContaining({
        numero: "1",
        valor: "R$ 1.700.000,00",
        percentual: "20,00%",
        prazo: "12 meses após o closing",
      }),
      expect.objectContaining({
        numero: "2",
        valorExtenso: "um milhão e setecentos mil reais",
        data: "30/06/2028",
      }),
    ]);
    expect(d.socios).toContainEqual(
      expect.objectContaining({ cargo: "Sócia administradora", empresa: "Vendedora Exemplo Ltda" }),
    );
    // Endereço da pessoa (dado pessoal comum): campos e linha completa.
    expect(d.socios).toContainEqual(
      expect.objectContaining({
        cidadeUf: "Vila Teste/PR",
        estado: "Paraná",
        endereco: "Av. Central, 45, Centro, Vila Teste/PR, CEP 80000-000",
      }),
    );
    expect(d.sociosCompradora).toEqual([
      expect.objectContaining({ cargo: "Diretor da compradora", empresa: "Compradora A S.A." }),
    ]);
    expect(d.socios).not.toContainEqual(expect.objectContaining({ empresa: "Compradora A S.A." }));
    expect(d.data.hojeExtenso).toMatch(/^\d{2} de [a-zç]+ de \d{4}$/);

    // Quem é de outra compradora não vê as condições nem a vendedora.
    const outra = await dadosDoNegocio(acesso("compb2"), negocioId);
    const o = outra?.dados as Record<string, Record<string, string>> | undefined;
    expect(o?.condicoes.valuation ?? "").toBe("");
    expect(o?.vendedora.razaoSocial ?? "").toBe("");

    // Proposta por registro de base reconhece valor por extenso e CNPJ.
    const achados = acharValores(
      ["Preço de R$ 8.500.000,00 (oito milhões e quinhentos mil reais), CNPJ 11.222.333/0001-81."],
      valoresDoRegistro("negocio", reg.dados),
    );
    expect(achados.map((x) => x.tag)).toEqual([
      "{{condicoes.valuation}}",
      "{{condicoes.valuationExtenso}}",
      "{{vendedora.cnpj}}",
    ]);

    // DOCX com a lista de parcelas.
    const gerado = preencherModelo(
      docxDeParagrafos([
        { texto: "{{data.localEData}}" },
        { texto: "À {{compradora.razaoSocial}}, {{compradora.endereco}}" },
        { texto: "{{#parcelas}}" },
        { texto: "{{numero}}ª parcela: {{valor}} ({{valorExtenso}}), {{prazo}}" },
        { texto: "{{/parcelas}}" },
      ]),
      reg.dados,
    );
    if ("erro" in gerado) throw new Error(gerado.erro);
    const linhas = paragrafosDoModelo(gerado);
    expect(linhas[1]).toBe(
      "À Compradora A S.A., Rua das Palmeiras, 100, Sala 12, Centro, Cidade Exemplo/SC, CEP 89000-000",
    );
    expect(linhas.slice(2)).toEqual([
      "1ª parcela: R$ 1.700.000,00 (um milhão e setecentos mil reais), 12 meses após o closing",
      "2ª parcela: R$ 1.700.000,00 (um milhão e setecentos mil reais), 30/06/2028",
    ]);
  });
});

describe("ofertas: termos da carta (2026-11-30)", () => {
  it("grava, mostra e copia para as condições os prazos, multas, apelidos e testemunhas", async () => {
    const { aceitarOferta, condicoesDaOferta } = await import("./ofertas");
    const g = acesso("gestor");
    const base = {
      compradoraId: compradoraA,
      data: "2026-11-30",
      instrumento: "loi" as const,
      enterpriseValue: "8.500.000,00",
      perfis: [await perfilDeDeal("advogado")],
    };
    expect(
      await criarOferta(g, negocioId, {
        ...base,
        termos: { testemunhas: [{ nome: "Pedro Teste", email: "x" }] },
      }),
    ).toMatchObject({ erro: "ofertas.erros.emailInvalido" });
    expect(await criarOferta(g, negocioId, { ...base, termos: { exclusividadeDias: "abc" } })).toMatchObject({
      erro: "ofertas.erros.numeroInvalido",
    });
    const r = await criarOferta(g, negocioId, {
      ...base,
      termos: {
        exclusividadeDias: "90",
        exclusividadeMulta: "500.000,00",
        exclusividadeMultaPercentual: "10",
        naoConcorrenciaPrazo: "2 anos",
        naoConcorrenciaLimite: "3 anos",
        naoConcorrenciaMulta: "1.000.000,00",
        naoConcorrenciaMultaPercentual: "50",
        confidencialidadeAnos: "3",
        negociacaoDias: "90",
        renovacaoDias: "30",
        dataAlvo: "2027-03-31",
        validadeDias: "2",
        prazoClosing: "entre 3 e 6 meses",
        apelidoVendedoras: "GD",
        apelidoCompradora: "Alfa Soft",
        testemunhas: [{ nome: "Pedro Ficticio Rocha", email: "pedro@exemplo.test" }],
      },
    });
    if (!("id" in r)) throw new Error(r.erro);
    const o = (await ofertasDoNegocio(g, negocioId))!.ofertas.find((x) => x.id === r.id)!;
    expect(o.termos).toEqual({
      exclusividadeDias: 90,
      exclusividadeMulta: "500000.00",
      exclusividadeMultaPercentual: "10",
      naoConcorrenciaPrazo: "2 anos",
      naoConcorrenciaLimite: "3 anos",
      naoConcorrenciaMulta: "1000000.00",
      naoConcorrenciaMultaPercentual: "50",
      confidencialidadeAnos: 3,
      negociacaoDias: 90,
      renovacaoDias: 30,
      dataAlvo: "2027-03-31",
      validadeDias: 2,
      prazoClosing: "entre 3 e 6 meses",
      apelidoVendedoras: "GD",
      apelidoCompradora: "Alfa Soft",
      testemunhas: [{ nome: "Pedro Ficticio Rocha", email: "pedro@exemplo.test" }],
    });
    expect(await aceitarOferta(g, r.id)).toMatchObject({ ok: true });
    expect((await condicoesDaOferta(g, negocioId))?.condicoes.termos).toMatchObject({
      exclusividadeDias: 90,
      apelidoVendedoras: "GD",
    });

    // Gerar documento a partir da oferta (destino "oferta"): data room com o sigilo da oferta, ligado a ela.
    const tp = await import("./templates");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { paragrafosDoModelo } = await import("@/server/templates/motor");
    const modelo = await tp.criarTemplate(
      g,
      { nome: "LOI", alvo: "oferta" },
      docxDeParagrafos([
        { texto: "{{oferta.compradora}} ({{condicoes.apelidoCompradora}}), {{oferta.instrumento}}" },
        { texto: "Valuation: {{condicoes.valuation}} ({{condicoes.valuationExtenso}})" },
        {
          texto:
            "Exclusividade por {{condicoes.exclusividadeDiasTexto}}, multa de {{condicoes.exclusividadeMulta}}.",
        },
        { texto: "{{#testemunhas}}Testemunha: {{nome}}{{/testemunhas}}" },
      ]),
      "loi.docx",
    );
    if ("erro" in modelo) throw new Error(modelo.erro);
    expect(modelo.foraDoCatalogo).toEqual([]);
    expect(await tp.gerarDoTemplate(acesso("compb2"), modelo.id, r.id)).toEqual({
      erro: "templates.erros.ofertaObrigatorio",
    });
    const gerado = await tp.gerarDoTemplate(g, modelo.id, r.id);
    if ("erro" in gerado) throw new Error(gerado.erro);
    if (gerado.alvo !== "oferta") throw new Error("destino");
    const [versao] = (
      await dono.query(`select chave, situacao, template_origem_id from documento_versao where id = $1`, [
        gerado.versaoId,
      ])
    ).rows as { chave: string; situacao: string; template_origem_id: string }[];
    expect(versao.template_origem_id).toBe(modelo.id);
    expect(versao.situacao).toBe("disponivel");
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    expect(paragrafosDoModelo((await lerArquivo(versao.chave))!)).toEqual([
      "Compradora A S.A. (Alfa Soft), LOI",
      "Valuation: R$ 8.500.000,00 (oito milhões e quinhentos mil reais)",
      "Exclusividade por 90 (noventa) dias, multa de R$ 500.000,00.",
      "Testemunha: Pedro Ficticio Rocha",
    ]);
    const daOferta = (await ofertasDoNegocio(g, negocioId))!.ofertas.find((x) => x.id === r.id)!;
    expect(daOferta.arquivos.map((x) => x.nomeArquivo)).toContain(gerado.nomeArquivo);
    // Outra compradora não vê o documento no data room.
    const { dataRoomDoNegocio } = await import("./documentos");
    const verDoc = async (nome: string) =>
      Boolean(
        (await dataRoomDoNegocio(acesso(nome), negocioId).catch(() => null))?.documentos.some((d) =>
          d.versoes.some((v) => v.id === gerado.versaoId),
        ),
      );
    expect(await verDoc("gestor")).toBe(true);
    expect(await verDoc("compb2")).toBe(false);
    await tp.excluirTemplate(g, modelo.id);
  });
});

describe("ofertas: importar a partir da carta de intenções (2026-11-30)", () => {
  it("prévia preenche a oferta pela análise e a confirmação cria a oferta e grava a carta no data room com sigilo", async () => {
    const imp = await import("./ofertas-importacao");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { LOI_DE_TESTE } = await import("@/testes/loi-de-teste");
    const g = acesso("gestor");
    // A compradora da carta é a Compradora A do negócio.
    const texto = ["Carta de intenções", ...LOI_DE_TESTE].map((p) =>
      p.replace(/ALFA SOFT TECNOLOGIA SA/g, "COMPRADORA A SA"),
    );
    const docx = docxDeParagrafos(texto.map((t) => ({ texto: t })));
    expect(await imp.previaDeOfertaDoDocumento(acesso("curioso"), negocioId, docx)).toEqual({
      erro: "erros.acessoNegado",
    });
    expect(await imp.previaDeOfertaDoDocumento(g, negocioId, new Uint8Array([1, 2, 3]))).toEqual({
      erro: "ofertas.importar.erros.formato",
    });
    const previa = await imp.previaDeOfertaDoDocumento(g, negocioId, docx);
    if ("erro" in previa) throw new Error(previa.erro);
    expect(previa.compradoraReconhecida).toBe(true);
    expect(previa.oferta).toMatchObject({
      compradoraId: compradoraA,
      data: "2025-12-08",
      instrumento: "loi",
      enterpriseValue: "8.500.000,00",
      parcelaVista: "5.000.000,00",
      parcelas: [
        { valor: "1.500.000,00", data: "", meses: "12" },
        { valor: "1.500.000,00", data: "", meses: "24" },
      ],
      earnoutValor: "500.000,00",
      earnout: "condicionado ao atingimento das metas de receita",
      retencaoValor: "500.000,00",
      correcaoParcelas: "CDI",
    });
    expect(previa.oferta.termos).toMatchObject({
      exclusividadeDias: "90",
      renovacaoDias: "30",
      validadeDias: "2",
      confidencialidadeAnos: "3",
      earnoutMeses: "18",
      retencaoPrazo: "5º ano",
      retencaoMeses: "60",
      prazoClosing: "entre 3 e 6 meses",
      naoConcorrenciaPrazo: "2 anos",
      naoConcorrenciaLimite: "3 anos",
      naoConcorrenciaMulta: "1.000.000,00",
      naoConcorrenciaMultaPercentual: "50",
      exclusividadeMulta: "500.000,00",
      exclusividadeMultaPercentual: "10",
      dataAlvo: "2026-03-31",
      apelidoVendedoras: "GD",
      apelidoCompradora: "Alfa Soft",
      testemunhas: [{ nome: "Pedro Ficticio Rocha", email: "" }],
    });
    expect(previa.usados).toBeGreaterThanOrEqual(25);
    // Nada foi gravado na prévia.
    const antes = (await ofertasDoNegocio(g, negocioId))!.ofertas.length;

    const { termos, parcelas, ...resto } = previa.oferta;
    const r = await imp.importarOfertaDoDocumento(
      g,
      negocioId,
      {
        ...resto,
        parcelas: parcelas.map((p) => ({
          valor: p.valor,
          data: p.data,
          meses: p.meses ? Number(p.meses) : null,
        })),
        termos: termos as never,
        perfis: [await perfilDeDeal("advogado")],
      },
      docx,
      "loi-compradora-a.docx",
    );
    if ("erro" in r) throw new Error(r.erro);
    expect(r.avisoDocumento).toBeUndefined();
    const lista = (await ofertasDoNegocio(g, negocioId))!;
    expect(lista.ofertas.length).toBe(antes + 1);
    const o = lista.ofertas.find((x) => x.id === r.id)!;
    expect(Number(o.enterpriseValue)).toBe(8500000);
    expect(o.parcelas).toEqual([
      { valor: "1500000.00", data: "", meses: 12 },
      { valor: "1500000.00", data: "", meses: 24 },
    ]);
    expect(o.termos).toMatchObject({
      exclusividadeDias: 90,
      dataAlvo: "2026-03-31",
      apelidoVendedoras: "GD",
    });
    expect(o.arquivos.map((x) => x.nomeArquivo)).toEqual(["loi-compradora-a.docx"]);
    const { dataRoomDoNegocio } = await import("./documentos");
    const verDoc = async (nome: string) =>
      Boolean(
        (await dataRoomDoNegocio(acesso(nome), negocioId).catch(() => null))?.documentos.some((d) =>
          d.versoes.some((v) => v.id === r.versaoId),
        ),
      );
    expect(await verDoc("gestor")).toBe(true);
    expect(await verDoc("compb2")).toBe(false);
    const [ev] = (
      await dono.query(
        `select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'oferta.importada' order by ocorrido_em desc limit 1`,
        [tenantId],
      )
    ).rows;
    expect(ev.detalhes).toMatchObject({ ofertaId: r.id, versaoId: r.versaoId });
  });
});

describe("templates por tipo, PDF ou Word, editor nas telas (2026-11-30)", () => {
  const URL_EDITOR = "http://editor.exemplo.test";
  const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
  const antes = { url: process.env.EDITOR_DOCX_URL, segredo: process.env.EDITOR_DOCX_SEGREDO };
  beforeAll(() => {
    process.env.EDITOR_DOCX_URL = URL_EDITOR;
    process.env.EDITOR_DOCX_SEGREDO = SEGREDO;
  });
  afterAll(() => {
    if (antes.url === undefined) delete process.env.EDITOR_DOCX_URL;
    else process.env.EDITOR_DOCX_URL = antes.url;
    if (antes.segredo === undefined) delete process.env.EDITOR_DOCX_SEGREDO;
    else process.env.EDITOR_DOCX_SEGREDO = antes.segredo;
  });

  it("gera por tipo (só os templates do tipo), em PDF ou em Word, converte em PDF e vira template a partir do upload", async () => {
    const tp = await import("./templates");
    const ed = await import("./editor-docx");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { pdfComTexto } = await import("@/testes/pdf-de-teste");
    const g = acesso("gestor");
    const pdfFalso = pdfComTexto(["PDF convertido de teste"]);
    let conversoes = 0;
    const converter = async () => {
      conversoes++;
      return pdfFalso;
    };
    // Servidor de edição simulado (ConvertService e download do resultado).
    const chamar = (async (url: string | URL) => {
      if (String(url).includes("ConvertService"))
        return Response.json({ endConvert: true, fileUrl: URL_EDITOR + "/cache/resultado.pdf" });
      return new Response(Buffer.from(pdfFalso));
    }) as typeof fetch;
    const modelo = docxDeParagrafos([{ texto: "Projeto {{negocio.codinome}} – {{vendedora.razaoSocial}}" }]);
    const doNegocio = await tp.criarTemplate(
      g,
      { nome: "Carta do negócio", alvo: "negocio" },
      modelo,
      "carta.docx",
    );
    const doTeaser = await tp.criarTemplate(
      g,
      { nome: "Teaser", alvo: "ebook_teaser" },
      docxDeParagrafos([{ texto: "{{material.nome}} v{{material.versao}} do {{negocio.codinome}}" }]),
      "teaser.docx",
    );
    if ("erro" in doNegocio || "erro" in doTeaser) throw new Error("template");
    // Teaser não aceita tag que revela a vendedora.
    expect(
      await tp.criarTemplate(g, { nome: "Teaser ruim", alvo: "ebook_teaser" }, modelo, "x.docx"),
    ).toMatchObject({
      foraDoCatalogo: ["{{vendedora.razaoSocial}}"],
    });
    const lista = await tp.templatesParaGerar(g, "ebook_teaser");
    if ("erro" in lista) throw new Error(lista.erro);
    expect(lista.every((x) => x.alvo === "ebook_teaser")).toBe(true);
    expect(lista.map((x) => x.id)).toContain(doTeaser.id);
    expect(lista.map((x) => x.id)).not.toContain(doNegocio.id);

    // PDF: grava só o PDF (convertido).
    const emPdf = await tp.gerarDoTemplate(g, doNegocio.id, negocioId, { formato: "pdf", converter });
    if ("erro" in emPdf || emPdf.alvo !== "negocio") throw new Error("pdf");
    expect(emPdf).toMatchObject({ formato: "pdf" });
    expect(emPdf.nomeArquivo).toMatch(/\.pdf$/);
    const tipo = async (id: string) =>
      (await dono.query("select tipo_de_conteudo from documento_versao where id = $1", [id])).rows[0]
        ?.tipo_de_conteudo;
    expect(await tipo(emPdf.versaoId)).toBe("application/pdf");
    // Word: grava o DOCX; "Converter em PDF" cria nova versão do mesmo documento.
    const emWord = await tp.gerarDoTemplate(g, doNegocio.id, negocioId, { formato: "docx", converter });
    if ("erro" in emWord || emWord.alvo !== "negocio") throw new Error("docx");
    expect(await tipo(emWord.versaoId)).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    const convertida = await ed.converterVersaoEmPdf(g, emWord.versaoId, chamar);
    if ("erro" in convertida) throw new Error(convertida.erro);
    expect(await tipo(convertida.versaoId)).toBe("application/pdf");
    // A origem fica nas versões geradas do template; a conversão do Word vale para qualquer Word.
    const origemDe = async (id: string) =>
      (await dono.query("select template_origem_id as o from documento_versao where id = $1", [id])).rows[0]
        ?.o;
    expect(await origemDe(emPdf.versaoId)).toBe(doNegocio.id);
    expect(await origemDe(emWord.versaoId)).toBe(doNegocio.id);
    expect(await origemDe(convertida.versaoId)).toBeNull();
    const [doc] = (
      await dono.query(
        "select count(distinct documento_id)::int as docs from documento_versao where id = any($1)",
        [[emWord.versaoId, convertida.versaoId]],
      )
    ).rows;
    expect(doc.docs).toBe(1);

    // Transformar em template o documento enviado: o arquivo vem com o destino sugerido.
    const origem = await tp.arquivoParaTemplate(g, { tipo: "versao", id: emWord.versaoId });
    if ("erro" in origem) throw new Error(origem.erro);
    expect(origem.alvo).toBe("negocio");
    expect(await tp.arquivoParaTemplate(acesso("curioso"), { tipo: "versao", id: emWord.versaoId })).toEqual({
      erro: "erros.acessoNegado",
    });
    const deNovo = await tp.criarTemplate(
      g,
      { nome: "A partir do upload", alvo: origem.alvo },
      new Uint8Array(Buffer.from(origem.conteudo, "base64")),
      origem.nome,
    );
    if ("erro" in deNovo) throw new Error(deNovo.erro);

    // Material a partir de template: PDF convertido como versão; com Word, o Word fica ligado à versão.
    const material = await tp.gerarDoTemplate(g, doTeaser.id, negocioId, {
      formato: "docx",
      material: { identidade: "tenant", incluiValuation: false },
      converter,
    });
    if ("erro" in material || material.alvo !== "material") throw new Error("material");
    const [v] = (
      await dono.query("select situacao, docx_chave, documento_versao_id from ebook_versao where id = $1", [
        material.ebookVersaoId,
      ])
    ).rows;
    expect(v.situacao).toBe("em_revisao");
    expect(v.docx_chave).toBeTruthy();
    expect(await tipo(v.documento_versao_id)).toBe("application/pdf");
    const { lerArquivo } = await import("@/server/arquivos/armazenamento");
    const { paragrafosDoModelo } = await import("@/server/templates/motor");
    const n = await obterNegocio(g, negocioId);
    expect(paragrafosDoModelo((await lerArquivo(v.docx_chave))!)).toEqual([
      "E-book teaser v" + material.numero + " do " + n!.codinome,
    ]);
    // Editar o Word da versão em revisão gera o PDF de novo na mesma versão.
    const salvo = await ed.salvarMaterial(
      g,
      material.ebookVersaoId,
      docxDeParagrafos([{ texto: "Texto revisado no navegador" }]),
      chamar,
    );
    expect(salvo).toEqual({ ok: true, ebookVersaoId: material.ebookVersaoId });
    const [depois] = (
      await dono.query("select documento_versao_id from ebook_versao where id = $1", [material.ebookVersaoId])
    ).rows;
    expect(depois.documento_versao_id).not.toBe(v.documento_versao_id);
    expect(conversoes).toBeGreaterThanOrEqual(2);
    // Sem servidor de edição: PDF e materiais recusados com explicação.
    delete process.env.EDITOR_DOCX_URL;
    expect(await tp.gerarDoTemplate(g, doNegocio.id, negocioId, { formato: "pdf", converter })).toEqual({
      erro: "templates.erros.pdfSemEditorParaGerar",
    });
    expect(await tp.gerarDoTemplate(g, doTeaser.id, negocioId, { converter })).toEqual({
      erro: "templates.erros.materialSemEditor",
    });
    process.env.EDITOR_DOCX_URL = URL_EDITOR;
    for (const id of [doNegocio.id, doTeaser.id, deNovo.id]) await tp.excluirTemplate(g, id);
  });

  it("arquivo do contrato no editor: tokens, recusas, salvar cria nova versão e converte em PDF", async () => {
    const tp = await import("./templates");
    const ed = await import("./editor-docx");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { pdfComTexto } = await import("@/testes/pdf-de-teste");
    const g = acesso("gestor");
    const tela = await tp.telaDeTemplates(g);
    if ("erro" in tela) throw new Error(tela.erro);
    const contrato = tela.contratos.find((c) => c.nome.startsWith("Mandato de venda"))!;
    const modelo = await tp.criarTemplate(
      g,
      { nome: "Aditivo", alvo: "contrato" },
      docxDeParagrafos([{ texto: "Aditivo de {{contrato.titulo}}" }]),
      "aditivo.docx",
    );
    if ("erro" in modelo) throw new Error(modelo.erro);
    const gerado = await tp.gerarDoTemplate(g, modelo.id, contrato.id, { formato: "docx" });
    if ("erro" in gerado || gerado.alvo !== "contrato") throw new Error("gerado");
    // Quem não edita o contrato não abre o editor.
    expect(await ed.abrirArquivoDoContratoNoEditor(acesso("curioso"), gerado.arquivoId)).toEqual({
      erro: "documentos.editor.semPermissao",
    });
    const aberto = await ed.abrirArquivoDoContratoNoEditor(g, gerado.arquivoId);
    if ("erro" in aberto) throw new Error(aberto.erro);
    const url = String((aberto.config.editorConfig as { callbackUrl: string }).callbackUrl);
    const tokenDoEndereco = new URL(url).searchParams.get("t");
    const arquivoUrl = String((aberto.config.document as { url: string }).url);
    expect(await ed.arquivoParaOEditor(new URL(arquivoUrl).searchParams.get("t"))).toHaveProperty("conteudo");
    const editado = docxDeParagrafos([{ texto: "Aditivo editado no navegador" }]);
    const baixar = (async () => new Response(Buffer.from(editado))) as unknown as typeof fetch;
    const contar = async () =>
      (
        await dono.query("select count(*)::int as n from contrato_arquivo where contrato_id = $1", [
          contrato.id,
        ])
      ).rows[0].n as number;
    const antesDoSalvar = await contar();
    // Aviso sem o token do editor: recusado.
    expect(
      await ed.salvarDoEditor(tokenDoEndereco, { status: 2, url: URL_EDITOR + "/x.docx" }, null, baixar),
    ).toEqual({ error: 1 });
    // Origem fora do editor: recusada.
    const deFora = ed.assinar(
      { status: 2, url: "http://outro.exemplo.test/x.docx", exp: Math.floor(Date.now() / 1000) + 600 },
      SEGREDO,
    );
    expect(await ed.salvarDoEditor(tokenDoEndereco, { token: deFora }, null, baixar)).toEqual({ error: 1 });
    const doEditor = ed.assinar(
      { status: 2, url: URL_EDITOR + "/x.docx", exp: Math.floor(Date.now() / 1000) + 600 },
      SEGREDO,
    );
    expect(await ed.salvarDoEditor(tokenDoEndereco, { token: doEditor }, null, baixar)).toEqual({ error: 0 });
    expect(await contar()).toBe(antesDoSalvar + 1);
    // Salvar de novo sem mudança não cria outra versão.
    expect(await ed.salvarDoEditor(tokenDoEndereco, { token: doEditor }, null, baixar)).toEqual({ error: 0 });
    expect(await contar()).toBe(antesDoSalvar + 1);
    // Converter em PDF: novo arquivo do contrato.
    const pdf = pdfComTexto(["PDF do aditivo"]);
    const chamar = (async (u: string | URL) =>
      String(u).includes("ConvertService")
        ? Response.json({ endConvert: true, fileUrl: URL_EDITOR + "/cache/r.pdf" })
        : new Response(Buffer.from(pdf))) as typeof fetch;
    const conv = await ed.converterArquivoDoContratoEmPdf(g, gerado.arquivoId, chamar);
    if ("erro" in conv) throw new Error(conv.erro);
    const [novo] = (
      await dono.query("select tipo_de_conteudo, nome_arquivo from contrato_arquivo where id = $1", [
        conv.arquivoId,
      ])
    ).rows;
    expect(novo).toMatchObject({ tipo_de_conteudo: "application/pdf" });
    expect(novo.nome_arquivo).toMatch(/\.pdf$/);
    await tp.excluirTemplate(g, modelo.id);
  });

  it("Converter em PDF qualquer Word do data room: nova versão, mesma lista, e as recusas", async () => {
    const ed = await import("./editor-docx");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const { pdfComTexto } = await import("@/testes/pdf-de-teste");
    const { gravarDocumentoNoDataRoom } = await import("./documentos-gerados");
    const g = acesso("gestor");
    const pdf = pdfComTexto(["Convertido"]);
    const chamar = (async (u: string | URL) =>
      String(u).includes("ConvertService")
        ? Response.json({ endConvert: true, fileUrl: URL_EDITOR + "/cache/c.pdf" })
        : new Response(Buffer.from(pdf))) as typeof fetch;
    // Um Word qualquer enviado ao data room (não veio de template).
    const word = await gravarDocumentoNoDataRoom(g, negocioId, {
      titulo: "Minuta avulsa",
      nomeArquivo: "minuta.docx",
      conteudo: docxDeParagrafos([{ texto: "Minuta avulsa" }]),
      tipo: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    if ("erro" in word) throw new Error(word.erro);
    expect(await ed.converterVersaoEmPdf(acesso("curioso"), word.versaoId, chamar)).toMatchObject({
      erro: expect.any(String),
    });
    delete process.env.EDITOR_DOCX_URL;
    expect(await ed.converterVersaoEmPdf(g, word.versaoId, chamar)).toEqual({
      erro: "templates.erros.pdfSemEditorParaGerar",
    });
    process.env.EDITOR_DOCX_URL = URL_EDITOR;
    const r = await ed.converterVersaoEmPdf(g, word.versaoId, chamar);
    if ("erro" in r) throw new Error(r.erro);
    const acessos = async (id: string) =>
      (
        await dono.query(
          "select perfil_id, usuario_id from versao_acesso where versao_id = $1 order by perfil_id, usuario_id",
          [id],
        )
      ).rows;
    expect(await acessos(r.versaoId)).toEqual(await acessos(word.versaoId));
    // Duplicado: a versão mais recente já é o PDF deste Word.
    expect(await ed.converterVersaoEmPdf(g, word.versaoId, chamar)).toEqual({
      erro: "documentos.erros.jaConvertidaEmPdf",
    });
    const [ev] = (
      await dono.query(
        "select detalhes from evento_auditoria where tenant_id = $1 and tipo = 'documento.convertido_pdf' order by ocorrido_em desc limit 1",
        [tenantId],
      )
    ).rows;
    expect(ev.detalhes).toMatchObject({ versaoId: r.versaoId });
    // Versão esperando a revisão da anonimização: recusada.
    await dono.query("update documento_versao set situacao = 'anonimizacao' where id = $1", [word.versaoId]);
    expect(await ed.converterVersaoEmPdf(g, word.versaoId, chamar)).toEqual({
      erro: "documentos.editor.soDocx",
    });
    await dono.query("update documento_versao set situacao = 'disponivel' where id = $1", [word.versaoId]);
  });
});

describe("exportação do negócio com mensagens (2026-11-30)", () => {
  // Exportação do negócio na versão futura (desligada em 2026-11-30): volta quando for feita por completo.
  it.skip("inclui as conversas que quem exporta vê, com autor e texto; auditoria só com contagens", async () => {
    const { mensagensParaExportacao } = await import("./mensagens");
    const { exportarNegocio } = await import("./exportacao-do-negocio");
    const geral = { tipo: "deal" as const, id: null };
    const equipeA = "equipe:" + compradoraA;
    const doVendedor = await enviarMensagem(acesso("gestor"), negocioId, geral, "vendedor", {
      texto: "Texto fictício do lado vendedor para a exportação",
    });
    if (!("id" in doVendedor)) throw new Error(doVendedor.erro);
    const daEquipeA = await enviarMensagem(acesso("adva"), negocioId, geral, equipeA, {
      texto: "Texto fictício da equipe da Compradora A",
    });
    if (!("id" in daEquipeA)) throw new Error(daEquipeA.erro);
    const textos = (l: Awaited<ReturnType<typeof mensagensParaExportacao>>) =>
      (l ?? []).flatMap((c) => c.mensagens.map((m) => m.texto));
    // Administrador vê todos os canais, agrupados por conversa e canal, com autor.
    const doAdmin = (await mensagensParaExportacao(acesso("admin", true), negocioId))!;
    expect(textos(doAdmin)).toEqual(
      expect.arrayContaining([
        "Texto fictício do lado vendedor para a exportação",
        "Texto fictício da equipe da Compradora A",
      ]),
    );
    const vendedor = doAdmin.find((c) => c.alvo.tipo === "deal" && c.canal.id === "vendedor")!;
    expect(vendedor.mensagens.at(-1)?.autor).toBeTruthy();
    expect(doAdmin[0].alvo.tipo).toBe("deal"); // a conversa geral vem primeiro
    // Mesmo sigilo da aba Mensagens: a equipe da Compradora A não vê o canal do vendedor.
    const daA = (await mensagensParaExportacao(acesso("adva"), negocioId))!;
    expect(textos(daA)).toContain("Texto fictício da equipe da Compradora A");
    expect(textos(daA)).not.toContain("Texto fictício do lado vendedor para a exportação");
    expect(daA.some((c) => c.canal.id === "vendedor")).toBe(false);
    // O PDF traz o texto das mensagens; a auditoria, só as contagens.
    const r = await exportarNegocio(acesso("admin", true), negocioId);
    if ("erro" in r) throw new Error(r.erro);
    const pdf = Buffer.from(r.conteudo, "base64").toString("latin1");
    expect(pdf).toContain(
      Buffer.from("Texto fictício da equipe da Compradora A", "latin1").toString("latin1"),
    );
    const total = doAdmin.reduce((s, c) => s + c.mensagens.length, 0);
    const [ev] = (
      await dono.query(
        `select detalhes from evento_auditoria where tipo = 'negocio.exportado' and alvo_id = $1
         order by ocorrido_em desc limit 1`,
        [negocioId],
      )
    ).rows;
    expect(ev.detalhes).toMatchObject({ simulada: true, conversas: doAdmin.length, mensagens: total });
    expect(JSON.stringify(ev.detalhes)).not.toContain("Texto fictício");
  });
});

describe("documentos padrão das etapas com template (backlog de documentos)", () => {
  it("liga template a documento padrão, gera na etapa do negócio e respeita permissões", async () => {
    const ed = await import("./etapas-documentos");
    const tp = await import("./templates");
    const { docxDeParagrafos } = await import("@/server/arquivos/docx-simples");
    const admin = acesso("admin", true);
    const g = acesso("gestor");
    const modelo = await tp.criarTemplate(
      admin,
      { nome: "Ata da etapa", alvo: "negocio" },
      docxDeParagrafos([{ texto: "Projeto {{negocio.codinome}}" }]),
      "ata.docx",
    );
    const contrato = await tp.criarTemplate(
      admin,
      { nome: "Contrato qualquer", alvo: "contrato" },
      docxDeParagrafos([{ texto: "{{contrato.titulo}}" }]),
      "c.docx",
    );
    if ("erro" in modelo || "erro" in contrato) throw new Error("template");
    const padrao = (await listarEtapasPadrao(admin)).find((e) => e.nome === "Prospecção")!;
    // Só o cadastro geral edita; template precisa ser do destino Negócio.
    await expect(
      ed.salvarDocumentoPadrao(acesso("curioso"), { etapaPadraoId: padrao.id, nome: "Ata" }),
    ).rejects.toBeInstanceOf(AcessoNegado);
    expect(
      await ed.salvarDocumentoPadrao(admin, {
        etapaPadraoId: padrao.id,
        nome: "Ata",
        templateId: contrato.id,
      }),
    ).toEqual({ erro: "etapas.documentos.erros.templateInvalido" });
    expect(
      await ed.salvarDocumentoPadrao(admin, {
        etapaPadraoId: padrao.id,
        nome: "Ata de abertura",
        templateId: modelo.id,
      }),
    ).toEqual({ ok: true });
    expect(
      await ed.salvarDocumentoPadrao(admin, { etapaPadraoId: padrao.id, nome: "Lista sem modelo" }),
    ).toEqual({
      ok: true,
    });
    const cad = await ed.listarDocumentosPadrao(admin);
    expect(cad.templates.map((t) => t.id)).toEqual(expect.arrayContaining([modelo.id]));
    expect(cad.templates.map((t) => t.id)).not.toContain(contrato.id);
    const ata = cad.documentos.find((d) => d.nome === "Ata de abertura")!;
    const semModelo = cad.documentos.find((d) => d.nome === "Lista sem modelo")!;
    expect(ata).toMatchObject({ templateId: modelo.id, templateNome: "Ata da etapa" });

    // Na etapa do negócio (copiada da padrão): lista e gera no data room, na etapa.
    const etapa = (await etapasDoNegocio(g, negocioId))!.etapas.find((e) => e.nome === "Prospecção")!;
    expect((await ed.documentosPadraoDaEtapa(g, negocioId, etapa.id)).map((d) => d.nome)).toEqual([
      "Ata de abertura",
      "Lista sem modelo",
    ]);
    expect(await ed.gerarDocumentoPadrao(g, negocioId, etapa.id, semModelo.id)).toEqual({
      erro: "etapas.documentos.erros.semTemplate",
    });
    const gerado = await ed.gerarDocumentoPadrao(g, negocioId, etapa.id, ata.id);
    if ("erro" in gerado || gerado.alvo !== "negocio") throw new Error(JSON.stringify(gerado));
    const [v] = (
      await dono.query(
        `select d.titulo, d.etapa_id, v.template_origem_nome as origem from documento_versao v
         join documento d on d.id = v.documento_id where v.id = $1`,
        [gerado.versaoId],
      )
    ).rows;
    expect(v).toMatchObject({ titulo: "Ata de abertura", etapa_id: etapa.id, origem: "Ata da etapa" });
    // Documento padrão de outra etapa não vale nesta.
    const outra = (await etapasDoNegocio(g, negocioId))!.etapas.find((e) => e.nome === "Term Sheet")!;
    expect(await ed.gerarDocumentoPadrao(g, negocioId, outra.id, ata.id)).toEqual({
      erro: "etapas.documentos.erros.naoEncontrado",
    });
    // Quem não vê o negócio não gera.
    expect(await ed.gerarDocumentoPadrao(acesso("curioso"), negocioId, etapa.id, ata.id)).toEqual({
      erro: "etapas.documentos.erros.naoEncontrado",
    });
    // Editar (tirar o template) e excluir.
    expect(await ed.salvarDocumentoPadrao(admin, { id: ata.id, nome: "Ata de abertura" })).toEqual({
      ok: true,
    });
    expect(await ed.gerarDocumentoPadrao(g, negocioId, etapa.id, ata.id)).toEqual({
      erro: "etapas.documentos.erros.semTemplate",
    });
    expect(await ed.excluirDocumentoPadrao(admin, ata.id)).toEqual({ ok: true });
    expect(await ed.excluirDocumentoPadrao(admin, ata.id)).toEqual({
      erro: "etapas.documentos.erros.naoEncontrado",
    });
  });
});

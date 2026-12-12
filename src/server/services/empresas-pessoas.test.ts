import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { comTenant } from "@/server/db/cliente";
import { AcessoNegado, type AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { listarContasBancarias, revelarContaBancaria, salvarContaBancaria } from "./contas-bancarias";
import { excluirTipoDeVinculo, listarPapeis, listarTiposDeVinculo, salvarTipoDeVinculo } from "./cadastros";
import { criarEmpresa, editarEmpresa, excluirEmpresa, listarEmpresas, obterEmpresa } from "./empresas";
import {
  adicionarVinculo,
  cadastrarSocioSugerido,
  criarPessoa,
  criarPessoaNaEmpresa,
  editarPessoa,
  ligarContaAPessoa,
  listarPessoas,
  obterPessoa,
  pessoaVazia,
  revelarDadosSensiveis,
} from "./pessoas";

/** Empresas, papéis e pessoas (item 7) com dados sensíveis criptografados (item 24). */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
let tenantId = "";
let adminId = "";
let semPerfilId = "";

const CPF = "52998224725";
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

function acesso(usuarioId: string, administrador: boolean): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: `ep-${sufixo}`,
      nome: "Empresas e Pessoas",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Empresas e Pessoas",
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

async function criarConta(nome: string): Promise<string> {
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: nome, email: email(nome), emailVerified: true },
    { method: "admin" },
  );
  await dono.query(`insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`, [
    tenantId,
    u.id,
  ]);
  return u.id;
}

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Empresas e Pessoas') returning id`,
    [`ep-${sufixo}`],
  );
  tenantId = r.rows[0].id;
  adminId = await criarConta("admin");
  semPerfilId = await criarConta("semperfil");
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("cadastros padrão do tenant", () => {
  it("papéis, tipos de vínculo, empresa do contratante e usuários como pessoas; sem duplicar", async () => {
    await completarCadastrosPadrao(tenantId);
    await completarCadastrosPadrao(tenantId);
    const a = acesso(adminId, true);
    const papeis = await listarPapeis(a);
    expect(papeis).toHaveLength(12);
    expect(papeis.find((p) => p.nome === "Escritório de advocacia da compradora")?.perfilSugerido).toBe(
      "Advogado",
    );
    expect(await listarTiposDeVinculo(a)).toHaveLength(6);
    const empresas = await listarEmpresas(a);
    expect(empresas.filter((e) => e.doContratante)).toHaveLength(1);
    const pessoas = await listarPessoas(a);
    expect(
      pessoas
        .filter((p) => p.temConta)
        .map((p) => p.email)
        .sort(),
    ).toEqual([email("admin"), email("semperfil")]);
  });
});

describe("permissões", () => {
  it("sem perfil, nada: nem ver nem criar (e a negação é auditada)", async () => {
    const a = acesso(semPerfilId, false);
    await expect(listarEmpresas(a)).rejects.toBeInstanceOf(AcessoNegado);
    await expect(criarPessoa(a, { ...pessoaVazia, nome: "Ninguém" })).rejects.toBeInstanceOf(AcessoNegado);
    const ev = await dono.query(
      `select count(*)::int n from evento_auditoria where ator_id = $1 and tipo = 'acesso.negado'`,
      [semPerfilId],
    );
    expect(ev.rows[0].n).toBe(2);
  });
});

describe("empresas", () => {
  it("CNPJ válido e único no tenant; a empresa do contratante não é excluída", async () => {
    const a = acesso(adminId, true);
    expect(
      await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Alfa", cnpj: "11.222.333/0001-82" }),
    ).toHaveProperty("erro");
    const r = await criarEmpresa(a, {
      ...empresaVazia,
      razaoSocial: "Alfa Ltda",
      cnpj: "11.222.333/0001-81",
      cep: "01001-000",
    });
    expect(r).toHaveProperty("id");
    const dup = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Outra", cnpj: "11222333000181" });
    expect(dup).toMatchObject({
      erro: "cadastros.erros.empresaCnpjJaExiste",
      existenteId: (r as { id: string }).id,
    });
    const e = await obterEmpresa(a, (r as { id: string }).id);
    expect(e).toMatchObject({ cnpj: "11222333000181", cep: "01001000", pais: "Brasil" });
    // Estrangeira, sem CNPJ.
    expect(
      await criarEmpresa(a, {
        ...empresaVazia,
        razaoSocial: "Foreign Inc.",
        pais: "Estados Unidos",
        identificadorEstrangeiro: "EIN 12-3456789",
      }),
    ).toHaveProperty("id");
    const contratante = (await listarEmpresas(a)).find((x) => x.doContratante)!;
    expect(await excluirEmpresa(a, contratante.id)).toEqual({
      erro: "cadastros.erros.empresaContratanteNaoExcluivel",
    });
    expect(
      await editarEmpresa(a, contratante.id, {
        ...empresaVazia,
        razaoSocial: "Contratante S.A.",
        cnpj: "11222333000181",
      }),
    ).toHaveProperty("erro");
  });

  it("busca trata % e _ como texto, não como curinga (B6)", async () => {
    const a = acesso(adminId, true);
    expect((await listarEmpresas(a, { busca: "Alfa" })).length).toBeGreaterThan(0);
    expect(await listarEmpresas(a, { busca: "%" })).toEqual([]);
    expect(await listarEmpresas(a, { busca: "A_fa" })).toEqual([]);
    expect(await listarPessoas(a, { busca: "%" })).toEqual([]);
  });
});

describe("pessoas e dados sensíveis", () => {
  it("CPF gravado criptografado, mascarado na leitura, único no tenant; mostrar é auditado", async () => {
    const a = acesso(adminId, true);
    const r = await criarPessoa(a, {
      ...pessoaVazia,
      nome: "Maria Teste",
      email: "Maria@Exemplo.test",
      cpf: "529.982.247-25",
      documentoIdentidadeTipo: "cnh",
      rg: "12.345.678-9",
      rgOrgao: "Detran",
      rgUf: "rj",
      conjugeNome: "José Teste",
      conjugeRegime: "Comunhão parcial de bens",
    });
    if (!("id" in r)) throw new Error(r.erro);

    const banco = await dono.query(`select * from pessoa where id = $1`, [r.id]);
    const linha = JSON.stringify(banco.rows[0]);
    expect(linha).not.toContain(CPF);
    expect(linha).not.toContain("12.345.678-9");
    expect(linha).not.toContain("Comunhão");
    expect(banco.rows[0]).toMatchObject({
      email: "maria@exemplo.test",
      rg_uf: "RJ",
      documento_identidade_tipo: "cnh",
    });

    const p = await obterPessoa(a, r.id);
    expect(p?.mascarados).toMatchObject({
      cpf: "***.982.247-**",
      rg: "******-9",
      conjugeRegime: "••••••",
      conjugeCpf: null,
    });
    expect(JSON.stringify(p)).not.toContain(CPF);

    expect(await criarPessoa(a, { ...pessoaVazia, nome: "Outra Maria", cpf: CPF })).toMatchObject({
      erro: "cadastros.erros.pessoaCpfJaExiste",
      existenteId: r.id,
    });
    expect(
      await criarPessoa(a, { ...pessoaVazia, nome: "Outra", email: "maria@exemplo.test" }),
    ).toMatchObject({
      erro: "cadastros.erros.pessoaEmailJaExiste",
    });
    expect(await criarPessoa(a, { ...pessoaVazia, nome: "Inválida", cpf: "123.456.789-00" })).toHaveProperty(
      "erro",
    );

    const legiveis = await revelarDadosSensiveis(a, r.id);
    expect(legiveis).toMatchObject({
      cpf: CPF,
      rg: "12.345.678-9",
      conjugeRegime: "Comunhão parcial de bens",
    });
    const ev = await dono.query(
      `select count(*)::int n from evento_auditoria where alvo_id = $1 and tipo = 'pessoa.dados_sensiveis.vistos'`,
      [r.id],
    );
    expect(ev.rows[0].n).toBe(1);

    // Edição: em branco mantém; "limpar" apaga.
    expect(
      await editarPessoa(a, r.id, { ...pessoaVazia, nome: "Maria Teste", email: "maria@exemplo.test" }, [
        "rg",
      ]),
    ).toEqual({
      id: r.id,
    });
    const depois = await revelarDadosSensiveis(a, r.id);
    expect(depois).toMatchObject({ cpf: CPF, rg: null });
  });

  it("dados de outro tenant não abrem (RLS e chave por tenant)", async () => {
    const outro = await dono.query<{ id: string }>(
      `insert into tenant (slug, nome) values ($1, 'Outro') returning id`,
      [`ep2-${sufixo}`],
    );
    try {
      const vistas = await comTenant(outro.rows[0].id, (tx) =>
        tx.execute(`select count(*)::int n from pessoa`),
      );
      expect((vistas.rows[0] as { n: number }).n).toBe(0);
    } finally {
      await dono.query(`delete from tenant where id = $1`, [outro.rows[0].id]);
    }
  });

  it("vínculos com percentual só no tipo que pede; tipo em uso não sai", async () => {
    const a = acesso(adminId, true);
    const e = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Beta Ltda" });
    const p = await criarPessoa(a, { ...pessoaVazia, nome: "Sócio Beta" });
    if (!("id" in e) || !("id" in p)) throw new Error("cadastro");
    const tipos = await listarTiposDeVinculo(a);
    const socio = tipos.find((t) => t.nome === "Sócio")!;
    const contato = tipos.find((t) => t.nome === "Contato")!;
    expect(
      await adicionarVinculo(a, {
        pessoaId: p.id,
        empresaId: e.id,
        tipoId: socio.id,
        cargo: "",
        percentual: "33,5",
      }),
    ).toEqual({ ok: true });
    expect(
      await adicionarVinculo(a, {
        pessoaId: p.id,
        empresaId: e.id,
        tipoId: contato.id,
        cargo: "Diretor",
        percentual: "10",
      }),
    ).toEqual({
      ok: true,
    });
    expect(
      await adicionarVinculo(a, {
        pessoaId: p.id,
        empresaId: e.id,
        tipoId: socio.id,
        cargo: "",
        percentual: "120",
      }),
    ).toHaveProperty("erro");
    // O mesmo tipo de vínculo com a mesma empresa não se repete.
    expect(
      await adicionarVinculo(a, {
        pessoaId: p.id,
        empresaId: e.id,
        tipoId: contato.id,
        cargo: "Outro cargo",
        percentual: "",
      }),
    ).toEqual({ erro: "cadastros.erros.vinculoRepetido" });
    const detalhe = await obterEmpresa(a, e.id);
    expect(detalhe?.vinculos.map((v) => [v.tipo, v.percentual]).sort()).toEqual([
      ["Contato", null],
      ["Sócio", "33.5000"],
    ]);
    expect(await excluirTipoDeVinculo(a, socio.id)).toHaveProperty("erro");
    const novo = await salvarTipoDeVinculo(a, { nome: "Conselheiro", comPercentual: false });
    expect(novo).toHaveProperty("id");
    expect(await excluirTipoDeVinculo(a, (novo as { id: string }).id)).toEqual({ ok: true });
  });
});

describe("nova pessoa pela tela da empresa", () => {
  it("cria já vinculada; e-mail repetido devolve a existente para vincular; sem permissão, nada", async () => {
    const a = acesso(adminId, true);
    const e = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Gama Ltda" });
    if (!("id" in e)) throw new Error("cadastro");
    const contato = (await listarTiposDeVinculo(a)).find((t) => t.nome === "Contato")!;
    const base = {
      empresaId: e.id,
      tipoId: contato.id,
      cargo: "Diretora",
      nome: "Lia Gama",
      email: email("lia"),
    };
    const criada = await criarPessoaNaEmpresa(a, base);
    if (!("id" in criada)) throw new Error(criada.erro);
    const repetida = await criarPessoaNaEmpresa(a, { ...base, nome: "Lia G." });
    expect(repetida).toMatchObject({ erro: "cadastros.erros.pessoaEmailJaExiste", existenteId: criada.id });
    const outra = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Delta Ltda" });
    if (!("id" in outra)) throw new Error("cadastro");
    expect(await criarPessoaNaEmpresa(a, { ...base, empresaId: outra.id }, criada.id)).toEqual({
      id: criada.id,
    });
    // Tipo inválido: recusa antes de criar a pessoa (nada fica solto).
    expect(
      await criarPessoaNaEmpresa(a, { ...base, tipoId: "00000000-0000-0000-0000-000000000000", email: "" }),
    ).toHaveProperty("erro");
    expect((await listarPessoas(a)).filter((p) => p.nome.startsWith("Lia"))).toHaveLength(1);
    const detalhe = await obterPessoa(a, criada.id);
    expect(detalhe?.vinculos.map((v) => [v.empresa, v.cargo]).sort()).toEqual([
      ["Delta Ltda", "Diretora"],
      ["Gama Ltda", "Diretora"],
    ]);
    const ev = await dono.query(`select tipo from evento_auditoria where alvo_id = $1 order by tipo`, [
      criada.id,
    ]);
    expect(ev.rows.map((r) => r.tipo)).toEqual(
      expect.arrayContaining(["pessoa.criada", "pessoa.vinculo.adicionado"]),
    );
    await expect(criarPessoaNaEmpresa(acesso(semPerfilId, false), base)).rejects.toBeInstanceOf(AcessoNegado);
  });
});

describe("conta e pessoa", () => {
  it("o convite aceito liga a conta à pessoa já cadastrada com o mesmo e-mail", async () => {
    const a = acesso(adminId, true);
    const p = await criarPessoa(a, { ...pessoaVazia, nome: "Convidada", email: email("convidada") });
    if (!("id" in p)) throw new Error(p.erro);
    const conta = await criarConta("convidada");
    await comTenant(tenantId, (tx) =>
      ligarContaAPessoa(tx, tenantId, { usuarioId: conta, nome: "Convidada", email: email("convidada") }),
    );
    await comTenant(tenantId, (tx) =>
      ligarContaAPessoa(tx, tenantId, { usuarioId: conta, nome: "Convidada", email: email("convidada") }),
    );
    const lista = (await listarPessoas(a)).filter((x) => x.email === email("convidada"));
    expect(lista).toEqual([expect.objectContaining({ id: p.id, temConta: true })]);
  });
});

describe("menu lateral", () => {
  it("mostra só o permitido; favoritos e recolhido ficam guardados por usuário", async () => {
    const { alternarFavorito, definirMenuRecolhido, menuDoUsuario, ordenarFavoritos } =
      await import("./menu");
    const semPerfil = await menuDoUsuario(acesso(semPerfilId, false));
    expect(semPerfil.grupos.map((g) => g.chave)).toEqual(["inicio"]);

    const a = acesso(adminId, true);
    const inicial = await menuDoUsuario(a);
    expect(inicial.grupos.map((g) => g.chave)).toEqual(["inicio", "negocios", "cadastros", "administracao"]);
    expect(inicial.grupos[2].itens.map((i) => i.id)).toEqual(["empresas", "pessoas", "anonimizacoes"]);

    expect(await alternarFavorito(a, "pessoas")).toEqual(["pessoas"]);
    expect(await alternarFavorito(a, "inexistente")).toEqual(["pessoas"]);
    await definirMenuRecolhido(a, true);
    expect(await menuDoUsuario(a)).toMatchObject({ favoritos: ["pessoas"], recolhido: true });
    expect((await menuDoUsuario(acesso(semPerfilId, false))).favoritos).toEqual([]);
    expect(await alternarFavorito(a, "pessoas")).toEqual([]);
    // Ordem manual (arrastar no menu): só reordena os que já são favoritos.
    await alternarFavorito(a, "empresas");
    await alternarFavorito(a, "pessoas");
    expect(await ordenarFavoritos(a, ["pessoas", "inexistente", "empresas"])).toEqual([
      "pessoas",
      "empresas",
    ]);
    expect((await menuDoUsuario(a)).favoritos).toEqual(["pessoas", "empresas"]);
    expect(await ordenarFavoritos(a, ["empresas"])).toEqual(["empresas", "pessoas"]);
  });
});

describe("notificações", () => {
  it("cada pessoa vê só as suas; marcar todas e remover", async () => {
    const { marcarTodasComoLidas, minhasNotificacoes, notificar, removerNotificacao } =
      await import("./notificacoes");
    await comTenant(tenantId, async (tx) => {
      await notificar(tx, tenantId, adminId, "convite_aceito", { nome: "Fulana" }, "/usuarios");
      await notificar(tx, tenantId, adminId, "perfil_alterado");
      await notificar(tx, tenantId, semPerfilId, "dois_fatores_redefinido");
    });
    const minhas = await minhasNotificacoes(acesso(adminId, true));
    expect(minhas.naoLidas).toBe(2);
    expect(minhas.itens.map((n) => n.tipo).sort()).toEqual(["convite_aceito", "perfil_alterado"]);
    expect(minhas.itens.find((n) => n.tipo === "convite_aceito")?.parametros).toEqual({ nome: "Fulana" });

    // Não remove a notificação de outra pessoa.
    const deOutro = (await minhasNotificacoes(acesso(semPerfilId, false))).itens[0];
    await removerNotificacao(acesso(adminId, true), deOutro.id);
    expect((await minhasNotificacoes(acesso(semPerfilId, false))).itens).toHaveLength(1);

    await marcarTodasComoLidas(acesso(adminId, true));
    expect((await minhasNotificacoes(acesso(adminId, true))).naoLidas).toBe(0);
    await removerNotificacao(acesso(adminId, true), minhas.itens[0].id);
    expect((await minhasNotificacoes(acesso(adminId, true))).itens).toHaveLength(1);
  });
});

describe("sócio da Receita já cadastrado", () => {
  it("reaproveita a pessoa de mesmo nome e CPF compatível; homônimo com outro CPF vira outra pessoa", async () => {
    const a = acesso(adminId, true);
    const e1 = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Primeira Sociedade Ltda" });
    const e2 = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Segunda Companhia S.A." });
    if (!("id" in e1) || !("id" in e2)) throw new Error("empresas");
    const p = await criarPessoa(a, { ...pessoaVazia, nome: "José da Silva Sócio", cpf: "111.444.777-35" });
    if (!("id" in p)) throw new Error(p.erro);
    const r1 = await cadastrarSocioSugerido(
      a,
      e1.id,
      "JOSE DA SILVA SOCIO",
      "Sócio-Administrador",
      "***444777**",
    );
    expect(r1).toEqual({ id: p.id, existente: true });
    // Outra empresa do mesmo sócio: mesma pessoa, novo vínculo; repetir não duplica.
    expect(await cadastrarSocioSugerido(a, e2.id, "JOSE DA SILVA SOCIO", "Sócio", "***444777**")).toEqual({
      id: p.id,
      existente: true,
    });
    await cadastrarSocioSugerido(a, e2.id, "JOSE DA SILVA SOCIO", "Sócio", "***444777**");
    const pessoa = await obterPessoa(a, p.id);
    expect(pessoa?.vinculos.map((v) => v.empresa).sort()).toEqual([
      "Primeira Sociedade Ltda",
      "Segunda Companhia S.A.",
    ]);
    const homonimo = await cadastrarSocioSugerido(a, e1.id, "JOSE DA SILVA SOCIO", "Sócio", "***999999**");
    expect(homonimo).toMatchObject({ existente: false });
  });
});

describe("dados bancários", () => {
  it("guarda criptografado, mostra mascarado, revela com auditoria e mantém uma principal", async () => {
    const a = acesso(adminId, true);
    const e = await criarEmpresa(a, { ...empresaVazia, razaoSocial: "Assessoria Bancária Ltda" });
    if (!("id" in e)) throw new Error("empresa");
    const alvo = { tipo: "empresa" as const, id: e.id };
    const base = {
      bancoCodigo: "237",
      bancoNome: "",
      agencia: "0026",
      conta: "471538-1",
      tipoConta: "corrente",
    };
    expect(
      await salvarContaBancaria(a, alvo, { ...base, chavePix: "11.444.777/0001-62", tipoChavePix: "cnpj" }),
    ).toMatchObject({
      erro: "cadastros.contas.erros.chavePixInvalida",
    });
    const c1 = await salvarContaBancaria(a, alvo, {
      ...base,
      chavePix: "11.444.777/0001-61",
      tipoChavePix: "cnpj",
    });
    if (!("id" in c1)) throw new Error(c1.erro);
    const lista = await listarContasBancarias(a, alvo);
    expect(lista).toMatchObject([
      { bancoNome: "Bradesco", conta: "***8-1", chavePix: "***161", principal: true },
    ]);
    const cru = await dono.query(`select conta_cifrada from conta_bancaria where id = $1`, [c1.id]);
    expect(cru.rows[0].conta_cifrada).not.toContain("471538");
    expect(await revelarContaBancaria(a, alvo, c1.id)).toEqual({
      agencia: "0026",
      conta: "471538-1",
      chavePix: "11444777000161",
    });
    const c2 = await salvarContaBancaria(a, alvo, {
      ...base,
      bancoCodigo: "336",
      conta: "3380852-0",
      chavePix: "",
      tipoChavePix: "",
      principal: true,
    });
    if (!("id" in c2)) throw new Error(c2.erro);
    const depois = await listarContasBancarias(a, alvo);
    expect(depois.map((c) => [c.bancoNome, c.principal])).toEqual([
      ["C6 Bank", true],
      ["Bradesco", false],
    ]);
  });
});

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { strToU8, zipSync } from "fflate";
import { auth } from "@/server/auth/auth";
import type { AcessoTenant } from "./acesso";
import { listarAnexos } from "./anexos";
import { listarParticipacoes } from "./participacoes";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import {
  confirmarCadastro,
  proporCadastro,
  type Proposta,
  type ResultadoDoCadastro,
} from "./cadastro-por-documento";
import { revelarDadosSensiveis } from "./pessoas";
import { completarEmpresa, criarEmpresa, nomesParecidos, obterEmpresa } from "./empresas";
import { encontrarDocumentos, lerDocumento } from "./leitor-de-documentos";
import { pdfComTexto } from "@/testes/pdf-de-teste";
import { cnpjDoSocio } from "@/config/documentos";
import { imagemComTexto, pdfComTextoEImagem, pdfEscaneado } from "@/server/arquivos/ocr.fixture";

/** Cadastro a partir de documento (ADR-0021): leitura local, proposta e confirmação. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
let tenantId = "";
let adminId = "";

// Dados fictícios: CNPJ e CPFs válidos só pelos dígitos verificadores.
const CNPJ = "11.222.333/0001-81";
const CPF_SOCIA = "529.982.247-25";
const CPF_OUTRO = "111.444.777-35";

const CONTRATO = pdfComTexto([
  "CONTRATO SOCIAL DA EMPRESA EXEMPLO LTDA",
  `CNPJ ${CNPJ}`,
  `FULANA DE TAL, brasileira, casada, empresaria, inscrita no CPF sob o n. ${CPF_SOCIA};`,
  `BELTRANO SOUZA, brasileiro, solteiro, contador, CPF ${CPF_OUTRO};`,
  "CPF invalido que deve ser ignorado: 123.456.789-00",
]);

function acesso(): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: `pd-${sufixo}`,
      nome: "Por Documento",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Por Documento",
      logo: null,
    },
    usuario: {
      id: adminId,
      nome: "Teste",
      email: "",
      temAutenticador: false,
      temPasskey: false,
      doisFatoresAtivo: false,
    },
    administrador: true,
    exigeDoisFatores: false,
    sessaoId: "00000000-0000-0000-0000-000000000000",
    segundoFatorNaSessao: false,
  } as AcessoTenant;
}

function simularReceita() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.includes("/cnpj/v1/11222333000181")
        ? Response.json({
            razao_social: "EMPRESA EXEMPLO LTDA",
            cep: "20000-000",
            municipio: "RIO DE JANEIRO",
            uf: "RJ",
            qsa: [
              {
                nome_socio: "FULANA DE TAL",
                qualificacao_socio: "Sócio-Administrador",
                cnpj_cpf_do_socio: "***982247**",
              },
              // Empresa sócia (a Receita informa só a raiz do CNPJ) e um administrador que não é sócio.
              {
                identificador_de_socio: 1,
                nome_socio: "HOLDING DE TESTE S.A.",
                qualificacao_socio: "Sócio",
                cnpj_cpf_do_socio: "12345678",
              },
              {
                nome_socio: "CICLANO ADMINISTRADOR",
                qualificacao_socio: "Administrador",
                cnpj_cpf_do_socio: "",
              },
            ],
          })
        : new Response("erro", { status: 500 }),
    ),
  );
}

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Por Documento') returning id`,
    [`pd-${sufixo}`],
  );
  tenantId = r.rows[0].id;
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: "admin", email: `admin-${sufixo}@exemplo.test`, emailVerified: true },
    { method: "admin" },
  );
  adminId = u.id;
  await dono.query(
    `insert into vinculo_tenant (tenant_id, usuario_id, situacao, administrador) values ($1, $2, 'ativo', true)`,
    [tenantId, adminId],
  );
  await completarCadastrosPadrao(tenantId);
});

afterEach(() => vi.unstubAllGlobals());

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("leitor local", () => {
  it("acha CNPJ e CPFs válidos, com o nome próximo, e ignora os inválidos", async () => {
    const l = await lerDocumento(CONTRATO);
    expect(l.temTexto).toBe(true);
    expect(l.cnpjs).toEqual(["11222333000181"]);
    expect(l.cpfs).toEqual([
      { cpf: "52998224725", nomeProximo: "FULANA DE TAL" },
      { cpf: "11144477735", nomeProximo: "BELTRANO SOUZA" },
    ]);
    expect(l.categoriaSugerida).toBe("contrato-social");
  });

  it("aceita o espaço que o OCR põe ao redor de pontos, barra e traço", () => {
    const l = encontrarDocumentos(
      "NOME\nFULANA DE TAL EXEMPLO\nRES. CONTRAN\nAKKKKKK XXX WWWW\nCPF / CNPJ\n529. 982.247 -25 PLACA ABC1234\nEmpresa 11. 222.333/ 0001-81",
    );
    expect(l.cpfs).toEqual([{ cpf: "52998224725", nomeProximo: "FULANA DE TAL EXEMPLO" }]);
    expect(l.cnpjs).toEqual(["11222333000181"]);
    // Sem ponto nem traço, números separados por espaço não viram CPF.
    expect(encontrarDocumentos("529 982 247 25").cpfs).toEqual([]);
  });

  it("PDF sem texto e arquivo que não é PDF não quebram", async () => {
    expect((await lerDocumento(pdfComTexto([]))).temTexto).toBe(false);
    expect(encontrarDocumentos("nada aqui").cnpjs).toEqual([]);
  });
});

describe("proposta e confirmação", () => {
  it("propõe sem gravar; confirma empresa, sócia com CPF, outra pessoa, vínculo e anexo", async () => {
    simularReceita();
    const a = acesso();
    const p = (await proporCadastro(a, { nome: "contrato.pdf", conteudo: CONTRATO })) as Proposta;
    expect(p.empresas).toHaveLength(1);
    expect(p.empresas[0]).toMatchObject({ razaoSocial: "EMPRESA EXEMPLO LTDA", existenteId: null });
    expect(p.empresas[0].socios).toEqual([
      {
        nome: "Fulana de Tal",
        qualificacao: "Sócio-Administrador",
        tipo: "pf",
        documento: "***982247**",
        cpf: "52998224725",
        percentual: "",
        existenteId: null,
      },
      {
        nome: "HOLDING DE TESTE S.A.",
        qualificacao: "Sócio",
        tipo: "pj",
        documento: "12345678",
        cpf: null,
        percentual: "",
        existenteId: null,
      },
      {
        nome: "Ciclano Administrador",
        qualificacao: "Administrador",
        tipo: "pf",
        documento: "",
        cpf: null,
        percentual: "",
        existenteId: null,
      },
    ]);
    expect(p.pessoas).toEqual([{ cpf: "11144477735", nome: "Beltrano Souza", existenteId: null }]);
    const antes = await dono.query(`select count(*)::int n from empresa where tenant_id = $1`, [tenantId]);

    const r = await confirmarCadastro(
      a,
      {
        empresas: p.empresas.map((e) => ({
          ...e,
          incluir: true,
          socios: e.socios.map((s) => ({ ...s, incluir: true })),
        })),
        pessoas: p.pessoas.map((x) => ({ ...x, incluir: true })),
        anexo: { guardar: true, categoria: "contrato-social" },
      },
      { nome: "contrato.pdf", conteudo: CONTRATO },
    );
    if ("erro" in r) throw new Error(r.erro);
    expect(r).toMatchObject({
      empresasCriadas: 2,
      pessoasCriadas: 3,
      vinculosCriados: 2,
      anexoGuardado: true,
      falhas: [],
    });

    const depois = await dono.query(`select count(*)::int n from empresa where tenant_id = $1`, [tenantId]);
    expect(depois.rows[0].n).toBe(antes.rows[0].n + 2);
    const empresaId = r.destino!.split("/").at(-1)!;
    const e = await obterEmpresa(a, empresaId);
    expect(e?.vinculos.map((v) => [v.pessoa, v.tipo, v.cargo])).toEqual([
      ["Ciclano Administrador", "Administrador", "Administrador"],
      ["Fulana de Tal", "Sócio", "Sócio-Administrador"],
    ]);
    const { socias } = await listarParticipacoes(a, empresaId);
    expect(socias.map((x) => [x.nome, x.cnpj, x.qualificacao])).toEqual([
      ["HOLDING DE TESTE S.A.", "12345678000195", "Sócio"],
    ]);
    expect(await listarAnexos(a, { tipo: "empresa", id: empresaId })).toHaveLength(1);

    // Lendo de novo: tudo aparece como já cadastrado, e confirmar não duplica.
    simularReceita();
    const p2 = (await proporCadastro(a, { nome: "contrato.pdf", conteudo: CONTRATO })) as Proposta;
    expect(p2.empresas[0].existenteId).toBe(empresaId);
    expect(p2.empresas[0].socios.every((x) => x.existenteId)).toBe(true);
    expect(p2.pessoas[0].existenteId).not.toBeNull();
    const r2 = await confirmarCadastro(
      a,
      {
        empresas: p2.empresas.map((x) => ({
          ...x,
          incluir: true,
          socios: x.socios.map((s) => ({ ...s, incluir: true })),
        })),
        pessoas: p2.pessoas.map((x) => ({ ...x, incluir: true })),
        anexo: { guardar: false, categoria: "outro" },
      },
      null,
    );
    expect(r2).toMatchObject({ empresasCriadas: 0, pessoasCriadas: 0, vinculosCriados: 0 });

    // Nada marcado: recusa com aviso, em vez de "concluir" sem fazer nada.
    const nada = await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: p2.pessoas.map((x) => ({ ...x, incluir: false })),
        anexo: { guardar: true, categoria: "outro" },
      },
      { nome: "documento.pdf", conteudo: CONTRATO },
    );
    expect(nada).toEqual({ erro: "cadastros.porDocumento.erros.nadaMarcado" });

    // Pessoa já cadastrada marcada: nada é criado e o documento é guardado nela.
    const pessoaId = p2.pessoas[0].existenteId!;
    const r3 = await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: [{ ...p2.pessoas[0], incluir: true }],
        anexo: { guardar: true, categoria: "outro" },
      },
      { nome: "documento.pdf", conteudo: CONTRATO },
    );
    expect(r3).toMatchObject({ pessoasCriadas: 0, anexoGuardado: true });
    expect(await listarAnexos(a, { tipo: "pessoa", id: pessoaId })).toHaveLength(1);

    // Mesmo arquivo de novo na mesma pessoa: não duplica o anexo (avisa).
    const r4 = await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: [
          {
            ...p2.pessoas[0],
            incluir: true,
            // Lidos do documento: completam só o que está vazio.
            dataNascimento: "1980-03-15",
            documento: { tipo: "cnh", numero: "12345678900", orgao: "DETRAN", uf: "RJ" },
          },
        ],
        anexo: { guardar: true, categoria: "outro" },
      },
      { nome: "documento.pdf", conteudo: CONTRATO },
    );
    expect(r4).toMatchObject({ pessoasCriadas: 0, pessoasCompletadas: 1, anexoGuardado: false });
    if ("erro" in r4) throw new Error(r4.erro);
    expect(r4.falhas.map((x) => x.erro.erro)).toEqual(["cadastros.anexos.erros.repetido"]);
    expect(await listarAnexos(a, { tipo: "pessoa", id: pessoaId })).toHaveLength(1);
    const banco = await dono.query(
      `select data_nascimento::text d, documento_identidade_tipo t, rg_orgao o, rg_uf u from pessoa where id = $1`,
      [pessoaId],
    );
    expect(banco.rows[0]).toEqual({ d: "1980-03-15", t: "cnh", o: "DETRAN", u: "RJ" });
    expect(await revelarDadosSensiveis(a, pessoaId)).toMatchObject({ rg: "12345678900" });

    // Lido de novo com outros valores: nada que já existe é trocado.
    const r5 = await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: [
          {
            ...p2.pessoas[0],
            incluir: true,
            dataNascimento: "1990-01-01",
            documento: { tipo: "rg", numero: "11.111.111-1", orgao: "SSP", uf: "SP" },
          },
        ],
        anexo: { guardar: false, categoria: "outro" },
      },
      null,
    );
    expect(r5).toMatchObject({ pessoasCompletadas: 0 });
    const semTroca = await dono.query(
      `select data_nascimento::text d, documento_identidade_tipo t, rg_orgao o from pessoa where id = $1`,
      [pessoaId],
    );
    expect(semTroca.rows[0]).toEqual({ d: "1980-03-15", t: "cnh", o: "DETRAN" });

    // Aberto da pessoa ("Completar dados com documento"): sem nada marcado, o documento vai para ela.
    const outro = new TextEncoder().encode("%PDF-1.4 outro documento ficticio");
    const r6 = await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: [],
        anexo: { guardar: true, categoria: "rg" },
        alvo: { tipo: "pessoa", id: pessoaId },
      },
      { nome: "rg.pdf", conteudo: outro },
    );
    expect(r6).toMatchObject({ anexoGuardado: true, destino: `/pessoas/${pessoaId}` });
    expect(await listarAnexos(a, { tipo: "pessoa", id: pessoaId })).toHaveLength(2);
    // Sem alvo e sem nada marcado continua recusado.
    expect(
      await confirmarCadastro(
        a,
        { empresas: [], pessoas: [], anexo: { guardar: true, categoria: "rg" } },
        {
          nome: "rg.pdf",
          conteudo: outro,
        },
      ),
    ).toEqual({ erro: "cadastros.porDocumento.erros.nadaMarcado" });
  });

  it("lê DOCX fictício pelo mesmo fluxo de proposta; DOCX corrompido vira sem texto", async () => {
    simularReceita();
    const a = acesso();
    const par = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const docx = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8(
        `<w:document><w:body>${par("CONTRATO SOCIAL DA EMPRESA EXEMPLO LTDA")}${par(`CNPJ ${CNPJ}`)}${par(
          `FULANA DE TAL, brasileira, casada, empresaria, inscrita no CPF sob o n. ${CPF_SOCIA};`,
        )}${par(`BELTRANO SOUZA, brasileiro, solteiro, contador, CPF ${CPF_OUTRO};`)}</w:body></w:document>`,
      ),
    });
    const p = (await proporCadastro(a, { nome: "contrato.docx", conteudo: docx })) as Proposta;
    expect(p.temTexto).toBe(true);
    expect(p.categoriaSugerida).toBe("contrato-social");
    // (o teste anterior já cadastrou a empresa e as pessoas: aqui vêm como já cadastradas)
    expect(p.empresas[0]).toMatchObject({ razaoSocial: "EMPRESA EXEMPLO LTDA" });
    expect(p.empresas[0].socios[0]).toMatchObject({ nome: "Fulana de Tal", cpf: "52998224725" });
    expect(p.pessoas.map((x) => x.cpf)).toEqual(["11144477735"]);

    // Pacote ZIP sem a extensão .docx não é aceito; .docx corrompido não quebra.
    expect(await proporCadastro(a, { nome: "contrato.zip", conteudo: docx })).toEqual({
      erro: "cadastros.porDocumento.erros.formatoNaoLido",
    });
    const quebrado = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const q = (await proporCadastro(a, { nome: "x.docx", conteudo: quebrado })) as Proposta;
    expect(q.temTexto).toBe(false);
  });

  it("imagem e PDF escaneado são lidos por OCR (ADR-0029), sempre como proposta a conferir", async () => {
    simularReceita();
    const a = acesso();
    const linhas = ["CONTRATO SOCIAL", `CNPJ ${CNPJ}`];
    const png = (await proporCadastro(a, {
      nome: "contrato.png",
      conteudo: await imagemComTexto(linhas),
    })) as Proposta;
    expect(png).toMatchObject({ temTexto: true, viaOcr: true, ocrParcial: false });
    expect(png.empresas.map((e) => e.cnpj)).toEqual(["11222333000181"]);
    expect(png.categoriaSugerida).toBe("contrato-social");

    const pdf = (await proporCadastro(a, {
      nome: "escaneado.pdf",
      conteudo: await pdfEscaneado([linhas]),
    })) as Proposta;
    expect(pdf).toMatchObject({ temTexto: true, viaOcr: true });
    expect(pdf.empresas.map((e) => e.cnpj)).toEqual(["11222333000181"]);

    // PDF com texto não passa por OCR; imagem ilegível vira "sem texto", sem quebrar.
    const digital = (await proporCadastro(a, { nome: "contrato.pdf", conteudo: CONTRATO })) as Proposta;
    expect(digital.viaOcr).toBe(false);
    const ilegivel = (await proporCadastro(a, {
      nome: "x.png",
      conteudo: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
    })) as Proposta;
    expect(ilegivel).toMatchObject({ temTexto: false, viaOcr: false });
  }, 90_000);

  it("RG em imagem (sem CPF) propõe a pessoa com o documento; categoria do anexo RG", async () => {
    const a = acesso();
    const p = (await proporCadastro(a, {
      nome: "rg.png",
      conteudo: await imagemComTexto([
        "ESTADO DO RIO DE JANEIRO",
        "SECRETARIA DE SEGURANCA PUBLICA",
        "CARTEIRA DE IDENTIDADE",
        "REGISTRO GERAL 12.345.678-9",
        "NOME",
        "LUCIANA TESTE FICTICIA",
        "FILIACAO",
        "DATA DE NASCIMENTO 15/03/1980",
      ]),
    })) as Proposta;
    expect(p.viaOcr).toBe(true);
    expect(p.categoriaSugerida).toBe("rg");
    expect(p.pessoas).toEqual([
      {
        cpf: "",
        nome: "Luciana Teste Ficticia",
        existenteId: null,
        dataNascimento: "1980-03-15",
        documento: { tipo: "rg", numero: "12.345.678-9", orgao: "SSP", uf: "RJ" },
      },
    ]);
  }, 90_000);

  it("PDF com texto só no rodapé e a CNH em imagem: OCR junta o texto e completa a pessoa do CPF", async () => {
    const a = acesso();
    const p = (await proporCadastro(a, {
      nome: "cnh-digital.pdf",
      conteudo: await pdfComTextoEImagem(
        ["Documento assinado digitalmente conforme MP 2.200-2/2001 (aviso fictício)"],
        [
          "CARTEIRA NACIONAL DE HABILITACAO",
          "NOME",
          "RENATO EXEMPLO TESTE",
          `CPF ${CPF_SOCIA}`,
          "DATA NASCIMENTO 20/07/1975",
          "REGISTRO 01234567890",
          "DETRAN-SP",
        ],
      ),
    })) as Proposta;
    expect(p).toMatchObject({ temTexto: true, viaOcr: true, categoriaSugerida: "cnh" });
    expect(p.pessoas).toHaveLength(1);
    expect(p.pessoas[0]).toMatchObject({
      cpf: "52998224725",
      dataNascimento: "1975-07-20",
      documento: { tipo: "cnh", numero: "01234567890", orgao: "DETRAN", uf: "SP" },
    });
  }, 90_000);

  it('PDF que já tem CPF no texto também lê a imagem; ficha com "Nome:" propõe a pessoa sem CPF', async () => {
    simularReceita();
    const a = acesso();
    const p = (await proporCadastro(a, {
      nome: "ficha.pdf",
      conteudo: await pdfComTextoEImagem(
        [`BELTRANO SOUZA, CPF ${CPF_OUTRO}`],
        [
          "FICHA CADASTRAL",
          "Nome: Rosa Exemplo Teste",
          "Data de nascimento: 02/04/1990",
          "Telefone: (21) 3333-4444",
        ],
      ),
    })) as Proposta;
    expect(p.viaOcr).toBe(true);
    expect(p.pessoas.map((x) => x.cpf)).toEqual(["11144477735", ""]);
    expect(p.pessoas[1]).toMatchObject({
      nome: "Rosa Exemplo Teste",
      dataNascimento: "1990-04-02",
      telefone: "(21) 3333-4444",
    });
  }, 90_000);

  it("confirma RG criptografado, passaporte em documento estrangeiro; pessoa já cadastrada só tem os campos vazios completados", async () => {
    const a = acesso();
    const r = (await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: [
          {
            incluir: true,
            existenteId: null,
            nome: "Helena Ficticia Rg",
            cpf: "",
            dataNascimento: "1980-03-15",
            documento: { tipo: "rg", numero: "98.765.432-1", orgao: "SSP", uf: "rj" },
          },
          {
            incluir: true,
            existenteId: null,
            nome: "Maria Clara Passaporte",
            cpf: "",
            passaporte: { numero: "FZ123456", pais: "BRA", tipo: "passaporte" },
            nacionalidade: "BRA",
          },
        ],
        anexo: { guardar: false, categoria: "rg" },
      },
      null,
    )) as ResultadoDoCadastro;
    expect(r).toMatchObject({ pessoasCriadas: 2, falhas: [] });
    const { rows } = await dono.query(
      `select id, nome, rg_cifrado, rg_orgao, rg_uf, documento_identidade_tipo, to_char(data_nascimento, 'YYYY-MM-DD') as nasc,
              nacionalidade, documento_estrangeiro_cifrado
         from pessoa where tenant_id = $1 and nome in ('Helena Ficticia Rg', 'Maria Clara Passaporte') order by nome`,
      [tenantId],
    );
    const [helena, maria] = rows;
    expect(helena).toMatchObject({
      rg_orgao: "SSP",
      rg_uf: "RJ",
      documento_identidade_tipo: "rg",
      nasc: "1980-03-15",
    });
    expect(JSON.stringify(helena)).not.toContain("98.765.432");
    expect(JSON.stringify(maria)).not.toContain("FZ123456");
    expect(maria.nacionalidade).toBe("brasileira");
    expect(await revelarDadosSensiveis(a, helena.id)).toMatchObject({ rg: "98.765.432-1" });
    expect(await revelarDadosSensiveis(a, maria.id)).toMatchObject({
      documentoEstrangeiro: "Passaporte FZ123456 (BRA)",
    });

    // Já cadastrada: só os campos vazios são completados (nascimento e documento estavam vazios);
    // o passaporte que já existia não muda.
    const r2 = (await confirmarCadastro(
      a,
      {
        empresas: [],
        pessoas: [
          {
            incluir: true,
            existenteId: maria.id,
            nome: "Maria Clara Passaporte",
            cpf: "",
            dataNascimento: "1999-01-01",
            documento: { tipo: "cnh", numero: "11122233344", orgao: "DETRAN", uf: "SP" },
          },
        ],
        anexo: { guardar: false, categoria: "outro" },
      },
      null,
    )) as ResultadoDoCadastro;
    expect(r2).toMatchObject({ pessoasCriadas: 0, pessoasCompletadas: 1 });
    const depois = await dono.query(
      `select to_char(data_nascimento, 'YYYY-MM-DD') as nasc, documento_identidade_tipo, rg_orgao from pessoa where id = $1`,
      [maria.id],
    );
    expect(depois.rows[0]).toMatchObject({
      nasc: "1999-01-01",
      documento_identidade_tipo: "cnh",
      rg_orgao: "DETRAN",
    });
    expect(await revelarDadosSensiveis(a, maria.id)).toMatchObject({
      rg: "11122233344",
      documentoEstrangeiro: "Passaporte FZ123456 (BRA)",
    });

    // Formato inválido (data, UF) é recusado.
    expect(
      await confirmarCadastro(
        a,
        {
          empresas: [],
          pessoas: [{ incluir: true, existenteId: null, nome: "X Y", cpf: "", dataNascimento: "15/03/1980" }],
          anexo: { guardar: false, categoria: "outro" },
        },
        null,
      ),
    ).toEqual({ erro: "cadastros.porDocumento.erros.selecaoInvalida" });
  });

  it("recusa formato que não é lido e seleção inválida", async () => {
    const a = acesso();
    expect(
      await proporCadastro(a, { nome: "x.gif", conteudo: new TextEncoder().encode("GIF89a....") }),
    ).toEqual({
      erro: "cadastros.porDocumento.erros.formatoNaoLido",
    });
    expect(await confirmarCadastro(a, { empresas: "x" }, null)).toEqual({
      erro: "cadastros.porDocumento.erros.selecaoInvalida",
    });
  });
});

describe("empresa parecida sem CNPJ (ex.: a do contratante)", () => {
  it("compara nomes palavra por palavra, sem forma jurídica nem acentos", () => {
    expect(nomesParecidos("Bastos Tigre", "BASTOS-TIGRE, LOPES E FREITAS ADVOGADOS")).toBe(true);
    expect(nomesParecidos("Padaria São João Ltda", "PADARIA SAO JOAO")).toBe(true);
    expect(nomesParecidos("Bastos", "Bastos Tigre")).toBe(false);
    expect(nomesParecidos("Tigre Bastos", "Bastos Tigre Advogados")).toBe(false);
  });

  it("ao criar, avisa da parecida; completar preenche a existente sem duplicar", async () => {
    const a = acesso();
    const dados = {
      cnpj: "11.444.777/0001-61",
      identificadorEstrangeiro: "",
      razaoSocial: "POR DOCUMENTO CONSULTORIA LTDA",
      nomeFantasia: "",
      cnae: "",
      cep: "",
      logradouro: "",
      numero: "",
      complemento: "",
      bairro: "",
      cidade: "Rio de Janeiro",
      uf: "RJ",
      pais: "",
      site: "",
      telefone: "",
      email: "",
      observacoes: "",
      grupoId: "",
    };
    const r = await criarEmpresa(a, dados);
    if (!("erro" in r) || !r.parecida) throw new Error("devia avisar da parecida");
    expect(r.erro).toBe("cadastros.erros.empresaParecidaSemCnpj");

    const c = await completarEmpresa(a, r.parecida.id, dados);
    if ("erro" in c) throw new Error(c.erro);
    const e = await obterEmpresa(a, r.parecida.id);
    expect(e).toMatchObject({
      doContratante: true,
      cnpj: "11444777000161",
      razaoSocial: "POR DOCUMENTO CONSULTORIA LTDA",
      nomeFantasia: "Por Documento",
      cidade: "Rio de Janeiro",
    });
  });
});

describe("CNPJ do sócio pessoa jurídica", () => {
  it("monta o CNPJ da matriz a partir da raiz e aceita o CNPJ completo", () => {
    expect(cnpjDoSocio("00565447")).toBe("00565447000108");
    expect(cnpjDoSocio("11.444.777/0001-61")).toBe("11444777000161");
    expect(cnpjDoSocio("***123456**")).toBeNull();
  });
});

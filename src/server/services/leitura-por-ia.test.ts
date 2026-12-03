import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { pdfComTexto } from "@/testes/pdf-de-teste";
import type { AcessoTenant } from "./acesso";
import type { ChamadaDaIa } from "./assistente-ia";
import { proporCadastro } from "./cadastro-por-documento";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { combinarComLeituraDaIa, lerCadastroComIa } from "./leitura-por-ia";
import { configuracaoEfetivaDaIa } from "./uso-da-ia";

/** Leitura por IA no cadastro (ADR-0030): contrato do console, máscara e conferência. A API real nunca é chamada. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
let tenantId = "";
let adminId = "";

const CNPJ = "11.222.333/0001-81";
const CPF_A = "529.982.247-25";
const CONTRATO = pdfComTexto([
  "CONTRATO SOCIAL DA EMPRESA EXEMPLO LTDA",
  `CNPJ ${CNPJ}`,
  `FULANA DE TAL, brasileira, CPF ${CPF_A}, RG 12.345.678-9, e-mail fulana@exemplo.test, detentora de 60% do capital.`,
  "BELTRANO SOUZA, brasileiro, administrador, sem CPF informado.",
]);

function acesso(): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: `ia-${sufixo}`,
      nome: "Leitura IA",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Leitura IA",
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

const definir = (contrato: boolean, leitura: boolean) =>
  dono.query(`update tenant set ia_contrato_assinado = $2, ia_leitura_cadastro = $3 where id = $1`, [
    tenantId,
    contrato,
    leitura,
  ]);

/** Resposta falsa da IA; guarda o que foi enviado para conferir a máscara. */
function iaFalsa() {
  const enviados: string[] = [];
  const chamar: ChamadaDaIa = vi.fn(async (p) => {
    enviados.push(JSON.stringify(p.messages));
    return {
      stop_reason: "end_turn",
      model: "modelo-falso",
      usage: { input_tokens: 10, output_tokens: 5 },
      content: [
        {
          type: "text",
          text: JSON.stringify({
            razao_social: "EMPRESA EXEMPLO LTDA",
            pessoas: [
              { nome: "Fulana de Tal", cargo: "Sócia-Administradora", participacao: "60%", cpf: "[CPF_1]" },
              { nome: "Beltrano Souza", cargo: "Administrador", participacao: "", cpf: "" },
            ],
          }),
        },
      ],
    } as Awaited<ReturnType<ChamadaDaIa>>;
  });
  return { chamar, enviados };
}

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Leitura IA') returning id`,
    [`ia-${sufixo}`],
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

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

const pedido = {
  texto: `FULANA DE TAL, CPF ${CPF_A}, RG 12.345.678-9, fulana@exemplo.test. CNPJ ${CNPJ}.`,
  formato: "pdf" as const,
  categoria: "contrato-social",
  paginas: null,
};

describe("leitura por IA (ADR-0030)", () => {
  it("sem o contrato marcado no console o serviço recusa e nada é enviado", async () => {
    await definir(false, true);
    const { chamar, enviados } = iaFalsa();
    const r = await lerCadastroComIa(acesso(), pedido, { chamar });
    expect(r).toEqual({ semIa: "semContrato" });
    expect(chamar).not.toHaveBeenCalled();
    expect(enviados).toHaveLength(0);
    const p = await proporCadastro(
      acesso(),
      { nome: "c.pdf", conteudo: CONTRATO },
      { comIa: true, chamarIa: chamar },
    );
    expect(p).toEqual({ erro: "leituraPorIa.erros.desligada" });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("com o contrato mas sem a liga do administrador também recusa", async () => {
    await definir(true, false);
    const { chamar } = iaFalsa();
    expect(await lerCadastroComIa(acesso(), pedido, { chamar })).toEqual({ semIa: "desligada" });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("envia o texto mascarado, restaura o CPF na volta, conta o uso e audita sem texto", async () => {
    await definir(true, true);
    const { chamar, enviados } = iaFalsa();
    const r = await lerCadastroComIa(acesso(), pedido, { chamar });
    expect(r).toMatchObject({ razaoSocial: "EMPRESA EXEMPLO LTDA" });
    if ("semIa" in r) throw new Error("esperava leitura");
    expect(r.pessoas[0]).toMatchObject({ nome: "Fulana de Tal", cpf: "52998224725", percentual: "60" });
    expect(r.pessoas[1]!.cpf).toBeNull();
    const enviado = enviados.join("");
    expect(enviado).not.toMatch(/529\.982|12\.345\.678|fulana@exemplo/);
    expect(enviado).toContain("[CPF_1]");
    expect(enviado).toContain(CNPJ);

    const uso = await dono.query(
      `select funcionalidade, tokens_entrada from uso_da_ia where tenant_id = $1`,
      [tenantId],
    );
    expect(uso.rows).toEqual([{ funcionalidade: "leitura_cadastro", tokens_entrada: 10 }]);
    const aud = await dono.query(`select detalhes from evento_auditoria where tenant_id = $1 and tipo = $2`, [
      tenantId,
      "documento.lido_por_ia",
    ]);
    expect(aud.rows).toHaveLength(1);
    expect(JSON.stringify(aud.rows[0])).not.toMatch(/529|fulana|12\.345/i);
    expect(aud.rows[0].detalhes).toMatchObject({ formato: "pdf", tokensEntrada: 10, ok: true });
  });

  it("se a IA falhar, devolve falha (a leitura local fica) e a proposta traz o aviso", async () => {
    await definir(true, true);
    const chamar: ChamadaDaIa = vi.fn(async () => {
      throw new Error("fora do ar");
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const p = await proporCadastro(
      acesso(),
      { nome: "c.pdf", conteudo: CONTRATO },
      { comIa: true, chamarIa: chamar },
    );
    if ("erro" in p) throw new Error(p.erro);
    expect(p.leituraPorIa).toBe("falhou");
    expect(p.empresas.length).toBeGreaterThan(0);
  });

  it("a proposta com IA complementa cargo, participação e pessoa sem CPF, na mesma conferência", async () => {
    await definir(true, true);
    const { chamar } = iaFalsa();
    const p = await proporCadastro(
      acesso(),
      { nome: "c.pdf", conteudo: CONTRATO },
      { comIa: true, chamarIa: chamar },
    );
    if ("erro" in p) throw new Error(p.erro);
    expect(p.leituraPorIa).toBe("usada");
    const fulana = p.pessoas.find((x) => x.cpf === "52998224725");
    expect(fulana).toMatchObject({ nome: "Fulana de Tal", cargo: "Sócia-Administradora", percentual: "60" });
    expect(p.pessoas.find((x) => x.nome.toLowerCase().includes("beltrano"))).toMatchObject({ cpf: "" });
  });

  it("a combinação ignora CPF inválido e dá o nome da IA ao CPF do texto", () => {
    const c = combinarComLeituraDaIa(
      {
        temTexto: true,
        cnpjs: [],
        cpfs: [{ cpf: "52998224725", nomeProximo: null }],
        categoriaSugerida: "outro",
      },
      {
        modelo: "m",
        razaoSocial: "",
        pessoas: [{ nome: "Fulana de Tal", cargo: "Sócia", percentual: "", cpf: "52998224725" }],
      },
    );
    expect(c.leitura.cpfs).toEqual([{ cpf: "52998224725", nomeProximo: "Fulana de Tal" }]);
  });

  it("modelo e limite: exceção do tenant, depois padrão do console, depois ambiente", async () => {
    await dono.query(`update configuracao_da_ia set modelo = null, limite_diario = null where id = 1`);
    await dono.query(`update tenant set ia_modelo = null, ia_limite_diario = null where id = $1`, [tenantId]);
    expect(await configuracaoEfetivaDaIa(tenantId)).toMatchObject({
      origemDoModelo: "ambiente",
      origemDoLimite: "ambiente",
    });
    await dono.query(
      `update configuracao_da_ia set modelo = 'claude-sonnet-5', limite_diario = 7 where id = 1`,
    );
    expect(await configuracaoEfetivaDaIa(tenantId)).toMatchObject({
      modelo: "claude-sonnet-5",
      limiteDiario: 7,
      origemDoModelo: "console",
    });
    await dono.query(`update tenant set ia_modelo = 'claude-haiku-5-5', ia_limite_diario = 3 where id = $1`, [
      tenantId,
    ]);
    expect(await configuracaoEfetivaDaIa(tenantId)).toMatchObject({
      modelo: "claude-haiku-5-5",
      limiteDiario: 3,
      origemDoLimite: "tenant",
    });
    await dono.query(`update configuracao_da_ia set modelo = null, limite_diario = null where id = 1`);
  });
});

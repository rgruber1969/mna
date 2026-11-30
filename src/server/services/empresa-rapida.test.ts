import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import type { AcessoTenant } from "./acesso";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { criarEmpresaRapida, podeCriarEmpresaRapida } from "./empresa-rapida";
import { criarEmpresa } from "./empresas";
import { criarNegocio, obterNegocio, opcoesParaNovoNegocio } from "./negocios";
import { opcoesDaOferta } from "./ofertas";

/** "+ Nova empresa" nos formulários de oferta, negócio e contrato (cadastro rápido). */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const email = (nome: string) => `${nome}-${sufixo}@exemplo.test`;
let tenantId = "";
let adminId = "";
let semPerfilId = "";
let negocioId = "";

const CNPJ = "11222333000181";
const vazia = {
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
      slug: `er-${sufixo}`,
      nome: "Empresa Rápida",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Empresa Rápida",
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
    `insert into tenant (slug, nome) values ($1, 'Empresa Rápida') returning id`,
    [`er-${sufixo}`],
  );
  tenantId = r.rows[0].id;
  adminId = await criarConta("admin");
  semPerfilId = await criarConta("semperfil");
  await completarCadastrosPadrao(tenantId);
  const a = acesso(adminId, true);
  const vendedora = await criarEmpresa(a, { ...vazia, razaoSocial: "Vendedora Rápida Ltda" });
  if (!("id" in vendedora)) throw new Error(vendedora.erro);
  const { tipos, papeis } = await opcoesParaNovoNegocio(a);
  const n = await criarNegocio(a, {
    codinome: "Projeto Rápido",
    nomeInterno: "Venda rápida",
    tipoOperacaoId: tipos.find((t) => !t.comPercentual)!.id,
    percentual: "",
    papelContratanteId: papeis.find((p) => p.lado === "vendedor" && p.nome !== "Vendedora")!.id,
    objeto: "empresas",
    vendedoras: [vendedora.id],
    grupoId: "",
    dataInicio: "2026-11-30",
  });
  if (!("id" in n)) throw new Error(n.erro);
  negocioId = n.id;
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("cadastro rápido de empresa", () => {
  it("sem permissão de criar empresas, a opção não aparece", async () => {
    expect(await podeCriarEmpresaRapida(acesso(semPerfilId, false))).toBe(false);
    expect(await podeCriarEmpresaRapida(acesso(adminId, true))).toBe(true);
    expect(await podeCriarEmpresaRapida(acesso(adminId, true), { compradoraDoNegocio: negocioId })).toBe(
      true,
    );
  });

  it("cria e devolve id e nome; CNPJ repetido aponta a existente", async () => {
    const a = acesso(adminId, true);
    const r = await criarEmpresaRapida(a, { cnpj: CNPJ, razaoSocial: "Rápida Um S.A.", nomeFantasia: "Um" });
    expect(r).toMatchObject({ nome: "Rápida Um S.A." });
    if (!("id" in r)) throw new Error(r.erro);
    const repetida = await criarEmpresaRapida(a, { cnpj: CNPJ, razaoSocial: "Outra", nomeFantasia: "" });
    expect(repetida).toMatchObject({ erro: "cadastros.erros.empresaCnpjJaExiste", existenteId: r.id });
    expect(await criarEmpresaRapida(a, { cnpj: "", razaoSocial: "", nomeFantasia: "" })).toHaveProperty(
      "erro",
    );
  });

  it("na oferta, a nova compradora entra no negócio e passa a valer no formulário", async () => {
    const a = acesso(adminId, true);
    const r = await criarEmpresaRapida(
      a,
      { cnpj: "", razaoSocial: "Compradora Rápida S.A.", nomeFantasia: "" },
      { compradoraDoNegocio: negocioId },
    );
    if (!("id" in r)) throw new Error(r.erro);
    const d = await obterNegocio(a, negocioId);
    expect(d?.empresas.filter((e) => e.empresaId === r.id).map((e) => e.papel)).toEqual(["Compradora"]);
    expect((await opcoesDaOferta(a, negocioId))?.compradoras.map((c) => c.id)).toContain(r.id);
    // Usar a já cadastrada de novo não duplica o papel.
    expect(
      await criarEmpresaRapida(
        a,
        { cnpj: "", razaoSocial: "", nomeFantasia: "" },
        { compradoraDoNegocio: negocioId, existenteId: r.id },
      ),
    ).toEqual({ id: r.id, nome: "Compradora Rápida S.A." });
    const depois = await obterNegocio(a, negocioId);
    expect(depois?.empresas.filter((e) => e.empresaId === r.id)).toHaveLength(1);
  });
});

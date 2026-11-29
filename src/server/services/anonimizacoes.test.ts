import { pdfDeTexto } from "@/server/arquivos/pdf-simples";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { auth } from "@/server/auth/auth";
import { lerArquivo } from "@/server/arquivos/armazenamento";
import { planilhaComAbas } from "@/server/arquivos/planilha-simples";
import type { AcessoTenant } from "./acesso";
import {
  criarAnonimizacao,
  definirAcesso,
  definirNegocios,
  detalheDaAnonimizacao,
  importarClientes,
  interpretarColunas,
  listarAnonimizacoes,
  previaDaImportacao,
  salvarCliente,
  termosDoNegocio,
} from "./anonimizacoes";
import {
  concluirEnvio,
  dataRoomDoNegocio,
  decidirAnonimizacao,
  iniciarEnvio,
  linkDoOriginal,
  revisaoDaAnonimizacao,
  conteudoParaVisualizar,
} from "./documentos";

/** Anonimização de clientes contra o banco e o armazenamento de testes. */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `an-${sufixo}`;
let tenantId = "";
let dealId = "";
const ids: Record<"ana" | "rui" | "eva", string> = { ana: "", rui: "", eva: "" };

function acesso(quem: keyof typeof ids, administrador = false): AcessoTenant {
  return {
    area: "tenant",
    tenant: { id: tenantId, slug, nome: "Anon", nomeExibido: "Anon", modoPermissoes: "perfil" },
    usuario: { id: ids[quem], nome: quem, email: "" },
    administrador,
  } as unknown as AcessoTenant;
}

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Anon') returning id`,
    [slug],
  );
  tenantId = t.rows[0].id;
  const perfil = await dono.query<{ id: string }>(
    `insert into perfil (tenant_id, camada, nome, matriz) values ($1, 'tenant', 'Equipe', $2) returning id`,
    [tenantId, JSON.stringify({ anonimizacoes: ["ver", "criar", "editar", "excluir"] })],
  );
  const ctx = await auth.$context;
  for (const quem of Object.keys(ids) as (keyof typeof ids)[]) {
    const u = await ctx.internalAdapter.createUser(
      { name: `${quem} teste`, email: `${quem}-an-${sufixo}@exemplo.test`, emailVerified: true },
      { method: "admin" },
    );
    ids[quem] = u.id;
    await dono.query(
      `insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`,
      [tenantId, u.id],
    );
    if (quem !== "eva")
      await dono.query(`insert into perfil_usuario (tenant_id, usuario_id, perfil_id) values ($1, $2, $3)`, [
        tenantId,
        u.id,
        perfil.rows[0].id,
      ]);
  }
  const d = await dono.query<{ id: string }>(
    `insert into deal (tenant_id, numero, nome_interno, codinome, data_inicio)
     values ($1, 1, 'Venda Teste', 'Projeto Teste', '2026-11-01') returning id`,
    [tenantId],
  );
  dealId = d.rows[0].id;
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like $1`, [`%-an-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("anonimização de clientes", () => {
  let anonId = "";

  it("códigos em sequência, grupo econômico com sufixo e tabela só para quem pode", async () => {
    const r = await criarAnonimizacao(acesso("ana"), "Carteira de clientes");
    if (!("id" in r) || !r.id) throw new Error("não criou");
    anonId = r.id;
    const base = { nomeFantasia: "", variacoes: [] as string[], grupo: "" };
    await salvarCliente(acesso("ana"), anonId, null, {
      ...base,
      razaoSocial: "Agro Vale do Sul Ltda",
      variacoes: ["Agro Vale"],
    });
    await salvarCliente(acesso("ana"), anonId, null, {
      ...base,
      razaoSocial: "Clínica Horizonte S.A.",
      grupo: "Grupo Saúde",
    });
    await salvarCliente(acesso("ana"), anonId, null, {
      ...base,
      razaoSocial: "Laboratório Horizonte Ltda",
      grupo: "grupo saude",
    });
    const d = await detalheDaAnonimizacao(acesso("ana"), anonId);
    expect(d?.clientes.map((c) => c.codigo)).toEqual(["C00001", "C00002.001", "C00002.002"]);
    // Rui tem a permissão, mas não criou nem recebeu acesso: não vê.
    expect((await listarAnonimizacoes(acesso("rui"))).itens).toHaveLength(0);
    expect(await detalheDaAnonimizacao(acesso("rui"), anonId)).toBeNull();
    await definirAcesso(acesso("ana"), anonId, [ids.rui]);
    expect((await detalheDaAnonimizacao(acesso("rui"), anonId))?.dono).toBe(false);
    // Só quem criou define o acesso.
    expect(await definirAcesso(acesso("rui"), anonId, [])).toEqual({
      erro: "anonimizacao.erros.soQuemCriou",
    });
    // Os nomes ficam criptografados no banco.
    const bruto = await dono.query(`select dados from anonimizacao_cliente where anonimizacao_id = $1`, [
      anonId,
    ]);
    expect(JSON.stringify(bruto.rows)).not.toContain("Horizonte");
  });

  it("importa planilha fora do modelo, interpretando o cabeçalho e ignorando repetidos", async () => {
    const csv = new TextEncoder().encode(
      "Relação de clientes 2026\nCNPJ;Denominação;Apelido;Grupo\n00.000.000/0001-00;Transportes Rio Azul Ltda;Rio Azul;\n11.111.111/0001-11;Agro Vale do Sul Ltda;;\n",
    );
    const previa = await previaDaImportacao(acesso("ana"), anonId, csv, "clientes.csv");
    if ("erro" in previa) throw new Error(previa.erro);
    expect(previa.cabecalho).toBe(1);
    expect(previa.mapeamento).toEqual(["cnpj", "razaoSocial", "nomeFantasia", "grupo"]);
    const r = await importarClientes(
      acesso("ana"),
      anonId,
      csv,
      "clientes.csv",
      previa.cabecalho,
      previa.mapeamento,
    );
    expect(r).toMatchObject({ ok: true, criados: 1, repetidos: 1 });
    expect(interpretarColunas([["Transportes Rio Azul Ltda", "Rio Azul"]]).mapeamento).toEqual([
      "razaoSocial",
      "nomeFantasia",
    ]);
  });

  it("documento que cita clientes espera a decisão, sai anonimizado e guarda o original", async () => {
    expect(await termosDoNegocio(tenantId, dealId)).toHaveLength(0);
    expect(await definirNegocios(acesso("ana", true), anonId, [dealId])).toEqual({ ok: true });
    expect((await termosDoNegocio(tenantId, dealId)).length).toBeGreaterThan(3);

    const conteudo = new TextEncoder().encode(
      "cliente;valor\nAGRO VALE DO SUL LTDA;10\nClinica Horisonte S.A.;20\n",
    );
    const ini = await iniciarEnvio(acesso("ana", true), dealId, {
      titulo: "Carteira",
      etapaId: null,
      nomeArquivo: "carteira.csv",
      tamanho: conteudo.length,
      perfis: [],
      usuarios: [],
    });
    if (!("url" in ini)) throw new Error(ini.erro);
    const put = await fetch(ini.url, { method: "PUT", body: Buffer.from(conteudo) });
    expect(put.ok).toBe(true);
    expect(await concluirEnvio(acesso("ana", true), ini.versaoId)).toEqual({ ok: true, anonimizacao: true });

    // PDF que cita cliente: a lupa mostra o original a quem enviou, antes da decisão.
    const pdf = pdfDeTexto([["Contrato com AGRO VALE DO SUL LTDA"]]);
    const iniPdf = await iniciarEnvio(acesso("ana", true), dealId, {
      titulo: "Contrato em PDF",
      etapaId: null,
      nomeArquivo: "contrato.pdf",
      tamanho: pdf.length,
      perfis: [],
      usuarios: [],
    });
    if (!("url" in iniPdf)) throw new Error(iniPdf.erro);
    expect((await fetch(iniPdf.url, { method: "PUT", body: Buffer.from(pdf) })).ok).toBe(true);
    expect(await concluirEnvio(acesso("ana", true), iniPdf.versaoId)).toEqual({
      ok: true,
      anonimizacao: true,
    });
    expect(await conteudoParaVisualizar(acesso("ana", true), iniPdf.versaoId)).toMatchObject({
      tipo: "application/pdf",
    });

    const revisao = await revisaoDaAnonimizacao(acesso("ana", true), ini.versaoId);
    expect(revisao?.clientes).toEqual([{ codigo: "C00001", nome: "Agro Vale do Sul Ltda", ocorrencias: 1 }]);
    expect(revisao?.parecidos[0]).toMatchObject({ trecho: "Clinica Horisonte S.A", codigo: "C00002.001" });
    // Ninguém além de quem enviou decide.
    expect(await revisaoDaAnonimizacao(acesso("rui"), ini.versaoId)).toBeNull();

    const r = await decidirAnonimizacao(acesso("ana", true), ini.versaoId, {
      substituir: true,
      parecidos: [revisao!.parecidos[0].trecho],
      guardarVariacoes: true,
    });
    expect(r).toEqual({ ok: true, substituicoes: 2 });
    const dr = await dataRoomDoNegocio(acesso("ana", true), dealId);
    const v = dr!.documentos[0].versoes[0];
    expect(v).toMatchObject({ situacao: "disponivel", anonimizada: true, podeBaixarOriginal: true });
    const linha = await dono.query<{ chave: string; chave_original: string }>(
      `select chave, chave_original from documento_versao where id = $1`,
      [ini.versaoId],
    );
    const final = new TextDecoder().decode((await lerArquivo(linha.rows[0].chave))!);
    expect(final).toBe("cliente;valor\nC00001;10\nC00002.001.;20\n".replace("C00002.001.", "C00002.001."));
    expect(new TextDecoder().decode((await lerArquivo(linha.rows[0].chave_original))!)).toContain(
      "AGRO VALE",
    );
    expect(await linkDoOriginal(acesso("ana", true), ini.versaoId)).toMatchObject({
      url: expect.any(String),
    });
    // O parecido aprovado virou variação do cliente.
    const d = await detalheDaAnonimizacao(acesso("ana"), anonId);
    expect(d?.clientes.find((c) => c.codigo === "C00002.001")?.variacoes).toContain("Clinica Horisonte S.A");
    const eventos = await dono.query(`select tipo, detalhes from evento_auditoria where tenant_id = $1`, [
      tenantId,
    ]);
    expect(eventos.rows.map((e) => e.tipo)).toEqual(
      expect.arrayContaining([
        "documento.anonimizado",
        "documento.original_baixado",
        "anonimizacao.tabela_vista",
      ]),
    );
    expect(JSON.stringify(eventos.rows)).not.toContain("Horizonte");
  });

  it("planilha com várias abas: lista as abas e lê a escolhida; só aceita XLSX ou CSV", async () => {
    const { previaDaImportacao } = await import("./anonimizacoes");
    const xlsx = planilhaComAbas([
      { nome: "Capa", linhas: [["Clientes da carteira"]] },
      {
        nome: "Clientes",
        linhas: [
          ["Razão social", "Nome fantasia"],
          ["Alfa Ltda.", "Alfa"],
        ],
      },
    ]);
    const anons = await listarAnonimizacoes(acesso("ana"));
    const anonId = anons.itens[0].id;
    const p1 = await previaDaImportacao(acesso("ana"), anonId, xlsx, "clientes.xlsx");
    if ("erro" in p1) throw new Error(p1.erro);
    expect(p1.abas).toEqual(["Capa", "Clientes"]);
    // Abre sozinho na aba que tem cara de lista de clientes (cabeçalho com razão social).
    expect(p1.aba).toBe("Clientes");
    expect(p1.exemplos[0]).toContain("Alfa Ltda.");
    const p2 = await previaDaImportacao(acesso("ana"), anonId, xlsx, "clientes.xlsx", "Capa");
    if ("erro" in p2) throw new Error(p2.erro);
    expect(p2.aba).toBe("Capa");
    expect(await previaDaImportacao(acesso("ana"), anonId, new Uint8Array([1, 2]), "lista.docx")).toEqual({
      erro: "anonimizacao.erros.formatoDaImportacao",
    });
  });
});

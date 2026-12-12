import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { strToU8, zipSync } from "fflate";
import { auth } from "@/server/auth/auth";
import type { Acesso, AcessoTenant } from "./acesso";
import { salvarLeituraDeImagemPorIa, type ChamadaDaIa } from "./assistente-ia";
import { proporCadastro } from "./cadastro-por-documento";
import { completarCadastrosPadrao } from "./cadastros-padrao";
import { salvarIaDoTenant } from "./ia-no-console";
import {
  dataLimpa,
  leituraDeImagemPorIaDisponivel,
  lerImagemComIa,
  pessoasDaImagem,
} from "./leitura-de-imagem-por-ia";

/**
 * Leitura da imagem do documento de identidade por IA (adendo de 2026-12-12 ao ADR-0030): chave
 * própria, contrato do console, tipos aceitos, proposta validada, auditoria sem conteúdo e limite
 * diário. Só dados fictícios; a API real nunca é chamada.
 */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
let tenantId = "";
let adminId = "";
let png: Uint8Array;
let pdf2: Uint8Array;
let pdf3: Uint8Array;

function acesso(): AcessoTenant {
  return {
    area: "tenant",
    tenant: {
      id: tenantId,
      slug: `img-${sufixo}`,
      nome: "Imagem IA",
      exigeDoisFatoresDeTodos: false,
      modoPermissoes: "perfil",
      nomeExibido: "Imagem IA",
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

const definir = (contrato: boolean, texto: boolean, imagem: boolean) =>
  dono.query(
    `update tenant set ia_contrato_assinado = $2, ia_leitura_cadastro = $3, ia_leitura_imagem = $4,
       ia_limite_diario = null where id = $1`,
    [tenantId, contrato, texto, imagem],
  );

/** Resposta falsa da IA (dados fictícios); guarda o pedido para conferir o bloco enviado. */
function iaFalsa() {
  const pedidos: Parameters<ChamadaDaIa>[0][] = [];
  const chamar: ChamadaDaIa = vi.fn(async (p) => {
    pedidos.push(p);
    return {
      stop_reason: "end_turn",
      model: "modelo-falso",
      usage: { input_tokens: 1500, output_tokens: 80 },
      content: [
        {
          type: "text",
          text: JSON.stringify({
            tipo_documento: "rg",
            pessoas: [
              {
                nome: "Fulana de Tal Exemplo",
                cpf: "529.982.247-25",
                documento_tipo: "rg",
                documento_numero: "12.345.678-9",
                documento_orgao: "ssp",
                documento_uf: "sp",
                data_nascimento: "15/03/1980",
                nacionalidade: "bra",
                passaporte_numero: "",
                passaporte_pais: "",
                filiacao: "NÃO DEVE APARECER",
              },
              {
                nome: "Beltrano Ficticio",
                cpf: "123.456.789-00",
                documento_tipo: "",
                documento_numero: "",
                documento_orgao: "",
                documento_uf: "XX",
                data_nascimento: "2099-01-01",
                nacionalidade: "",
                passaporte_numero: "",
                passaporte_pais: "",
              },
            ],
          }),
        },
      ],
    } as Awaited<ReturnType<ChamadaDaIa>>;
  });
  return { chamar, pedidos };
}

async function pdfDePaginas(n: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([200, 200]);
  return new Uint8Array(await d.save());
}

beforeAll(async () => {
  const r = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Imagem IA') returning id`,
    [`img-${sufixo}`],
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
  // Imagem pequena e vazia (fictícia): a leitura local não tem o que ler nela.
  png = new Uint8Array(
    await sharp({ create: { width: 60, height: 40, channels: 3, background: "#ffffff" } })
      .png()
      .toBuffer(),
  );
  pdf2 = await pdfDePaginas(2);
  pdf3 = await pdfDePaginas(3);
});

afterAll(async () => {
  await dono.query(`delete from evento_plataforma where alvo_id = $1`, [tenantId]);
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like '%-${sufixo}@exemplo.test'`);
  await dono.end();
});

describe("leitura da imagem por IA (adendo de 2026-12-12 ao ADR-0030)", () => {
  it("sem o contrato do console recusa e nada é enviado; o administrador não consegue ligar", async () => {
    await definir(false, false, false);
    const { chamar } = iaFalsa();
    expect(await salvarLeituraDeImagemPorIa(acesso(), true)).toEqual({
      erro: "leituraPorIa.erros.semContrato",
    });
    await dono.query(`update tenant set ia_leitura_imagem = true where id = $1`, [tenantId]);
    expect(
      await lerImagemComIa(acesso(), { conteudo: png, tipo: "image/png", paginas: 1 }, { chamar }),
    ).toEqual({ semIa: "semContrato" });
    expect(
      await proporCadastro(
        acesso(),
        { nome: "rg.png", conteudo: png },
        { comImagemIa: true, chamarIa: chamar },
      ),
    ).toEqual({ erro: "leituraPorIa.erros.imagemDesligada" });
    expect(await leituraDeImagemPorIaDisponivel(acesso())).toBe(false);
    expect(chamar).not.toHaveBeenCalled();
  });

  it("chave própria: a leitura de texto ligada não libera a de imagem", async () => {
    await definir(true, true, false);
    const { chamar } = iaFalsa();
    expect(
      await lerImagemComIa(acesso(), { conteudo: png, tipo: "image/png", paginas: 1 }, { chamar }),
    ).toEqual({ semIa: "desligada" });
    expect(chamar).not.toHaveBeenCalled();
    expect(await salvarLeituraDeImagemPorIa(acesso(), true)).toEqual({ ok: true });
    const t = await dono.query(`select ia_leitura_imagem from tenant where id = $1`, [tenantId]);
    expect(t.rows[0].ia_leitura_imagem).toBe(true);
  });

  it("só imagem ou PDF de até 2 páginas", async () => {
    await definir(true, false, true);
    const { chamar } = iaFalsa();
    const docx = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8("<w:document><w:body></w:body></w:document>"),
    });
    expect(
      await proporCadastro(
        acesso(),
        { nome: "rg.docx", conteudo: docx },
        { comImagemIa: true, chamarIa: chamar },
      ),
    ).toEqual({ erro: "cadastros.porDocumento.erros.imagemIaFormato" });
    expect(
      await proporCadastro(
        acesso(),
        { nome: "rg.pdf", conteudo: pdf3 },
        { comImagemIa: true, chamarIa: chamar },
      ),
    ).toEqual({ erro: "cadastros.porDocumento.erros.imagemIaPaginas" });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("envia a imagem, monta a proposta validada, conta o uso e audita sem conteúdo", async () => {
    await definir(true, false, true);
    await dono.query(`delete from uso_da_ia where tenant_id = $1`, [tenantId]);
    const { chamar, pedidos } = iaFalsa();
    const p = await proporCadastro(
      acesso(),
      { nome: "rg.png", conteudo: png },
      { comImagemIa: true, chamarIa: chamar },
    );
    if ("erro" in p) throw new Error(p.erro);
    const conteudo = pedidos[0]!.messages[0]!.content as { type: string; source?: { media_type: string } }[];
    expect(conteudo[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/png" } });

    expect(p.leituraDeImagemPorIa).toBe("usada");
    expect(p.categoriaSugerida).toBe("rg");
    expect(p.empresas).toEqual([]);
    expect(p.pessoas).toHaveLength(2);
    expect(p.pessoas[0]).toEqual({
      cpf: "52998224725",
      nome: "Fulana de Tal Exemplo",
      existenteId: null,
      dataNascimento: "1980-03-15",
      documento: { tipo: "rg", numero: "12.345.678-9", orgao: "SSP", uf: "SP" },
      nacionalidade: "BRA",
    });
    // CPF inválido descartado; data futura e UF inexistente fora; filiação nunca volta.
    expect(p.pessoas[1]).toEqual({ cpf: "", nome: "Beltrano Ficticio", existenteId: null });
    expect(JSON.stringify(p)).not.toContain("NÃO DEVE APARECER");

    const uso = await dono.query(
      `select funcionalidade, tokens_entrada, ok from uso_da_ia where tenant_id = $1`,
      [tenantId],
    );
    expect(uso.rows).toEqual([{ funcionalidade: "leitura_imagem", tokens_entrada: 1500, ok: true }]);
    const aud = await dono.query(`select detalhes from evento_auditoria where tenant_id = $1 and tipo = $2`, [
      tenantId,
      "documento.imagem_lida_por_ia",
    ]);
    expect(aud.rows).toHaveLength(1);
    expect(aud.rows[0].detalhes).toMatchObject({ tipoArquivo: "image/png", paginas: 1, ok: true });
    const texto = JSON.stringify(aud.rows[0]);
    expect(texto).not.toMatch(/529|fulana|12\.345|1980|base64/i);
    expect(texto).not.toContain(Buffer.from(png).toString("base64").slice(0, 20));
  });

  it("PDF de 2 páginas vai como documento; falha do provedor vira leitura local, sem conteúdo no log", async () => {
    await definir(true, false, true);
    const { chamar, pedidos } = iaFalsa();
    const r = await lerImagemComIa(
      acesso(),
      { conteudo: pdf2, tipo: "application/pdf", paginas: 2 },
      { chamar },
    );
    expect(r).toMatchObject({ tipoDocumento: "rg" });
    const conteudo = pedidos[0]!.messages[0]!.content as { type: string; source?: { media_type: string } }[];
    expect(conteudo[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });

    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const quebrada: ChamadaDaIa = vi.fn(async () => {
      throw new Error("resposta com Fulana 529.982.247-25");
    });
    const p = await proporCadastro(
      acesso(),
      { nome: "rg.png", conteudo: png },
      { comImagemIa: true, chamarIa: quebrada },
    );
    if ("erro" in p) throw new Error(p.erro);
    expect(p.leituraDeImagemPorIa).toBe("falhou");
    expect(JSON.stringify(aviso.mock.calls)).not.toMatch(/529|Fulana/);
    aviso.mockRestore();
  });

  it("respeita o limite diário do tenant (todas as funcionalidades)", async () => {
    await definir(true, false, true);
    await dono.query(`update tenant set ia_limite_diario = 1 where id = $1`, [tenantId]);
    const { chamar } = iaFalsa();
    expect(
      await lerImagemComIa(acesso(), { conteudo: png, tipo: "image/png", paginas: 1 }, { chamar }),
    ).toEqual({ semIa: "limite" });
    const p = await proporCadastro(
      acesso(),
      { nome: "rg.png", conteudo: png },
      { comImagemIa: true, chamarIa: chamar },
    );
    if ("erro" in p) throw new Error(p.erro);
    expect(p.leituraDeImagemPorIa).toBe("limite");
    expect(chamar).not.toHaveBeenCalled();
  });

  it("desmarcar o contrato no console desliga as duas leituras", async () => {
    await definir(true, true, true);
    const consoleAdm = {
      area: "console",
      usuario: { id: adminId },
      sessaoId: "00000000-0000-0000-0000-000000000000",
      segundoFatorNaSessao: true,
    } as unknown as Acesso;
    expect(
      await salvarIaDoTenant(consoleAdm, {
        tenantId,
        modelo: "",
        limiteDiario: "",
        contratoAssinado: false,
      }),
    ).toEqual({ ok: true });
    const t = await dono.query(
      `select ia_contrato_assinado, ia_leitura_cadastro, ia_leitura_imagem from tenant where id = $1`,
      [tenantId],
    );
    expect(t.rows[0]).toEqual({
      ia_contrato_assinado: false,
      ia_leitura_cadastro: false,
      ia_leitura_imagem: false,
    });
    const ev = await dono.query(`select detalhes from evento_plataforma where alvo_id = $1`, [tenantId]);
    expect(ev.rows[0].detalhes).toMatchObject({ leituraDesligada: true, leituraDeImagemDesligada: true });
  });

  it("limpeza da resposta: datas, CPF, passaporte", () => {
    expect(dataLimpa("1980-02-30")).toBe("");
    expect(dataLimpa("01/02/1975")).toBe("1975-02-01");
    expect(dataLimpa("1899-12-31")).toBe("");
    const [p] = pessoasDaImagem({
      tipo_documento: "passaporte",
      pessoas: [
        {
          nome: "  Ciclana   Exemplo <b> ",
          cpf: "111.444.777-35",
          documento_tipo: "",
          documento_numero: "",
          passaporte_numero: "ab-123456",
          passaporte_pais: "bra",
          nacionalidade: "BRASIL",
        },
      ],
    });
    expect(p).toEqual({
      nome: "Ciclana Exemplo b",
      cpf: "11144477735",
      passaporte: { numero: "AB123456", pais: "BRA", tipo: "passaporte" },
    });
  });
});

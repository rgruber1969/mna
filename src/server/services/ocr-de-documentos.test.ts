import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { strToU8, zipSync } from "fflate";
import { auth } from "@/server/auth/auth";
import { imagemComTexto, pdfEscaneado } from "@/server/arquivos/ocr.fixture";
import type { AcessoTenant } from "./acesso";
import { criarAnonimizacao, definirNegocios, salvarCliente } from "./anonimizacoes";
import { buscarDocumentos } from "./busca-de-documentos";
import {
  concluirEnvio,
  decidirAnonimizacao,
  iniciarEnvio,
  previaDaAnonimizacao,
  revisaoDaAnonimizacao,
} from "./documentos";
import { executarOcrDaVersao, processarOcrPendentesDeTodos } from "./ocr-de-documentos";

/** Eventos presos aqui: o teste dispara a tarefa de OCR à mão (só identificadores, ADR-0015). */
const eventos = vi.hoisted(() => [] as { tenantId: string; versaoId: string }[]);
vi.mock("@/server/tarefas/eventos", () => ({
  EVENTO_AVISO_DE_MENSAGEM: "mensagens/aviso-por-email",
  agendarAvisoDeMensagemPorEmail: async () => undefined,
  EVENTO_OCR_DA_VERSAO: "documentos/ocr-da-versao",
  EVENTO_VETORES_DA_VERSAO: "documentos/vetores-da-versao",
  agendarOcrDaVersao: async (d: { tenantId: string; versaoId: string }) => {
    eventos.push(d);
  },
  agendarVetoresDaVersao: async () => undefined,
  EVENTO_DOCUMENTO_DISPONIVEL: "documentos/disponivel",
  agendarAvisoDeDocumento: async () => undefined,
}));

/** OCR das versões do data room contra o banco e o armazenamento de testes (ADR-0029). */
const dono = new pg.Pool({ connectionString: process.env.DATABASE_URL_MIGRACAO_TESTE });
const sufixo = Date.now().toString(36);
const slug = `ocr-${sufixo}`;
let tenantId = "";
let dealId = "";
let usuarioId = "";
const LENTO = 90_000;

const acesso = (): AcessoTenant =>
  ({
    area: "tenant",
    tenant: { id: tenantId, slug, nome: "Ocr", nomeExibido: "Ocr", modoPermissoes: "perfil" },
    usuario: { id: usuarioId, nome: "ana", email: "" },
    administrador: true,
  }) as unknown as AcessoTenant;

async function enviar(titulo: string, nomeArquivo: string, conteudo: Uint8Array) {
  const ini = await iniciarEnvio(acesso(), dealId, {
    titulo,
    etapaId: null,
    nomeArquivo,
    tamanho: conteudo.length,
    perfis: [],
    usuarios: [],
  });
  if (!("url" in ini)) throw new Error(ini.erro);
  expect((await fetch(ini.url, { method: "PUT", body: Buffer.from(conteudo) })).ok).toBe(true);
  const r = await concluirEnvio(acesso(), ini.versaoId);
  if ("erro" in r) throw new Error(r.erro);
  return ini.versaoId;
}

const situacaoDoOcr = async (versaoId: string) =>
  (
    await dono.query<{ situacao: string; paginas_lidas: number | null }>(
      `select situacao, paginas_lidas from documento_ocr where versao_id = $1`,
      [versaoId],
    )
  ).rows[0];

beforeAll(async () => {
  const t = await dono.query<{ id: string }>(
    `insert into tenant (slug, nome) values ($1, 'Ocr') returning id`,
    [slug],
  );
  tenantId = t.rows[0].id;
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { name: "ana teste", email: `ana-ocr-${sufixo}@exemplo.test`, emailVerified: true },
    { method: "admin" },
  );
  usuarioId = u.id;
  await dono.query(`insert into vinculo_tenant (tenant_id, usuario_id, situacao) values ($1, $2, 'ativo')`, [
    tenantId,
    usuarioId,
  ]);
  const d = await dono.query<{ id: string }>(
    `insert into deal (tenant_id, numero, nome_interno, codinome, data_inicio)
     values ($1, 1, 'Venda Ocr', 'Projeto Ocr', '2026-11-01') returning id`,
    [tenantId],
  );
  dealId = d.rows[0].id;
});

afterAll(async () => {
  await dono.query(`delete from tenant where id = $1`, [tenantId]);
  await dono.query(`delete from usuario where email like $1`, [`%-ocr-${sufixo}@exemplo.test`]);
  await dono.end();
});

describe("OCR das versões do data room", () => {
  it(
    "imagem enviada fica pendente, é lida uma vez só e passa a ser achada na busca por conteúdo",
    async () => {
      const versaoId = await enviar(
        "Foto do contrato",
        "contrato.png",
        await imagemComTexto(["Clausula de rescisao", "multa de dez por cento"]),
      );
      // Sem texto da camada normal: fica pendente e o evento leva só identificadores.
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "pendente" });
      expect(eventos).toEqual([{ tenantId, versaoId }]);
      const antes = await buscarDocumentos(acesso(), { termo: "rescisao", dealId });
      expect("resultados" in antes && antes.resultados.filter((r) => r.noConteudo)).toHaveLength(0);

      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("concluido");
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "concluido", paginas_lidas: 1 });
      const depois = await buscarDocumentos(acesso(), { termo: "rescisao", dealId });
      if (!("resultados" in depois)) throw new Error(depois.erro);
      expect(depois.resultados.filter((r) => r.noConteudo).map((r) => r.versaoId)).toEqual([versaoId]);

      // Idempotente: rodar de novo não refaz nada.
      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("pulado");
      // Nenhum texto lido foi parar na auditoria.
      const aud = await dono.query(`select detalhes from evento_auditoria where tenant_id = $1`, [tenantId]);
      expect(JSON.stringify(aud.rows)).not.toContain("rescisao");
    },
    LENTO,
  );

  it(
    "PDF escaneado também passa pelo OCR; imagem em branco fica sem texto",
    async () => {
      const pdfId = await enviar(
        "Escaneado",
        "escaneado.pdf",
        await pdfEscaneado([["Passivo trabalhista"], ["Segunda folha"]]),
      );
      expect(await executarOcrDaVersao(tenantId, pdfId)).toBe("concluido");
      expect(await situacaoDoOcr(pdfId)).toMatchObject({ paginas_lidas: 2 });
      const r = await buscarDocumentos(acesso(), { termo: "trabalhista", dealId });
      if (!("resultados" in r)) throw new Error(r.erro);
      expect(r.resultados.some((x) => x.versaoId === pdfId && x.noConteudo)).toBe(true);

      const branca = await enviar("Em branco", "branca.png", await imagemComTexto([""]));
      expect(await executarOcrDaVersao(tenantId, branca)).toBe("sem_texto");
      expect(await situacaoDoOcr(branca)).toMatchObject({ situacao: "sem_texto" });
    },
    LENTO,
  );

  it(
    "Word com texto e imagem: o texto das imagens se soma ao do arquivo",
    async () => {
      const docx = zipSync({
        "[Content_Types].xml": strToU8("<Types/>"),
        "word/document.xml": strToU8(
          "<w:document><w:body><w:p><w:r><w:t>Relatorio de diligencia</w:t></w:r></w:p></w:body></w:document>",
        ),
        "word/media/image1.png": await imagemComTexto(["Tabela de recebiveis", "saldo devedor"]),
      });
      const versaoId = await enviar("Word misto", "misto.docx", docx);
      // Já tem texto, mas as imagens também vão para o OCR.
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "pendente" });
      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("concluido");
      for (const termo of ["diligencia", "recebiveis"]) {
        const r = await buscarDocumentos(acesso(), { termo, dealId });
        if (!("resultados" in r)) throw new Error(r.erro);
        expect(r.resultados.some((x) => x.versaoId === versaoId && x.noConteudo)).toBe(true);
      }
    },
    LENTO,
  );

  it(
    "arquivo que o antivírus não liberou não é lido",
    async () => {
      const versaoId = await enviar("Outra foto", "outra.png", await imagemComTexto(["Texto qualquer"]));
      await dono.query(`update documento_versao set situacao = 'bloqueado' where id = $1`, [versaoId]);
      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("falhou");
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "falhou" });
    },
    LENTO,
  );

  it(
    "a varredura retoma versões pendentes (evento perdido)",
    async () => {
      const versaoId = await enviar("Perdida", "perdida.png", await imagemComTexto(["Documento perdido"]));
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "pendente" });
      expect(await processarOcrPendentesDeTodos(10)).toBeGreaterThanOrEqual(1);
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "concluido" });
    },
    LENTO,
  );

  it(
    "negócio com anonimização: imagem fica retida, o OCR propõe a tarja e quem enviou decide",
    async () => {
      const r = await criarAnonimizacao(acesso(), "Clientes");
      if (!("id" in r) || !r.id) throw new Error("não criou");
      await salvarCliente(acesso(), r.id, null, {
        razaoSocial: "Agro Vale do Sul Ltda",
        nomeFantasia: "",
        variacoes: [],
        grupo: "",
      });
      expect(await definirNegocios(acesso(), r.id, [dealId])).toEqual({ ok: true });
      const versaoId = await enviar(
        "Foto com cliente",
        "cliente.png",
        await imagemComTexto(["Contrato com AGRO VALE DO SUL LTDA", "Valor total de cem mil"]),
      );
      // Retida até a decisão, mesmo antes de saber se cita clientes (opção C).
      const situacao = async () =>
        (
          await dono.query<{ situacao: string; anonimizada: boolean; chave_original: string | null }>(
            `select situacao, anonimizada, chave_original from documento_versao where id = $1`,
            [versaoId],
          )
        ).rows[0];
      expect((await situacao()).situacao).toBe("anonimizacao");
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "pendente" });
      // Enquanto lê, não decide.
      expect(await decidirAnonimizacao(acesso(), versaoId, { substituir: true })).toEqual({
        erro: "documentos.erros.anonimizacao.lendoImagens",
      });
      expect((await revisaoDaAnonimizacao(acesso(), versaoId))?.imagens).toMatchObject({ situacao: "lendo" });

      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("concluido");
      // O texto da versão retida não vai para a busca antes da decisão.
      expect(
        (await dono.query(`select 1 from documento_texto where versao_id = $1`, [versaoId])).rowCount,
      ).toBe(0);
      const aviso = await dono.query(
        `select usuario_id from notificacao where tenant_id = $1 and tipo = 'documento_imagem_revisar'`,
        [tenantId],
      );
      expect(aviso.rows.map((x) => x.usuario_id)).toEqual([usuarioId]);
      const revisao = await revisaoDaAnonimizacao(acesso(), versaoId);
      expect(revisao?.imagens).toMatchObject({ situacao: "pronta", tarjas: 1 });
      expect(revisao?.clientes.map((c) => c.ocorrencias)).toEqual([1]);

      const previa = await previaDaAnonimizacao(acesso(), versaoId, {});
      if ("erro" in previa) throw new Error(previa.erro);
      expect(previa.url).toMatch(/^https?:/);

      expect(await decidirAnonimizacao(acesso(), versaoId, { substituir: true })).toEqual({
        ok: true,
        substituicoes: 1,
      });
      expect(await situacao()).toMatchObject({ situacao: "disponivel", anonimizada: true });
      expect((await situacao()).chave_original).toBeTruthy();
      // O arquivo final é lido de novo (busca e conferência, com aviso se sobrar nome).
      expect(await situacaoDoOcr(versaoId)).toMatchObject({ situacao: "pendente" });
      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("concluido");
      const citou = await dono.query(
        `select 1 from evento_auditoria where tenant_id = $1 and tipo = 'documento.ocr_cita_clientes'`,
        [tenantId],
      );
      expect(citou.rowCount).toBe(0);
      for (const [termo, achado] of [
        ["AGRO", false],
        ["Valor", true],
      ] as const) {
        const b = await buscarDocumentos(acesso(), { termo, dealId });
        if (!("resultados" in b)) throw new Error(b.erro);
        expect(b.resultados.some((x) => x.versaoId === versaoId && x.noConteudo)).toBe(achado);
      }
      const ev = await dono.query(
        `select tipo, detalhes from evento_auditoria where tenant_id = $1
           and tipo in ('documento.anonimizado', 'documento.previa_da_anonimizacao') order by ocorrido_em`,
        [tenantId],
      );
      expect(ev.rows.map((x) => x.tipo)).toEqual([
        "documento.previa_da_anonimizacao",
        "documento.anonimizado",
      ]);
      expect(ev.rows[1].detalhes).toMatchObject({ substituicoes: 1, tarjas: 1 });
      expect(JSON.stringify(ev.rows)).not.toContain("Agro");
    },
    LENTO,
  );

  it(
    "manter o original: libera como foi enviado e a nova leitura não avisa de novo",
    async () => {
      const versaoId = await enviar(
        "Recibo",
        "recibo.png",
        await imagemComTexto(["Recibo de AGRO VALE DO SUL LTDA"]),
      );
      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("concluido");
      expect(await decidirAnonimizacao(acesso(), versaoId, { substituir: false })).toEqual({
        ok: true,
        substituicoes: 0,
      });
      const o = await dono.query<{ situacao: string; avisar_clientes: boolean }>(
        `select situacao, avisar_clientes from documento_ocr where versao_id = $1`,
        [versaoId],
      );
      expect(o.rows[0]).toEqual({ situacao: "pendente", avisar_clientes: false });
      expect(await executarOcrDaVersao(tenantId, versaoId)).toBe("concluido");
      const citou = await dono.query(
        `select 1 from evento_auditoria where tenant_id = $1 and tipo = 'documento.ocr_cita_clientes'`,
        [tenantId],
      );
      expect(citou.rowCount).toBe(0);
    },
    LENTO,
  );
});

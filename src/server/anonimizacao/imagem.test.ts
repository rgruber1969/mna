import { unzipSync, zipSync, strToU8 } from "fflate";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { lerComOcr } from "@/server/arquivos/ocr";
import { imagemComTexto, pdfEscaneado } from "@/server/arquivos/ocr.fixture";
import { aplicarTarjas, proporTarjas, tarjasEscolhidas } from "./imagem";

/** Anonimização de imagens (ADR-0029, adendo de 2026-12-08): OCR real, por isso o tempo maior. */
const LENTO = 120_000;
const termos = [{ termo: "Agro Vale do Sul Ltda", codigo: "C00001" }];

async function ler(conteudo: Uint8Array, tipo: string) {
  const r = await lerComOcr(conteudo, tipo, undefined, { posicoes: true });
  if ("erro" in r) throw new Error(r.erro);
  return r;
}

describe("tarja em imagem e PDF escaneado", () => {
  it(
    "imagem: tapa o nome com tarja e código; o resto continua legível",
    async () => {
      const png = await imagemComTexto(["Contrato com AGRO VALE DO SUL LTDA", "Valor total de 100 mil"]);
      const proposta = proporTarjas((await ler(png, "image/png")).imagens!, termos);
      expect(proposta.porCodigo).toEqual({ C00001: 1 });
      expect(proposta.tarjas).toHaveLength(1);
      const r = await aplicarTarjas(png, "image/png", proposta, tarjasEscolhidas(proposta, []));
      if ("erro" in r) throw new Error(r.erro);
      expect(r.aplicadas).toBe(1);
      const depois = await ler(r.conteudo, "image/png");
      expect(depois.texto.toUpperCase()).not.toContain("AGRO");
      expect(depois.texto.toUpperCase()).not.toContain("VALE DO SUL");
      expect(depois.texto).toContain("Valor total");
    },
    LENTO,
  );

  it(
    "trecho parecido só recebe a tarja se a pessoa aprovar",
    async () => {
      const png = await imagemComTexto(["Pagamento a Agro Vale do Sol Ltda"]);
      const proposta = proporTarjas((await ler(png, "image/png")).imagens!, termos);
      expect(proposta.porCodigo).toEqual({});
      expect(proposta.parecidos.map((p) => p.codigo)).toEqual(["C00001"]);
      expect(tarjasEscolhidas(proposta, [])).toHaveLength(0);
      const escolhidas = tarjasEscolhidas(proposta, [proposta.parecidos[0].trecho.toUpperCase()]);
      expect(escolhidas).toHaveLength(1);
      const r = await aplicarTarjas(png, "image/png", proposta, escolhidas);
      if ("erro" in r) throw new Error(r.erro);
      expect((await ler(r.conteudo, "image/png")).texto).not.toMatch(/Vale do Sol/i);
    },
    LENTO,
  );

  it(
    "PDF escaneado: troca a imagem da página que cita o cliente",
    async () => {
      const pdf = await pdfEscaneado([["Primeira pagina sem nomes"], ["Cliente AGRO VALE DO SUL LTDA"]]);
      const proposta = proporTarjas((await ler(pdf, "application/pdf")).imagens!, termos);
      expect(proposta.tarjas.map((t) => proposta.imagens[t.imagem].origem)).toMatchObject([
        { tipo: "pdf", pagina: 2 },
      ]);
      const r = await aplicarTarjas(pdf, "application/pdf", proposta, tarjasEscolhidas(proposta, []));
      if ("erro" in r) throw new Error(r.erro);
      const depois = await ler(r.conteudo, "application/pdf");
      expect(depois.texto).toContain("Primeira pagina");
      expect(depois.texto.toUpperCase()).not.toContain("AGRO VALE");
      expect((await PDFDocument.load(r.conteudo)).getPageCount()).toBe(2);
    },
    LENTO,
  );

  it(
    "PDF com texto e tabela colada como imagem: a imagem recebe a tarja",
    async () => {
      const doc = await PDFDocument.create();
      const fonte = await doc.embedFont(StandardFonts.Helvetica);
      const img = await doc.embedPng(await imagemComTexto(["Credor: AGRO VALE DO SUL LTDA"]));
      const p = doc.addPage([612, 500]);
      p.drawText("Relatorio de diligencia", { x: 40, y: 460, size: 14, font: fonte });
      p.drawImage(img, { x: 0, y: 100, width: 612, height: (img.height / img.width) * 612 });
      const pdf = new Uint8Array(await doc.save());
      const proposta = proporTarjas((await ler(pdf, "application/pdf")).imagens!, termos);
      expect(proposta.tarjas).toHaveLength(1);
      const r = await aplicarTarjas(pdf, "application/pdf", proposta, tarjasEscolhidas(proposta, []));
      if ("erro" in r) throw new Error(r.erro);
      expect((await ler(r.conteudo, "application/pdf")).texto.toUpperCase()).not.toContain("AGRO VALE");
    },
    LENTO,
  );

  it(
    "Word com imagem colada: troca a imagem dentro do pacote, no mesmo formato",
    async () => {
      const tipo = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const docx = zipSync({
        "[Content_Types].xml": strToU8("<Types/>"),
        "word/document.xml": strToU8("<w:document><w:body><w:p/></w:body></w:document>"),
        "word/media/image1.jpeg": await imagemComTexto(["Recibo de AGRO VALE DO SUL LTDA"], "jpeg"),
      });
      const proposta = proporTarjas((await ler(docx, tipo)).imagens!, termos);
      const r = await aplicarTarjas(docx, tipo, proposta, tarjasEscolhidas(proposta, []));
      if ("erro" in r) throw new Error(r.erro);
      const arquivos = unzipSync(r.conteudo);
      expect(Object.keys(arquivos).sort()).toEqual([
        "[Content_Types].xml",
        "word/document.xml",
        "word/media/image1.jpeg",
      ]);
      // Continua JPEG (assinatura FF D8).
      expect([...arquivos["word/media/image1.jpeg"].slice(0, 2)]).toEqual([0xff, 0xd8]);
      expect((await ler(r.conteudo, tipo)).texto.toUpperCase()).not.toContain("AGRO VALE");
    },
    LENTO,
  );
});

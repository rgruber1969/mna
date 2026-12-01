import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import {
  assinar,
  conferir,
  editorDocxLigado,
  impressaoDoDocx,
  mesmoConteudoDocx,
  salvarDoEditor,
} from "./editor-docx";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";
const daqui = Math.floor(Date.now() / 1000) + 600;

describe("edição de DOCX no navegador (ADR-0026)", () => {
  beforeAll(() => {
    process.env.EDITOR_DOCX_URL = "http://localhost:8080";
    process.env.EDITOR_DOCX_SEGREDO = SEGREDO;
  });
  afterAll(() => {
    delete process.env.EDITOR_DOCX_URL;
    delete process.env.EDITOR_DOCX_SEGREDO;
  });

  it("liga só com endereço e segredo de 32+ caracteres", () => {
    expect(editorDocxLigado()).toBe(true);
  });

  it("token assinado: confere, recusa alterado, de outro segredo ou vencido", () => {
    const t = assinar({ tipo: "salvar", exp: Math.floor(Date.now() / 1000) + 60 });
    expect(conferir(t)).toMatchObject({ tipo: "salvar" });
    const [c, , s] = t.split(".");
    const outroCorpo = Buffer.from(JSON.stringify({ tipo: "arquivo" })).toString("base64url");
    expect(conferir(`${c}.${outroCorpo}.${s}`)).toBeNull();
    expect(conferir(assinar({ tipo: "salvar" }, "outro-segredo-qualquer-com-32-caracteres!"))).toBeNull();
    expect(conferir(assinar({ tipo: "salvar", exp: 1 }))).toBeNull();
    // Sem validade: recusado (B1).
    expect(conferir(assinar({ tipo: "salvar" }))).toBeNull();
  });

  it("aviso de salvamento sem token válido é recusado, sem baixar nada", async () => {
    let baixou = false;
    const baixar = (async () => {
      baixou = true;
      return new Response("");
    }) as typeof fetch;
    const doEndereco = assinar({ tipo: "salvar", tenantId: "x", versaoId: "y", usuarioId: "z", exp: daqui });
    // Sem o token do editor.
    expect(
      await salvarDoEditor(
        doEndereco,
        { status: 2, url: "http://localhost:8080/cache/a.docx" },
        null,
        baixar,
      ),
    ).toEqual({
      error: 1,
    });
    // Token do endereço inválido.
    const doEditor = assinar({ status: 2, url: "http://localhost:8080/cache/a.docx", exp: daqui });
    expect(await salvarDoEditor("invalido", { token: doEditor }, null, baixar)).toEqual({ error: 1 });
    // Arquivo vindo de outro endereço (fora do servidor de edição).
    const deFora = assinar({ status: 2, url: "http://exemplo.test/a.docx", exp: daqui });
    expect(await salvarDoEditor(doEndereco, { token: deFora }, null, baixar)).toEqual({ error: 1 });
    // Status sem salvamento (1 = editando): só confirma.
    expect(
      await salvarDoEditor(doEndereco, { token: assinar({ status: 1, exp: daqui }) }, null, baixar),
    ).toEqual({
      error: 0,
    });
    expect(baixou).toBe(false);
  });
});

describe("comparação de DOCX ao salvar do editor", () => {
  const pacote = (texto: string, modificado: string) =>
    zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8(
        `<w:document><w:body><w:p><w:r><w:t>${texto}</w:t></w:r></w:p></w:body></w:document>`,
      ),
      "docProps/core.xml": strToU8(
        `<cp:coreProperties><dcterms:modified>${modificado}</dcterms:modified></cp:coreProperties>`,
      ),
      "docProps/app.xml": strToU8(`<Properties><TotalTime>${modificado.length}</TotalTime></Properties>`),
    });

  it("iguais mesmo com docProps diferentes; texto diferente = diferentes", () => {
    const a = pacote("Contrato de exemplo", "2026-11-29T10:00:00Z");
    const b = pacote("Contrato de exemplo", "2026-11-29T10:05:00.123Z");
    const c = pacote("Contrato de exemplo alterado", "2026-11-29T10:00:00Z");
    expect(mesmoConteudoDocx(a, b)).toBe(true);
    expect(mesmoConteudoDocx(a, c)).toBe(false);
    expect(impressaoDoDocx(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

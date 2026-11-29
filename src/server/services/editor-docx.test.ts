import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assinar, conferir, editorDocxLigado, salvarDoEditor } from "./editor-docx";

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres";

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
  });

  it("aviso de salvamento sem token válido é recusado, sem baixar nada", async () => {
    let baixou = false;
    const baixar = (async () => {
      baixou = true;
      return new Response("");
    }) as typeof fetch;
    const doEndereco = assinar({ tipo: "salvar", tenantId: "x", versaoId: "y", usuarioId: "z" });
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
    const doEditor = assinar({ status: 2, url: "http://localhost:8080/cache/a.docx" });
    expect(await salvarDoEditor("invalido", { token: doEditor }, null, baixar)).toEqual({ error: 1 });
    // Arquivo vindo de outro endereço (fora do servidor de edição).
    const deFora = assinar({ status: 2, url: "http://exemplo.test/a.docx" });
    expect(await salvarDoEditor(doEndereco, { token: deFora }, null, baixar)).toEqual({ error: 1 });
    // Status sem salvamento (1 = editando): só confirma.
    expect(await salvarDoEditor(doEndereco, { token: assinar({ status: 1 }) }, null, baixar)).toEqual({
      error: 0,
    });
    expect(baixou).toBe(false);
  });
});

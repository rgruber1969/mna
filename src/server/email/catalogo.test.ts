import { describe, expect, it } from "vitest";
import { tradutor, type Tradutor } from "@/i18n/servidor";
import { CATALOGO_DE_EMAILS, TIPOS_DE_EMAIL, type ConteudoMontado } from "./catalogo";
import { previaDoEmail } from "./previa";

/** Catálogo de e-mails: todo modelo monta com os dados de exemplo, sem chave de mensagem faltando. */
describe("catálogo de e-mails", () => {
  it("cada modelo monta assunto, saudação e parágrafos traduzidos", async () => {
    const t = await tradutor();
    for (const tipo of TIPOS_DE_EMAIL) {
      const d = CATALOGO_DE_EMAILS[tipo] as unknown as {
        montar: (t: Tradutor, p: unknown) => ConteudoMontado;
        exemplo: (t: Tradutor) => unknown;
      };
      const c = d.montar(t, d.exemplo(t));
      const textos = [c.assunto, c.saudacao, ...c.paragrafos, c.rodape ?? "", c.link?.texto ?? ""];
      for (const x of textos) {
        // Chave sem tradução volta como o próprio caminho ("emails.x.y"); parâmetro faltando fica "{x}".
        expect(x, `${tipo}: ${x}`).not.toMatch(/^(emails|envios|mensagens|contratos)\.[\w.]+$/);
        expect(x, `${tipo}: ${x}`).not.toMatch(/\{\w+\}/);
      }
      expect(c.assunto.length, tipo).toBeGreaterThan(3);
    }
  });

  it("a prévia não manda cópia nem anexos e embute o logo no corpo", async () => {
    const t = await tradutor();
    const d = CATALOGO_DE_EMAILS.convite;
    const p = previaDoEmail({
      para: ["maria@exemplo.test"],
      conteudo: d.montar(t, d.exemplo(t)),
      marca: { nome: "Escritório Exemplo", corPrimaria: "#123456", logo: new Uint8Array([1, 2, 3]) },
    });
    expect(p.cc).toEqual([]);
    expect(p.cco).toEqual([]);
    expect(p.anexos).toEqual([]);
    expect(p.html).toContain("data:image/png;base64,");
    expect(p.html).not.toContain("cid:");
    expect(p.para).toEqual(["maria@exemplo.test"]);
  });
});

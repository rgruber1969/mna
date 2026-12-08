import { describe, expect, it } from "vitest";
import { tradutor } from "@/i18n/servidor";
import { limparTexto } from "@/server/services/emails-personalizados";
import { CATALOGO_DE_EMAILS } from "./catalogo";
import { dominioValido, enderecoValido, registrosSimulados } from "./dominios";
import { montarEmail } from "./modelo";

/** Personalização dos e-mails por tenant (ADR-0032). */
describe("introdução e assinatura do escritório", () => {
  const marca = { nome: "Escritório Exemplo", corPrimaria: "#123456", logo: null };

  it("entram no HTML e no texto puro, escapadas, só no e-mail do tipo certo", async () => {
    const t = await tradutor();
    const conteudo = CATALOGO_DE_EMAILS.convite.montar(t, CATALOGO_DE_EMAILS.convite.exemplo(t));
    expect(conteudo.tipo).toBe("convite");
    const textos = {
      convite: { introducao: "Bem-vindo <b>ao</b> escritório.", assinatura: "Atenciosamente,\nEquipe" },
    };
    const e = montarEmail({ para: "maria@exemplo.test", ...conteudo, marca: { ...marca, textos } });
    expect(e.html).toContain("Bem-vindo &lt;b&gt;ao&lt;/b&gt; escritório.");
    expect(e.html).toContain("Atenciosamente,<br>Equipe");
    expect(e.html).not.toContain("<b>ao</b>");
    expect(e.texto).toContain("Bem-vindo <b>ao</b> escritório.");
    expect(e.texto).toContain("Atenciosamente,\nEquipe");
    // O link continua no e-mail.
    expect(e.html).toContain(conteudo.link!.url);
    // Outro tipo de e-mail não recebe os textos do convite.
    const outro = CATALOGO_DE_EMAILS.redefinirSenha.montar(t, CATALOGO_DE_EMAILS.redefinirSenha.exemplo(t));
    const e2 = montarEmail({ para: "maria@exemplo.test", ...outro, marca: { ...marca, textos } });
    expect(e2.html).not.toContain("Bem-vindo");
  });

  it("avisos do negócio levam o tipo do catálogo", async () => {
    const t = await tradutor();
    const d = CATALOGO_DE_EMAILS.negocioDocumentosDisponiveis;
    expect(d.montar(t, d.exemplo(t)).tipo).toBe("negocioDocumentosDisponiveis");
  });

  it("sem remetente próprio verificado, sai pelo da plataforma", async () => {
    const t = await tradutor();
    const c = CATALOGO_DE_EMAILS.convite.montar(t, CATALOGO_DE_EMAILS.convite.exemplo(t));
    expect(montarEmail({ para: "x@exemplo.test", ...c, marca }).de).toBeUndefined();
    const de = '"Escritório Exemplo" <nao-responda@escritorio.test>';
    expect(montarEmail({ para: "x@exemplo.test", ...c, marca: { ...marca, remetente: de } }).de).toBe(de);
  });

  it("limpa o texto: sem caracteres de controle e sem linhas em branco em excesso", () => {
    expect(limparTexto("  Olá\u0007\r\n\n\n\nAté  ")).toBe("Olá\n\nAté");
    expect(limparTexto("   \n  ")).toBeNull();
  });
});

describe("remetente com domínio do escritório", () => {
  it("aceita o domínio do escritório; recusa e-mail pessoal, o da plataforma e nomes inválidos", () => {
    expect(dominioValido("escritorio.com.br", "mna.rgruber.com.br")).toBe(true);
    expect(dominioValido("Gmail.com", null)).toBe(false);
    expect(dominioValido("mna.rgruber.com.br", "mna.rgruber.com.br")).toBe(false);
    expect(dominioValido("bt.mna.rgruber.com.br", "mna.rgruber.com.br")).toBe(false);
    expect(dominioValido("sem-ponto", null)).toBe(false);
    expect(dominioValido("a b.com", null)).toBe(false);
    expect(enderecoValido("nao-responda")).toBe(true);
    expect(enderecoValido("nao responda")).toBe(false);
    expect(enderecoValido("a@b")).toBe(false);
  });

  it("registros simulados: três DKIM e o DMARC, sempre iguais para o mesmo domínio", () => {
    const r = registrosSimulados("escritorio.test");
    expect(r.filter((x) => x.finalidade === "dkim")).toHaveLength(3);
    expect(r.find((x) => x.finalidade === "dmarc")?.nome).toBe("_dmarc.escritorio.test");
    expect(registrosSimulados("escritorio.test")).toEqual(r);
  });
});

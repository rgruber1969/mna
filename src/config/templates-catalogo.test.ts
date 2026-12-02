import { describe, expect, it } from "vitest";
import mensagens from "@/i18n/mensagens/pt-BR/templates.json";
import { ALVOS_DE_TEMPLATE, opcoesDeTag } from "./templates";

describe("catálogo de tags dos templates", () => {
  it("toda tag tem descrição e exemplo nas mensagens, sem repetir código", () => {
    const catalogo = mensagens.templates.catalogo as Record<string, { descricao: string; exemplo: string }>;
    for (const alvo of ALVOS_DE_TEMPLATE) {
      const opcoes = opcoesDeTag(alvo);
      expect(new Set(opcoes.map((o) => o.codigo)).size).toBe(opcoes.length);
      for (const o of opcoes) {
        expect(catalogo[o.chave]?.descricao, o.chave).toBeTruthy();
        expect(catalogo[o.chave]?.exemplo, o.chave).toBeTruthy();
      }
    }
  });
});

describe("catálogo por destino (2026-11-30)", () => {
  it("materiais: completo tem as tags da vendedora; teaser não (regra do teaser)", async () => {
    const { codigoValido, catalogoDe, MATERIAIS_DE_TEMPLATE } = await import("./templates");
    for (const m of MATERIAIS_DE_TEMPLATE)
      expect(catalogoDe(m).tags.some((t) => t.tag === "material.codinome")).toBe(true);
    expect(codigoValido("ebook_completo", "{{vendedora.razaoSocial}}")).toBe(true);
    expect(codigoValido("ebook_teaser", "{{vendedora.razaoSocial}}")).toBe(false);
    expect(codigoValido("onepager_teaser", "{{negocio.vendedorasNomes}}")).toBe(false);
    expect(codigoValido("onepager_teaser", "{{#vendedoras}}{{nome}}{{/vendedoras}}")).toBe(false);
    expect(codigoValido("onepager_teaser", "{{negocio.codinome}}")).toBe(true);
    expect(codigoValido("contrato", "{{material.codinome}}")).toBe(false);
  });
});

describe("CPF nas tags (ADR-0007, adendo de 2026-12-02)", () => {
  it("só o destino Contrato tem tag de CPF", async () => {
    const { ALVOS_DE_TEMPLATE, aceitaCpf, codigoValido, opcoesDeTag, temTagDeCpf } =
      await import("./templates");
    for (const alvo of ALVOS_DE_TEMPLATE) {
      const comCpf = opcoesDeTag(alvo).some((o) => o.tipo === "cpf");
      expect(comCpf, alvo).toBe(aceitaCpf(alvo));
    }
    expect(
      codigoValido("contrato", "{{#representantesContratantes}}{{cpf}}{{/representantesContratantes}}"),
    ).toBe(true);
    expect(codigoValido("contrato", "{{representantesContratadas.0.cpf}}")).toBe(true);
    expect(codigoValido("negocio", "{{#socios}}{{cpf}}{{/socios}}")).toBe(false);
    expect(temTagDeCpf({ simples: ["pessoa.cpf"], listas: {} })).toBe(true);
    expect(temTagDeCpf({ simples: ["lista.0.cpf"], listas: {} })).toBe(true);
    expect(temTagDeCpf({ simples: [], listas: { socios: ["nome", "cpf"] } })).toBe(true);
    expect(temTagDeCpf({ simples: ["negocio.codinome"], listas: { socios: ["nome"] } })).toBe(false);
  });
});

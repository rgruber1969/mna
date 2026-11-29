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

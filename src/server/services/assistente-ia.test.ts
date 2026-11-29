import { describe, expect, it } from "vitest";
import { parecePergunta } from "@/config/perguntas";
import { Apelidos, mascararPergunta } from "./assistente-ia";

describe("IA externa: apelidos e máscara (ADR-0023)", () => {
  it("dá o mesmo apelido ao mesmo nome e devolve os nomes na resposta", () => {
    const a = new Apelidos();
    expect(a.de("pessoa", "Ana Ribeiro")).toBe("[Pessoa 1]");
    expect(a.de("pessoa", "ana ribeiro")).toBe("[Pessoa 1]");
    expect(a.de("pessoa", "Bruno Costa")).toBe("[Pessoa 2]");
    expect(a.de("compradora", "Alfa S.A.")).toBe("[Compradora 1]");
    expect(a.de("pessoa", "")).toBeNull();
    expect(a.restaurar("[Pessoa 2] e [Compradora 1]; [Pessoa 9] fica.")).toBe(
      "Bruno Costa e Alfa S.A.; [Pessoa 9] fica.",
    );
  });

  it("troca na pergunta os nomes já conhecidos pelos apelidos", () => {
    const a = new Apelidos();
    a.de("compradora", "Alfa S.A.");
    expect(a.substituirConhecidos("ofertas da alfa s.a. no Jatobá")).toBe(
      "ofertas da [Compradora 1] no Jatobá",
    );
  });

  it("mascara CPF, CNPJ, e-mail e telefone", () => {
    const m = mascararPergunta(
      "cpf 123.456.789-09, cnpj 12.345.678/0001-90, x@exemplo.test, (11) 98765-4321",
    );
    expect(m).not.toMatch(/\d{3}\.\d{3}|@|98765/);
    expect(mascararPergunta("ofertas do N-0009 acima de 10 milhões")).toBe(
      "ofertas do N-0009 acima de 10 milhões",
    );
  });
});

describe("Ctrl K: parece pergunta", () => {
  it.each([
    ["quais negócios estão atrasados", true],
    ["Jatobá?", true],
    ["compare as ofertas do Jatobá", true],
    ["documentos com prazo vencendo nesta semana", true],
    ["Jatobá", false],
    ["empresas", false],
    ["novo negócio", false],
  ])("%s → %s", (texto, esperado) => {
    expect(parecePergunta(texto)).toBe(esperado);
  });
});

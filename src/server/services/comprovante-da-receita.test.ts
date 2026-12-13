import { describe, expect, it } from "vitest";
import { pdfDaConsultaDaReceita } from "./comprovante-da-receita";
import type { DadosDoCnpj } from "./consultas-publicas";

const dados: DadosDoCnpj = {
  razaoSocial: "Empresa Fictícia de Teste Ltda",
  nomeFantasia: "Fictícia",
  cnae: "6201-5/01",
  telefone: "",
  email: "",
  numero: "100",
  endereco: {
    cep: "20000-000",
    logradouro: "Rua Exemplo",
    complemento: "",
    bairro: "Centro",
    cidade: "Rio de Janeiro",
    uf: "RJ",
  },
  socios: [
    {
      nome: "João Ficticio",
      qualificacao: "Sócio-Administrador",
      documentoParcial: "***456789**",
      tipo: "pf",
    },
    { nome: "Holding Ficticia S.A.", qualificacao: "Sócio", documentoParcial: "", tipo: "pj" },
  ],
  sociosAtualizadosEm: "2026-11-15",
};

describe("comprovante da consulta à Receita", () => {
  it("gera PDF válido, idêntico para a mesma consulta no mesmo dia e diferente em outro dia", async () => {
    const a = await pdfDaConsultaDaReceita(dados, "11222333000181", "2026-12-13");
    const b = await pdfDaConsultaDaReceita(dados, "11222333000181", "2026-12-13");
    const c = await pdfDaConsultaDaReceita(dados, "11222333000181", "2026-12-14");
    expect(new TextDecoder().decode(a.slice(0, 5))).toBe("%PDF-");
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(Buffer.from(a).equals(Buffer.from(c))).toBe(false);
  });
});

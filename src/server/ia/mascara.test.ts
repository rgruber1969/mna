import { describe, expect, it } from "vitest";
import { Mascara } from "./mascara";

// Todos os dados abaixo são fictícios.
const TEXTO = `CONTRATO SOCIAL da EXEMPLO COMERCIO LTDA, CNPJ 11.222.333/0001-81.
MARIA DA SILVA EXEMPLO, brasileira, CPF nº 529.982.247-25, RG nº 12.345.678-9 SSP/SP, residente na Rua das Flores, 123, apto 45, CEP 01310-100, e-mail maria.exemplo@example.com, telefone (11) 91234-5678.
JOAO EXEMPLO, CPF 52998224725, CNH 12345678901, passaporte FA123456, título de eleitor 1234 5678 9012, titular da Agência 1234-5, Conta corrente 98765-4, celular 11987654321.
Capital: 50% para cada sócia.`;

describe("Mascara (ADR-0030)", () => {
  it("troca cada tipo de identificador por marcador e nenhum original sobra no texto enviado", () => {
    const m = new Mascara();
    const enviado = m.mascarar(TEXTO);
    for (const original of [
      "529.982.247-25",
      "52998224725",
      "12.345.678-9",
      "12345678901",
      "FA123456",
      "1234 5678 9012",
      "maria.exemplo@example.com",
      "(11) 91234-5678",
      "11987654321",
      "Rua das Flores, 123",
      "01310-100",
      "1234-5",
      "98765-4",
    ])
      expect(enviado, original).not.toContain(original);
    for (const tipo of [
      "CPF",
      "RG",
      "CNH",
      "PASSAPORTE",
      "TITULO",
      "EMAIL",
      "TELEFONE",
      "ENDERECO",
      "AGENCIA",
      "CONTA",
    ])
      expect(enviado, tipo).toContain(`[${tipo}_1]`);
  });

  it("não mascara CNPJ nem nomes, cargos e participações", () => {
    const m = new Mascara();
    const enviado = m.mascarar(TEXTO);
    expect(enviado).toContain("11.222.333/0001-81");
    expect(enviado).toContain("MARIA DA SILVA EXEMPLO");
    expect(enviado).toContain("50% para cada sócia");
    expect(m.mascarar("CNPJ 11222333000181")).toContain("11222333000181");
  });

  it("CPF com e sem pontuação recebem marcadores próprios e o repetido reaproveita o marcador", () => {
    const m = new Mascara();
    const t = m.mascarar("A 529.982.247-25 e B 111.444.777-35 e de novo 529.982.247-25 e 52998224725");
    expect(t).toBe("A [CPF_1] e B [CPF_2] e de novo [CPF_1] e [CPF_3]");
  });

  it("restaura os valores originais (com e sem colchetes) e em objetos", () => {
    const m = new Mascara();
    const enviado = m.mascarar(TEXTO);
    expect(m.restaurar(enviado)).toBe(TEXTO);
    const resposta = { pessoas: [{ nome: "Maria", cpf: "[CPF_1]", outro: ["RG_1", "[XYZ_9]"] }] };
    expect(m.restaurarTudo(resposta)).toEqual({
      pessoas: [{ nome: "Maria", cpf: "529.982.247-25", outro: ["12.345.678-9", "[XYZ_9]"] }],
    });
  });

  it("a tabela não aparece em JSON, texto nem inspeção", () => {
    const m = new Mascara();
    m.mascarar(TEXTO);
    expect(JSON.stringify(m)).not.toMatch(/529|maria|12\.345/);
    expect(String(m)).toBe("[Mascara]");
    expect(JSON.stringify(m.resumo())).not.toMatch(/529/);
  });
});

import { describe, expect, it } from "vitest";
import { detalheDoValorPresente, usuarioCabeNaOferta, valorPresente } from "./ofertas";

describe("usuarioCabeNaOferta", () => {
  it("aceita o lado vendedor e a equipe da compradora da oferta", () => {
    expect(usuarioCabeNaOferta({ grupos: ["vendedor"] }, "quick")).toBe(true);
    expect(usuarioCabeNaOferta({ grupos: ["c:quick"] }, "quick")).toBe(true);
  });
  it("recusa quem é de outra compradora ou não tem lado no negócio", () => {
    expect(usuarioCabeNaOferta({ grupos: ["c:britech"] }, "quick")).toBe(false);
    expect(usuarioCabeNaOferta({ grupos: [] }, "quick")).toBe(false);
  });
});

describe("detalheDoValorPresente", () => {
  const oferta = {
    data: "2025-10-15",
    enterpriseValue: null,
    equityValue: null,
    parcelaVista: "1000",
    parcelas: [
      { valor: "112", data: "", meses: 12 },
      { valor: "500", data: "2027-07-01" },
    ],
    earnoutValor: "50",
  };
  it("traz cada pagamento e o mesmo total do valor presente", () => {
    const d = detalheDoValorPresente(oferta, 12, "2026-07-01");
    expect(d.doClosing).toBe(true);
    expect(d.linhas.map((l) => l.tipo)).toEqual(["vista", "parcela", "parcela", "earnout"]);
    expect(d.linhas[1].vencimento).toBe("2027-07-01");
    expect(d.linhas[1].valorPresente).toBe(100);
    expect(d.total).toBe(1662);
    expect(d.valorPresente).toBe(valorPresente(oferta, 12, "2026-07-01"));
  });
  it("sem previsão de fechamento, a data-base é a da oferta", () => {
    expect(detalheDoValorPresente(oferta, 12, null)).toMatchObject({
      dataBase: "2025-10-15",
      doClosing: false,
    });
  });
  it("sem estrutura de pagamento, não há linhas e vale o equity value", () => {
    const d = detalheDoValorPresente(
      { ...oferta, parcelaVista: null, parcelas: [], earnoutValor: null, equityValue: "900" },
      12,
      null,
    );
    expect(d.linhas).toEqual([]);
    expect(d.valorPresente).toBe(900);
  });
});

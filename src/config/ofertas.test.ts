import { describe, expect, it } from "vitest";
import { usuarioCabeNaOferta } from "./ofertas";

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

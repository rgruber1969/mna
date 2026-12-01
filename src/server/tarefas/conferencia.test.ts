import { describe, expect, it } from "vitest";
import { conferirInngest } from "./conferencia";

describe("conferência de partida do Inngest (B7)", () => {
  it("fora de produção não confere nada", () => {
    expect(() => conferirInngest({ NODE_ENV: "development", INNGEST_DEV: "1" })).not.toThrow();
  });
  it("produção recusa INNGEST_DEV ligado", () => {
    expect(() =>
      conferirInngest({ NODE_ENV: "production", INNGEST_DEV: "1", INNGEST_SIGNING_KEY: "k" }),
    ).toThrow(/INNGEST_DEV/);
  });
  it("produção recusa falta da chave de assinatura", () => {
    expect(() => conferirInngest({ NODE_ENV: "production" })).toThrow(/INNGEST_SIGNING_KEY/);
  });
  it("produção com chave e sem modo de desenvolvimento inicia", () => {
    expect(() =>
      conferirInngest({ NODE_ENV: "production", INNGEST_DEV: "", INNGEST_SIGNING_KEY: "k" }),
    ).not.toThrow();
  });
});

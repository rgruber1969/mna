import { describe, expect, it } from "vitest";
import { origemRecusada } from "./origem";

const h = (x: Record<string, string>) => new Headers({ host: "bt.localhost:3000", cookie: "s=1", ...x });

describe("origem dos pedidos com cookie (B3)", () => {
  it("recusa POST com cookie vindo de outro site", () => {
    expect(origemRecusada("POST", h({ "sec-fetch-site": "same-site" }))).toBe(true);
    expect(origemRecusada("POST", h({ "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(origemRecusada("DELETE", h({ origin: "http://outro.localhost:3000" }))).toBe(true);
    expect(origemRecusada("POST", h({ origin: "null" }))).toBe(true);
  });
  it("aceita o próprio endereço, GET, Bearer e pedido sem cookie", () => {
    expect(origemRecusada("POST", h({ "sec-fetch-site": "same-origin" }))).toBe(false);
    expect(origemRecusada("POST", h({ origin: "http://bt.localhost:3000" }))).toBe(false);
    expect(origemRecusada("GET", h({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(origemRecusada("POST", h({ "sec-fetch-site": "cross-site", authorization: "Bearer chv_x" }))).toBe(
      false,
    );
    expect(
      origemRecusada("POST", new Headers({ host: "bt.localhost:3000", "sec-fetch-site": "cross-site" })),
    ).toBe(false);
  });
});

describe("middleware da API (B3)", () => {
  it("POST com cookie de outro site recebe 403 antes da rota", async () => {
    const { api } = await import("./app");
    const r = await api.request("/api/documentos/zip", {
      method: "POST",
      headers: { host: "bt.localhost:3000", cookie: "s=1", "sec-fetch-site": "same-site" },
      body: "{}",
    });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erro: "origem_recusada" });
  });
});

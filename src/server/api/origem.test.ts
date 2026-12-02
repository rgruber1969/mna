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
  }, 60_000); // a primeira importação da API inteira é lenta com a máquina ocupada
});

describe("limite de requisições da API v1 (M4)", () => {
  it("passa do limite por credencial: 429 com Retry-After", async () => {
    const { api } = await import("./app");
    const { LIMITE_DA_API } = await import("@/server/services/limite-de-uso");
    const antes = LIMITE_DA_API.porCredencial;
    LIMITE_DA_API.porCredencial = 2;
    try {
      const pedir = () =>
        api.request("/api/v1/negocios", {
          headers: { host: "bt.localhost:3000", authorization: `Bearer chv_teste-limite-${Date.now()}-x` },
        });
      const chave = `Bearer chv_teste-limite-${Date.now()}`;
      const comChave = () =>
        api.request("/api/v1/negocios", { headers: { host: "bt.localhost:3000", authorization: chave } });
      expect((await comChave()).status).toBe(401);
      expect((await comChave()).status).toBe(401);
      const r = await comChave();
      expect(r.status).toBe(429);
      expect(r.headers.get("retry-after")).toBeTruthy();
      expect((await pedir()).status).toBe(401); // outra credencial: contagem própria
    } finally {
      LIMITE_DA_API.porCredencial = antes;
    }
  });
});

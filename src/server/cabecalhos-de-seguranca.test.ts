import { describe, expect, it } from "vitest";
import { cabecalhosComuns, origensDoArmazenamento, politicaDeConteudo } from "./cabecalhos-de-seguranca";

describe("cabeçalhos de segurança das páginas (M1)", () => {
  it("CSP de produção: sem eval, sem plugin, sem iframe em outro site, editor e armazenamento liberados", () => {
    const csp = politicaDeConteudo({
      NODE_ENV: "production",
      EDITOR_DOCX_URL: "https://editor.exemplo.test/",
      S3_REGION: "sa-east-1",
      S3_BUCKET: "arquivos",
    } as NodeJS.ProcessEnv);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toMatch(/script-src [^;]*https:\/\/editor\.exemplo\.test/);
    expect(csp).toMatch(/frame-src [^;]*https:\/\/editor\.exemplo\.test/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/arquivos\.s3\.sa-east-1\.amazonaws\.com/);
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("desenvolvimento: eval e websocket da recarga; sem editor configurado, nada dele", () => {
    const csp = politicaDeConteudo({ NODE_ENV: "development" } as NodeJS.ProcessEnv);
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("ws:");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("origem do armazenamento como nos links do SDK", () => {
    expect(
      origensDoArmazenamento({
        NODE_ENV: "test",
        S3_ENDPOINT: "http://127.0.0.1:9000",
        S3_FORCE_PATH_STYLE: "true",
        S3_BUCKET: "b",
      } as NodeJS.ProcessEnv),
    ).toEqual(["http://127.0.0.1:9000"]);
    expect(
      origensDoArmazenamento({
        NODE_ENV: "test",
        S3_ENDPOINT: "https://conta.r2.cloudflarestorage.com",
        S3_BUCKET: "b",
      } as NodeJS.ProcessEnv),
    ).toEqual(["https://b.conta.r2.cloudflarestorage.com", "https://conta.r2.cloudflarestorage.com"]);
  });

  it("HSTS só em produção", () => {
    expect(cabecalhosComuns({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toHaveProperty(
      "Strict-Transport-Security",
    );
    expect(cabecalhosComuns({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).not.toHaveProperty(
      "Strict-Transport-Security",
    );
  });
});

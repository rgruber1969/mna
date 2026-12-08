import { describe, expect, it } from "vitest";
import { conferirSmtp, opcoesDoSmtp } from "./transporte";

describe("transporte SMTP", () => {
  it("local: Mailpit sem usuário e sem TLS", () => {
    const o = opcoesDoSmtp({ SMTP_HOST: "localhost", SMTP_PORT: "1025" });
    expect(o).toMatchObject({ host: "localhost", port: 1025, secure: false, requireTLS: false });
    expect(o.auth).toBeUndefined();
    expect(o.tls).toBeUndefined();
  });

  it("starttls (587): exige a troca para TLS, confere o certificado e autentica", () => {
    const o = opcoesDoSmtp({
      SMTP_HOST: "email-smtp.sa-east-1.amazonaws.com",
      SMTP_USUARIO: "usuario",
      SMTP_SENHA: "senha",
      SMTP_SEGURANCA: "starttls",
    });
    expect(o).toMatchObject({ port: 587, secure: false, requireTLS: true });
    expect(o.tls).toEqual({ minVersion: "TLSv1.2", rejectUnauthorized: true });
    expect(o.auth).toEqual({ user: "usuario", pass: "senha" });
  });

  it("tls (465): conexão já criptografada", () => {
    expect(opcoesDoSmtp({ SMTP_HOST: "x", SMTP_SEGURANCA: "tls" })).toMatchObject({
      port: 465,
      secure: true,
    });
  });

  it("produção real recusa iniciar sem usuário, senha ou TLS; local e demonstração não exigem", () => {
    const completo = {
      AMBIENTE: "producao",
      SMTP_HOST: "smtp.exemplo.test",
      SMTP_USUARIO: "u",
      SMTP_SENHA: "s",
      SMTP_SEGURANCA: "starttls",
    };
    expect(() => conferirSmtp(completo)).not.toThrow();
    expect(() => conferirSmtp({ ...completo, SMTP_SENHA: "" })).toThrow(/SMTP_SENHA/);
    expect(() => conferirSmtp({ ...completo, SMTP_USUARIO: "" })).toThrow(/SMTP_USUARIO/);
    expect(() => conferirSmtp({ ...completo, SMTP_SEGURANCA: "" })).toThrow(/conexão segura/);
    expect(() => conferirSmtp({ ...completo, SMTP_SEGURANCA: "talvez" })).toThrow(/inválido/);
    expect(() => conferirSmtp({ SMTP_HOST: "localhost" })).not.toThrow();
    expect(() => conferirSmtp({ AMBIENTE: "demonstracao" })).not.toThrow();
  });

  it("a mensagem de erro nunca mostra a senha", () => {
    try {
      conferirSmtp({ AMBIENTE: "producao", SMTP_HOST: "h", SMTP_USUARIO: "u", SMTP_SENHA: "segredo-123" });
    } catch (e) {
      expect(String(e)).not.toContain("segredo-123");
    }
  });
});

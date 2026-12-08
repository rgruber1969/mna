import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DecryptCommand, EncryptCommand } from "@aws-sdk/client-kms";
import { conferirCofre, cofreDoAmbiente, criarCofreKms, type ClienteKms } from "./cofre-kms";

/** KMS de mentira: guarda a "chave mestra" só aqui dentro e confere o contexto. */
function kmsFalso(): ClienteKms & { chamadas: string[] } {
  const mestra = randomBytes(32);
  const chamadas: string[] = [];
  return {
    chamadas,
    async send(comando: unknown) {
      const c = comando as EncryptCommand | DecryptCommand;
      const contexto = JSON.stringify(c.input.EncryptionContext);
      if (contexto !== JSON.stringify({ uso: "chave-de-dados-do-tenant" })) throw new Error("contexto");
      if (comando instanceof EncryptCommand) {
        chamadas.push("encrypt:" + comando.input.KeyId);
        const iv = randomBytes(12);
        const x = createCipheriv("aes-256-gcm", mestra, iv);
        const corpo = Buffer.concat([x.update(comando.input.Plaintext!), x.final(), x.getAuthTag()]);
        return { CiphertextBlob: Buffer.concat([iv, corpo]) };
      }
      const d = comando as DecryptCommand;
      chamadas.push("decrypt:" + d.input.KeyId);
      const b = Buffer.from(d.input.CiphertextBlob!);
      const x = createDecipheriv("aes-256-gcm", mestra, b.subarray(0, 12));
      x.setAuthTag(b.subarray(-16));
      return { Plaintext: Buffer.concat([x.update(b.subarray(12, -16)), x.final()]) };
    },
  } as never;
}

describe("cofre no AWS KMS", () => {
  it("tranca e destranca pelo KMS; guarda só a chave trancada", async () => {
    const kms = kmsFalso();
    const cofre = criarCofreKms("alias/mna-teste", kms);
    const chave = randomBytes(32);
    const trancada = await cofre.trancar(chave);
    expect(trancada).toMatch(/^kms1\./);
    expect(trancada).not.toContain(chave.toString("base64url"));
    expect(await cofre.destrancar(trancada)).toEqual(chave);
    expect(kms.chamadas).toEqual(["encrypt:alias/mna-teste", "decrypt:alias/mna-teste"]);
  });

  it("recusa chave trancada pelo cofre local", async () => {
    const cofre = criarCofreKms("alias/x", kmsFalso());
    await expect(cofre.destrancar("local1.aaa.bbb")).rejects.toThrow(/fora do KMS/);
  });

  it("escolhe o cofre pelo ambiente", () => {
    expect(cofreDoAmbiente({})).toBeNull();
    expect(cofreDoAmbiente({ CRIPTO_COFRE: "kms", KMS_CHAVE_ID: "alias/x" })).not.toBeNull();
    expect(() => cofreDoAmbiente({ CRIPTO_COFRE: "kms" })).toThrow(/KMS_CHAVE_ID/);
  });

  it("produção real recusa iniciar sem KMS ou com a chave mestra no ambiente", () => {
    const ok = { AMBIENTE: "producao", CRIPTO_COFRE: "kms", KMS_CHAVE_ID: "alias/x" };
    expect(() => conferirCofre(ok)).not.toThrow();
    expect(() => conferirCofre({ AMBIENTE: "producao" })).toThrow(/CRIPTO_COFRE=kms/);
    expect(() => conferirCofre({ ...ok, KMS_CHAVE_ID: "" })).toThrow(/KMS_CHAVE_ID/);
    expect(() => conferirCofre({ ...ok, CRIPTO_CHAVE_MESTRA: "abc" })).toThrow(/apague-a/);
    expect(() => conferirCofre({ AMBIENTE: "demonstracao" })).not.toThrow();
    expect(() => conferirCofre({})).not.toThrow();
  });
});

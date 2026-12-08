import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DecryptCommand, GenerateDataKeyCommand } from "@aws-sdk/client-kms";
import type { ClienteKms } from "./cofre-kms";
import { abrirCopia, nomeDaCopia, trancarCopia } from "./copia-do-banco";

/** KMS de mentira com GenerateDataKey e Decrypt, conferindo o contexto. */
function kmsFalso(): ClienteKms {
  const mestra = randomBytes(32);
  const tranca = (x: Buffer) => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", mestra, iv);
    return Buffer.concat([iv, c.update(x), c.final(), c.getAuthTag()]);
  };
  return {
    async send(comando: unknown) {
      const c = comando as GenerateDataKeyCommand | DecryptCommand;
      if (JSON.stringify(c.input.EncryptionContext) !== JSON.stringify({ uso: "copia-do-banco" }))
        throw new Error("contexto");
      if (comando instanceof GenerateDataKeyCommand) {
        const chave = randomBytes(32);
        return { Plaintext: Buffer.from(chave), CiphertextBlob: tranca(chave) };
      }
      const b = Buffer.from((comando as DecryptCommand).input.CiphertextBlob!);
      const d = createDecipheriv("aes-256-gcm", mestra, b.subarray(0, 12));
      d.setAuthTag(b.subarray(-16));
      return { Plaintext: Buffer.concat([d.update(b.subarray(12, -16)), d.final()]) };
    },
  } as never;
}

describe("cópia diária do banco", () => {
  it("tranca com chave nova do KMS e abre de volta igual", async () => {
    const kms = kmsFalso();
    const dump = Buffer.from("PGDMP conteúdo do banco ".repeat(1000));
    const a = await trancarCopia(dump, "alias/x", kms);
    const b = await trancarCopia(dump, "alias/x", kms);
    expect(a.subarray(0, 10).toString()).toBe("MNABANCO1\n");
    expect(a.includes(Buffer.from("conteúdo do banco"))).toBe(false);
    expect(a.equals(b)).toBe(false); // chave e iv novos a cada cópia
    expect((await abrirCopia(a, kms)).equals(dump)).toBe(true);
  });

  it("arquivo alterado ou de outro tipo não abre", async () => {
    const kms = kmsFalso();
    const a = await trancarCopia(Buffer.from("dados"), "alias/x", kms);
    a[a.length - 20] ^= 1;
    await expect(abrirCopia(a, kms)).rejects.toThrow();
    await expect(abrirCopia(Buffer.from("qualquer coisa"), kms)).rejects.toThrow(/Não é uma cópia/);
  });

  it("nome do arquivo pela data de São Paulo", () => {
    expect(nomeDaCopia(new Date("2026-12-09T02:30:00Z"))).toBe("banco/2026-12-08.dump.enc");
  });
});

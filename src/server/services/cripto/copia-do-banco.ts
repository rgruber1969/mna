import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { DecryptCommand, GenerateDataKeyCommand, KMSClient } from "@aws-sdk/client-kms";
import type { ClienteKms } from "./cofre-kms";

/**
 * Cópia diária do banco (ADR-0034, regra 3): o arquivo do pg_dump é
 * criptografado em envelope antes de sair da máquina. O KMS gera uma chave
 * de dados nova a cada cópia (GenerateDataKey); o arquivo leva só a versão
 * trancada dela. Para abrir, é preciso o KMS (Decrypt): quem pegar o arquivo
 * no S3 sem acesso à chave do KMS não lê nada.
 *
 * Formato: "MNABANCO1\n" | tamanho da chave trancada (4 bytes) | chave
 * trancada | iv (12) | dados cifrados (AES-256-GCM) | etiqueta (16).
 */

const ASSINATURA = Buffer.from("MNABANCO1\n");
const CONTEXTO = { uso: "copia-do-banco" };

export function clienteKms(regiao?: string): ClienteKms {
  return new KMSClient({ region: regiao?.trim() || "sa-east-1" });
}

export async function trancarCopia(dados: Buffer, chaveId: string, kms: ClienteKms): Promise<Buffer> {
  const r = await kms.send(
    new GenerateDataKeyCommand({ KeyId: chaveId, KeySpec: "AES_256", EncryptionContext: CONTEXTO }),
  );
  if (!r.Plaintext || !r.CiphertextBlob) throw new Error("O KMS não gerou a chave da cópia.");
  const chave = Buffer.from(r.Plaintext);
  const trancada = Buffer.from(r.CiphertextBlob);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave, iv);
  const cifrado = Buffer.concat([c.update(dados), c.final()]);
  chave.fill(0);
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(trancada.length);
  return Buffer.concat([ASSINATURA, tamanho, trancada, iv, cifrado, c.getAuthTag()]);
}

export async function abrirCopia(arquivo: Buffer, kms: ClienteKms): Promise<Buffer> {
  if (!arquivo.subarray(0, ASSINATURA.length).equals(ASSINATURA))
    throw new Error("Não é uma cópia do banco desta aplicação.");
  let i = ASSINATURA.length;
  const n = arquivo.readUInt32BE(i);
  i += 4;
  const trancada = arquivo.subarray(i, i + n);
  i += n;
  const iv = arquivo.subarray(i, i + 12);
  i += 12;
  const r = await kms.send(new DecryptCommand({ CiphertextBlob: trancada, EncryptionContext: CONTEXTO }));
  if (!r.Plaintext) throw new Error("O KMS não abriu a chave da cópia.");
  const chave = Buffer.from(r.Plaintext);
  const d = createDecipheriv("aes-256-gcm", chave, iv);
  d.setAuthTag(arquivo.subarray(-16));
  const dados = Buffer.concat([d.update(arquivo.subarray(i, -16)), d.final()]);
  chave.fill(0);
  return dados;
}

/** Nome do arquivo no S3: banco/AAAA-MM-DD.dump.enc (data de São Paulo). */
export function nomeDaCopia(agora = new Date()): string {
  const dia = agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return `banco/${dia}.dump.enc`;
}

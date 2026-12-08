import { DecryptCommand, EncryptCommand, KMSClient } from "@aws-sdk/client-kms";
import { emProducaoReal } from "@/config/ambiente";
import type { Cofre } from "./cripto";

/**
 * Cofre no AWS KMS (ADR-0017; ADR-0034, regra 6): a chave mestra nunca sai
 * do KMS. Cada chave de dados de tenant é trancada (Encrypt) e destrancada
 * (Decrypt) pelo próprio KMS, com um contexto fixo que amarra o uso; a
 * aplicação só guarda a chave trancada. Credenciais da AWS pelo caminho
 * padrão do SDK (variáveis AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY ou perfil
 * da máquina), com permissão só de Encrypt e Decrypt nesta chave.
 *
 * Variáveis: `CRIPTO_COFRE=kms`, `KMS_CHAVE_ID` (ARN ou alias, ex.:
 * `alias/mna-producao`) e `KMS_REGIAO` (padrão sa-east-1).
 */

const PREFIXO = "kms1";
const CONTEXTO = { uso: "chave-de-dados-do-tenant" };

type Ambiente = Record<string, string | undefined>;

/** O que o cofre precisa do KMS (permite testar sem a AWS). */
export type ClienteKms = Pick<KMSClient, "send">;

export function criarCofreKms(chaveId: string, cliente: ClienteKms): Cofre {
  return {
    async trancar(chave) {
      const r = await cliente.send(
        new EncryptCommand({ KeyId: chaveId, Plaintext: chave, EncryptionContext: CONTEXTO }),
      );
      if (!r.CiphertextBlob) throw new Error("O KMS não devolveu a chave trancada.");
      return `${PREFIXO}.${Buffer.from(r.CiphertextBlob).toString("base64url")}`;
    },
    async destrancar(trancada) {
      const [etiqueta, corpo] = trancada.split(".");
      if (etiqueta !== PREFIXO || !corpo)
        throw new Error("Chave de dados fora do KMS: este ambiente só aceita chaves trancadas pelo KMS.");
      const r = await cliente.send(
        new DecryptCommand({
          KeyId: chaveId,
          CiphertextBlob: Buffer.from(corpo, "base64url"),
          EncryptionContext: CONTEXTO,
        }),
      );
      if (!r.Plaintext || r.Plaintext.length !== 32) throw new Error("O KMS devolveu uma chave inválida.");
      return Buffer.from(r.Plaintext);
    },
  };
}

/** Cofre do KMS quando `CRIPTO_COFRE=kms`; null quando vale o cofre local. */
export function cofreDoAmbiente(ambiente: Ambiente = process.env): Cofre | null {
  if ((ambiente.CRIPTO_COFRE ?? "").trim().toLowerCase() !== "kms") return null;
  const chaveId = ambiente.KMS_CHAVE_ID?.trim();
  if (!chaveId) throw new Error("CRIPTO_COFRE=kms sem KMS_CHAVE_ID.");
  return criarCofreKms(chaveId, new KMSClient({ region: ambiente.KMS_REGIAO?.trim() || "sa-east-1" }));
}

/**
 * Conferência de partida: em produção real, recusa iniciar sem o KMS e com a
 * chave mestra local no ambiente (quem acessa a máquina não pode ver chave).
 */
export function conferirCofre(ambiente: Ambiente = process.env): void {
  if (!emProducaoReal(ambiente)) return;
  if ((ambiente.CRIPTO_COFRE ?? "").trim().toLowerCase() !== "kms")
    throw new Error("Produção sem cofre de chaves: defina CRIPTO_COFRE=kms e KMS_CHAVE_ID (ADR-0017).");
  if (!ambiente.KMS_CHAVE_ID?.trim()) throw new Error("CRIPTO_COFRE=kms sem KMS_CHAVE_ID.");
  if (ambiente.CRIPTO_CHAVE_MESTRA?.trim())
    throw new Error("Produção com CRIPTO_CHAVE_MESTRA no ambiente: apague-a; a chave mestra fica só no KMS.");
}

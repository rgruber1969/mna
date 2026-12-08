/**
 * Qual ambiente é este (ambientes-e-dominios.md): `AMBIENTE=producao` na
 * produção com dados reais (v0 e versão cliente), `demonstracao` na
 * demonstração e `local` (padrão) no computador. A demonstração também roda
 * com NODE_ENV=production, mas só com dados fictícios; por isso as
 * exigências de dados reais (cofre de chaves, antivírus real, e-mail com
 * autenticação e TLS) dependem desta variável, não do NODE_ENV.
 */
export type NomeDoAmbiente = "local" | "demonstracao" | "producao";

export function nomeDoAmbiente(ambiente: Record<string, string | undefined> = process.env): NomeDoAmbiente {
  const v = (ambiente.AMBIENTE ?? "").trim().toLowerCase();
  return v === "producao" || v === "demonstracao" ? v : "local";
}

/** Produção com dados reais. */
export const emProducaoReal = (ambiente: Record<string, string | undefined> = process.env) =>
  nomeDoAmbiente(ambiente) === "producao";

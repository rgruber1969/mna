import { createHash } from "node:crypto";
import mensagens from "@/i18n/mensagens/pt-BR/termos.json";
import { produto } from "./produto";

/**
 * Termos de uso aceitos por cada pessoa no primeiro acesso a um tenant
 * (versão restrita, 2026-12-08). Mudou o texto: suba a versão, e todos
 * aceitam de novo no próximo acesso.
 */
export const VERSAO_DOS_TERMOS = "2026-12-08";

/**
 * Exigir o aceite? Só com `TERMOS_DE_USO=exigir`. Desligado na v0
 * (decisão de 2026-12-08); ligar na versão cliente (backlog).
 */
export function termosExigidos(): boolean {
  return process.env.TERMOS_DE_USO?.trim().toLowerCase() === "exigir";
}

export type SecaoDosTermos = { titulo: string; paragrafos: string[] };

/**
 * O texto exatamente como aparece na tela (nome do produto e do escritório
 * já trocados). Uma fonte só para a tela e para o hash gravado no aceite.
 */
export function textoDosTermos(nomeDoTenant: string): { titulo: string; secoes: SecaoDosTermos[] } {
  const trocar = (s: string) => s.replaceAll("{produto}", produto.nome).replaceAll("{tenant}", nomeDoTenant);
  const t = mensagens.termos.texto;
  return {
    titulo: trocar(t.titulo),
    secoes: t.secoes.map((s) => ({ titulo: trocar(s.titulo), paragrafos: s.paragrafos.map(trocar) })),
  };
}

/** SHA-256 da versão e do texto exibido: prova qual texto a pessoa aceitou. */
export function hashDosTermos(nomeDoTenant: string): string {
  return createHash("sha256")
    .update(VERSAO_DOS_TERMOS + "\n" + JSON.stringify(textoDosTermos(nomeDoTenant)))
    .digest("hex");
}

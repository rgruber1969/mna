/**
 * Escape dos curingas do LIKE/ILIKE (`%`, `_` e a própria barra), para que o
 * termo digitado seja buscado literalmente (revisão de segurança 2026-12, B6).
 */
export const escaparLike = (termo: string) => termo.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Padrão "contém o termo", já escapado. */
export const padraoContem = (termo: string) => `%${escaparLike(termo)}%`;

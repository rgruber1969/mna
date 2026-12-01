/**
 * Resumo de erro para log (ADR-0007; revisão de segurança 2026-12, M3): só o
 * tipo e o código (ex.: código do Postgres), nunca mensagem, consulta,
 * parâmetros ou detalhes, que podem ter dados pessoais.
 */
const curto = (v: unknown) => (typeof v === "string" && /^[\w.-]{1,63}$/.test(v) ? v : undefined);

export function resumoDoErro(e: unknown): { tipo: string; codigo?: string } {
  const tipo = e instanceof Error ? (curto(e.name) ?? "Error") : typeof e;
  const codigo = curto((e as { code?: unknown } | null)?.code);
  return codigo ? { tipo, codigo } : { tipo };
}

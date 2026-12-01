/**
 * Conferência de partida do Inngest (revisão de segurança 2026-12, B7).
 * Em produção (inclui a demonstração na Vercel), o endpoint /api/inngest só
 * fica protegido pela assinatura do SDK, que não vale no modo de
 * desenvolvimento. A aplicação recusa iniciar com o modo de desenvolvimento
 * ligado ou sem a chave de assinatura.
 */
export function conferirInngest(
  ambiente: { NODE_ENV?: string; INNGEST_DEV?: string; INNGEST_SIGNING_KEY?: string } = process.env,
): void {
  if (ambiente.NODE_ENV !== "production") return;
  const dev = (ambiente.INNGEST_DEV ?? "").trim();
  if (dev && dev !== "0" && dev.toLowerCase() !== "false")
    throw new Error("INNGEST_DEV ligado em produção: deixe a variável vazia (ver docs/projeto/producao.md).");
  if (!(ambiente.INNGEST_SIGNING_KEY ?? "").trim())
    throw new Error(
      "INNGEST_SIGNING_KEY ausente em produção: o endpoint /api/inngest ficaria sem assinatura.",
    );
}

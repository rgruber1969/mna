/**
 * Passos do tour guiado do primeiro acesso (protótipo
 * docs/design/tour-guiado-v1.html, aprovado em 2026-12-07): 7 do lado
 * vendedor e 6 do lado comprador. Passo de área sem acesso é omitido e o
 * contador se ajusta. Textos fixos na plataforma, nos arquivos de mensagens
 * (`tour.passos.<lado>.<passo>`).
 */

export type IdDoPassoDoTour = "painel" | "menu" | "negocios" | "documentos" | "mensagens" | "busca" | "conta";

export function idsDosPassosDoTour(d: {
  lado: "vendedor" | "comprador";
  negocioId: string | null;
  veNegocios: boolean;
}): IdDoPassoDoTour[] {
  const ids: IdDoPassoDoTour[] =
    d.lado === "vendedor"
      ? ["painel", "menu", "negocios", "documentos", "mensagens", "busca", "conta"]
      : ["painel", "negocios", "documentos", "mensagens", "busca", "conta"];
  return ids.filter((id) =>
    id === "negocios" ? d.veNegocios : id === "documentos" ? Boolean(d.negocioId) : true,
  );
}

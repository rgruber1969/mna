import type { VersaoDoEbook } from "@/server/services/ebook";

/**
 * Endereço da prévia (lupa) da versão do material, ou nada quando a pessoa não
 * pode abri-la: só quem pode baixar. Com arquivo no data room, a prévia do
 * data room (arquivo disponível; quem enviou também na revisão da
 * anonimização); sem arquivo (demonstração), o PDF de exemplo da versão.
 */
export function enderecoDaPrevia(v: VersaoDoEbook, vendedor: boolean): string | null {
  if (!v.podeBaixar) return null;
  if (!v.documentoVersaoId) return `/api/ebook/versoes/${v.id}/previa`;
  if (v.arquivo === "disponivel" || (vendedor && v.arquivo === "anonimizacao"))
    return `/api/documentos/versoes/${v.documentoVersaoId}/previa`;
  return null;
}

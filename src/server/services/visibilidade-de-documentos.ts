import { dataRoomDoNegocio } from "./documentos";
import type { exigirTenant } from "./acesso";

/**
 * Visibilidade: para cada negócio citado, as versões que a pessoa vê na lista
 * de documentos (e a etapa de cada documento); `null` se não vê o negócio.
 * Usada por todas as buscas: o filtro de permissão nunca fica para a tela.
 */
export async function visibilidadePorNegocio(
  a: ReturnType<typeof exigirTenant>,
  dealIds: Iterable<string>,
): Promise<Map<string, { versoes: Set<string>; etapa: Map<string, string | null> } | null>> {
  const porNegocio = new Map<string, { versoes: Set<string>; etapa: Map<string, string | null> } | null>();
  for (const id of new Set(dealIds)) {
    const dr = await dataRoomDoNegocio(a, id).catch(() => null);
    porNegocio.set(
      id,
      dr && {
        versoes: new Set(dr.documentos.flatMap((d) => d.versoes.map((v) => v.id))),
        etapa: new Map(dr.documentos.map((d) => [d.id, d.etapa])),
      },
    );
  }
  return porNegocio;
}

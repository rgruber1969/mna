import { isNull, sql } from "drizzle-orm";
import { banco, comTenant } from "@/server/db/cliente";
import { tenant } from "@/server/db/esquema";
import { dividirEmTrechos, vetoresDeTrechos } from "@/server/arquivos/embeddings";

/**
 * Vetores de significado dos trechos de cada versão, para a busca por assunto
 * (ADR-0031). Roda em segundo plano (Inngest, ADR-0015) depois que o texto da
 * versão fica pronto (extração direta ou OCR), uma vez por versão; a tarefa
 * periódica preenche as antigas. O modelo roda no servidor: nada sai daqui.
 * Nada do conteúdo vai para log, auditoria ou evento.
 */

/** Máximo de trechos por versão (limita CPU e tamanho do índice; ~250 mil caracteres). */
export const MAXIMO_DE_TRECHOS = 400;

export type SituacaoDosVetores = "gravados" | "sem_texto";

/**
 * Recalcula os trechos de uma versão a partir de `documento_texto`. Idempotente:
 * troca os trechos anteriores (o texto pode ter mudado, ex.: depois do OCR).
 */
export async function indexarVetoresDaVersao(
  tenantId: string,
  versaoId: string,
): Promise<SituacaoDosVetores> {
  const [t] = (
    await comTenant(tenantId, (tx) =>
      tx.execute<{ texto: string }>(sql`select texto from documento_texto where versao_id = ${versaoId}`),
    )
  ).rows;
  const trechos = t ? dividirEmTrechos(t.texto).slice(0, MAXIMO_DE_TRECHOS) : [];
  if (!trechos.length) return "sem_texto";
  const vetores = await vetoresDeTrechos(trechos);
  await comTenant(tenantId, async (tx) => {
    await tx.execute(sql`delete from documento_trecho where versao_id = ${versaoId}`);
    for (let i = 0; i < trechos.length; i += 50) {
      const lote = trechos.slice(i, i + 50);
      const valores = lote.map(
        (texto, k) =>
          sql`(${tenantId}, ${versaoId}, ${i + k}, ${texto}, ${`[${vetores[i + k].join(",")}]`}::vector)`,
      );
      await tx.execute(sql`
        insert into documento_trecho (tenant_id, versao_id, posicao, texto, vetor)
        values ${sql.join(valores, sql`, `)}`);
    }
  });
  return "gravados";
}

/**
 * Versões com texto e ainda sem vetores (antigas, ou evento perdido), poucas
 * por vez. Devolve quantas foram processadas.
 */
export async function processarVetoresPendentesDeTodos(limite = 5): Promise<number> {
  let feitas = 0;
  const tenants = await banco().select({ id: tenant.id }).from(tenant).where(isNull(tenant.suspensoEm));
  for (const t of tenants) {
    if (feitas >= limite) break;
    const pendentes = await comTenant(t.id, (tx) =>
      tx.execute<{ versao_id: string }>(sql`
        select x.versao_id from documento_texto x
        join documento_versao v on v.id = x.versao_id and v.situacao = 'disponivel'
        where not exists (select 1 from documento_trecho c where c.versao_id = x.versao_id)
        order by x.criado_em desc limit ${limite - feitas}`),
    );
    for (const p of pendentes.rows) {
      if ((await indexarVetoresDaVersao(t.id, p.versao_id)) === "gravados") feitas++;
    }
  }
  return feitas;
}

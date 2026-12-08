import { sql } from "drizzle-orm";
import { vetorDaPergunta } from "@/server/arquivos/embeddings";
import { comTenant } from "@/server/db/cliente";
import type { exigirTenant } from "./acesso";
import type { ResultadoDaBusca } from "./busca-de-documentos";
import { nomeVisivel } from "./negocios";
import { visibilidadePorNegocio } from "./visibilidade-de-documentos";

/**
 * Busca por assunto (ADR-0031): compara o vetor da pergunta com o dos trechos
 * de cada versão (pgvector, cosseno) e devolve a versão com o trecho mais
 * parecido. O modelo é local, então a pergunta também não sai do servidor.
 * Só devolve versões que a pessoa vê (mesmas regras da lista de documentos e
 * da busca por palavra, ADR-0022): o banco acha candidatos e o filtro de
 * visibilidade vem depois, versão por versão.
 */

/** Trechos candidatos trazidos do índice antes do filtro de permissão. */
const CANDIDATOS = 200;
/** Máximo de documentos devolvidos. */
const MAXIMO_DE_RESULTADOS = 20;
/**
 * Abaixo disso o trecho não tem relação com a pergunta. Calibrado em 2026-12-08 com o
 * multilingual-e5-base quantizado: notas entre 0,76 e 0,83, os acertos de 0,806 a 0,830 e a
 * pergunta sem relação até 0,786. Trocar o modelo exige recalibrar; rever com casos reais.
 */
export const SIMILARIDADE_MINIMA = 0.8;
/** Só entra o que está perto do melhor resultado (as notas do e5-base ficam próximas). */
export const FOLGA_DO_MELHOR = 0.01;

type Linha = {
  versao_id: string;
  numero: number;
  nome_arquivo: string;
  criado_em: Date;
  documento_id: string;
  titulo: string;
  deal_id: string;
  deal_numero: number;
  codinome: string;
  trecho: string;
  similaridade: number;
};

export async function buscarPorAssunto(
  a: ReturnType<typeof exigirTenant>,
  pergunta: string,
  dealId: string | null,
): Promise<ResultadoDaBusca[]> {
  const vetor = `[${(await vetorDaPergunta(pergunta)).join(",")}]`;
  const linhas = await comTenant(a.tenant.id, async (tx) => {
    // Com filtros (negócio, situação), o índice aproximado precisa continuar
    // procurando até achar candidatos suficientes (pgvector 0.8, varredura iterativa).
    await tx.execute(sql`select set_config('hnsw.iterative_scan', 'relaxed_order', true)`);
    await tx.execute(sql`select set_config('hnsw.ef_search', '100', true)`);
    return tx.execute<Linha>(sql`
      select v.id as versao_id, v.numero, v.nome_arquivo, v.criado_em,
        d.id as documento_id, d.titulo, d.deal_id, n.numero as deal_numero, n.codinome,
        c.texto as trecho, 1 - (c.vetor <=> ${vetor}::vector) as similaridade
      from documento_trecho c
      join documento_versao v on v.id = c.versao_id
      join documento d on d.id = v.documento_id
      join deal n on n.id = d.deal_id
      where v.situacao = 'disponivel'
        and (${dealId}::uuid is null or d.deal_id = ${dealId}::uuid)
      order by c.vetor <=> ${vetor}::vector
      limit ${CANDIDATOS}`);
  });
  const porNegocio = await visibilidadePorNegocio(
    a,
    linhas.rows.map((l) => l.deal_id),
  );
  // Um resultado por versão (o trecho mais parecido, que vem primeiro), só do que a pessoa vê.
  const vistas = new Set<string>();
  const visiveis = linhas.rows.filter((l) => {
    if (vistas.has(l.versao_id) || !porNegocio.get(l.deal_id)?.versoes.has(l.versao_id)) return false;
    vistas.add(l.versao_id);
    return true;
  });
  const melhor = visiveis[0] ? Number(visiveis[0].similaridade) : 0;
  return visiveis
    .filter(
      (l) =>
        Number(l.similaridade) >= SIMILARIDADE_MINIMA && Number(l.similaridade) >= melhor - FOLGA_DO_MELHOR,
    )
    .slice(0, MAXIMO_DE_RESULTADOS)
    .map((l) => ({
      dealId: l.deal_id,
      negocio: nomeVisivel(l.deal_numero, l.codinome),
      documentoId: l.documento_id,
      titulo: l.titulo,
      versaoId: l.versao_id,
      numero: l.numero,
      nomeArquivo: l.nome_arquivo,
      etapa: porNegocio.get(l.deal_id)?.etapa.get(l.documento_id) ?? null,
      noNome: false,
      noConteudo: false,
      noAssunto: true,
      trecho: l.trecho.length > 400 ? `${l.trecho.slice(0, 400).trimEnd()}…` : l.trecho,
      criadoEm: new Date(l.criado_em).toISOString(),
    }));
}

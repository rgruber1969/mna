import { isNull, sql } from "drizzle-orm";
import { banco, comTenant } from "@/server/db/cliente";
import { eventoAuditoria, tenant } from "@/server/db/esquema";
import { lerArquivo } from "@/server/arquivos/armazenamento";
import { lerComOcr } from "@/server/arquivos/ocr";
import { acharParecidos, criarBuscador } from "@/server/anonimizacao";
import { proporTarjas, type PropostaDeImagens } from "@/server/anonimizacao/imagem";
import { termosDoNegocio } from "./anonimizacoes";
import { notificar } from "./notificacoes";
import { gravarTextoDaVersao } from "./texto-de-documento";

/**
 * Leitura por OCR das versões de arquivo (ADR-0029): imagens e PDFs
 * escaneados enviados ao data room. Roda em segundo plano, uma vez por
 * versão, e guarda o texto onde a busca por conteúdo já procura (ADR-0022).
 * Nada do conteúdo vai para log, auditoria ou evento.
 */

/** Uma versão "processando" há mais que isso é considerada travada e pode ser retomada. */
const MINUTOS_PARA_RETOMAR = 15;

export type SituacaoDoOcr = "pulado" | "concluido" | "sem_texto" | "falhou";

/**
 * Lê uma versão por OCR. Idempotente: só trabalha se a versão estiver
 * pendente (ou travada); depois de concluída não repete.
 *
 * Versão esperando a revisão da anonimização (ADR-0029, adendo de
 * 2026-12-08): lê com a posição das palavras, guarda a proposta de tarjas e
 * avisa quem enviou que a revisão está pronta; o texto só vai para a busca
 * depois da decisão. Versão disponível: guarda o texto e, se ele citar
 * clientes da anonimização do negócio, avisa quem enviou.
 */
export async function executarOcrDaVersao(tenantId: string, versaoId: string): Promise<SituacaoDoOcr> {
  const tomada = await comTenant(tenantId, (tx) =>
    tx.execute<{ id: string }>(sql`
      update documento_ocr set situacao = 'processando', atualizado_em = now()
      where versao_id = ${versaoId}
        and (situacao = 'pendente'
          or (situacao = 'processando' and atualizado_em < now() - make_interval(mins => ${MINUTOS_PARA_RETOMAR})))
      returning id`),
  );
  if (!tomada.rows.length) return "pulado";

  const encerrar = (
    situacao: "concluido" | "sem_texto" | "falhou",
    extra: { motivo?: string; lidas?: number; total?: number; proposta?: PropostaDeImagens } = {},
  ) =>
    comTenant(tenantId, (tx) =>
      tx.execute(sql`
        update documento_ocr set situacao = ${situacao}, motivo = ${extra.motivo ?? null},
          paginas_lidas = ${extra.lidas ?? null}, paginas_total = ${extra.total ?? null},
          proposta = ${extra.proposta ? JSON.stringify(extra.proposta) : null}::jsonb, atualizado_em = now()
        where versao_id = ${versaoId}`),
    );

  const [v] = (
    await comTenant(tenantId, (tx) =>
      tx.execute<{
        chave: string;
        tipo: string | null;
        situacao: string;
        deal_id: string;
        enviado_por: string | null;
        numero: number;
        avisar: boolean;
      }>(sql`
        select v.chave, v.tipo_de_conteudo as tipo, v.situacao, d.deal_id, v.enviado_por, v.numero,
          coalesce(o.avisar_clientes, true) as avisar
        from documento_versao v join documento d on d.id = v.documento_id
        left join documento_ocr o on o.versao_id = v.id
        where v.id = ${versaoId}`),
    )
  ).rows;
  // Versão sumiu, ainda não foi liberada ou foi bloqueada: não lê.
  if (!v || !v.tipo || (v.situacao !== "disponivel" && v.situacao !== "anonimizacao")) {
    await encerrar("falhou", { motivo: "indisponivel" });
    return "falhou";
  }
  const conteudo = await lerArquivo(v.chave).catch(() => null);
  if (!conteudo) {
    await encerrar("falhou", { motivo: "indisponivel" });
    return "falhou";
  }

  if (v.situacao === "anonimizacao") return lerParaRevisao(tenantId, versaoId, v, conteudo, encerrar);

  const r = await lerComOcr(conteudo, v.tipo);
  if ("erro" in r) {
    await encerrar(r.erro === "nada_para_ler" ? "sem_texto" : "falhou", { motivo: r.erro });
    return r.erro === "nada_para_ler" ? "sem_texto" : "falhou";
  }
  if (!r.texto.trim()) {
    await encerrar("sem_texto", { motivo: "nada_para_ler", lidas: r.paginasLidas, total: r.paginasTotal });
    return "sem_texto";
  }
  // Arquivo que já tinha texto (Word, PowerPoint ou PDF com imagens): soma o texto das imagens.
  const [anterior] = (
    await comTenant(tenantId, (tx) =>
      tx.execute<{ texto: string }>(sql`select texto from documento_texto where versao_id = ${versaoId}`),
    )
  ).rows;
  await gravarTextoDaVersao(
    tenantId,
    versaoId,
    anterior?.texto ? `${anterior.texto}\n\n${r.texto}` : r.texto,
  );
  await encerrar("concluido", { lidas: r.paginasLidas, total: r.paginasTotal });
  if (v.avisar) await avisarSeCitaClientes(tenantId, v.deal_id, versaoId, v.numero, v.enviado_por, r.texto);
  return "concluido";
}

/**
 * Leitura da versão que espera a revisão da anonimização: guarda a proposta de
 * tarjas (sem gravar o texto para a busca) e avisa quem enviou, com ou sem
 * nomes achados (opção C: a pessoa sempre confere, pois o OCR erra letras).
 */
async function lerParaRevisao(
  tenantId: string,
  versaoId: string,
  v: { tipo: string | null; deal_id: string; enviado_por: string | null },
  conteudo: Uint8Array,
  encerrar: (
    s: "concluido" | "sem_texto" | "falhou",
    extra?: { motivo?: string; lidas?: number; total?: number; proposta?: PropostaDeImagens },
  ) => Promise<unknown>,
): Promise<SituacaoDoOcr> {
  const r = await lerComOcr(conteudo, v.tipo!, undefined, { posicoes: true });
  let situacao: SituacaoDoOcr;
  if ("erro" in r) {
    situacao = r.erro === "nada_para_ler" ? "sem_texto" : "falhou";
    await encerrar(situacao, { motivo: r.erro });
  } else {
    const proposta = proporTarjas(r.imagens ?? [], await termosDoNegocio(tenantId, v.deal_id));
    situacao = r.texto.trim() ? "concluido" : "sem_texto";
    await encerrar(situacao, {
      motivo: situacao === "sem_texto" ? "nada_para_ler" : undefined,
      lidas: r.paginasLidas,
      total: r.paginasTotal,
      proposta,
    });
  }
  if (v.enviado_por)
    await comTenant(tenantId, (tx) =>
      notificar(
        tx,
        tenantId,
        v.enviado_por!,
        "documento_imagem_revisar",
        {},
        `/negocios/${v.deal_id}?aba=documentos`,
      ),
    );
  return situacao;
}

/**
 * Anonimização em imagem e escaneado (ADR-0029): só detecta. Se o texto lido
 * cita clientes cadastrados na anonimização do negócio (ou nomes parecidos,
 * pois OCR erra letras), registra na auditoria e avisa quem enviou.
 */
async function avisarSeCitaClientes(
  tenantId: string,
  dealId: string,
  versaoId: string,
  numero: number,
  enviadoPor: string | null,
  texto: string,
): Promise<void> {
  const termos = await termosDoNegocio(tenantId, dealId);
  if (!termos.length) return;
  const exatos = criarBuscador(termos).ocorrencias(texto);
  const clientes = new Set(exatos.map((o) => o.codigo));
  const parecidos = acharParecidos(texto, termos);
  if (!clientes.size && !parecidos.length) return;
  await comTenant(tenantId, async (tx) => {
    await tx.insert(eventoAuditoria).values({
      tenantId,
      tipo: "documento.ocr_cita_clientes",
      atorId: null,
      alvoTipo: "deal",
      alvoId: dealId,
      detalhes: { versaoId, versao: numero, clientes: clientes.size, parecidos: parecidos.length },
    });
    if (enviadoPor)
      await notificar(
        tx,
        tenantId,
        enviadoPor,
        "documento_ocr_cita_clientes",
        {},
        `/negocios/${dealId}?aba=documentos`,
      );
  });
}

/**
 * Retoma as versões pendentes (evento perdido, Inngest fora do ar, tarefa
 * interrompida), poucas por vez. Devolve quantas foram lidas.
 */
export async function processarOcrPendentesDeTodos(limite = 3): Promise<number> {
  let feitas = 0;
  const tenants = await banco().select({ id: tenant.id }).from(tenant).where(isNull(tenant.suspensoEm));
  for (const t of tenants) {
    if (feitas >= limite) break;
    const pendentes = await comTenant(t.id, (tx) =>
      tx.execute<{ versao_id: string }>(sql`
        select versao_id from documento_ocr
        where situacao = 'pendente'
          or (situacao = 'processando' and atualizado_em < now() - make_interval(mins => ${MINUTOS_PARA_RETOMAR}))
        order by criado_em limit ${limite - feitas}`),
    );
    for (const p of pendentes.rows) {
      if ((await executarOcrDaVersao(t.id, p.versao_id)) !== "pulado") feitas++;
    }
  }
  return feitas;
}

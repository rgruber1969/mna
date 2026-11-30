import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { banco } from "@/server/db/cliente";
import { eventoPlataforma, referenciaDeMercado } from "@/server/db/esquema";
import { exigirTenant, type Acesso } from "./acesso";
import { exigirConsole } from "./console";
import {
  TIPOS_DE_REFERENCIA,
  type ReferenciaDeMercado,
  type SugestoesDoWacc,
} from "@/config/referencias-de-mercado";

/**
 * Dados de mercado para o valuation (decisão de 2026-11-29, backlog
 * "Decisões tomadas"): módulo único, hoje com o Banco Central (SGS, API
 * pública e gratuita) e a tabela de referência mantida pela RGRUBER no console
 * (beta por setor e prêmios); um provedor pago entra aqui depois, sem mudar as telas.
 * Só dados de mercado saem e entram: nenhum dado de cliente vai ao provedor.
 * Resultado guardado 24 h na memória do servidor.
 */

export type TaxaDeMercado = { valor: number; data: string; fonte: string; serie: string };

const SERIE_SELIC_META = "432";
const UM_DIA = 24 * 60 * 60 * 1000;
let guardada: { taxa: TaxaDeMercado; em: number } | null = null;

/** Converte "dd/mm/aaaa" em "aaaa-mm-dd". */
const iso = (d: string) => d.split("/").reverse().join("-");

/** Taxa livre de risco sugerida: Selic meta (% a.a.) do Banco Central. */
export async function taxaLivreDeRisco(
  acesso: Acesso | null,
  buscar: typeof fetch = fetch,
): Promise<TaxaDeMercado | { erro: string }> {
  exigirTenant(acesso);
  if (guardada && Date.now() - guardada.em < UM_DIA) return guardada.taxa;
  try {
    const r = await buscar(
      `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${SERIE_SELIC_META}/dados/ultimos/1?formato=json`,
      { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } },
    );
    if (!r.ok) return { erro: "valuation.erros.mercadoForaDoAr" };
    const [ultimo] = (await r.json()) as { data: string; valor: string }[];
    const valor = Number(ultimo?.valor);
    if (!ultimo || !Number.isFinite(valor)) return { erro: "valuation.erros.mercadoForaDoAr" };
    const taxa = {
      valor,
      data: iso(ultimo.data),
      fonte: "Banco Central do Brasil (SGS)",
      serie: SERIE_SELIC_META,
    };
    guardada = { taxa, em: Date.now() };
    return taxa;
  } catch {
    return { erro: "valuation.erros.mercadoForaDoAr" };
  }
}

/** Só para os testes: esquece o valor guardado. */
export function esquecerDadosDeMercado() {
  guardada = null;
}

// ---------------------------------------------------------------------------
// Tabela de referência da RGRUBER (beta desalavancado por setor e prêmios)
// ---------------------------------------------------------------------------

async function lerReferencias(): Promise<(ReferenciaDeMercado & { atualizadoEm: Date })[]> {
  const linhas = await banco()
    .select({
      id: referenciaDeMercado.id,
      tipo: referenciaDeMercado.tipo,
      setor: referenciaDeMercado.setor,
      valor: referenciaDeMercado.valor,
      data: referenciaDeMercado.dataReferencia,
      fonte: referenciaDeMercado.fonte,
      exemplo: referenciaDeMercado.exemplo,
      atualizadoEm: referenciaDeMercado.atualizadoEm,
    })
    .from(referenciaDeMercado)
    .orderBy(asc(referenciaDeMercado.setor));
  // Betas (por setor) primeiro; depois os prêmios na ordem dos componentes do WACC.
  return linhas
    .map((l) => ({ ...l, valor: Number(l.valor) }))
    .sort((a, b) => TIPOS_DE_REFERENCIA.indexOf(a.tipo) - TIPOS_DE_REFERENCIA.indexOf(b.tipo));
}

/** Console: todas as referências, com data e fonte. */
export async function listarReferenciasDeMercado(acesso: Acesso | null): Promise<ReferenciaDeMercado[]> {
  exigirConsole(acesso);
  return lerReferencias();
}

const DadosDaReferencia = z
  .object({
    id: z.uuid().optional(),
    tipo: z.enum(TIPOS_DE_REFERENCIA, "referenciasDeMercado.erros.tipo"),
    setor: z.string().trim().max(120).optional(),
    valor: z.number("referenciasDeMercado.erros.valor"),
    data: z.iso.date("referenciasDeMercado.erros.data"),
    fonte: z.string().trim().min(2, "referenciasDeMercado.erros.fonte").max(300),
    exemplo: z.boolean().default(false),
  })
  .superRefine((d, ctx) => {
    if (d.tipo === "beta" && (d.setor ?? "").length < 2)
      ctx.addIssue({ code: "custom", message: "referenciasDeMercado.erros.setor" });
    // Beta entre 0 e 5; prêmios entre 0% e 50% a.a.
    const maximo = d.tipo === "beta" ? 5 : 50;
    if (!Number.isFinite(d.valor) || d.valor < 0 || d.valor > maximo)
      ctx.addIssue({ code: "custom", message: "referenciasDeMercado.erros.valor" });
  });

async function auditarReferencia(
  atorId: string,
  tipo: string,
  alvoId: string,
  detalhes: Record<string, string | number | boolean | null>,
) {
  await banco()
    .insert(eventoPlataforma)
    .values({ tipo, atorId, alvoTipo: "referencia_de_mercado", alvoId, detalhes });
}

/** Código do erro do Postgres (direto ou na causa, como o Drizzle embrulha). */
const codigoDoErro = (e: unknown) =>
  (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;

/** Console: cadastra (sem id) ou altera (com id) um número de referência. Auditado. */
export async function salvarReferenciaDeMercado(
  acesso: Acesso | null,
  dados: unknown,
): Promise<{ ok: true; id: string } | ErroDeServico> {
  const a = exigirConsole(acesso);
  const r = DadosDaReferencia.safeParse(dados);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "referenciasDeMercado.erros.dados" };
  const d = r.data;
  const valores = {
    tipo: d.tipo,
    setor: d.tipo === "beta" ? d.setor! : null,
    valor: String(d.valor),
    dataReferencia: d.data,
    fonte: d.fonte,
    exemplo: d.exemplo,
    atualizadoPor: a.usuario.id,
  };
  try {
    const [linha] = d.id
      ? await banco()
          .update(referenciaDeMercado)
          .set({ ...valores, atualizadoEm: new Date() })
          .where(eq(referenciaDeMercado.id, d.id))
          .returning({ id: referenciaDeMercado.id })
      : await banco().insert(referenciaDeMercado).values(valores).returning({ id: referenciaDeMercado.id });
    if (!linha) return { erro: "referenciasDeMercado.erros.naoEncontrada" };
    await auditarReferencia(
      a.usuario.id,
      d.id ? "referencia_de_mercado.alterada" : "referencia_de_mercado.criada",
      linha.id,
      {
        tipo: d.tipo,
        setor: valores.setor,
        valor: d.valor,
        data: d.data,
        fonte: d.fonte,
        exemplo: d.exemplo,
      },
    );
    return { ok: true, id: linha.id };
  } catch (e) {
    if (codigoDoErro(e) === "23505") return { erro: "referenciasDeMercado.erros.jaExiste" };
    throw e;
  }
}

/** Console: exclui um número de referência. Auditado. */
export async function excluirReferenciaDeMercado(
  acesso: Acesso | null,
  id: string,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirConsole(acesso);
  if (!z.uuid().safeParse(id).success) return { erro: "referenciasDeMercado.erros.naoEncontrada" };
  const [linha] = await banco()
    .delete(referenciaDeMercado)
    .where(eq(referenciaDeMercado.id, id))
    .returning({ tipo: referenciaDeMercado.tipo, setor: referenciaDeMercado.setor });
  if (!linha) return { erro: "referenciasDeMercado.erros.naoEncontrada" };
  await auditarReferencia(a.usuario.id, "referencia_de_mercado.excluida", id, {
    tipo: linha.tipo,
    setor: linha.setor,
  });
  return { ok: true };
}

/**
 * Tenant: valores sugeridos para o WACC por componentes, com data e fonte;
 * quem monta o valuation pode mudar. Só leitura (os tenants nunca escrevem).
 */
export async function referenciasParaOWacc(acesso: Acesso | null): Promise<SugestoesDoWacc> {
  exigirTenant(acesso);
  const todas: ReferenciaDeMercado[] = (await lerReferencias()).map((r) => ({
    id: r.id,
    tipo: r.tipo,
    setor: r.setor,
    valor: r.valor,
    data: r.data,
    fonte: r.fonte,
    exemplo: r.exemplo,
  }));
  return {
    betas: todas.filter((r) => r.tipo === "beta"),
    premios: Object.fromEntries(todas.filter((r) => r.tipo !== "beta").map((r) => [r.tipo, r])),
  };
}

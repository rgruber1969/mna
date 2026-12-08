import { and, eq, sql } from "drizzle-orm";
import { comTenant } from "@/server/db/cliente";
import { eventoAuditoria, vinculoTenant } from "@/server/db/esquema";
import { exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { pode } from "./permissoes/verificador";

/**
 * Tour guiado do primeiro acesso (aprovado para a V1 em 2026-12-07; protótipo
 * docs/design/tour-guiado-v1.html): balões em passos sobre as áreas
 * principais, uma vez por pessoa em cada tenant, com versão do lado vendedor
 * (7 passos) e do lado comprador (6). O estado fica no vínculo com o tenant;
 * concluir, pular e rever geram evento de auditoria (só o identificador da
 * pessoa, sem outro dado pessoal).
 */

export type LadoDoTour = "vendedor" | "comprador";
export type SituacaoDoTour = "concluido" | "pulado";
export type EventoDoTour = SituacaoDoTour | "reiniciado";

export type DadosDoTour = {
  /** Abre sozinho no painel (a pessoa ainda não concluiu nem pulou). */
  automatico: boolean;
  lado: LadoDoTour;
  /** Negócio usado no passo "Documentos" (o primeiro que a pessoa acompanha); null omite o passo. */
  negocioId: string | null;
  /** Pode abrir a lista de negócios (sem isso, o passo do item "Negócios" é omitido). */
  veNegocios: boolean;
  situacao: SituacaoDoTour | null;
  /** Data (AAAA-MM-DD) da última conclusão ou do último "pular". */
  em: string | null;
};

/**
 * Lado da pessoa para o tour: vendedor se administra o tenant ou participa de
 * algum negócio pelo lado vendedor; comprador se só participa pelo lado
 * comprador. Sem participação, a equipe interna (vendedor).
 */
async function ladoDoTour(a: AcessoTenant): Promise<{ lado: LadoDoTour; negocioId: string | null }> {
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx.execute<{ deal_id: string; lado: LadoDoTour | null }>(sql`
      select p.deal_id, coalesce(pe.lado, p.lado) as lado
      from participacao_deal p
      join pessoa s on s.id = p.pessoa_id
      left join deal_empresa de on de.deal_id = p.deal_id and de.empresa_id = p.empresa_id
      left join papel_empresa pe on pe.id = de.papel_id
      where s.usuario_id = ${a.usuario.id}
        and (p.prazo is null or p.prazo >= current_date)
      order by p.criado_em desc`),
  );
  const lados = new Set(linhas.rows.map((l) => l.lado));
  const lado: LadoDoTour =
    a.administrador || lados.has("vendedor") || !lados.has("comprador") ? "vendedor" : "comprador";
  let negocioId = linhas.rows[0]?.deal_id ?? null;
  if (!negocioId && a.administrador) {
    const [d] = (
      await comTenant(a.tenant.id, (tx) =>
        tx.execute<{ id: string }>(sql`select id from deal order by criado_em desc limit 1`),
      )
    ).rows;
    negocioId = d?.id ?? null;
  }
  return { lado, negocioId };
}

export async function dadosDoTour(acesso: Acesso | null): Promise<DadosDoTour> {
  const a = exigirTenant(acesso);
  const [v] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ tour: vinculoTenant.tour, tourEm: vinculoTenant.tourEm })
      .from(vinculoTenant)
      .where(and(eq(vinculoTenant.tenantId, a.tenant.id), eq(vinculoTenant.usuarioId, a.usuario.id))),
  );
  const [{ lado, negocioId }, veNegocios] = await Promise.all([ladoDoTour(a), pode(a, "deals", "ver")]);
  return {
    automatico: !v?.tour,
    lado,
    negocioId: veNegocios ? negocioId : null,
    veNegocios,
    situacao: v?.tour ?? null,
    em: v?.tourEm ? v.tourEm.toISOString().slice(0, 10) : null,
  };
}

/** Concluir ou pular grava no vínculo; rever só registra na auditoria. */
export async function registrarTour(acesso: Acesso | null, evento: string): Promise<void> {
  if (evento !== "concluido" && evento !== "pulado" && evento !== "reiniciado") return;
  const a = exigirTenant(acesso);
  await comTenant(a.tenant.id, async (tx) => {
    if (evento !== "reiniciado")
      await tx
        .update(vinculoTenant)
        .set({ tour: evento, tourEm: new Date(), atualizadoEm: new Date() })
        .where(and(eq(vinculoTenant.tenantId, a.tenant.id), eq(vinculoTenant.usuarioId, a.usuario.id)));
    await tx.insert(eventoAuditoria).values({
      tenantId: a.tenant.id,
      tipo: `tour.${evento}`,
      atorId: a.usuario.id,
      alvoTipo: "usuario",
      alvoId: a.usuario.id,
    });
  });
}

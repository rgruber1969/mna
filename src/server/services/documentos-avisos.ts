import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { banco, comTenant } from "@/server/db/cliente";
import {
  deal,
  documento,
  documentoVersao,
  notificacao,
  participacaoDeal,
  pessoa,
  tenant,
  usuario,
  vinculoTenant,
} from "@/server/db/esquema";
import { acessoDeOutraPessoa, tenantPorSlug } from "./acesso";
import { versaoAcessivel } from "./documentos";
import { avisarPorEmail } from "./negocios-avisos";
import { nomeVisivel } from "./negocios";
import { notificar } from "./notificacoes";

/**
 * Aviso de documento novo (pedido de 2026-12-07): quando uma versão do data
 * room fica disponível para alguém (envio concluído, decisão da anonimização
 * só para o mesmo lado de quem enviou, lista de acesso alterada ou liberação
 * ao lado comprador aprovada), cada pessoa que passou a vê-la recebe um aviso
 * no sino. O e-mail sai depois, agrupado por pessoa e negócio, só se o aviso
 * ainda não foi lido, e sem o nome do documento (sigilo).
 */

const ESPERA_DO_EMAIL_MS = 10 * 60_000;
/** Avisos mais antigos que isso não viram e-mail (evita uma enxurrada ao ligar a função). */
const IDADE_MAXIMA_DO_EMAIL_MS = 3 * 24 * 3_600_000;

/**
 * Confere, com o acesso de cada participante do negócio, quem vê a versão e
 * ainda não foi avisado dela; cria o aviso no sino. Devolve quantos avisou.
 * Quem agiu e quem enviou a versão não recebem aviso. Administradores que não
 * participam do negócio também não (veem tudo; seria aviso de cada arquivo).
 */
export async function avisarDocumentoDisponivel(
  tenantId: string,
  versaoId: string,
  autorId: string,
  soMesmoLado = false,
): Promise<number> {
  const [t] = await banco().select({ slug: tenant.slug }).from(tenant).where(eq(tenant.id, tenantId));
  const dadosDoTenant = t ? await tenantPorSlug(t.slug) : null;
  if (!dadosDoTenant) return 0;
  const [linha] = await comTenant(tenantId, (tx) =>
    tx
      .select({
        situacao: documentoVersao.situacao,
        numero: documentoVersao.numero,
        enviadoPor: documentoVersao.enviadoPor,
        titulo: documento.titulo,
        dealId: documento.dealId,
        dealNumero: deal.numero,
        codinome: deal.codinome,
      })
      .from(documentoVersao)
      .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
      .innerJoin(deal, eq(deal.id, documento.dealId))
      .where(eq(documentoVersao.id, versaoId)),
  );
  if (!linha || linha.situacao !== "disponivel") return 0;
  const candidatos = await comTenant(tenantId, (tx) =>
    tx
      .selectDistinct({
        usuarioId: vinculoTenant.usuarioId,
        administrador: vinculoTenant.administrador,
        nome: usuario.name,
        email: usuario.email,
      })
      .from(participacaoDeal)
      .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
      .innerJoin(
        vinculoTenant,
        and(eq(vinculoTenant.usuarioId, pessoa.usuarioId), eq(vinculoTenant.tenantId, tenantId)),
      )
      .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
      .where(
        and(
          eq(participacaoDeal.dealId, linha.dealId),
          eq(vinculoTenant.situacao, "ativo"),
          sql`(${participacaoDeal.prazo} is null or ${participacaoDeal.prazo} >= current_date)`,
        ),
      ),
  );
  const jaAvisados = new Set(
    (
      await comTenant(tenantId, (tx) =>
        tx
          .select({ usuarioId: notificacao.usuarioId })
          .from(notificacao)
          .where(
            and(
              eq(notificacao.tipo, "documento_disponivel"),
              sql`${notificacao.parametros}->>'versaoId' = ${versaoId}`,
            ),
          ),
      )
    ).map((n) => n.usuarioId),
  );
  const fora = new Set([autorId, linha.enviadoPor, ...jaAvisados]);
  const avisar: string[] = [];
  for (const c of candidatos) {
    if (fora.has(c.usuarioId)) continue;
    const ve = await versaoAcessivel(acessoDeOutraPessoa(dadosDoTenant, c), versaoId).catch(() => null);
    // Decisão da anonimização: o lado oposto não precisa do aviso (pedido de 2026-12-07).
    if (ve && (!soMesmoLado || ve.ctx.mesmoGrupo(linha.enviadoPor))) avisar.push(c.usuarioId);
  }
  if (!avisar.length) return 0;
  const negocio = nomeVisivel(linha.dealNumero, linha.codinome);
  await comTenant(tenantId, async (tx) => {
    for (const u of avisar)
      await notificar(
        tx,
        tenantId,
        u,
        "documento_disponivel",
        { documento: linha.titulo, versao: String(linha.numero), negocio, versaoId, dealId: linha.dealId },
        `/negocios/${linha.dealId}?aba=documentos`,
      );
  });
  return avisar.length;
}

/**
 * E-mails dos documentos novos (tarefa periódica): um por pessoa e negócio,
 * com a quantidade, para os avisos ainda não lidos com pelo menos 10 minutos
 * (assim um lote de arquivos vira um e-mail só). Devolve quantos e-mails saíram.
 */
export async function enviarEmailsDeDocumentosNovos(agora = new Date()): Promise<number> {
  const tenants = await banco().select({ id: tenant.id, slug: tenant.slug }).from(tenant);
  let enviados = 0;
  for (const t of tenants) {
    const pendentes = await comTenant(t.id, (tx) =>
      tx
        .select({ id: notificacao.id, usuarioId: notificacao.usuarioId, parametros: notificacao.parametros })
        .from(notificacao)
        .innerJoin(
          vinculoTenant,
          and(eq(vinculoTenant.usuarioId, notificacao.usuarioId), eq(vinculoTenant.tenantId, t.id)),
        )
        .where(
          and(
            eq(notificacao.tipo, "documento_disponivel"),
            isNull(notificacao.lidaEm),
            isNull(notificacao.emailEm),
            eq(vinculoTenant.situacao, "ativo"),
            lte(notificacao.criadoEm, new Date(agora.getTime() - ESPERA_DO_EMAIL_MS)),
            gte(notificacao.criadoEm, new Date(agora.getTime() - IDADE_MAXIMA_DO_EMAIL_MS)),
          ),
        ),
    );
    if (!pendentes.length) continue;
    const grupos = new Map<string, { usuarioId: string; dealId: string; negocio: string; ids: string[] }>();
    for (const n of pendentes) {
      const dealId = n.parametros.dealId;
      if (!dealId) continue;
      const chave = `${n.usuarioId}:${dealId}`;
      const g = grupos.get(chave) ?? {
        usuarioId: n.usuarioId,
        dealId,
        negocio: n.parametros.negocio,
        ids: [],
      };
      g.ids.push(n.id);
      grupos.set(chave, g);
    }
    // Marca antes de enviar: se o envio falhar, não repete a cada 15 minutos.
    await comTenant(t.id, (tx) =>
      tx
        .update(notificacao)
        .set({ emailEm: agora })
        .where(
          sql`${notificacao.id} in (${sql.join(
            pendentes.map((n) => sql`${n.id}`),
            sql`, `,
          )})`,
        ),
    );
    for (const g of grupos.values()) {
      await avisarPorEmail(
        { tenant: { id: t.id, slug: t.slug } },
        [g.usuarioId],
        "documentosDisponiveis",
        g.negocio,
        g.dealId,
        { n: g.ids.length },
        `/negocios/${g.dealId}?aba=documentos`,
      );
      enviados++;
    }
  }
  return enviados;
}

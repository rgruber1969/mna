import { and, eq, isNotNull } from "drizzle-orm";
import type { ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import {
  deal,
  documento,
  documentoOcr,
  documentoVersao,
  usuario,
  versaoAcesso,
  vinculoTenant,
} from "@/server/db/esquema";
import { acessoDeOutraPessoa, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { contextoDoDataRoom, liberacaoCobre, versaoAcessivel } from "./documentos";
import { auditar } from "./empresas";
import { negocioFechado, nomeVisivel } from "./negocios";
import { notificar } from "./notificacoes";

/**
 * Liberação ao lado comprador (pedido de 2026-12-07; adendo ao ADR-0013). Uma
 * versão do lado vendedor só aparece para alguém do lado comprador depois que
 * a lista de quem vê é aprovada. Aprovador = pessoa com alçada marcada
 * individualmente em Usuários e acesso, do lado vendedor (ou administrador),
 * que vê o documento. Alçada dupla: aprova pedidos de outras pessoas (quem
 * pediu não aprova o próprio). Alçada simples: também libera sozinha os
 * próprios pedidos (aprovação automática, salvo OCR em andamento). Basta um.
 * Tudo vai para a auditoria.
 */

export type AlcadaDeLiberacao = "dupla" | "simples";

type Liberacao = { todos: boolean; usuarios: string[] } | null;

type Grupos = {
  gruposDe: Map<string, Set<string>>;
  doLadoVendedor: (usuarioId: string | null) => boolean;
};

/** A lista atual inclui alguém do lado comprador que a lista aprovada ainda não cobre. */
export function pendeDeAprovacao(
  v: { enviadoPor: string | null; todos: boolean; liberacao: Liberacao },
  usuariosDaLista: string[],
  g: Grupos,
): boolean {
  if (!g.doLadoVendedor(v.enviadoPor)) return false;
  if (v.todos && !v.liberacao?.todos) return true;
  return usuariosDaLista.some((u) => {
    const grupos = g.gruposDe.get(u);
    return Boolean(grupos && grupos.size > 0 && !grupos.has("vendedor") && !liberacaoCobre(v.liberacao, u));
  });
}

async function dadosDaVersao(tenantId: string, versaoId: string) {
  const [linha] = await comTenant(tenantId, (tx) =>
    tx
      .select({
        v: documentoVersao,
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
  if (!linha) return null;
  const usuarios = (
    await comTenant(tenantId, (tx) =>
      tx
        .select({ usuarioId: versaoAcesso.usuarioId })
        .from(versaoAcesso)
        .where(and(eq(versaoAcesso.versaoId, versaoId), isNotNull(versaoAcesso.usuarioId))),
    )
  ).map((x) => x.usuarioId!);
  return { ...linha, usuarios, negocio: nomeVisivel(linha.dealNumero, linha.codinome) };
}

/** Aprovadores que veem a versão (do lado vendedor ou administradores), menos os excluídos. */
export async function aprovadoresDaVersao(
  a: AcessoTenant,
  versaoId: string,
  excluir: Set<string | null>,
): Promise<string[]> {
  const candidatos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        usuarioId: vinculoTenant.usuarioId,
        administrador: vinculoTenant.administrador,
        nome: usuario.name,
        email: usuario.email,
      })
      .from(vinculoTenant)
      .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
      .where(and(eq(vinculoTenant.situacao, "ativo"), isNotNull(vinculoTenant.alcadaLiberacao))),
  );
  const r: string[] = [];
  for (const c of candidatos) {
    if (excluir.has(c.usuarioId)) continue;
    const x = await versaoAcessivel(acessoDeOutraPessoa(a.tenant, c), versaoId).catch(() => null);
    if (x && (c.administrador || x.ctx.meusGrupos.has("vendedor"))) r.push(c.usuarioId);
  }
  return r;
}

/**
 * Depois que a versão fica disponível ou a lista de quem vê muda: abre o pedido
 * de aprovação (e avisa os aprovadores) se a lista inclui alguém do lado
 * comprador ainda não aprovado; fecha o pedido se não há mais nada a aprovar.
 */
export async function atualizarPedidoDeLiberacao(a: AcessoTenant, versaoId: string): Promise<void> {
  const d = await dadosDaVersao(a.tenant.id, versaoId);
  if (!d || d.v.situacao !== "disponivel") return;
  const ctx = await contextoDoDataRoom(a, d.dealId);
  const pende = pendeDeAprovacao(d.v, d.usuarios, ctx);
  if (!pende) {
    if (d.v.liberacaoSituacao === "pendente")
      await comTenant(a.tenant.id, (tx) =>
        tx.update(documentoVersao).set({ liberacaoSituacao: null }).where(eq(documentoVersao.id, versaoId)),
      );
    return;
  }
  if (d.v.liberacaoSituacao === "pendente") return;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(documentoVersao)
      .set({
        liberacaoSituacao: "pendente",
        liberacaoPedidaPor: a.usuario.id,
        liberacaoPedidaEm: new Date(),
        liberacaoDecididaPor: null,
        liberacaoDecididaEm: null,
      })
      .where(eq(documentoVersao.id, versaoId)),
  );
  await auditar(a, "documento.liberacao_pedida", "deal", d.dealId, {
    titulo: d.titulo,
    documentoId: d.v.documentoId,
    versao: d.v.numero,
    todos: d.v.todos,
  });
  // Alçada simples: quem pediu libera sozinho (se o OCR ainda roda, o pedido fica
  // pendente e a própria pessoa, ou outro aprovador, aprova depois).
  if ((await alcadaDeLiberacao(a)) === "simples") {
    const r = await decidirLiberacao(a, versaoId, true);
    if ("ok" in r) return;
  }
  const aprovadores = await aprovadoresDaVersao(a, versaoId, new Set([a.usuario.id]));
  if (!aprovadores.length) return;
  await comTenant(a.tenant.id, async (tx) => {
    for (const u of aprovadores)
      await notificar(
        tx,
        a.tenant.id,
        u,
        "liberacao_pendente",
        {
          documento: d.titulo,
          versao: String(d.v.numero),
          negocio: d.negocio,
          versaoId,
          dealId: d.dealId,
        },
        `/negocios/${d.dealId}?aba=documentos`,
      );
  });
}

/**
 * Aprova ou recusa a liberação ao lado comprador. Basta um aprovador; quem pediu
 * só aprova o próprio pedido com alçada simples.
 */
export async function decidirLiberacao(
  acesso: Acesso | null,
  versaoId: string,
  aprovar: boolean,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await versaoAcessivel(a, versaoId);
  if (!x || !(a.administrador || x.ctx.meusGrupos.has("vendedor")))
    return { erro: "documentos.erros.naoEncontrado" };
  const fechado = await negocioFechado(a, x.dealId);
  if (fechado) return fechado;
  const alcada = await alcadaDeLiberacao(a);
  if (!alcada) return { erro: "documentos.erros.liberacao.semPermissao" };
  if (x.v.liberacaoSituacao !== "pendente") return { erro: "documentos.erros.liberacao.naoPendente" };
  const proprioPedido = x.v.liberacaoPedidaPor === a.usuario.id;
  if (proprioPedido && alcada !== "simples") return { erro: "documentos.erros.liberacao.quemPediuNaoAprova" };
  if (aprovar) {
    // Imagem ou escaneado: espera o OCR terminar (o aviso de nomes de clientes vem dele).
    const [ocr] = await comTenant(a.tenant.id, (tx) =>
      tx
        .select({ situacao: documentoOcr.situacao })
        .from(documentoOcr)
        .where(eq(documentoOcr.versaoId, versaoId)),
    );
    if (ocr && (ocr.situacao === "pendente" || ocr.situacao === "processando"))
      return { erro: "documentos.erros.liberacao.ocrEmAndamento" };
  }
  const d = await dadosDaVersao(a.tenant.id, versaoId);
  if (!d) return { erro: "documentos.erros.naoEncontrado" };
  const agora = new Date();
  const feito = await comTenant(a.tenant.id, (tx) =>
    tx
      .update(documentoVersao)
      .set({
        liberacaoSituacao: aprovar ? "aprovada" : "recusada",
        liberacaoDecididaPor: a.usuario.id,
        liberacaoDecididaEm: agora,
        ...(aprovar ? { liberacao: { todos: d.v.todos, usuarios: d.usuarios } } : {}),
      })
      .where(and(eq(documentoVersao.id, versaoId), eq(documentoVersao.liberacaoSituacao, "pendente")))
      .returning({ id: documentoVersao.id }),
  );
  if (!feito.length) return { erro: "documentos.erros.liberacao.naoPendente" };
  await auditar(
    a,
    aprovar ? "documento.liberacao_aprovada" : "documento.liberacao_recusada",
    "deal",
    d.dealId,
    {
      titulo: d.titulo,
      documentoId: d.v.documentoId,
      versao: d.v.numero,
      todos: d.v.todos,
      pessoas: d.usuarios.length,
      alcada: proprioPedido ? "simples" : "dupla",
    },
  );
  // Envolvidos: quem pediu e quem enviou a versão (menos quem decidiu).
  const envolvidos = new Set([d.v.liberacaoPedidaPor, d.v.enviadoPor].filter((u): u is string => !!u));
  envolvidos.delete(a.usuario.id);
  await comTenant(a.tenant.id, async (tx) => {
    for (const u of envolvidos)
      await notificar(
        tx,
        a.tenant.id,
        u,
        aprovar ? "liberacao_aprovada" : "liberacao_recusada",
        { documento: d.titulo, versao: String(d.v.numero), negocio: d.negocio, versaoId, dealId: d.dealId },
        `/negocios/${d.dealId}?aba=documentos`,
      );
  });
  // Aprovada: quem passou a ver (lado comprador) recebe o aviso de documento novo.
  if (aprovar)
    try {
      const m = await import("./documentos-avisos");
      await m.avisarDocumentoDisponivel(a.tenant.id, versaoId, a.usuario.id);
    } catch {
      // O aviso nunca derruba a decisão (sem log de conteúdo, ADR-0007).
    }
  return { ok: true };
}

/** Alçada da pessoa na liberação ao lado comprador (null: não aprova). */
export async function alcadaDeLiberacao(a: AcessoTenant): Promise<AlcadaDeLiberacao | null> {
  const [v] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ alcada: vinculoTenant.alcadaLiberacao })
      .from(vinculoTenant)
      .where(and(eq(vinculoTenant.usuarioId, a.usuario.id), eq(vinculoTenant.situacao, "ativo"))),
  );
  return v?.alcada ?? null;
}

import { tradutor } from "@/i18n/servidor";
import { urlDaArea } from "@/server/enderecos";
import { marcaParaEmail } from "./marca";
import { notificar } from "./notificacoes";
import { CATALOGO_DE_EMAILS } from "@/server/email/catalogo";
import { previaDoEmail, type PreviaDoEmail } from "@/server/email/previa";
import { and, desc, eq, gt, isNull, ne, notLike } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { banco, comTenant } from "@/server/db/cliente";
import {
  convite,
  eventoAuditoria,
  perfil,
  perfilUsuario,
  tenant,
  usuario,
  vinculoTenant,
} from "@/server/db/esquema";
import { exigirAdministrador, type Acesso, type AcessoTenant } from "./acesso";
import { emitirConviteDoTenant, type DadosPessoa } from "./convites";
import { exigidosPorPerfil } from "./exigencia-2fa";
import { enderecoDaFoto } from "./foto-da-conta";
import { filtrarPerfisDoTenant, UM_PERFIL_SO } from "./perfis";
import {
  apagarTodosOsFatores,
  avisarMudancaNosFatores,
  encerrarSessoes,
  fatoresDaConta,
  outroTenantExigeDoisFatores,
  quantidadeDeFatores,
  removerAutenticadorDaConta,
  removerPasskeyDaConta,
  type FatoresDaConta,
} from "./fatores-da-conta";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";

/**
 * Usuários do tenant, administrados pelos administradores do tenant
 * (perfis-e-permissoes.md; autenticacao-e-sessao.md). Toda ação é auditada.
 */

type Resultado = { ok: true } | ErroDeServico;

const uuidValido = (id: string) => z.uuid().safeParse(id).success;

async function auditar(
  a: AcessoTenant,
  tipo: string,
  alvoTipo: string,
  alvoId: string,
  detalhes?: Record<string, string | boolean | number>,
) {
  await comTenant(a.tenant.id, (tx) =>
    tx
      .insert(eventoAuditoria)
      .values({ tenantId: a.tenant.id, tipo, atorId: a.usuario.id, alvoTipo, alvoId, detalhes }),
  );
}

// --- Consulta ------------------------------------------------------------------

export type UsuarioDoTenant = {
  id: string;
  nome: string;
  email: string;
  administrador: boolean;
  exigeIndividual: boolean;
  /** Algum perfil do tenant da pessoa exige 2FA. */
  exigePorPerfil: boolean;
  /** Resultado das regras somadas. */
  exigeDoisFatores: boolean;
  temDoisFatores: boolean;
  /** Endereço da foto da conta (lista de usuários). */
  foto?: string | null;
  /** Perfil do tenant (um por pessoa), para a lista. */
  perfil?: string | null;
};

export type ConvitePendente = {
  id: string;
  nome: string;
  email: string;
  administrador: boolean;
  expiraEm: Date;
};

export type PainelDeUsuarios = {
  exigeDeTodos: boolean;
  usuarios: UsuarioDoTenant[];
  convites: ConvitePendente[];
};

export async function listarUsuarios(acesso: Acesso | null): Promise<PainelDeUsuarios> {
  const a = exigirAdministrador(acesso);
  const [t] = await banco()
    .select({ exige: tenant.exigeDoisFatoresDeTodos })
    .from(tenant)
    .where(eq(tenant.id, a.tenant.id));
  const exigeDeTodos = Boolean(t?.exige);
  const { vinculos, convites, porPerfil, perfis } = await comTenant(a.tenant.id, async (tx) => {
    const r = {
      vinculos: await tx
        .select({
          id: usuario.id,
          nome: usuario.name,
          email: usuario.email,
          autenticador: usuario.twoFactorEnabled,
          administrador: vinculoTenant.administrador,
          exigeIndividual: vinculoTenant.exigeDoisFatores,
          imagem: usuario.image,
        })
        .from(vinculoTenant)
        .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
        // Usuários de serviço das chaves de API ficam na tela Chaves de API.
        .where(and(eq(vinculoTenant.situacao, "ativo"), notLike(usuario.email, "%@chaves.invalid")))
        .orderBy(usuario.name),
      perfis: await tx
        .select({ usuarioId: perfilUsuario.usuarioId, nome: perfil.nome })
        .from(perfilUsuario)
        .innerJoin(perfil, eq(perfil.id, perfilUsuario.perfilId))
        .where(eq(perfil.camada, "tenant")),
      convites: await tx
        .select({
          id: convite.id,
          nome: convite.nome,
          email: convite.email,
          administrador: convite.administrador,
          expiraEm: convite.expiraEm,
        })
        .from(convite)
        .where(and(isNull(convite.aceitoEm), gt(convite.expiraEm, new Date())))
        .orderBy(desc(convite.criadoEm)),
    };
    return {
      ...r,
      porPerfil: await exigidosPorPerfil(
        tx,
        r.vinculos.map((v) => v.id),
      ),
    };
  });
  const usuarios = await Promise.all(
    vinculos.map(async (v) => ({
      id: v.id,
      nome: v.nome,
      email: v.email,
      administrador: v.administrador,
      exigeIndividual: v.exigeIndividual,
      exigePorPerfil: porPerfil.has(v.id),
      exigeDoisFatores: v.administrador || v.exigeIndividual || exigeDeTodos || porPerfil.has(v.id),
      temDoisFatores: quantidadeDeFatores(await fatoresDaConta(v.id)) > 0,
      foto: enderecoDaFoto(v.id, v.imagem),
      perfil: perfis.find((p) => p.usuarioId === v.id)?.nome ?? null,
    })),
  );
  return { exigeDeTodos, usuarios, convites };
}

export type DetalheDoUsuario = UsuarioDoTenant & {
  fatores: FatoresDaConta;
  ehVoce: boolean;
  /** Pode aprovar a liberação de documentos ao lado comprador (marcação individual). */
  alcadaLiberacao: "dupla" | "simples" | null;
  /** Tour guiado: concluído, pulado ou ainda não visto (null: abre sozinho no próximo acesso). */
  tour: string | null;
  tourEm: Date | null;
};

/** Vínculo ativo da pessoa neste tenant (o RLS garante que é só deste tenant). */
async function vinculoAtivo(a: AcessoTenant, usuarioId: string) {
  if (!uuidValido(usuarioId)) return null;
  const [v] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        id: usuario.id,
        nome: usuario.name,
        email: usuario.email,
        administrador: vinculoTenant.administrador,
        exigeIndividual: vinculoTenant.exigeDoisFatores,
        alcadaLiberacao: vinculoTenant.alcadaLiberacao,
        tour: vinculoTenant.tour,
        tourEm: vinculoTenant.tourEm,
      })
      .from(vinculoTenant)
      .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
      .where(and(eq(vinculoTenant.usuarioId, usuarioId), eq(vinculoTenant.situacao, "ativo"))),
  );
  return v ?? null;
}

export async function obterUsuario(
  acesso: Acesso | null,
  usuarioId: string,
): Promise<DetalheDoUsuario | null> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return null;
  const fatores = await fatoresDaConta(v.id);
  const exigePorPerfil = (await comTenant(a.tenant.id, (tx) => exigidosPorPerfil(tx, [v.id]))).has(v.id);
  const exigeDoisFatores =
    v.administrador || v.exigeIndividual || a.tenant.exigeDoisFatoresDeTodos || exigePorPerfil;
  return {
    ...v,
    exigePorPerfil,
    exigeDoisFatores,
    temDoisFatores: quantidadeDeFatores(fatores) > 0,
    fatores,
    ehVoce: v.id === a.usuario.id,
  };
}

// --- Convites --------------------------------------------------------------------

export async function convidarUsuario(
  acesso: Acesso | null,
  dados: DadosPessoa & { administrador: boolean; perfis?: string[]; exigeDoisFatores?: boolean },
): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const pedidos = (dados.perfis ?? []).filter(Boolean);
  if (pedidos.length > 1) return { erro: UM_PERFIL_SO };
  const perfis = await comTenant(a.tenant.id, (tx) => filtrarPerfisDoTenant(tx, pedidos));
  const email = String(dados.email ?? "")
    .trim()
    .toLowerCase();
  const jaTem = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: vinculoTenant.id })
      .from(vinculoTenant)
      .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
      .where(and(eq(usuario.email, email), eq(vinculoTenant.situacao, "ativo"))),
  );
  if (jaTem.length > 0) return { erro: "administracao.erros.jaTemAcesso" };
  // Um convite novo substitui o pendente para o mesmo e-mail.
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(convite)
      .set({ expiraEm: new Date() })
      .where(and(eq(convite.email, email), isNull(convite.aceitoEm))),
  );
  return emitirConviteDoTenant(a.tenant, { ...dados, perfis }, a.usuario.id);
}

async function convitePendente(a: AcessoTenant, conviteId: string) {
  if (!uuidValido(conviteId)) return null;
  const [c] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        id: convite.id,
        nome: convite.nome,
        email: convite.email,
        administrador: convite.administrador,
        perfis: convite.perfis,
        exigeDoisFatores: convite.exigeDoisFatores,
      })
      .from(convite)
      .where(and(eq(convite.id, conviteId), isNull(convite.aceitoEm))),
  );
  return c ?? null;
}

/** Cancelar = expirar agora (o convite fica no histórico). */
export async function cancelarConvite(acesso: Acesso | null, conviteId: string): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const c = await convitePendente(a, conviteId);
  if (!c) return { erro: "administracao.erros.conviteNaoEncontrado" };
  await comTenant(a.tenant.id, (tx) =>
    tx.update(convite).set({ expiraEm: new Date() }).where(eq(convite.id, c.id)),
  );
  await auditar(a, "convite.cancelado", "convite", c.id);
  return { ok: true };
}

/** Reenviar = cancelar o anterior e emitir um novo (novo link, novo prazo de 3 dias). */
export async function reenviarConvite(acesso: Acesso | null, conviteId: string): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const c = await convitePendente(a, conviteId);
  if (!c) return { erro: "administracao.erros.conviteNaoEncontrado" };
  await comTenant(a.tenant.id, (tx) =>
    tx.update(convite).set({ expiraEm: new Date() }).where(eq(convite.id, c.id)),
  );
  return emitirConviteDoTenant(
    a.tenant,
    {
      nome: c.nome,
      email: c.email,
      administrador: c.administrador,
      perfis: c.perfis,
      exigeDoisFatores: c.exigeDoisFatores,
    },
    a.usuario.id,
  );
}

// --- Papel, exigência de 2FA e revogação ---------------------------------------

async function quantosAdministradores(a: AcessoTenant): Promise<number> {
  const r = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: vinculoTenant.id })
      .from(vinculoTenant)
      .where(and(eq(vinculoTenant.administrador, true), eq(vinculoTenant.situacao, "ativo"))),
  );
  return r.length;
}

export async function definirAdministrador(
  acesso: Acesso | null,
  usuarioId: string,
  administrador: boolean,
): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  if (!administrador && v.administrador && (await quantosAdministradores(a)) <= 1)
    return { erro: "administracao.erros.pelomenosUmAdmin" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(vinculoTenant)
      .set({ administrador, atualizadoEm: new Date() })
      .where(eq(vinculoTenant.usuarioId, v.id)),
  );
  await auditar(a, "usuario.administrador.alterado", "usuario", v.id, { administrador });
  return { ok: true };
}

export async function definirExigenciaIndividual(
  acesso: Acesso | null,
  usuarioId: string,
  exige: boolean,
): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(vinculoTenant)
      .set({ exigeDoisFatores: exige, atualizadoEm: new Date() })
      .where(eq(vinculoTenant.usuarioId, v.id)),
  );
  await auditar(a, "usuario.2fa.exigencia", "usuario", v.id, { exige });
  return { ok: true };
}

/**
 * Alçada na liberação de documentos do lado vendedor ao lado comprador: dupla
 * (aprova pedidos de outras pessoas), simples (também libera sozinha) ou
 * nenhuma. Individual, além do perfil; só administradores; pede a confirmação
 * recente (muda quem controla o sigilo) e vai para a auditoria.
 */
export async function definirAlcadaDeLiberacao(
  acesso: Acesso | null,
  usuarioId: string,
  valor: string,
): Promise<Resultado> {
  const alcada = valor === "dupla" || valor === "simples" ? valor : null;
  if (valor !== "nenhuma" && !alcada) return { erro: "administracao.erros.dadosInvalidos" };
  const a = exigirAdministrador(acesso);
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(vinculoTenant)
      .set({ alcadaLiberacao: alcada, atualizadoEm: new Date() })
      .where(eq(vinculoTenant.usuarioId, v.id)),
  );
  await auditar(a, "usuario.alcada_liberacao.alterada", "usuario", v.id, { alcada: alcada ?? "nenhuma" });
  return { ok: true };
}

/**
 * O administrador faz o tour guiado abrir sozinho de novo no próximo acesso da
 * pessoa ao painel (apaga "concluído" ou "pulado"); vai para a auditoria.
 */
export async function reabrirTourDoUsuario(acesso: Acesso | null, usuarioId: string): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(vinculoTenant)
      .set({ tour: null, tourEm: null, atualizadoEm: new Date() })
      .where(and(eq(vinculoTenant.tenantId, a.tenant.id), eq(vinculoTenant.usuarioId, v.id))),
  );
  await auditar(a, "tour.reaberto", "usuario", v.id);
  return { ok: true };
}

export async function definirExigenciaDeTodos(acesso: Acesso | null, exige: boolean): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  await banco().update(tenant).set({ exigeDoisFatoresDeTodos: exige }).where(eq(tenant.id, a.tenant.id));
  await auditar(a, "tenant.2fa.exigencia", "tenant", a.tenant.id, { exige });
  return { ok: true };
}

/** Revogação imediata: desativa o vínculo e encerra as sessões neste tenant. */
export async function revogarAcesso(acesso: Acesso | null, usuarioId: string): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  if (v.id === a.usuario.id) return { erro: "administracao.erros.naoRevogarProprio" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(vinculoTenant)
      .set({ situacao: "revogado", administrador: false, atualizadoEm: new Date() })
      .where(and(eq(vinculoTenant.usuarioId, v.id), ne(vinculoTenant.situacao, "revogado"))),
  );
  await encerrarSessoes(v.id, `tenant:${a.tenant.id}`);
  await auditar(a, "usuario.acesso.revogado", "usuario", v.id);
  return { ok: true };
}

// --- Fatores (recuperação) --------------------------------------------------------

const PRECISA_OUTRO_FATOR = "administracao.erros.precisaOutroFator";

/** Remove um aparelho perdido, desde que reste outro fator (vale mesmo com outros tenants). */
export async function removerPasskeyDoUsuario(
  acesso: Acesso | null,
  usuarioId: string,
  passkeyId: string,
): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v || !uuidValido(passkeyId)) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  if (quantidadeDeFatores(await fatoresDaConta(v.id)) <= 1) return { erro: PRECISA_OUTRO_FATOR };
  if (!(await removerPasskeyDaConta(v.id, passkeyId)))
    return { erro: "administracao.erros.passkeyNaoEncontrada" };
  await encerrarSessoes(v.id);
  await auditar(a, "usuario.2fa.passkey.removida", "usuario", v.id);
  await avisarMudancaNosFatores(
    v.id,
    "emails.mudancaNosFatores.motivos.passkeyRemovidaPeloAdministrador",
    a.tenant.nomeExibido,
    a.tenant.id,
  );
  return { ok: true };
}

export async function removerAutenticadorDoUsuario(
  acesso: Acesso | null,
  usuarioId: string,
): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  const f = await fatoresDaConta(v.id);
  if (!f.autenticador) return { erro: "administracao.erros.semAutenticador" };
  if (quantidadeDeFatores(f) <= 1) return { erro: PRECISA_OUTRO_FATOR };
  await removerAutenticadorDaConta(v.id);
  await encerrarSessoes(v.id);
  await auditar(a, "usuario.2fa.autenticador.removido", "usuario", v.id);
  await avisarMudancaNosFatores(
    v.id,
    "emails.mudancaNosFatores.motivos.autenticadorRemovidoPeloAdministrador",
    a.tenant.nomeExibido,
    a.tenant.id,
  );
  return { ok: true };
}

/** Mensagem genérica: não revela que a pessoa tem acesso a outros tenants (ADR-0019, regra 5). */
export const REDEFINICAO_PELA_PLATAFORMA = "administracao.erros.redefinicaoPelaPlataforma";

/** Redefinição completa: só se nenhum outro tenant exige 2FA da pessoa. */
export async function redefinirDoisFatoresDoUsuario(
  acesso: Acesso | null,
  usuarioId: string,
): Promise<Resultado> {
  const a = exigirAdministrador(acesso);
  const v = await vinculoAtivo(a, usuarioId);
  if (!v) return { erro: "administracao.erros.usuarioNaoEncontrado" };
  if (await outroTenantExigeDoisFatores(v.id, a.tenant.id)) return { erro: REDEFINICAO_PELA_PLATAFORMA };
  await apagarTodosOsFatores(v.id);
  await auditar(a, "usuario.2fa.redefinido", "usuario", v.id);
  await comTenant(a.tenant.id, (tx) =>
    notificar(tx, a.tenant.id, v.id, "dois_fatores_redefinido", {}, "/seguranca"),
  );
  await avisarMudancaNosFatores(
    v.id,
    "emails.mudancaNosFatores.motivos.doisFatoresRedefinidosPeloAdministrador",
    a.tenant.nomeExibido,
    a.tenant.id,
  );
  return { ok: true };
}

/** Prévia do convite que a pessoa recebe (só administradores convidam). O link é criado ao convidar. */
export async function previaDoConvite(
  acesso: Acesso | null,
  dados: { nome: string; email: string },
): Promise<PreviaDoEmail> {
  const a = exigirAdministrador(acesso);
  const [t, marca] = await Promise.all([tradutor(), marcaParaEmail(a.tenant.id)]);
  return previaDoEmail({
    para: [dados.email.trim().slice(0, 200) || t("emails.previa.semEmail")],
    conteudo: CATALOGO_DE_EMAILS.convite.montar(t, {
      nome: dados.nome.trim().slice(0, 120) || t("emails.previa.semNome"),
      onde: marca?.nome ?? a.tenant.nome,
      url: urlDaArea({ tipo: "tenant", slug: a.tenant.slug }, "/convite/…"),
    }),
    marca,
  });
}

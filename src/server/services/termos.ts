import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { hashDosTermos, termosExigidos, VERSAO_DOS_TERMOS } from "@/config/termos";
import { banco, comTenant } from "@/server/db/cliente";
import {
  aceiteDeTermos,
  eventoPlataforma,
  tenant,
  usuario as usuarioTabela,
  vinculoTenant,
} from "@/server/db/esquema";
import { AcessoNegado, exigirAdministrador, pendenciaDeDoisFatores, type Acesso } from "./acesso";
import { exigirConsole } from "./console";
import { auditar } from "./empresas";
import { ipDoPedido } from "./limite-de-uso";

/**
 * Aceite dos termos de uso (v0, 2026-12-08): cada pessoa aceita a versão
 * atual no primeiro acesso a cada tenant, depois de entrar (o sistema já sabe
 * quem aceita). Fica gravado em tabela própria, imutável, com o máximo de
 * contexto, e na auditoria (sem IP nem navegador: a auditoria não guarda
 * dados pessoais). Enquanto não aceitar, nada do tenant pode ser usado.
 */

const MAXIMO_DO_NAVEGADOR = 500;

/**
 * Registra o aceite da versão atual. Só por sessão de tela em dia com o 2FA
 * e dentro da rede do escritório; aceitar de novo não duplica.
 */
export async function aceitarTermos(
  acesso: Acesso | null,
  headers: Headers,
  dados: { concordo: boolean; idioma?: string | null },
): Promise<{ ok: true } | ErroDeServico> {
  if (
    acesso?.area !== "tenant" ||
    pendenciaDeDoisFatores(acesso) ||
    acesso.foraDaRede ||
    /^(chave|oauth|editor):/.test(acesso.sessaoId)
  )
    throw new AcessoNegado();
  if (!dados.concordo) return { erro: "termos.tela.erros.marque" };
  if (!acesso.termosPendentes) return { ok: true };
  const hash = hashDosTermos(acesso.tenant.nomeExibido);
  const inseridos = await comTenant(acesso.tenant.id, (tx) =>
    tx
      .insert(aceiteDeTermos)
      .values({
        tenantId: acesso.tenant.id,
        usuarioId: acesso.usuario.id,
        versao: VERSAO_DOS_TERMOS,
        hashDoTexto: hash,
        email: acesso.usuario.email,
        nome: acesso.usuario.nome,
        ip: ipDoPedido(headers),
        navegador: headers.get("user-agent")?.slice(0, MAXIMO_DO_NAVEGADOR) ?? null,
        idioma: dados.idioma?.slice(0, 20) ?? null,
        endereco: headers.get("host")?.slice(0, 200) ?? null,
        sessaoId: acesso.sessaoId,
      })
      .onConflictDoNothing()
      .returning({ id: aceiteDeTermos.id }),
  );
  if (inseridos[0])
    await auditar(acesso, "termos.aceitos", "aceite_de_termos", inseridos[0].id, {
      versao: VERSAO_DOS_TERMOS,
      hash,
    });
  return { ok: true };
}

export type AceiteDaPessoa = {
  aceitoEm: Date;
  ip: string | null;
  navegador: string | null;
};

async function aceitesDaVersaoAtual(tenantId: string, usuarioIds: string[]) {
  if (!usuarioIds.length) return new Map<string, AceiteDaPessoa>();
  const linhas = await comTenant(tenantId, (tx) =>
    tx
      .select({
        usuarioId: aceiteDeTermos.usuarioId,
        aceitoEm: aceiteDeTermos.aceitoEm,
        ip: aceiteDeTermos.ip,
        navegador: aceiteDeTermos.navegador,
      })
      .from(aceiteDeTermos)
      .where(
        and(eq(aceiteDeTermos.versao, VERSAO_DOS_TERMOS), inArray(aceiteDeTermos.usuarioId, usuarioIds)),
      ),
  );
  return new Map(linhas.map(({ usuarioId, ...a }) => [usuarioId, a]));
}

/** Aceites da versão atual, por pessoa, para a lista de usuários do tenant (só administradores). */
export async function aceitesDosUsuarios(
  acesso: Acesso | null,
  usuarioIds: string[],
): Promise<{ exigido: boolean; versao: string; aceites: Map<string, AceiteDaPessoa> }> {
  const a = exigirAdministrador(acesso);
  return {
    exigido: termosExigidos(),
    versao: VERSAO_DOS_TERMOS,
    aceites: await aceitesDaVersaoAtual(a.tenant.id, usuarioIds),
  };
}

export type UsuarioComAceite = {
  id: string;
  nome: string;
  email: string;
  administrador: boolean;
  aceite: AceiteDaPessoa | null;
};

/** Console: usuários ativos de um tenant com o aceite dos termos (consulta auditada). */
export async function usuariosDoTenantComAceite(
  acesso: Acesso | null,
  tenantId: string,
): Promise<{
  tenant: { id: string; nome: string; slug: string };
  exigido: boolean;
  versao: string;
  usuarios: UsuarioComAceite[];
} | null> {
  const a = exigirConsole(acesso);
  if (!z.uuid().safeParse(tenantId).success) return null;
  const [t] = await banco()
    .select({ id: tenant.id, nome: tenant.nome, slug: tenant.slug })
    .from(tenant)
    .where(eq(tenant.id, tenantId));
  if (!t) return null;
  const pessoas = await comTenant(t.id, (tx) =>
    tx
      .select({
        id: usuarioTabela.id,
        nome: usuarioTabela.name,
        email: usuarioTabela.email,
        administrador: vinculoTenant.administrador,
      })
      .from(vinculoTenant)
      .innerJoin(usuarioTabela, eq(usuarioTabela.id, vinculoTenant.usuarioId))
      .where(eq(vinculoTenant.situacao, "ativo")),
  );
  const aceites = await aceitesDaVersaoAtual(
    t.id,
    pessoas.map((p) => p.id),
  );
  await banco()
    .insert(eventoPlataforma)
    .values({ tipo: "tenant.usuarios_consultados", atorId: a.usuario.id, alvoTipo: "tenant", alvoId: t.id });
  return {
    tenant: t,
    exigido: termosExigidos(),
    versao: VERSAO_DOS_TERMOS,
    usuarios: pessoas
      .map((p) => ({ ...p, aceite: aceites.get(p.id) ?? null }))
      .sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR", { sensitivity: "base" })),
  };
}

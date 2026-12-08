import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import { emailPersonalizado, remetenteDoTenant as tabelaDoRemetente } from "@/server/db/esquema";
import { TIPOS_DE_EMAIL, type TipoDeEmail } from "@/server/email/catalogo";
import { dominioValido, enderecoValido, provedorDeDominios, type RegistroDns } from "@/server/email/dominios";
import { remetenteDosEmails } from "@/server/email/enviar";
import { exigirAdministrador, type Acesso } from "./acesso";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";
import { auditar } from "./empresas";

/**
 * Personalização dos e-mails por tenant (ADR-0032): introdução e assinatura
 * de cada e-mail do catálogo e remetente com o domínio do próprio tenant.
 * Só administradores; auditado sem o texto (ADR-0007).
 */

export const LIMITES_DO_TEXTO = { introducao: 600, assinatura: 400, linhas: 8 };
export type TextosDoEmail = { introducao: string | null; assinatura: string | null };

/** Texto puro: sem caracteres de controle (menos a quebra de linha), sem linhas em branco em excesso. */
export function limparTexto(texto: string): string | null {
  const limpo = texto
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return limpo.length ? limpo : null;
}

const Textos = z.object({
  introducao: z.string().max(LIMITES_DO_TEXTO.introducao * 2),
  assinatura: z.string().max(LIMITES_DO_TEXTO.assinatura * 2),
});

/** Textos gravados pelo tenant, por tipo de e-mail (usado na montagem de todo e-mail). */
export async function textosDoTenant(tenantId: string): Promise<Partial<Record<TipoDeEmail, TextosDoEmail>>> {
  const linhas = await comTenant(tenantId, (tx) =>
    tx
      .select({
        tipo: emailPersonalizado.tipo,
        introducao: emailPersonalizado.introducao,
        assinatura: emailPersonalizado.assinatura,
      })
      .from(emailPersonalizado),
  );
  return Object.fromEntries(
    linhas.map((l) => [l.tipo, { introducao: l.introducao, assinatura: l.assinatura }]),
  ) as Partial<Record<TipoDeEmail, TextosDoEmail>>;
}

export async function personalizacoesDeEmail(
  acesso: Acesso | null,
): Promise<Partial<Record<TipoDeEmail, TextosDoEmail>>> {
  const a = exigirAdministrador(acesso);
  return textosDoTenant(a.tenant.id);
}

export async function salvarTextosDoEmail(
  acesso: Acesso | null,
  tipo: string,
  dados: { introducao: string; assinatura: string },
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  if (!(TIPOS_DE_EMAIL as string[]).includes(tipo))
    return { erro: "configuracoes.emails.erros.naoEncontrado" };
  const d = Textos.safeParse(dados);
  if (!d.success) return { erro: "configuracoes.emails.erros.textoLongo" };
  const introducao = limparTexto(d.data.introducao);
  const assinatura = limparTexto(d.data.assinatura);
  const linhas = (t: string | null) => (t ? t.split("\n").length : 0);
  if (
    (introducao?.length ?? 0) > LIMITES_DO_TEXTO.introducao ||
    (assinatura?.length ?? 0) > LIMITES_DO_TEXTO.assinatura ||
    linhas(introducao) > LIMITES_DO_TEXTO.linhas ||
    linhas(assinatura) > LIMITES_DO_TEXTO.linhas
  )
    return { erro: "configuracoes.emails.erros.textoLongo" };
  await comTenant(a.tenant.id, async (tx) => {
    if (!introducao && !assinatura) {
      await tx.delete(emailPersonalizado).where(eq(emailPersonalizado.tipo, tipo));
      return;
    }
    await tx
      .insert(emailPersonalizado)
      .values({ tenantId: a.tenant.id, tipo, introducao, assinatura, atualizadoPor: a.usuario.id })
      .onConflictDoUpdate({
        target: [emailPersonalizado.tenantId, emailPersonalizado.tipo],
        set: { introducao, assinatura, atualizadoPor: a.usuario.id, atualizadoEm: new Date() },
      });
  });
  // Sem o texto na auditoria: só o que mudou.
  await auditar(a, "email.textos_alterados", "tenant", a.tenant.id, {
    tipo,
    introducao: Boolean(introducao),
    assinatura: Boolean(assinatura),
  });
  return { ok: true };
}

// --- Remetente com domínio próprio -----------------------------------------------------------

export type RemetenteProprio = {
  dominio: string;
  endereco: string;
  nome: string | null;
  situacao: "pendente" | "verificado";
  registros: RegistroDns[];
  verificadoEm: Date | null;
};

export type EnvioDoTenant = {
  /** Serviço da plataforma neste ambiente (mailpit, resend ou ses). */
  servico: string;
  /** Remetente da plataforma (usado enquanto não houver um próprio verificado). */
  padrao: string;
  proprio: RemetenteProprio | null;
  /** Verificação simulada (local e demonstração). */
  simulado: boolean;
};

const servicoDoAmbiente = () => process.env.EMAIL_SERVICO ?? "mailpit";

async function remetenteGravado(tenantId: string): Promise<RemetenteProprio | null> {
  const [r] = await comTenant(tenantId, (tx) => tx.select().from(tabelaDoRemetente));
  return r
    ? {
        dominio: r.dominio,
        endereco: r.endereco,
        nome: r.nome,
        situacao: r.situacao,
        registros: r.registros,
        verificadoEm: r.verificadoEm,
      }
    : null;
}

/** "Nome <endereco@dominio>" quando o remetente próprio está verificado; senão null. */
export async function remetenteVerificado(tenantId: string, nomePadrao: string): Promise<string | null> {
  const r = await remetenteGravado(tenantId);
  if (!r || r.situacao !== "verificado") return null;
  const nome = (r.nome ?? nomePadrao).replace(/["<>\\\r\n]/g, "").trim();
  return `"${nome}" <${r.endereco}@${r.dominio}>`;
}

export async function envioDoTenant(acesso: Acesso | null): Promise<EnvioDoTenant> {
  const a = exigirAdministrador(acesso);
  return {
    servico: servicoDoAmbiente(),
    padrao: remetenteDosEmails(),
    proprio: await remetenteGravado(a.tenant.id),
    simulado: provedorDeDominios().nome === "simulado",
  };
}

const DadosDoRemetente = z.object({
  dominio: z.string().trim().toLowerCase().max(253),
  endereco: z.string().trim().toLowerCase().max(64),
  nome: z.string().trim().max(80),
});

export async function configurarRemetente(
  acesso: Acesso | null,
  dados: z.input<typeof DadosDoRemetente>,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const d = DadosDoRemetente.safeParse(dados);
  if (!d.success) return { erro: "configuracoes.emails.envio.erros.dadosInvalidos" };
  if (!dominioValido(d.data.dominio, process.env.APP_DOMINIO ?? null))
    return { erro: "configuracoes.emails.envio.erros.dominio", campo: "dominio" };
  if (!enderecoValido(d.data.endereco))
    return { erro: "configuracoes.emails.envio.erros.endereco", campo: "endereco" };
  const provedor = provedorDeDominios();
  let registros: RegistroDns[];
  try {
    registros = await provedor.cadastrar(d.data.dominio);
  } catch {
    return { erro: "configuracoes.emails.envio.erros.provedor" };
  }
  const anterior = await remetenteGravado(a.tenant.id);
  if (anterior && anterior.dominio !== d.data.dominio)
    await provedor.remover(anterior.dominio).catch(() => undefined);
  const mesmoDominio = anterior?.dominio === d.data.dominio;
  const valores = {
    dominio: d.data.dominio,
    endereco: d.data.endereco,
    nome: d.data.nome || null,
    registros,
    // Trocar só o endereço ou o nome mantém a verificação do domínio.
    situacao: mesmoDominio ? anterior.situacao : ("pendente" as const),
    verificadoEm: mesmoDominio ? anterior.verificadoEm : null,
    atualizadoPor: a.usuario.id,
    atualizadoEm: new Date(),
  };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .insert(tabelaDoRemetente)
      .values({ tenantId: a.tenant.id, ...valores })
      .onConflictDoUpdate({ target: tabelaDoRemetente.tenantId, set: valores }),
  );
  await auditar(a, "email.remetente_configurado", "tenant", a.tenant.id, {
    dominio: d.data.dominio,
    endereco: d.data.endereco,
  });
  return { ok: true };
}

export async function verificarRemetente(
  acesso: Acesso | null,
): Promise<{ ok: true; verificado: boolean } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const r = await remetenteGravado(a.tenant.id);
  if (!r) return { erro: "configuracoes.emails.envio.erros.semRemetente" };
  const verificado = await provedorDeDominios()
    .verificar(r.dominio)
    .catch(() => false);
  if (verificado && r.situacao !== "verificado") {
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(tabelaDoRemetente)
        .set({ situacao: "verificado", verificadoEm: new Date() })
        .where(and(eq(tabelaDoRemetente.tenantId, a.tenant.id))),
    );
    await auditar(a, "email.remetente_verificado", "tenant", a.tenant.id, { dominio: r.dominio });
  }
  return { ok: true, verificado };
}

export async function removerRemetente(acesso: Acesso | null): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const r = await remetenteGravado(a.tenant.id);
  if (!r) return { ok: true };
  await provedorDeDominios()
    .remover(r.dominio)
    .catch(() => undefined);
  await comTenant(a.tenant.id, (tx) =>
    tx.delete(tabelaDoRemetente).where(eq(tabelaDoRemetente.tenantId, a.tenant.id)),
  );
  await auditar(a, "email.remetente_removido", "tenant", a.tenant.id, { dominio: r.dominio });
  return { ok: true };
}

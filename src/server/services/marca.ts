import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { lerArquivo } from "@/server/arquivos/armazenamento";
import { banco } from "@/server/db/cliente";
import { tenant } from "@/server/db/esquema";
import { corValida, cssDoTema, enderecoDaImagem, TOKENS_PADRAO } from "@/config/marca";
import { cssDoTemaAvancado, type TemaAvancado } from "@/config/tema-avancado";
import type { MarcaDoEmail } from "@/server/email/modelo";

/**
 * Leitura da marca do tenant (white label, ADR-0010) para as telas, a tela de
 * entrada, o endereço público das imagens e os e-mails. Sem verificação de
 * permissão: a marca é pública (aparece antes do login). A edição fica em
 * identidade-visual.ts, só para administradores do tenant.
 */

/** Identidade pronta para as telas e os e-mails. */
export type Marca = {
  /** Nome mostrado nas telas e e-mails (de exibição, ou o nome do cadastro). */
  nome: string;
  css: string;
  corPrimaria: string;
  logoClaro: string | null;
  logoEscuro: string | null;
  icone: string | null;
};

/** Campos da identidade como estão gravados (formulário de configuração). */
export type IdentidadeGravada = {
  nomeExibicao: string | null;
  corPrimaria: string | null;
  corDestaque: string | null;
  corAcento: string | null;
  fonte: string | null;
  tamanhoFonte: number | null;
  logoClaro: string | null;
  logoEscuro: string | null;
  icone: string | null;
  temaAvancado: TemaAvancado | null;
};

export const colunas = {
  id: tenant.id,
  nome: tenant.nome,
  nomeExibicao: tenant.nomeExibicao,
  corPrimaria: tenant.corPrimaria,
  corDestaque: tenant.corDestaque,
  corAcento: tenant.corAcento,
  fonte: tenant.fonte,
  tamanhoFonte: tenant.tamanhoFonte,
  logoClaro: tenant.logoClaro,
  logoEscuro: tenant.logoEscuro,
  icone: tenant.icone,
  temaAvancado: tenant.temaAvancado,
};

type Linha = { id: string; nome: string } & IdentidadeGravada;

function montarMarca(t: Linha): Marca {
  return {
    nome: t.nomeExibicao || t.nome,
    css:
      cssDoTema(
        {
          primaria: t.corPrimaria ?? undefined,
          destaque: t.corDestaque ?? undefined,
          acento: t.corAcento ?? undefined,
        },
        t.fonte,
        t.tamanhoFonte,
      ) + cssDoTemaAvancado(t.temaAvancado),
    corPrimaria: corValida(t.corPrimaria) ? t.corPrimaria : TOKENS_PADRAO.primaria,
    logoClaro: enderecoDaImagem(t.id, t.logoClaro),
    logoEscuro: enderecoDaImagem(t.id, t.logoEscuro),
    icone: enderecoDaImagem(t.id, t.icone),
  };
}

/** Marca de um tenant ativo, pelo endereço (telas, inclusive a de entrada). */
export async function marcaPorSlug(slug: string): Promise<Marca | null> {
  const [t] = await banco()
    .select(colunas)
    .from(tenant)
    .where(and(eq(tenant.slug, slug), isNull(tenant.suspensoEm)));
  return t ? montarMarca(t) : null;
}

/** Marca de um tenant pelo id (e-mails). */
export async function marcaDoTenant(tenantId: string): Promise<Marca | null> {
  const [t] = await banco().select(colunas).from(tenant).where(eq(tenant.id, tenantId));
  return t ? montarMarca(t) : null;
}

/**
 * Logo em SVG: chave do PNG gerado dele (e-mails e materiais, onde SVG não
 * aparece), guardado ao lado com o mesmo nome. Para outras imagens: null.
 */
export function chaveDoPngDoSvg(chave: string): string | null {
  return chave.endsWith(".svg") ? chave.replace(/\.svg$/, ".email.png") : null;
}

/** Bytes (PNG) do logo para fundo claro, para embutir nos e-mails; de logo SVG, o PNG gerado dele. */
export async function logoParaEmail(tenantId: string): Promise<Uint8Array | null> {
  const [t] = await banco().select({ logo: tenant.logoClaro }).from(tenant).where(eq(tenant.id, tenantId));
  if (!t?.logo) return null;
  return lerArquivo(chaveDoPngDoSvg(t.logo) ?? t.logo);
}

/**
 * Bytes de uma imagem da marca, para o endereço público. Só serve o arquivo
 * ATUAL de um tenant ativo (imagens antigas ou de tenant suspenso: nada).
 */
export async function lerImagemDaMarca(
  tenantId: string,
  arquivo: string,
): Promise<{ conteudo: Uint8Array; tipo: "image/png" | "image/svg+xml" } | null> {
  if (!z.uuid().safeParse(tenantId).success || !/^[a-z-]+-[0-9a-f]{16}\.(png|svg)$/.test(arquivo))
    return null;
  const [t] = await banco()
    .select(colunas)
    .from(tenant)
    .where(and(eq(tenant.id, tenantId), isNull(tenant.suspensoEm)));
  if (!t) return null;
  const chave = [t.logoClaro, t.logoEscuro, t.icone].find((c) => c?.endsWith(`/${arquivo}`));
  if (!chave) return null;
  const conteudo = await lerArquivo(chave);
  if (!conteudo) return null;
  return { conteudo, tipo: chave.endsWith(".svg") ? "image/svg+xml" : "image/png" };
}

/**
 * Marca do tenant para os e-mails: nome de exibição, cor primária, logo (fundo claro), introdução e
 * assinatura de cada e-mail e o remetente próprio verificado (ADR-0032).
 */
export async function marcaParaEmail(tenantId: string): Promise<MarcaDoEmail | null> {
  const marca = await marcaDoTenant(tenantId);
  if (!marca) return null;
  const { remetenteVerificado, textosDoTenant } = await import("./emails-personalizados");
  const [logo, textos, remetente] = await Promise.all([
    logoParaEmail(tenantId),
    textosDoTenant(tenantId),
    remetenteVerificado(tenantId, marca.nome),
  ]);
  return { nome: marca.nome, corPrimaria: marca.corPrimaria, logo, textos, remetente };
}

/** Idem, pelo endereço do tenant (e-mails pedidos na tela de entrada, como o link de acesso). */
export async function marcaParaEmailPorSlug(slug: string): Promise<MarcaDoEmail | null> {
  const [t] = await banco()
    .select({ id: tenant.id })
    .from(tenant)
    .where(and(eq(tenant.slug, slug), isNull(tenant.suspensoEm)));
  return t ? marcaParaEmail(t.id) : null;
}

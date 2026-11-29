import { randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import PptxGenJS from "pptxgenjs";
import type { ErroDeServico } from "@/i18n/servidor";
import { tradutor } from "@/i18n/servidor";
import { banco, comTenant } from "@/server/db/cliente";
import { deal, ebookVersao, eventoAuditoria, tenant } from "@/server/db/esquema";
import { dominio, protocolo } from "@/server/enderecos";
import { exigirTenant, hashDoToken, type Acesso } from "./acesso";
import { auditar } from "./empresas";
import { versaoVisivel } from "./ebook";
import { marcaParaEmail } from "./marca";
import { valuationsDoNegocio } from "./valuations";

/**
 * Outros formatos do e-book e do OnePager (V2): apresentação PPTX e página web
 * com link privado, para as versões montadas no sistema (com seções).
 * O link privado só existe para versões já liberadas, vale 30 dias, guarda só
 * o hash do token e pode ser revogado; cada abertura é auditada (sem dado de
 * quem abriu, que não tem conta).
 */

const DIAS_DO_LINK = 30;

/** PNG para o PPTX, cabendo na caixa (polegadas), pela largura e altura do cabeçalho do PNG. */
function imagemPng(png: Uint8Array, maxW: number, maxH: number) {
  const b = Buffer.from(png);
  if (b.length < 24 || b.toString("ascii", 1, 4) !== "PNG") return null;
  const largura = b.readUInt32BE(16);
  const altura = b.readUInt32BE(20);
  if (!largura || !altura) return null;
  const escala = Math.min(maxW / largura, maxH / altura);
  return { data: `image/png;base64,${b.toString("base64")}`, w: largura * escala, h: altura * escala };
}
const semConteudo = { erro: "ebook.erros.semConteudo" } as const;

/** Apresentação PPTX da versão (quem vê a versão pode baixar); base64. Auditado. */
export async function pptxDaVersao(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ nome: string; base64: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const r = await versaoVisivel(a, versaoId);
  if (!r) return { erro: "ebook.erros.naoEncontrado" };
  if (!r.ctx.pode("baixar") && !r.ctx.vendedor) return { erro: "ebook.erros.semPermissao" };
  const { v } = r;
  if (!v.conteudo) return semConteudo;
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ codinome: deal.codinome }).from(deal).where(eq(deal.id, v.dealId)),
  );
  const tr = await tradutor();
  const marca = await marcaParaEmail(a.tenant.id);
  const cor = (marca?.corPrimaria ?? "#1f3a5f").replace("#", "");
  // Logomarca (fundo claro) no canto dos slides de conteúdo, quando o material é do escritório.
  const logo = v.identidade === "tenant" && marca?.logo ? imagemPng(marca.logo, 1.8, 0.55) : null;
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  const capa = pptx.addSlide();
  capa.background = { color: cor };
  capa.addText(tr(`ebook.materiais.${v.material}`).toUpperCase(), {
    x: 0.8,
    y: 2.2,
    w: 11.5,
    h: 0.6,
    fontSize: 18,
    color: "FFFFFF",
    bold: true,
  });
  capa.addText(n?.codinome ?? "", {
    x: 0.8,
    y: 2.9,
    w: 11.5,
    h: 1,
    fontSize: 40,
    color: "FFFFFF",
    bold: true,
  });
  capa.addText(`${a.tenant.nomeExibido} · ${tr("ebook.montar.versaoNoPdf", { numero: String(v.numero) })}`, {
    x: 0.8,
    y: 4.1,
    w: 11.5,
    h: 0.5,
    fontSize: 14,
    color: "FFFFFF",
  });
  for (const s of v.conteudo.secoes) {
    const slide = pptx.addSlide();
    slide.addShape("rect", { x: 0, y: 0, w: 13.33, h: 0.15, fill: { color: cor } });
    if (logo) slide.addImage({ data: logo.data, x: 13.33 - 0.5 - logo.w, y: 0.3, w: logo.w, h: logo.h });
    slide.addText(s.titulo, { x: 0.6, y: 0.4, w: 12, h: 0.8, fontSize: 26, bold: true, color: cor });
    slide.addText(s.texto || "—", {
      x: 0.6,
      y: 1.4,
      w: 12,
      h: 5.6,
      fontSize: 14,
      color: "333333",
      valign: "top",
      fit: "shrink",
    });
  }
  if (v.incluiValuation && v.conteudo.valuationId) {
    const val = (await valuationsDoNegocio(a, v.dealId)).find((x) => x.id === v.conteudo!.valuationId);
    if (val) {
      const mi = (x: number) =>
        `R$ ${(x / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
      const slide = pptx.addSlide();
      slide.addText(tr("ebook.montar.valuationNoPdf"), {
        x: 0.6,
        y: 0.4,
        w: 12,
        h: 0.8,
        fontSize: 26,
        bold: true,
        color: cor,
      });
      slide.addText(
        tr("ebook.montar.valuationLinha", {
          ponderado: mi(val.ponderado),
          minimo: mi(val.faixa.minimo),
          maximo: mi(val.faixa.maximo),
        }),
        { x: 0.6, y: 1.6, w: 12, h: 1, fontSize: 20, color: "333333" },
      );
    }
  }
  const conteudo = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  await auditar(a, "ebook.baixado", "deal", v.dealId, {
    material: v.material,
    numero: v.numero,
    formato: "pptx",
  });
  const nome = `${v.material.replace("_", "-")}-v${v.numero}-${(n?.codinome ?? "projeto").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}.pptx`;
  return { nome, base64: conteudo.toString("base64") };
}

/** Cria (ou renova) o link privado da página web: só versões liberadas e montadas no sistema. */
export async function criarLinkPrivado(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ url: string; expiraEm: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const r = await versaoVisivel(a, versaoId);
  if (!r) return { erro: "ebook.erros.naoEncontrado" };
  if (r.ctx.fechado) return { erro: "ebook.erros.negocioFechado" };
  if (!r.ctx.pode("liberar")) return { erro: "ebook.erros.semPermissao" };
  if (r.v.situacao !== "disponivel") return { erro: "ebook.erros.linkSoLiberada" };
  if (!r.v.conteudo) return semConteudo;
  const token = randomBytes(24).toString("base64url");
  const expiraEm = new Date(Date.now() + DIAS_DO_LINK * 86_400_000);
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(ebookVersao)
      .set({ linkHash: hashDoToken(token), linkExpiraEm: expiraEm })
      .where(eq(ebookVersao.id, versaoId)),
  );
  await auditar(a, "ebook.link_criado", "deal", r.v.dealId, { material: r.v.material, numero: r.v.numero });
  return {
    url: `${protocolo()}://${a.tenant.slug}.${dominio()}/m/${token}`,
    expiraEm: expiraEm.toISOString(),
  };
}

export async function revogarLinkPrivado(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const r = await versaoVisivel(a, versaoId);
  if (!r) return { erro: "ebook.erros.naoEncontrado" };
  if (!r.ctx.pode("liberar")) return { erro: "ebook.erros.semPermissao" };
  await comTenant(a.tenant.id, (tx) =>
    tx.update(ebookVersao).set({ linkHash: null, linkExpiraEm: null }).where(eq(ebookVersao.id, versaoId)),
  );
  await auditar(a, "ebook.link_revogado", "deal", r.v.dealId, { material: r.v.material, numero: r.v.numero });
  return { ok: true };
}

export type MaterialPublico = {
  material: string;
  codinome: string;
  numero: number;
  escritorio: string;
  secoes: { titulo: string; texto: string }[];
  expiraEm: string;
};

/** Página pública do link privado (sem login): só com token válido, no endereço do tenant. */
export async function materialPorLink(slug: string, token: string): Promise<MaterialPublico | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [t] = await banco()
    .select({ id: tenant.id, nome: tenant.nome, nomeExibicao: tenant.nomeExibicao })
    .from(tenant)
    .where(eq(tenant.slug, slug));
  if (!t) return null;
  const [v] = await comTenant(t.id, (tx) =>
    tx
      .select({ v: ebookVersao, codinome: deal.codinome })
      .from(ebookVersao)
      .innerJoin(deal, eq(deal.id, ebookVersao.dealId))
      .where(
        and(
          eq(ebookVersao.linkHash, hashDoToken(token)),
          gt(ebookVersao.linkExpiraEm, new Date()),
          eq(ebookVersao.situacao, "disponivel"),
        ),
      ),
  );
  if (!v?.v.conteudo || !v.v.linkExpiraEm) return null;
  await comTenant(t.id, (tx) =>
    tx.insert(eventoAuditoria).values({
      tenantId: t.id,
      tipo: "ebook.link_aberto",
      atorId: null,
      alvoTipo: "deal",
      alvoId: v.v.dealId,
      detalhes: { material: v.v.material, numero: v.v.numero },
    }),
  );
  return {
    material: v.v.material,
    codinome: v.codinome,
    numero: v.v.numero,
    escritorio: t.nomeExibicao || t.nome,
    secoes: v.v.conteudo.secoes,
    expiraEm: v.v.linkExpiraEm.toISOString(),
  };
}

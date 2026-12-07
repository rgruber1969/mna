import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import { notaInterna, participacaoDeal, pessoa, usuario } from "@/server/db/esquema";
import { exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { auditar } from "./empresas";
import { compradoraDaEmpresa, ladoDaParticipacao, negocioFechado, visaoDoNegocio } from "./negocios";

/**
 * Notas internas do negócio (V2, "áreas restritas"): cada nota é do lado de
 * quem a criou (vendedor ou a equipe de uma compradora) e só esse lado a vê;
 * restrita, só as pessoas escolhidas desse lado. Quem criou e os
 * administradores sempre veem; editam e excluem só eles. Auditado, sem o texto.
 */

type Resultado = { ok: true; id?: string } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;

export type NotaNaTela = {
  id: string;
  titulo: string;
  texto: string;
  restrita: boolean;
  pessoas: string[];
  autor: string | null;
  atualizadoEm: string;
  podeEditar: boolean;
};

/** O lado da pessoa no negócio (null se não participa e não é administrador). */
async function meuLado(a: AcessoTenant, dealId: string) {
  if (!uuidValido(dealId)) return null;
  const { visao } = await visaoDoNegocio(a, dealId).catch(() => ({ visao: null }));
  if (!visao || (!visao.participa && !a.administrador)) return null;
  if (visao.lados.has("vendedor") || (a.administrador && !visao.lados.size))
    return { lado: "vendedor" as const, compradoraId: null };
  const compradoraId = [...visao.minhasCompradoras][0] ?? null;
  return compradoraId ? { lado: "comprador" as const, compradoraId } : null;
}

export async function notasDoNegocio(
  acesso: Acesso | null,
  dealId: string,
): Promise<{
  notas: NotaNaTela[];
  pessoasDoLado: { id: string; nome: string }[];
  podeCriar: boolean;
} | null> {
  const a = exigirTenant(acesso);
  const lado = await meuLado(a, dealId);
  if (!lado) return null;
  const [linhas, participantes, { empresas }] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ n: notaInterna, autor: usuario.name })
        .from(notaInterna)
        .leftJoin(usuario, eq(usuario.id, notaInterna.criadoPor))
        .where(eq(notaInterna.dealId, dealId))
        .orderBy(desc(notaInterna.atualizadoEm)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          usuarioId: pessoa.usuarioId,
          nome: pessoa.nome,
          empresaId: participacaoDeal.empresaId,
          lado: participacaoDeal.lado,
        })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .where(and(eq(participacaoDeal.dealId, dealId), sql`${pessoa.usuarioId} is not null`)),
    ),
    visaoDoNegocio(a, dealId),
  ]);
  const doMeuLado = (p: (typeof participantes)[number]) => {
    const l = ladoDaParticipacao(empresas, p);
    return lado.lado === "vendedor"
      ? l === "vendedor"
      : l === "comprador" && compradoraDaEmpresa(empresas, p.empresaId) === lado.compradoraId;
  };
  const pessoasDoLado = [
    ...new Map(
      participantes.filter(doMeuLado).map((p) => [p.usuarioId!, { id: p.usuarioId!, nome: p.nome }]),
    ).values(),
  ];
  const fechado = Boolean(await negocioFechado(a, dealId));
  const ve = (n: typeof notaInterna.$inferSelect) =>
    a.administrador ||
    n.criadoPor === a.usuario.id ||
    (n.lado === lado.lado &&
      (n.lado === "vendedor" || n.compradoraId === lado.compradoraId) &&
      (!n.restrita || n.pessoas.includes(a.usuario.id)));
  return {
    notas: linhas
      .filter(({ n }) => ve(n))
      .map(({ n, autor }) => ({
        id: n.id,
        titulo: n.titulo,
        texto: n.texto,
        restrita: n.restrita,
        pessoas: n.pessoas,
        autor,
        atualizadoEm: n.atualizadoEm.toISOString(),
        podeEditar: !fechado && (a.administrador || n.criadoPor === a.usuario.id),
      })),
    pessoasDoLado,
    podeCriar: !fechado,
  };
}

const Dados = z.object({
  titulo: z.string().trim().min(2, "notas.erros.titulo").max(160, "notas.erros.titulo"),
  texto: z.string().trim().min(1, "notas.erros.texto").max(20000, "notas.erros.texto"),
  restrita: z.boolean(),
  pessoas: z.array(z.string()).max(100),
});

export async function salvarNota(
  acesso: Acesso | null,
  dealId: string,
  id: string | null,
  dados: z.input<typeof Dados>,
): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const lado = await meuLado(a, dealId);
  if (!lado) return { erro: "notas.erros.semAcesso" };
  if (await negocioFechado(a, dealId)) return { erro: "negocios.erros.negocioFechado" };
  const d = Dados.safeParse(dados);
  if (!d.success) return { erro: d.error.issues[0]?.message ?? "notas.erros.titulo" };
  const pessoas = d.data.restrita ? [...new Set(d.data.pessoas.filter(uuidValido))] : [];
  if (id) {
    if (!uuidValido(id)) return { erro: "notas.erros.naoEncontrada" };
    const [n] = await comTenant(a.tenant.id, (tx) =>
      tx
        .select()
        .from(notaInterna)
        .where(and(eq(notaInterna.id, id), eq(notaInterna.dealId, dealId))),
    );
    if (!n) return { erro: "notas.erros.naoEncontrada" };
    if (!a.administrador && n.criadoPor !== a.usuario.id) return { erro: "notas.erros.soQuemCriou" };
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(notaInterna)
        .set({
          titulo: d.data.titulo,
          texto: d.data.texto,
          restrita: d.data.restrita,
          pessoas,
          atualizadoEm: new Date(),
        })
        .where(eq(notaInterna.id, id)),
    );
    await auditar(a, "nota_interna.editada", "deal", dealId, { restrita: d.data.restrita });
    return { ok: true, id };
  }
  const [nova] = await comTenant(a.tenant.id, (tx) =>
    tx
      .insert(notaInterna)
      .values({
        tenantId: a.tenant.id,
        dealId,
        titulo: d.data.titulo,
        texto: d.data.texto,
        lado: lado.lado,
        compradoraId: lado.compradoraId,
        restrita: d.data.restrita,
        pessoas,
        criadoPor: a.usuario.id,
      })
      .returning({ id: notaInterna.id }),
  );
  await auditar(a, "nota_interna.criada", "deal", dealId, { restrita: d.data.restrita });
  return { ok: true, id: nova.id };
}

export async function excluirNota(acesso: Acesso | null, dealId: string, id: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  if (!uuidValido(id) || !uuidValido(dealId)) return { erro: "notas.erros.naoEncontrada" };
  const [n] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select()
      .from(notaInterna)
      .where(and(eq(notaInterna.id, id), eq(notaInterna.dealId, dealId))),
  );
  if (!n) return { erro: "notas.erros.naoEncontrada" };
  if (!a.administrador && n.criadoPor !== a.usuario.id) return { erro: "notas.erros.soQuemCriou" };
  if (await negocioFechado(a, dealId)) return { erro: "negocios.erros.negocioFechado" };
  await comTenant(a.tenant.id, (tx) => tx.delete(notaInterna).where(eq(notaInterna.id, id)));
  await auditar(a, "nota_interna.excluida", "deal", dealId, {});
  return { ok: true };
}

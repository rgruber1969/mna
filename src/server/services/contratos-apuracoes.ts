import { and, desc, eq } from "drizzle-orm";
import { previaDoEmail, type PreviaDoEmail } from "@/server/email/previa";
import { CATALOGO_DE_EMAILS } from "@/server/email/catalogo";
import { z } from "zod";
import { valorDaApuracao } from "@/config/apuracao-variavel";
import { hojeNoBrasil } from "@/config/prazos";
import { lerNumero } from "@/config/ofertas";
import type { ErroDeServico } from "@/i18n/servidor";
import { tradutor } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import { contrato, contratoApuracao, contratoParte, empresa, usuario } from "@/server/db/esquema";
import { enviarEmail } from "@/server/email/enviar";
import { montarEmail } from "@/server/email/modelo";
import { urlDaArea } from "@/server/enderecos";
import { exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { linhaVisivel } from "./contratos";
import { auditar } from "./empresas";
import { marcaParaEmail } from "./marca";
import { notificar } from "./notificacoes";

/**
 * Apurações mensais dos honorários variáveis do contrato (dominio.md,
 * "Contrato de serviço"). Quem pode editar o contrato lança, por competência
 * (AAAA-MM), as horas ou a base do mês; o valor sai da regra do contrato,
 * limitado ao teto mensal. Uma apuração por competência: lançar de novo
 * substitui (com auditoria). Cada lançamento avisa o financeiro das
 * contratadas por e-mail; sem e-mail do financeiro (ou se o envio falhar),
 * avisa por notificação interna quem criou o contrato.
 */

export type Apuracao = {
  id: string;
  competencia: string;
  horas: string | null;
  base: string | null;
  valorCalculado: string;
  valorFinal: string;
  tetoAplicado: boolean;
  observacao: string | null;
  lancadoPor: string | null;
  financeiroAvisadoEm: string | null;
  atualizadoEm: string;
};

export type ApuracoesDoContrato = {
  criterio: "horas" | "percentual" | "outro";
  podeLancar: boolean;
  /** Soma dos valores finais lançados. */
  total: string;
  itens: Apuracao[];
};

export type ResultadoDoLancamento = {
  valorFinal: string;
  tetoAplicado: boolean;
  substituiu: boolean;
  aviso: "email" | "interno";
};

const Entrada = z.object({
  competencia: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "contratos.apuracoes.erros.competenciaInvalida"),
  horas: z.string().trim().default(""),
  base: z.string().trim().default(""),
  observacao: z.string().trim().max(2000, "contratos.apuracoes.erros.observacaoLonga").default(""),
});
export type EntradaDeApuracao = z.input<typeof Entrada>;

const numero = (v: string, maximo: number) => {
  const n = lerNumero(v);
  return n !== null && /^\d+(\.\d{1,2})?$/.test(n) && Number(n) <= maximo ? Number(n) : null;
};

const moeda = (v: number | string) =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const mesAno = (c: string) => `${c.slice(5)}/${c.slice(0, 4)}`;

/** Apurações do contrato (para quem vê o contrato), da competência mais recente para a mais antiga. */
export async function listarApuracoes(
  acesso: Acesso | null,
  id: string,
): Promise<ApuracoesDoContrato | null> {
  const a = exigirTenant(acesso);
  const v = await linhaVisivel(a, id);
  if (!v?.c.honorarioVariavel || !v.c.variavelCriterio) return null;
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ x: contratoApuracao, por: usuario.name })
      .from(contratoApuracao)
      .leftJoin(usuario, eq(usuario.id, contratoApuracao.lancadoPor))
      .where(eq(contratoApuracao.contratoId, id))
      .orderBy(desc(contratoApuracao.competencia)),
  );
  const total = linhas.reduce((s, l) => s + Number(l.x.valorFinal), 0);
  return {
    criterio: v.c.variavelCriterio,
    podeLancar: v.pode.editar,
    total: (Math.round(total * 100) / 100).toFixed(2),
    itens: linhas.map(({ x, por }) => ({
      id: x.id,
      competencia: x.competencia,
      horas: x.horas,
      base: x.base,
      valorCalculado: x.valorCalculado,
      valorFinal: x.valorFinal,
      tetoAplicado: x.tetoAplicado,
      observacao: x.observacao,
      lancadoPor: por,
      financeiroAvisadoEm: x.financeiroAvisadoEm?.toISOString() ?? null,
      atualizadoEm: x.atualizadoEm.toISOString(),
    })),
  };
}

/** Confere a entrada e calcula o valor (usado no lançamento e na prévia do e-mail). */
async function calcularApuracao(a: AcessoTenant, id: string, entrada: EntradaDeApuracao) {
  const v = await linhaVisivel(a, id);
  if (!v) return { erro: "contratos.erros.naoEncontrado" };
  if (!v.pode.editar) return { erro: "erros.acessoNegado" };
  const c = v.c;
  if (!c.honorarioVariavel || !c.variavelCriterio) return { erro: "contratos.apuracoes.erros.semVariavel" };
  const p = Entrada.safeParse(entrada);
  if (!p.success) return { erro: p.error.issues[0].message };
  const d = p.data;
  if (d.competencia > hojeNoBrasil().slice(0, 7))
    return { erro: "contratos.apuracoes.erros.competenciaFutura" };
  const porHoras = c.variavelCriterio === "horas";
  const horas = porHoras ? numero(d.horas, 100000) : null;
  const base = porHoras ? null : numero(d.base, 1e15);
  if (porHoras && horas === null) return { erro: "contratos.apuracoes.erros.horasInvalidas" };
  if (!porHoras && base === null) return { erro: "contratos.apuracoes.erros.baseInvalida" };
  const r = valorDaApuracao(c, { horas, base });
  if (!r) return { erro: "contratos.apuracoes.erros.semVariavel" };
  return { c, d, r, horas, base };
}

/** Prévia do e-mail ao financeiro com os valores digitados, sem lançar nem enviar nada. */
export async function previaDaApuracao(
  acesso: Acesso | null,
  id: string,
  entrada: EntradaDeApuracao,
): Promise<PreviaDoEmail | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await calcularApuracao(a, id, entrada);
  if (x.erro !== undefined) return { erro: x.erro };
  const [existente] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: contratoApuracao.id })
      .from(contratoApuracao)
      .where(and(eq(contratoApuracao.contratoId, id), eq(contratoApuracao.competencia, x.d.competencia))),
  );
  const m = await montarAvisoDaApuracao(a, x.c, x.d.competencia, x.r, Boolean(existente));
  const tr = await tradutor();
  return previaDoEmail({
    para: m.destinos.length ? m.destinos : [tr("emails.previa.semFinanceiro")],
    conteudo: m.conteudo,
    marca: m.marca,
  });
}

/** Lança (ou substitui) a apuração de uma competência e avisa o financeiro. */
export async function lancarApuracao(
  acesso: Acesso | null,
  id: string,
  entrada: EntradaDeApuracao,
): Promise<ResultadoDoLancamento | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await calcularApuracao(a, id, entrada);
  if (x.erro !== undefined) return { erro: x.erro };
  const { c, d, r, horas, base } = x;

  const valores = {
    horas: horas === null ? null : horas.toFixed(2),
    base: base === null ? null : base.toFixed(2),
    valorCalculado: r.calculado.toFixed(2),
    valorFinal: r.final.toFixed(2),
    tetoAplicado: r.tetoAplicado,
    observacao: d.observacao || null,
    lancadoPor: a.usuario.id,
    financeiroAvisadoEm: null,
    atualizadoEm: new Date(),
  };
  const substituiu = await comTenant(a.tenant.id, async (tx) => {
    const [existente] = await tx
      .select({ id: contratoApuracao.id })
      .from(contratoApuracao)
      .where(and(eq(contratoApuracao.contratoId, id), eq(contratoApuracao.competencia, d.competencia)));
    if (existente) {
      await tx.update(contratoApuracao).set(valores).where(eq(contratoApuracao.id, existente.id));
      return true;
    }
    await tx
      .insert(contratoApuracao)
      .values({ tenantId: a.tenant.id, contratoId: id, competencia: d.competencia, ...valores });
    return false;
  });
  await auditar(
    a,
    substituiu ? "contrato.apuracao_substituida" : "contrato.apuracao_lancada",
    "contrato",
    id,
    {
      competencia: d.competencia,
      valorFinal: valores.valorFinal,
      tetoAplicado: r.tetoAplicado,
    },
  );

  const aviso = await avisar(a, c, d.competencia, r, substituiu);
  return { valorFinal: valores.valorFinal, tetoAplicado: r.tetoAplicado, substituiu, aviso };
}

/** Destinatários (financeiro das contratadas) e conteúdo do e-mail da apuração. */
async function montarAvisoDaApuracao(
  a: AcessoTenant,
  c: typeof contrato.$inferSelect,
  competencia: string,
  r: { calculado: number; final: number; tetoAplicado: boolean },
  substituiu: boolean,
) {
  const partes = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ papel: contratoParte.papel, email: empresa.emailFinanceiro })
      .from(contratoParte)
      .innerJoin(empresa, eq(empresa.id, contratoParte.empresaId))
      .where(eq(contratoParte.contratoId, c.id)),
  );
  const destinos = [
    ...new Set(
      partes.filter((p) => p.papel === "contratada" && p.email).map((p) => p.email!.trim().toLowerCase()),
    ),
  ];
  const [tr, marca] = await Promise.all([tradutor(), marcaParaEmail(a.tenant.id)]);
  const conteudo = CATALOGO_DE_EMAILS.apuracao.montar(tr, {
    autor: a.usuario.nome,
    titulo: c.titulo,
    mes: mesAno(competencia),
    valor: moeda(r.final),
    substituiu,
    teto: r.tetoAplicado ? { calculado: moeda(r.calculado), teto: moeda(c.variavelTeto ?? 0) } : null,
    url: urlDaArea({ tipo: "tenant", slug: a.tenant.slug }, `/contratos/${c.id}`),
  });
  return { destinos, conteudo, marca };
}

/** E-mail ao financeiro das contratadas; sem e-mail (ou se falhar), notificação a quem criou o contrato. */
async function avisar(
  a: AcessoTenant,
  c: typeof contrato.$inferSelect,
  competencia: string,
  r: { calculado: number; final: number; tetoAplicado: boolean },
  substituiu: boolean,
): Promise<"email" | "interno"> {
  const { destinos, conteudo, marca } = await montarAvisoDaApuracao(a, c, competencia, r, substituiu);
  let enviados = 0;
  if (destinos.length > 0) {
    for (const para of destinos) {
      try {
        await enviarEmail(montarEmail({ para, ...conteudo, marca }));
        enviados++;
      } catch {
        // Sem log do destinatário nem do conteúdo (ADR-0007).
      }
    }
  }
  if (enviados > 0) {
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(contratoApuracao)
        .set({ financeiroAvisadoEm: new Date() })
        .where(and(eq(contratoApuracao.contratoId, c.id), eq(contratoApuracao.competencia, competencia))),
    );
    await auditar(a, "contrato.apuracao_financeiro_avisado", "contrato", c.id, { competencia, enviados });
    return "email";
  }
  await comTenant(a.tenant.id, (tx) =>
    notificar(
      tx,
      a.tenant.id,
      c.criadoPor ?? a.usuario.id,
      "contrato_apuracao",
      { contrato: c.titulo, mes: mesAno(competencia), valor: moeda(r.final) },
      `/contratos/${c.id}`,
    ),
  );
  return "interno";
}

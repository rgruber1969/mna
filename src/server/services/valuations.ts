import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { totalNominal, valorPresente } from "@/config/ofertas";
import {
  METODOS,
  ponteDoValuation,
  resultadoDoValuation,
  valuationEmBranco,
  visaoDoComprador,
  waccEfetivo,
  type DadosDoValuation,
  type ResultadoDoValuation,
} from "@/config/valuation";
import { pdfDeTexto } from "@/server/arquivos/pdf-simples";
import { aplicarImportacao, lerPlanilhaDoValuation, planilhaModeloDoValuation } from "./valuation-planilha";
import { planilhaComAbas } from "@/server/arquivos/planilha-simples";
import { comTenant } from "@/server/db/cliente";
import {
  perfil,
  perfilUsuario,
  usuario,
  valuation,
  valuationAcesso,
  valuationVersao,
  vinculoTenant,
} from "@/server/db/esquema";
import type { Acesso, AcessoTenant } from "./acesso";
import { auditar } from "./empresas";
import { paginaDeNegocios } from "./negocios";
import { ofertasDoNegocio } from "./ofertas";
import { exigirPermissao, pode, registrarSeExistir } from "./permissoes/verificador";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";

/**
 * Valuations reais (V2, 2026-11-29; dominio.md, "Valuation"): avulsos ou
 * ligados a um negócio, com os 5 métodos, ponderação, cenários,
 * sensibilidade, WACC (digitado ou por componentes), ponte EV → equity, visão
 * do comprador, comparação com as ofertas do negócio (nominal e valor
 * presente), versões, aprovação e saídas em PDF e Excel.
 * Quem vê: quem criou, a lista de acesso que ele define (usuários e perfis) e
 * os administradores (auditado). Permissões do menu "Valuations": ver, criar,
 * editar (também grava versão e aprova), excluir e baixar. Ligar a um negócio
 * não amplia a visibilidade.
 */

type Resultado = { ok: true; id?: string } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;
const naoEncontrado = { erro: "valuation.erros.naoEncontrado" } as const;

export type ValuationNaLista = {
  id: string;
  titulo: string;
  empresa: string;
  negocio: string | null;
  dataBase: string;
  ponderado: number;
  faixa: { minimo: number; maximo: number };
  versaoAtual: number;
  situacao: "rascunho" | "aprovado";
  criadoPor: string | null;
  /** "Valuations × excluir" e quem criou (ou administrador): mostra "Remover" na linha. */
  podeExcluir: boolean;
};

/** Filtro do que a pessoa vê (administrador: tudo). */
async function filtroVisivel(a: AcessoTenant) {
  if (a.administrador) return undefined;
  const meusPerfis = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: perfilUsuario.perfilId })
      .from(perfilUsuario)
      .where(eq(perfilUsuario.usuarioId, a.usuario.id)),
  );
  const ids = meusPerfis.map((p) => p.id);
  const comAcesso = sql`exists (select 1 from ${valuationAcesso} va where va.valuation_id = ${valuation.id} and (va.usuario_id = ${a.usuario.id}${
    ids.length ? sql` or va.perfil_id in ${ids}` : sql``
  }))`;
  return or(eq(valuation.criadoPor, a.usuario.id), comAcesso);
}

async function linhaVisivel(a: AcessoTenant, id: string) {
  if (!uuidValido(id)) return null;
  const filtro = await filtroVisivel(a);
  const [v] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select()
      .from(valuation)
      .where(and(eq(valuation.id, id), filtro)),
  );
  if (!v) await registrarSeExistir(a, { tabela: valuation, id: valuation.id }, id, "valuations");
  return v ?? null;
}

const dadosDe = (v: { dados: Record<string, unknown> }) => v.dados as unknown as DadosDoValuation;

export async function listarValuations(acesso: Acesso | null): Promise<{
  valuations: ValuationNaLista[];
  podeCriar: boolean;
  negocios: { id: string; nome: string }[];
}> {
  const a = await exigirPermissao(acesso, "valuations", "ver");
  const filtro = await filtroVisivel(a);
  const [linhas, pagina] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ v: valuation, criadoPor: usuario.name })
        .from(valuation)
        .leftJoin(usuario, eq(usuario.id, valuation.criadoPor))
        .where(filtro)
        .orderBy(desc(valuation.atualizadoEm)),
    ),
    paginaDeNegocios(a, {}, { pagina: 1, porPagina: 100, ordem: "numero", direcao: "desc" }).catch(
      () => null,
    ),
  ]);
  const negocios = (pagina?.itens ?? []).map((n) => ({ id: n.id, nome: n.nome }));
  const nomeDo = new Map(negocios.map((n) => [n.id, n.nome]));
  const podeExcluir = await pode(a, "valuations", "excluir");
  return {
    valuations: linhas.map(({ v, criadoPor }) => {
      const d = dadosDe(v);
      return {
        id: v.id,
        titulo: v.titulo,
        empresa: d.empresa,
        negocio: v.dealId ? (nomeDo.get(v.dealId) ?? null) : null,
        dataBase: d.dataBase,
        ponderado: resultadoDoValuation(d).ponderado,
        faixa: d.faixa,
        versaoAtual: v.versaoAtual,
        situacao: v.situacao,
        criadoPor,
        podeExcluir: podeExcluir && (a.administrador || v.criadoPor === a.usuario.id),
      };
    }),
    podeCriar: await pode(a, "valuations", "criar"),
    negocios,
  };
}

/** Valuations ligados ao negócio que a pessoa vê (para puxar números no e-book). */
export async function valuationsDoNegocio(
  a: AcessoTenant,
  dealId: string,
): Promise<{ id: string; titulo: string; ponderado: number; faixa: { minimo: number; maximo: number } }[]> {
  if (!uuidValido(dealId) || !(await pode(a, "valuations", "ver"))) return [];
  const filtro = await filtroVisivel(a);
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select()
      .from(valuation)
      .where(and(eq(valuation.dealId, dealId), filtro)),
  );
  return linhas.map((v) => {
    const d = dadosDe(v);
    return { id: v.id, titulo: v.titulo, ponderado: resultadoDoValuation(d).ponderado, faixa: d.faixa };
  });
}

const Novo = z.object({
  titulo: z.string().trim().min(2, "valuation.erros.titulo").max(160, "valuation.erros.titulo"),
  empresa: z.string().trim().min(2, "valuation.erros.empresa").max(200, "valuation.erros.empresa"),
  dealId: z.string().transform((v) => (v && uuidValido(v) ? v : null)),
});

/** Cria em branco (DRE de 3 anos até o ano passado, projeção de 5). */
export async function criarValuation(acesso: Acesso | null, dados: z.input<typeof Novo>): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "criar");
  const d = Novo.safeParse(dados);
  if (!d.success) return { erro: d.error.issues[0]?.message ?? "valuation.erros.dados" };
  if (d.data.dealId) {
    const negocios = await paginaDeNegocios(
      a,
      {},
      { pagina: 1, porPagina: 100, ordem: "numero", direcao: "desc" },
    );
    if (!negocios.itens.some((n) => n.id === d.data.dealId)) return { erro: "valuation.erros.negocio" };
  }
  const ano = new Date().getFullYear() - 1;
  const [novo] = await comTenant(a.tenant.id, (tx) =>
    tx
      .insert(valuation)
      .values({
        tenantId: a.tenant.id,
        titulo: d.data.titulo,
        dealId: d.data.dealId,
        dados: valuationEmBranco(d.data.titulo, d.data.empresa, ano) as unknown as Record<string, unknown>,
        criadoPor: a.usuario.id,
      })
      .returning({ id: valuation.id }),
  );
  await auditar(a, "valuation.criado", "valuation", novo.id, { titulo: d.data.titulo });
  return { ok: true, id: novo.id };
}

export type OfertaComparada = {
  id: string;
  compradora: string;
  rodada: number;
  data: string;
  total: number;
  presente: number;
};

export type TelaDoValuationReal = {
  id: string;
  titulo: string;
  dealId: string | null;
  negocio: string | null;
  dados: DadosDoValuation;
  resultado: ResultadoDoValuation;
  wacc: number;
  ponte: ReturnType<typeof ponteDoValuation>;
  comprador: ReturnType<typeof visaoDoComprador>;
  /** Ofertas do negócio ligado, que a pessoa vê: nominal e valor presente pelo WACC. */
  ofertas: OfertaComparada[];
  versoes: { numero: number; comentario: string | null; criadoPor: string | null; criadoEm: Date }[];
  versaoAtual: number;
  situacao: "rascunho" | "aprovado";
  aprovadoPor: string | null;
  acesso: { usuarios: string[]; perfis: string[] };
  opcoesDeAcesso: { usuarios: { id: string; nome: string }[]; perfis: { id: string; nome: string }[] };
  podeEditar: boolean;
  podeExcluir: boolean;
  podeBaixar: boolean;
  /** Só quem criou (ou administrador) define quem vê. */
  podeDefinirAcesso: boolean;
};

export async function obterValuation(acesso: Acesso | null, id: string): Promise<TelaDoValuationReal | null> {
  const a = await exigirPermissao(acesso, "valuations", "ver");
  const v = await linhaVisivel(a, id);
  if (!v) return null;
  const dados = dadosDe(v);
  const resultado = resultadoDoValuation(dados);
  const wacc = waccEfetivo(dados);
  const [versoes, lista, usuarios, perfis, aprovador, oferecidas, nomeDoNegocio] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          numero: valuationVersao.numero,
          comentario: valuationVersao.comentario,
          criadoPor: usuario.name,
          criadoEm: valuationVersao.criadoEm,
        })
        .from(valuationVersao)
        .leftJoin(usuario, eq(usuario.id, valuationVersao.criadoPor))
        .where(eq(valuationVersao.valuationId, v.id))
        .orderBy(desc(valuationVersao.numero)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx.select().from(valuationAcesso).where(eq(valuationAcesso.valuationId, v.id)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ id: usuario.id, nome: usuario.name })
        .from(vinculoTenant)
        .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
        .where(eq(vinculoTenant.situacao, "ativo")),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx.select({ id: perfil.id, nome: perfil.nome }).from(perfil).where(eq(perfil.camada, "tenant")),
    ),
    v.aprovadoPor
      ? comTenant(a.tenant.id, (tx) =>
          tx.select({ nome: usuario.name }).from(usuario).where(eq(usuario.id, v.aprovadoPor!)),
        )
      : Promise.resolve([]),
    v.dealId ? ofertasDoNegocio(a, v.dealId).catch(() => null) : Promise.resolve(null),
    v.dealId
      ? paginaDeNegocios(a, {}, { pagina: 1, porPagina: 100, ordem: "numero", direcao: "desc" })
          .then((p) => p.itens.find((n) => n.id === v.dealId)?.nome ?? null)
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  await auditar(a, "valuation.visualizado", "valuation", v.id, { titulo: v.titulo });
  const [podeEditar, podeExcluir, podeBaixar] = await Promise.all([
    pode(a, "valuations", "editar"),
    pode(a, "valuations", "excluir"),
    pode(a, "valuations", "baixar"),
  ]);
  const dono = a.administrador || v.criadoPor === a.usuario.id;
  return {
    id: v.id,
    titulo: v.titulo,
    dealId: v.dealId,
    negocio: nomeDoNegocio,
    dados,
    resultado,
    wacc,
    ponte: ponteDoValuation(dados),
    comprador: visaoDoComprador(dados, resultado.ponderado),
    ofertas: (oferecidas?.ofertas ?? []).map((o) => ({
      id: o.id,
      compradora: o.compradora,
      rodada: o.rodada,
      data: o.data,
      total: totalNominal(o),
      presente: valorPresente(o, wacc),
    })),
    versoes,
    versaoAtual: v.versaoAtual,
    situacao: v.situacao,
    aprovadoPor: aprovador[0]?.nome ?? null,
    acesso: {
      usuarios: lista.filter((x) => x.usuarioId).map((x) => x.usuarioId!),
      perfis: lista.filter((x) => x.perfilId).map((x) => x.perfilId!),
    },
    opcoesDeAcesso: { usuarios, perfis },
    podeEditar,
    podeExcluir: podeExcluir && dono,
    podeBaixar,
    podeDefinirAcesso: dono,
  };
}

const num = z.coerce.number().finite();
const Dados = z.object({
  titulo: z.string().trim().min(2).max(160),
  empresa: z.string().trim().min(2).max(200),
  dataBase: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  versao: num,
  dre: z.array(z.object({ ano: num, receita: num, ebitda: num, lucroLiquido: num })).length(3),
  projecao: z
    .array(z.object({ ano: num, crescimento: num, margemEbitda: num }))
    .min(1)
    .max(10),
  conversaoDeCaixa: num.min(0).max(1),
  wacc: num.min(0).max(100),
  crescimentoPerpetuo: num.min(-10).max(20),
  dividaLiquida: num,
  contingencias: num,
  regimeTributario: z.string().max(80),
  receitaRecorrenteAnual: num,
  patrimonioLiquidoAjustado: num,
  multiplos: z.object({ evEbitda: num, evReceita: num, evArr: num }),
  transacoes: z.array(z.object({ alvo: z.string().max(160), ano: num, evEbitda: num })).max(50),
  regraDeBolso: num,
  pesos: z.object(
    Object.fromEntries(METODOS.map((m) => [m, num.min(0).max(100)])) as Record<
      (typeof METODOS)[number],
      typeof num
    >,
  ),
  cenarios: z.object({
    pessimista: z.object({ crescimento: num, margem: num }),
    base: z.object({ crescimento: num, margem: num }),
    otimista: z.object({ crescimento: num, margem: num }),
  }),
  faixa: z.object({ minimo: num, maximo: num }),
  tese: z.object({
    setor: z.string().max(200),
    ebitda: z.string().max(200),
    faturamento: z.string().max(200),
    fontes: z.array(z.string().max(300)).max(20),
  }),
  vendedoras: z.array(z.object({ nome: z.string().max(200), percentual: num.min(0).max(100) })).max(20),
  criterioRateio: z.string().max(300),
  ajusteCapitalDeGiro: num.optional(),
  waccComponentes: z
    .object({
      usar: z.boolean(),
      taxaLivreDeRisco: num,
      beta: num,
      premioDeMercado: num,
      riscoPais: num,
      premioEspecifico: num,
      custoDaDivida: num,
      aliquota: num.min(0).max(100),
      pesoDaDivida: num.min(0).max(100),
    })
    .optional(),
  comprador: z
    .object({
      ativo: z.boolean(),
      sinergiasAnuais: num,
      anosDeSinergia: num.int().min(0).max(30),
      custosDeIntegracao: num,
      tirAlvo: num.min(0).max(200),
      prazoDeRetorno: num.min(0).max(50),
      capitalProprio: num.min(0).max(100),
      custoDoFinanciamento: num.min(0).max(100),
    })
    .optional(),
});

/** Grava os números. Voltar a editar um valuation aprovado o devolve a rascunho. */
export async function salvarValuation(acesso: Acesso | null, id: string, dados: unknown): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "editar");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  const d = Dados.safeParse(dados);
  if (!d.success) return { erro: "valuation.erros.dados" };
  const soma = METODOS.reduce((s, m) => s + d.data.pesos[m], 0);
  if (Math.abs(soma - 100) > 0.01) return { erro: "valuation.erros.pesos" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(valuation)
      .set({
        titulo: d.data.titulo,
        dados: d.data as unknown as Record<string, unknown>,
        situacao: "rascunho",
        aprovadoPor: null,
        aprovadoEm: null,
        atualizadoEm: new Date(),
      })
      .where(eq(valuation.id, v.id)),
  );
  await auditar(a, "valuation.editado", "valuation", v.id, { titulo: d.data.titulo });
  return { ok: true, id: v.id };
}

const Pesos = z.object(
  Object.fromEntries(METODOS.map((m) => [m, num.min(0).max(100)])) as Record<
    (typeof METODOS)[number],
    typeof num
  >,
);

/**
 * Grava só os pesos dos métodos (aba Métodos e ponderação): cada um de 0 a
 * 100 e a soma sempre 100%. Como nos números, volta o valuation a rascunho.
 */
export async function salvarPesosDoValuation(
  acesso: Acesso | null,
  id: string,
  pesos: unknown,
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "editar");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  const p = Pesos.safeParse(pesos);
  if (!p.success) return { erro: "valuation.erros.pesoInvalido" };
  const soma = METODOS.reduce((s, m) => s + p.data[m], 0);
  if (Math.abs(soma - 100) > 0.01) return { erro: "valuation.erros.pesos" };
  const anteriores = dadosDe(v).pesos;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(valuation)
      .set({
        dados: { ...v.dados, pesos: p.data },
        situacao: "rascunho",
        aprovadoPor: null,
        aprovadoEm: null,
        atualizadoEm: new Date(),
      })
      .where(eq(valuation.id, v.id)),
  );
  const resumo = (x: Record<string, number>) => METODOS.map((m) => `${m} ${x[m] ?? 0}`).join(", ");
  await auditar(a, "valuation.pesos_editados", "valuation", v.id, {
    antes: resumo(anteriores),
    depois: resumo(p.data),
  });
  return { ok: true, id: v.id };
}

/** Grava uma versão (fotografia dos números atuais), com comentário. */
export async function gravarVersaoDoValuation(
  acesso: Acesso | null,
  id: string,
  comentario: string,
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "editar");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  const numero = v.versaoAtual + 1;
  await comTenant(a.tenant.id, async (tx) => {
    await tx.insert(valuationVersao).values({
      tenantId: a.tenant.id,
      valuationId: v.id,
      numero,
      dados: { ...v.dados, versao: numero },
      comentario: comentario.trim().slice(0, 2000) || null,
      criadoPor: a.usuario.id,
    });
    await tx
      .update(valuation)
      .set({ versaoAtual: numero, dados: { ...v.dados, versao: numero }, atualizadoEm: new Date() })
      .where(eq(valuation.id, v.id));
  });
  await auditar(a, "valuation.versao_gravada", "valuation", v.id, { versao: numero });
  return { ok: true };
}

/** Aprova a versão atual (precisa de ao menos uma versão gravada). */
export async function aprovarValuation(acesso: Acesso | null, id: string): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "editar");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  if (v.versaoAtual === 0) return { erro: "valuation.erros.semVersao" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(valuation)
      .set({ situacao: "aprovado", aprovadoPor: a.usuario.id, aprovadoEm: new Date() })
      .where(eq(valuation.id, v.id)),
  );
  await auditar(a, "valuation.aprovado", "valuation", v.id, { versao: v.versaoAtual });
  return { ok: true };
}

/** Quem vê, além de quem criou (só quem criou ou administrador define). */
export async function definirAcessoDoValuation(
  acesso: Acesso | null,
  id: string,
  dados: { usuarios: string[]; perfis: string[] },
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "ver");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  if (!a.administrador && v.criadoPor !== a.usuario.id) return { erro: "valuation.erros.soQuemCriou" };
  const usuarios = [...new Set(dados.usuarios.filter(uuidValido))].slice(0, 200);
  const perfis = [...new Set(dados.perfis.filter(uuidValido))].slice(0, 100);
  await comTenant(a.tenant.id, async (tx) => {
    const validosU = usuarios.length
      ? (
          await tx
            .select({ id: vinculoTenant.usuarioId })
            .from(vinculoTenant)
            .where(and(inArray(vinculoTenant.usuarioId, usuarios), eq(vinculoTenant.situacao, "ativo")))
        ).map((x) => x.id)
      : [];
    const validosP = perfis.length
      ? (
          await tx
            .select({ id: perfil.id })
            .from(perfil)
            .where(and(inArray(perfil.id, perfis), eq(perfil.camada, "tenant")))
        ).map((x) => x.id)
      : [];
    await tx.delete(valuationAcesso).where(eq(valuationAcesso.valuationId, v.id));
    const linhas = [
      ...validosU.map((usuarioId) => ({ tenantId: a.tenant.id, valuationId: v.id, usuarioId })),
      ...validosP.map((perfilId) => ({ tenantId: a.tenant.id, valuationId: v.id, perfilId })),
    ];
    if (linhas.length) await tx.insert(valuationAcesso).values(linhas);
  });
  await auditar(a, "valuation.acesso_definido", "valuation", v.id, {
    usuarios: usuarios.length,
    perfis: perfis.length,
  });
  return { ok: true };
}

export async function excluirValuation(acesso: Acesso | null, id: string): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "valuations", "excluir");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  if (!a.administrador && v.criadoPor !== a.usuario.id) return { erro: "valuation.erros.soQuemCriou" };
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  await comTenant(a.tenant.id, (tx) => tx.delete(valuation).where(eq(valuation.id, v.id)));
  await auditar(a, "valuation.excluido", "valuation", v.id, { titulo: v.titulo });
  return { ok: true };
}

const reais = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (n: number) => `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;

/** Saída em PDF (resumo) ou Excel (premissas, métodos, cenários, ponte e ofertas). Auditada. */
export async function exportarValuation(
  acesso: Acesso | null,
  id: string,
  formato: "pdf" | "xlsx",
): Promise<{ nome: string; tipo: string; conteudo: Uint8Array } | null> {
  const a = await exigirPermissao(acesso, "valuations", "baixar");
  const t = await obterValuation(a, id);
  if (!t) return null;
  const { dados: d, resultado: r, ponte } = t;
  const nomeBase = d.titulo.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "valuation";
  // Só os métodos com peso entram no comparativo (os zerados ficam fora do PDF e do Excel).
  // Método sem dados (null) sai como "sem dados" e fica fora do ponderado (peso usado 0).
  const metodos: [string, number | null, number, number][] = r.metodosNoComparativo.map((m) => [
    m,
    r.valores[m],
    d.pesos[m],
    Math.round(r.pesosEfetivos[m] * 100) / 100,
  ]);
  const semDados = "sem dados (fora do ponderado)";
  await auditar(a, "valuation.exportado", "valuation", id, { formato });
  if (formato === "xlsx") {
    const conteudo = planilhaComAbas([
      {
        nome: "Resumo",
        linhas: [
          ["Valuation", d.titulo],
          ["Empresa", d.empresa],
          ["Data-base", d.dataBase],
          ["Versão", String(t.versaoAtual)],
          ["Valor ponderado (equity)", String(Math.round(r.ponderado))],
          ["Faixa mínima", String(d.faixa.minimo)],
          ["Faixa máxima", String(d.faixa.maximo)],
          ["WACC usado (%)", String(t.wacc)],
        ],
      },
      {
        nome: "Métodos",
        linhas: [
          ["Método", "Equity", "Peso (%)", "Peso usado (%)"],
          ...metodos.map(([m, v, p, u]) => [
            m,
            v === null ? semDados : String(Math.round(v)),
            String(p),
            String(u),
          ]),
        ],
      },
      {
        nome: "DRE e projeção",
        linhas: [
          ["Ano", "Receita", "EBITDA", "Lucro líquido"],
          ...d.dre.map((x) => [String(x.ano), String(x.receita), String(x.ebitda), String(x.lucroLiquido)]),
          [],
          ["Ano", "Crescimento (%)", "Margem EBITDA (%)"],
          ...d.projecao.map((x) => [String(x.ano), String(x.crescimento), String(x.margemEbitda)]),
        ],
      },
      {
        nome: "Ponte EV-equity",
        linhas: [
          ["Valor da firma (EV, fluxo de caixa)", String(Math.round(ponte.ev))],
          ["(-) Dívida líquida", String(ponte.dividaLiquida)],
          ["(-) Contingências", String(ponte.contingencias)],
          ["(+/-) Ajuste de capital de giro", String(ponte.capitalDeGiro)],
          ["(=) Valor das ações (equity)", String(Math.round(ponte.equity))],
        ],
      },
      {
        nome: "Cenários",
        linhas: [
          ["Cenário", "Equity ponderado"],
          ...Object.entries(r.cenarios).map(([c, v]) => [c, String(Math.round(v))]),
        ],
      },
      {
        nome: "Ofertas",
        linhas: [
          ["Compradora", "Rodada", "Data", "Total nominal", "Valor presente"],
          ...t.ofertas.map((o) => [
            o.compradora,
            String(o.rodada),
            o.data,
            String(o.total),
            String(Math.round(o.presente)),
          ]),
        ],
      },
    ]);
    return {
      nome: `${nomeBase}.xlsx`,
      tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      conteudo,
    };
  }
  const linhas = [
    d.titulo,
    `${d.empresa} - data-base ${d.dataBase.split("-").reverse().join("/")} - versão ${t.versaoAtual}${t.situacao === "aprovado" ? " (aprovada)" : ""}`,
    "",
    `Valor ponderado (equity): ${reais(r.ponderado)}`,
    `Faixa esperada: ${reais(d.faixa.minimo)} a ${reais(d.faixa.maximo)}`,
    `WACC usado: ${pct(t.wacc)} - crescimento na perpetuidade: ${pct(d.crescimentoPerpetuo)}`,
    "",
    "Métodos (equity e peso):",
    ...metodos.map(([m, v, p, u]) =>
      v === null
        ? `  ${m}: ${semDados} (${pct(p)})`
        : `  ${m}: ${reais(v)} (${pct(p)}${u !== p ? `; usado ${pct(u)}` : ""})`,
    ),
    "",
    "Ponte do valor da firma ao valor das ações:",
    `  EV pelo fluxo de caixa: ${reais(ponte.ev)}`,
    `  (-) Dívida líquida: ${reais(-ponte.dividaLiquida)}`,
    `  (-) Contingências: ${reais(-ponte.contingencias)}`,
    `  (+/-) Capital de giro: ${reais(ponte.capitalDeGiro)}`,
    `  (=) Equity: ${reais(ponte.equity)}`,
    "",
    "Cenários (ponderado):",
    ...Object.entries(r.cenarios).map(([c, v]) => `  ${c}: ${reais(v)}`),
    ...(t.comprador
      ? [
          "",
          "Visão do comprador:",
          `  Valor para o comprador: ${reais(t.comprador.valorParaOComprador)}`,
          `  VP das sinergias: ${reais(t.comprador.vpSinergias)}`,
        ]
      : []),
    ...(t.ofertas.length
      ? [
          "",
          "Ofertas do negócio (nominal / valor presente):",
          ...t.ofertas.map(
            (o) => `  ${o.compradora} (rodada ${o.rodada}): ${reais(o.total)} / ${reais(o.presente)}`,
          ),
        ]
      : []),
  ];
  return { nome: `${nomeBase}.pdf`, tipo: "application/pdf", conteudo: pdfDeTexto([linhas]) };
}

/** Planilha-modelo com os números atuais (base64, para o navegador baixar). */
export async function planilhaDoValuation(acesso: Acesso | null, id: string): Promise<string | null> {
  const a = await exigirPermissao(acesso, "valuations", "ver");
  const v = await linhaVisivel(a, id);
  if (!v) return null;
  return Buffer.from(planilhaModeloDoValuation(dadosDe(v))).toString("base64");
}

/** Lê a planilha e devolve os números aplicados (sem gravar: quem monta confere e salva). */
export async function importarPlanilhaDoValuation(
  acesso: Acesso | null,
  id: string,
  conteudo: Uint8Array,
): Promise<{ dados: DadosDoValuation } | ErroDeServico> {
  const a = await exigirPermissao(acesso, "valuations", "editar");
  const v = await linhaVisivel(a, id);
  if (!v) return naoEncontrado;
  if (conteudo.length > 5 * 1024 * 1024) return { erro: "valuation.erros.planilha" };
  const r = lerPlanilhaDoValuation(conteudo);
  if ("erro" in r) return r;
  await auditar(a, "valuation.planilha_importada", "valuation", v.id, { titulo: v.titulo });
  return { dados: aplicarImportacao(dadosDe(v), r) };
}

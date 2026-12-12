import { and, eq, gte, sql } from "drizzle-orm";
import { CONSULTADO_EM, custoEstimado, type Tokens } from "@/config/precos-da-ia";
import { banco, comTenant } from "@/server/db/cliente";
import { configuracaoDaIaPlataforma, tenant, usoDaIa, usuario } from "@/server/db/esquema";
import { exigirAdministrador, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { hojeEmSaoPaulo } from "./negocios-andamento";

/**
 * Consumo da IA externa (decisão menor "Consumo da IA", 2026-12-01).
 *
 * - Cada uso (pergunta ao sistema, proposta de OnePager) grava uma linha com
 *   os tokens devolvidos pela API (entrada, saída, cache), somados entre as
 *   rodadas, com funcionalidade, modelo e quem usou. Nunca o conteúdo.
 * - O limite diário do tenant conta essas linhas (todas as funcionalidades).
 * - O custo é estimado pela tabela `src/config/precos-da-ia.ts`.
 */

export const MODELO_PADRAO = "claude-opus-5-5";
const LIMITE_DIARIO_PADRAO = 100;

/** Reserva: variável de ambiente, depois o padrão do código. */
export const modeloDeReserva = () => process.env.IA_MODELO?.trim() || MODELO_PADRAO;
export const limiteDeReserva = () => {
  const n = Number(process.env.IA_LIMITE_DIARIO);
  return Number.isInteger(n) && n > 0 ? n : LIMITE_DIARIO_PADRAO;
};

export type ConfiguracaoEfetiva = {
  modelo: string;
  limiteDiario: number;
  /** De onde veio cada valor, para o console explicar. */
  origemDoModelo: "tenant" | "console" | "ambiente";
  origemDoLimite: "tenant" | "console" | "ambiente";
  contratoAssinado: boolean;
  leituraNoCadastro: boolean;
  /** Leitura da imagem do documento de identidade por IA (adendo de 2026-12-12 ao ADR-0030). */
  leituraDeImagem: boolean;
};

/**
 * Modelo e limite efetivos do tenant (decisão menor "Modelo e limite da IA",
 * 2026-12-03): exceção do tenant → padrão do console → variável de ambiente →
 * padrão do código.
 */
export async function configuracaoEfetivaDaIa(tenantId: string): Promise<ConfiguracaoEfetiva> {
  const [[t], [p]] = await Promise.all([
    banco()
      .select({
        modelo: tenant.iaModelo,
        limite: tenant.iaLimiteDiario,
        contrato: tenant.iaContratoAssinado,
        leitura: tenant.iaLeituraCadastro,
        imagem: tenant.iaLeituraImagem,
      })
      .from(tenant)
      .where(eq(tenant.id, tenantId)),
    banco()
      .select({ modelo: configuracaoDaIaPlataforma.modelo, limite: configuracaoDaIaPlataforma.limiteDiario })
      .from(configuracaoDaIaPlataforma)
      .where(eq(configuracaoDaIaPlataforma.id, 1)),
  ]);
  const modelo = t?.modelo || p?.modelo || null;
  const limite = t?.limite || p?.limite || null;
  return {
    modelo: modelo ?? modeloDeReserva(),
    limiteDiario: limite ?? limiteDeReserva(),
    origemDoModelo: t?.modelo ? "tenant" : p?.modelo ? "console" : "ambiente",
    origemDoLimite: t?.limite ? "tenant" : p?.limite ? "console" : "ambiente",
    contratoAssinado: Boolean(t?.contrato),
    leituraNoCadastro: Boolean(t?.leitura),
    leituraDeImagem: Boolean(t?.imagem),
  };
}

export const modeloDaIa = async (tenantId: string) => (await configuracaoEfetivaDaIa(tenantId)).modelo;
/** Usos da IA por dia, por tenant (todas as funcionalidades). */
export const limiteDiarioDaIa = async (tenantId: string) =>
  (await configuracaoEfetivaDaIa(tenantId)).limiteDiario;
/** A chave do provedor está configurada no servidor (nunca é mostrada). */
export const chaveDaIaConfigurada = () => Boolean(process.env.ANTHROPIC_API_KEY?.trim());

export type FuncionalidadeDaIa = "assistente" | "onepager" | "leitura_cadastro" | "leitura_imagem";

/** Campos de `usage` devolvidos pela API (os de cache podem vir nulos). */
export type UsoDaApi = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

/** Soma de tokens de um uso (várias rodadas), na memória até gravar. */
export class ContadorDeUso {
  chamadas = 0;
  tokens: Tokens = { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0 };
  modelo: string;
  constructor(modelo: string) {
    this.modelo = modelo;
  }
  somar(uso: UsoDaApi | null | undefined, modeloDaResposta?: string | null) {
    this.chamadas++;
    if (modeloDaResposta) this.modelo = modeloDaResposta;
    if (!uso) return;
    this.tokens.entrada += uso.input_tokens ?? 0;
    this.tokens.saida += uso.output_tokens ?? 0;
    this.tokens.cacheLeitura += uso.cache_read_input_tokens ?? 0;
    this.tokens.cacheEscrita += uso.cache_creation_input_tokens ?? 0;
  }
}

/** Grava o uso (sem conteúdo). Sem nenhuma chamada feita, não grava. */
export async function registrarUsoDaIa(
  a: AcessoTenant,
  funcionalidade: FuncionalidadeDaIa,
  c: ContadorDeUso,
  ok: boolean,
): Promise<void> {
  if (c.chamadas === 0) return;
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(usoDaIa).values({
      tenantId: a.tenant.id,
      usuarioId: a.usuario.id,
      funcionalidade,
      modelo: c.modelo,
      chamadas: c.chamadas,
      tokensEntrada: c.tokens.entrada,
      tokensSaida: c.tokens.saida,
      tokensCacheLeitura: c.tokens.cacheLeitura,
      tokensCacheEscrita: c.tokens.cacheEscrita,
      ok,
    }),
  );
}

export const inicioDeHoje = () => new Date(`${hojeEmSaoPaulo()}T00:00:00-03:00`);
export const inicioDoMes = () => new Date(`${hojeEmSaoPaulo().slice(0, 7)}-01T00:00:00-03:00`);

/** Usos da IA hoje no tenant (base do limite diário). */
export async function usosDeHoje(a: AcessoTenant): Promise<number> {
  const [r] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ n: sql<number>`count(*)::int` })
      .from(usoDaIa)
      .where(and(eq(usoDaIa.tenantId, a.tenant.id), gte(usoDaIa.criadoEm, inicioDeHoje()))),
  );
  return r?.n ?? 0;
}

export type TotalDoPeriodo = {
  usos: number;
  tokens: Tokens;
  /** Dólares; null se algum modelo usado não estiver na tabela de preços. */
  custo: number | null;
};

async function totalDesde(a: AcessoTenant, desde: Date): Promise<TotalDoPeriodo> {
  return totalDoTenantDesde(a.tenant.id, desde);
}

/** Total de usos, tokens e custo estimado de um tenant desde a data (também usado pelo console). */
export async function totalDoTenantDesde(tenantId: string, desde: Date): Promise<TotalDoPeriodo> {
  const linhas = await comTenant(tenantId, (tx) =>
    tx
      .select({
        modelo: usoDaIa.modelo,
        usos: sql<number>`count(*)::int`,
        entrada: sql<number>`coalesce(sum(${usoDaIa.tokensEntrada}), 0)::int`,
        saida: sql<number>`coalesce(sum(${usoDaIa.tokensSaida}), 0)::int`,
        cacheLeitura: sql<number>`coalesce(sum(${usoDaIa.tokensCacheLeitura}), 0)::int`,
        cacheEscrita: sql<number>`coalesce(sum(${usoDaIa.tokensCacheEscrita}), 0)::int`,
      })
      .from(usoDaIa)
      .where(and(eq(usoDaIa.tenantId, tenantId), gte(usoDaIa.criadoEm, desde)))
      .groupBy(usoDaIa.modelo),
  );
  const total: TotalDoPeriodo = {
    usos: 0,
    tokens: { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0 },
    custo: 0,
  };
  for (const l of linhas) {
    const t = {
      entrada: l.entrada,
      saida: l.saida,
      cacheLeitura: l.cacheLeitura,
      cacheEscrita: l.cacheEscrita,
    };
    total.usos += l.usos;
    total.tokens.entrada += t.entrada;
    total.tokens.saida += t.saida;
    total.tokens.cacheLeitura += t.cacheLeitura;
    total.tokens.cacheEscrita += t.cacheEscrita;
    const c = custoEstimado(l.modelo, t);
    total.custo = total.custo === null || c === null ? null : total.custo + c;
  }
  return total;
}

export type ConsumoDaIa =
  | {
      administrador: true;
      limiteDiario: number;
      restamHoje: number;
      modelo: string;
      hoje: TotalDoPeriodo;
      mes: TotalDoPeriodo;
      precosConsultadosEm: string;
    }
  | { administrador: false; limiteDiario: number; restamHoje: number };

/**
 * Ícone de consumo: o administrador vê tokens e custo estimado do escritório
 * (hoje e no mês), o limite e o modelo; os demais, só quantos usos restam hoje.
 */
export async function consumoDaIa(acesso: Acesso | null): Promise<ConsumoDaIa> {
  const a = exigirTenant(acesso);
  const efetiva = await configuracaoEfetivaDaIa(a.tenant.id);
  const limiteDiario = efetiva.limiteDiario;
  if (!a.administrador) {
    return {
      administrador: false,
      limiteDiario,
      restamHoje: Math.max(0, limiteDiario - (await usosDeHoje(a))),
    };
  }
  const [hoje, mes] = await Promise.all([totalDesde(a, inicioDeHoje()), totalDesde(a, inicioDoMes())]);
  return {
    administrador: true,
    limiteDiario,
    restamHoje: Math.max(0, limiteDiario - hoje.usos),
    modelo: efetiva.modelo,
    hoje,
    mes,
    precosConsultadosEm: CONSULTADO_EM,
  };
}

export type ConsumoDoUsuario = {
  usuarioId: string;
  nome: string;
  hoje: number;
  mes: number;
  /** Usos no mês por funcionalidade. */
  porFuncionalidade: Record<FuncionalidadeDaIa, number>;
  tokensMes: number;
  /** Dólares; null se algum modelo usado não estiver na tabela de preços. */
  custoMes: number | null;
};

/**
 * "Detalhar" do limite diário (Configurações → APIs e IA): usos da IA por
 * pessoa, hoje e no mês corrente. Só administrador do escritório.
 */
export async function consumoDaIaPorUsuario(acesso: Acesso | null): Promise<ConsumoDoUsuario[]> {
  const a = exigirAdministrador(acesso);
  const hoje = inicioDeHoje();
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({
        usuarioId: usoDaIa.usuarioId,
        nome: usuario.name,
        funcionalidade: usoDaIa.funcionalidade,
        modelo: usoDaIa.modelo,
        usosHoje: sql<number>`count(*) filter (where ${usoDaIa.criadoEm} >= ${hoje})::int`,
        usos: sql<number>`count(*)::int`,
        entrada: sql<number>`coalesce(sum(${usoDaIa.tokensEntrada}), 0)::int`,
        saida: sql<number>`coalesce(sum(${usoDaIa.tokensSaida}), 0)::int`,
        cacheLeitura: sql<number>`coalesce(sum(${usoDaIa.tokensCacheLeitura}), 0)::int`,
        cacheEscrita: sql<number>`coalesce(sum(${usoDaIa.tokensCacheEscrita}), 0)::int`,
      })
      .from(usoDaIa)
      .leftJoin(usuario, eq(usuario.id, usoDaIa.usuarioId))
      .where(and(eq(usoDaIa.tenantId, a.tenant.id), gte(usoDaIa.criadoEm, inicioDoMes())))
      .groupBy(usoDaIa.usuarioId, usuario.name, usoDaIa.funcionalidade, usoDaIa.modelo),
  );
  const porUsuario = new Map<string, ConsumoDoUsuario>();
  for (const l of linhas) {
    const id = l.usuarioId ?? "";
    const u =
      porUsuario.get(id) ??
      ({
        usuarioId: id,
        nome: l.nome ?? "",
        hoje: 0,
        mes: 0,
        porFuncionalidade: { assistente: 0, onepager: 0, leitura_cadastro: 0, leitura_imagem: 0 },
        tokensMes: 0,
        custoMes: 0,
      } satisfies ConsumoDoUsuario);
    u.hoje += l.usosHoje;
    u.mes += l.usos;
    u.porFuncionalidade[l.funcionalidade] += l.usos;
    u.tokensMes += l.entrada + l.saida;
    const c = custoEstimado(l.modelo, {
      entrada: l.entrada,
      saida: l.saida,
      cacheLeitura: l.cacheLeitura,
      cacheEscrita: l.cacheEscrita,
    });
    u.custoMes = u.custoMes === null || c === null ? null : u.custoMes + c;
    porUsuario.set(id, u);
  }
  return [...porUsuario.values()].sort((x, y) => y.mes - x.mes || x.nome.localeCompare(y.nome));
}

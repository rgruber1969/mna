import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { PRECOS_DA_IA } from "@/config/precos-da-ia";
import type { ErroDeServico } from "@/i18n/servidor";
import { banco } from "@/server/db/cliente";
import { configuracaoDaIaPlataforma, eventoPlataforma, tenant } from "@/server/db/esquema";
import type { Acesso } from "./acesso";
import { exigirConsole } from "./console";
import {
  inicioDeHoje,
  inicioDoMes,
  limiteDeReserva,
  modeloDeReserva,
  totalDoTenantDesde,
  type TotalDoPeriodo,
} from "./uso-da-ia";

/**
 * Inteligência artificial no console da RGRUBER (decisão menor "Modelo e
 * limite da IA", 2026-12-03; ADR-0030, regra 5): modelo e limite diário
 * padrão de todos os tenants, exceção por tenant e a chave "contrato de
 * tratamento de dados com o provedor assinado". Só administradores do
 * console; toda mudança é auditada (sem dados de cliente).
 */

export const MODELOS_DA_IA = Object.keys(PRECOS_DA_IA);
const LIMITE_MAXIMO = 100_000;

export type TenantNaIa = {
  id: string;
  slug: string;
  nome: string;
  /** Exceção do tenant; null = usa o padrão. */
  modelo: string | null;
  limiteDiario: number | null;
  contratoAssinado: boolean;
  /** O administrador do tenant ligou a leitura por IA no cadastro (informativo). */
  leituraLigada: boolean;
  /** O administrador do tenant ligou a leitura da imagem do documento de identidade por IA (informativo). */
  leituraDeImagemLigada: boolean;
  /** Consumo contado pelo sistema (estimado; o valor cobrado está no painel do provedor). */
  consumo: { hoje: TotalDoPeriodo; mes: TotalDoPeriodo };
};

export type IaNoConsole = {
  modelos: string[];
  padrao: { modelo: string | null; limiteDiario: number | null };
  /** O que vale quando o padrão do console está vazio (variável de ambiente ou código). */
  reserva: { modelo: string; limiteDiario: number };
  chaveConfigurada: boolean;
  tenants: TenantNaIa[];
};

export async function obterIaNoConsole(acesso: Acesso | null): Promise<IaNoConsole> {
  exigirConsole(acesso);
  const [[p], tenants] = await Promise.all([
    banco()
      .select({ modelo: configuracaoDaIaPlataforma.modelo, limite: configuracaoDaIaPlataforma.limiteDiario })
      .from(configuracaoDaIaPlataforma)
      .where(eq(configuracaoDaIaPlataforma.id, 1)),
    banco()
      .select({
        id: tenant.id,
        slug: tenant.slug,
        nome: tenant.nome,
        modelo: tenant.iaModelo,
        limiteDiario: tenant.iaLimiteDiario,
        contratoAssinado: tenant.iaContratoAssinado,
        leituraLigada: tenant.iaLeituraCadastro,
        leituraDeImagemLigada: tenant.iaLeituraImagem,
      })
      .from(tenant)
      .orderBy(asc(tenant.nome)),
  ]);
  return {
    modelos: MODELOS_DA_IA,
    padrao: { modelo: p?.modelo ?? null, limiteDiario: p?.limite ?? null },
    reserva: { modelo: modeloDeReserva(), limiteDiario: limiteDeReserva() },
    chaveConfigurada: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    tenants: await Promise.all(
      tenants.map(async (x) => {
        const [hoje, mes] = await Promise.all([
          totalDoTenantDesde(x.id, inicioDeHoje()),
          totalDoTenantDesde(x.id, inicioDoMes()),
        ]);
        return { ...x, consumo: { hoje, mes } };
      }),
    ),
  };
}

const Modelo = z
  .string()
  .trim()
  .transform((v) => v || null)
  .refine((v) => v === null || MODELOS_DA_IA.includes(v), "consoleIa.erros.modelo");
const Limite = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : Number(v)))
  .refine(
    (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= LIMITE_MAXIMO),
    "consoleIa.erros.limite",
  );

const DadosDoPadrao = z.object({ modelo: Modelo, limiteDiario: Limite });
const DadosDoTenant = z.object({
  tenantId: z.uuid("consoleIa.erros.tenant"),
  modelo: Modelo,
  limiteDiario: Limite,
  contratoAssinado: z.boolean(),
});

async function auditarIa(
  atorId: string,
  tipo: string,
  alvoTipo: string,
  alvoId: string | null,
  detalhes: Record<string, string | number | boolean | null>,
) {
  await banco().insert(eventoPlataforma).values({ tipo, atorId, alvoTipo, alvoId, detalhes });
}

/** Console: modelo e limite diário padrão (vazio = variável de ambiente / padrão do código). */
export async function salvarPadraoDaIa(
  acesso: Acesso | null,
  dados: unknown,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirConsole(acesso);
  const r = DadosDoPadrao.safeParse(dados);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "consoleIa.erros.dados" };
  const valores = {
    modelo: r.data.modelo,
    limiteDiario: r.data.limiteDiario,
    atualizadoPor: a.usuario.id,
    atualizadoEm: new Date(),
  };
  await banco()
    .insert(configuracaoDaIaPlataforma)
    .values({ id: 1, ...valores })
    .onConflictDoUpdate({ target: configuracaoDaIaPlataforma.id, set: valores });
  await auditarIa(a.usuario.id, "ia.padrao_alterado", "configuracao_da_ia", null, {
    modelo: r.data.modelo,
    limiteDiario: r.data.limiteDiario,
  });
  return { ok: true };
}

/**
 * Console: exceção de modelo e de limite de um tenant (vazio = usa o padrão) e
 * a chave do contrato de tratamento de dados com o provedor (ADR-0030).
 * Desligar o contrato desliga também as duas leituras por IA do tenant (texto e imagem; adendo de
 * 2026-12-12 ao ADR-0030, regra 2).
 */
export async function salvarIaDoTenant(
  acesso: Acesso | null,
  dados: unknown,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirConsole(acesso);
  const r = DadosDoTenant.safeParse(dados);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "consoleIa.erros.dados" };
  const d = r.data;
  const [antes] = await banco()
    .select({
      contrato: tenant.iaContratoAssinado,
      leitura: tenant.iaLeituraCadastro,
      imagem: tenant.iaLeituraImagem,
    })
    .from(tenant)
    .where(eq(tenant.id, d.tenantId));
  if (!antes) return { erro: "consoleIa.erros.tenant" };
  const derrubaLeitura = !d.contratoAssinado && antes.leitura;
  const derrubaImagem = !d.contratoAssinado && antes.imagem;
  await banco()
    .update(tenant)
    .set({
      iaModelo: d.modelo,
      iaLimiteDiario: d.limiteDiario,
      iaContratoAssinado: d.contratoAssinado,
      ...(derrubaLeitura ? { iaLeituraCadastro: false } : {}),
      ...(derrubaImagem ? { iaLeituraImagem: false } : {}),
    })
    .where(eq(tenant.id, d.tenantId));
  await auditarIa(a.usuario.id, "ia.tenant_alterado", "tenant", d.tenantId, {
    modelo: d.modelo,
    limiteDiario: d.limiteDiario,
    contratoAssinado: d.contratoAssinado,
    contratoAntes: antes.contrato,
    leituraDesligada: derrubaLeitura,
    leituraDeImagemDesligada: derrubaImagem,
  });
  return { ok: true };
}

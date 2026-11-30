import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { comTenant } from "@/server/db/cliente";
import { dealEmpresa, empresa, papelEmpresa } from "@/server/db/esquema";
import type { Acesso } from "./acesso";
import { criarEmpresa, type DadosEmpresa, type ResultadoComId } from "./empresas";
import { adicionarEmpresaAoNegocio } from "./negocios";
import { exigirPermissao, pode } from "./permissoes/verificador";

/**
 * Cadastro rápido de empresa a partir de outros formulários ("+ Nova empresa"
 * na oferta, no negócio e no contrato): CNPJ, razão social e nome fantasia.
 * Usa `criarEmpresa` (mesmas permissões, validações e auditoria). Na oferta,
 * a compradora precisa estar no negócio: com `compradoraDoNegocio`, a empresa
 * (nova ou a já cadastrada) entra também no negócio com o papel de compradora.
 */

const uuidValido = (id: string) => z.uuid().safeParse(id).success;

export type ContextoDaEmpresaRapida = { compradoraDoNegocio?: string };

export type EmpresaRapida = { cnpj: string; razaoSocial: string; nomeFantasia: string };

/** Mostra "+ Nova empresa"? Criar em Empresas e, na oferta, editar o negócio. */
export async function podeCriarEmpresaRapida(
  acesso: Acesso | null,
  contexto: ContextoDaEmpresaRapida = {},
): Promise<boolean> {
  if (!(await pode(acesso, "empresas", "criar"))) return false;
  const dealId = contexto.compradoraDoNegocio;
  if (!dealId) return true;
  return uuidValido(dealId) && pode(acesso, "deal", "editar", { dealId });
}

const vazia: Omit<DadosEmpresa, "cnpj" | "razaoSocial" | "nomeFantasia"> = {
  identificadorEstrangeiro: "",
  cnae: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
  pais: "",
  site: "",
  telefone: "",
  email: "",
  emailFinanceiro: "",
  observacoes: "",
  grupoId: "",
};

/**
 * Cria a empresa (ou, com `existenteId`, usa a já cadastrada que o CNPJ ou o
 * nome apontaram) e devolve id e nome para o formulário de origem selecionar.
 */
export async function criarEmpresaRapida(
  acesso: Acesso | null,
  dados: EmpresaRapida,
  opcoes: ContextoDaEmpresaRapida & { ignorarParecida?: boolean; existenteId?: string } = {},
): Promise<{ id: string; nome: string } | Exclude<ResultadoComId, { id: string }>> {
  const dealId = opcoes.compradoraDoNegocio;
  // Confere o negócio antes de criar, para não deixar empresa solta por falta de permissão.
  if (dealId) {
    if (!uuidValido(dealId)) return { erro: "negocios.erros.naoEncontrado" };
    await exigirPermissao(acesso, "deal", "editar", { dealId });
  }
  let id: string;
  if (opcoes.existenteId) {
    const a = await exigirPermissao(acesso, "empresas", "ver");
    if (!uuidValido(opcoes.existenteId)) return { erro: "cadastros.erros.empresaNaoEncontrada" };
    const [e] = await comTenant(a.tenant.id, (tx) =>
      tx.select({ id: empresa.id }).from(empresa).where(eq(empresa.id, opcoes.existenteId!)),
    );
    if (!e) return { erro: "cadastros.erros.empresaNaoEncontrada" };
    id = e.id;
  } else {
    const r = await criarEmpresa(
      acesso,
      { ...vazia, cnpj: dados.cnpj, razaoSocial: dados.razaoSocial, nomeFantasia: dados.nomeFantasia },
      { ignorarParecida: opcoes.ignorarParecida },
    );
    if ("erro" in r) return r;
    id = r.id;
  }
  const a = await exigirPermissao(acesso, "empresas", "ver");
  const [e] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ nome: empresa.razaoSocial }).from(empresa).where(eq(empresa.id, id)),
  );
  if (dealId) {
    // Sem entrar no negócio, a empresa já criada fica para "usar a já cadastrada".
    const falha = await incluirComoCompradora(acesso, dealId, id);
    if (falha) return { ...falha, existenteId: id };
  }
  return { id, nome: e?.nome ?? "" };
}

/** Inclui a empresa como compradora do negócio (se ainda não estiver). */
async function incluirComoCompradora(acesso: Acesso | null, dealId: string, empresaId: string) {
  const a = await exigirPermissao(acesso, "deal", "editar", { dealId });
  const { papel, jaEsta } = await comTenant(a.tenant.id, async (tx) => {
    const [p] = await tx
      .select({ id: papelEmpresa.id })
      .from(papelEmpresa)
      .where(eq(papelEmpresa.padrao, "compradora"));
    const ja = p
      ? await tx
          .select({ id: dealEmpresa.id })
          .from(dealEmpresa)
          .where(
            and(
              eq(dealEmpresa.dealId, dealId),
              eq(dealEmpresa.empresaId, empresaId),
              eq(dealEmpresa.papelId, p.id),
            ),
          )
      : [];
    return { papel: p, jaEsta: ja.length > 0 };
  });
  if (!papel) return { erro: "negocios.erros.escolhaPapel" };
  if (jaEsta) return null;
  const r = await adicionarEmpresaAoNegocio(a, dealId, { empresaId, papelId: papel.id });
  return "erro" in r ? r : null;
}

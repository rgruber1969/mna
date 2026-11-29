import type { Acesso } from "./acesso";
import { AcessoNegado, exigirTenant } from "./acesso";
import { ORDENS_DE_EMPRESAS, paginaDeEmpresas } from "./empresas";
import { ORDENS_DE_NEGOCIOS, paginaDeNegocios } from "./negocios";
import { ORDENS_DE_PESSOAS, paginaDePessoas } from "./pessoas";

/**
 * Busca do cabeçalho (Ctrl K) também em registros (item 8 da V2): negócios,
 * empresas e pessoas, pelos mesmos serviços das listas, então só aparece o
 * que a pessoa já veria nelas. Sem permissão num tipo, aquele grupo fica vazio.
 */

export type RegistroEncontrado = {
  tipo: "negocio" | "empresa" | "pessoa";
  id: string;
  rotulo: string;
  href: string;
};

const LIMITE = 5;

async function semNegar<T>(p: Promise<T>, vazio: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof AcessoNegado) return vazio;
    throw e;
  }
}

export async function buscarRegistros(acesso: Acesso | null, termo: string): Promise<RegistroEncontrado[]> {
  const a = exigirTenant(acesso);
  const busca = termo.trim().slice(0, 100);
  if (busca.length < 2) return [];
  const vazia = { itens: [], total: 0, pagina: 1, porPagina: LIMITE };
  const [negocios, empresas, pessoas] = await Promise.all([
    semNegar(
      paginaDeNegocios(
        a,
        { busca },
        { pagina: 1, porPagina: LIMITE, ordem: ORDENS_DE_NEGOCIOS[0], direcao: "asc" },
      ),
      vazia,
    ),
    semNegar(
      paginaDeEmpresas(
        a,
        { busca },
        { pagina: 1, porPagina: LIMITE, ordem: ORDENS_DE_EMPRESAS[0], direcao: "asc" },
      ),
      vazia,
    ),
    semNegar(
      paginaDePessoas(
        a,
        { busca },
        { pagina: 1, porPagina: LIMITE, ordem: ORDENS_DE_PESSOAS[0], direcao: "asc" },
      ),
      vazia,
    ),
  ]);
  return [
    ...negocios.itens.map((n) => ({
      tipo: "negocio" as const,
      id: n.id,
      rotulo: n.nome,
      href: `/negocios/${n.id}`,
    })),
    ...empresas.itens.map((e) => ({
      tipo: "empresa" as const,
      id: e.id,
      rotulo: e.nomeFantasia || e.razaoSocial,
      href: `/empresas/${e.id}`,
    })),
    ...pessoas.itens.map((p) => ({
      tipo: "pessoa" as const,
      id: p.id,
      rotulo: p.nome,
      href: `/pessoas/${p.id}`,
    })),
  ];
}

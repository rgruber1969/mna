import { and, asc, count, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import {
  anonimizacao,
  anonimizacaoAcesso,
  anonimizacaoCliente,
  anonimizacaoDeal,
  deal,
  participacaoDeal,
  pessoa,
  usuario,
  vinculoTenant,
} from "@/server/db/esquema";
import { lerPlanilha } from "@/server/arquivos/planilha-leitura";
import { planilhaSimples } from "@/server/arquivos/planilha-simples";
import { normalizar, type Termo } from "@/server/anonimizacao/termos";
import { lerTexto } from "@/server/anonimizacao/texto";
import { criptografar, descriptografar, indiceCego } from "./cripto/cripto";
import { exigirPermissao, pode, registrarSeExistir } from "./permissoes/verificador";
import type { Acesso, AcessoTenant } from "./acesso";
import { auditar } from "./empresas";
import { nomeVisivel } from "./negocios";

/**
 * Anonimização de clientes (item 33; dominio.md, "Anonimização de clientes"):
 * N anonimizações por tenant, cada uma com os seus clientes e códigos
 * (C00001; grupo econômico C00087.001), aplicada aos negócios escolhidos por
 * quem a criou. A tabela de correspondência (código × nome) é sigilosa: só
 * quem criou, quem recebeu acesso e os administradores a veem; os nomes ficam
 * criptografados no banco. A troca nos documentos fica em `documentos.ts`
 * (motor em `src/server/anonimizacao/`).
 */

export type DadosDoCliente = {
  razaoSocial: string;
  /** CNPJ (só dígitos; vazio = não informado). Também é trocado pelo código nos documentos. */
  cnpj: string;
  nomeFantasia: string;
  variacoes: string[];
  grupo: string;
};
export type ClienteNaTela = DadosDoCliente & { id: string; codigo: string };

type Resultado = { ok: true; id?: string } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;

// --- Visibilidade ----------------------------------------------------------------------------

/** Anonimização que a pessoa vê (criou, tem acesso ou é administrador), com o papel dela. */
async function anonimizacaoVisivel(a: AcessoTenant, id: string) {
  if (!uuidValido(id)) return null;
  const [linha] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(anonimizacao).where(eq(anonimizacao.id, id)),
  );
  if (!linha) return null;
  const dono = a.administrador || linha.criadoPor === a.usuario.id;
  if (dono) return { ...linha, dono: true };
  const [acesso] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: anonimizacaoAcesso.id })
      .from(anonimizacaoAcesso)
      .where(and(eq(anonimizacaoAcesso.anonimizacaoId, id), eq(anonimizacaoAcesso.usuarioId, a.usuario.id))),
  );
  return acesso ? { ...linha, dono: false } : null;
}

/** A pessoa vê a tabela de alguma anonimização aplicada ao negócio? (para ver nomes e o original) */
export async function veTabelaDoNegocio(a: AcessoTenant, dealId: string): Promise<boolean> {
  if (a.administrador) return true;
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: anonimizacao.id })
      .from(anonimizacao)
      .innerJoin(anonimizacaoDeal, eq(anonimizacaoDeal.anonimizacaoId, anonimizacao.id))
      .leftJoin(
        anonimizacaoAcesso,
        and(
          eq(anonimizacaoAcesso.anonimizacaoId, anonimizacao.id),
          eq(anonimizacaoAcesso.usuarioId, a.usuario.id),
        ),
      )
      .where(
        and(
          eq(anonimizacaoDeal.dealId, dealId),
          or(eq(anonimizacao.criadoPor, a.usuario.id), eq(anonimizacaoAcesso.usuarioId, a.usuario.id)),
        ),
      )
      .limit(1),
  );
  return linhas.length > 0;
}

async function lerDados(tenantId: string, cifrado: string): Promise<DadosDoCliente> {
  const d = JSON.parse(await descriptografar(tenantId, cifrado)) as Partial<DadosDoCliente>;
  return {
    razaoSocial: d.razaoSocial ?? "",
    cnpj: d.cnpj ?? "",
    nomeFantasia: d.nomeFantasia ?? "",
    variacoes: d.variacoes ?? [],
    grupo: d.grupo ?? "",
  };
}

// --- Lista e cadastro ------------------------------------------------------------------------

export type AnonimizacaoNaLista = {
  id: string;
  nome: string;
  clientes: number;
  negocios: number;
  criadoPor: string | null;
  dono: boolean;
};

export async function listarAnonimizacoes(acesso: Acesso | null): Promise<{
  itens: AnonimizacaoNaLista[];
  podeCriar: boolean;
}> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "ver");
  const [linhas, comAcesso, clientes, negocios] = await comTenant(a.tenant.id, (tx) =>
    Promise.all([
      tx
        .select({ x: anonimizacao, autor: usuario.name })
        .from(anonimizacao)
        .leftJoin(usuario, eq(usuario.id, anonimizacao.criadoPor))
        .orderBy(asc(anonimizacao.nome)),
      tx
        .select({ id: anonimizacaoAcesso.anonimizacaoId })
        .from(anonimizacaoAcesso)
        .where(eq(anonimizacaoAcesso.usuarioId, a.usuario.id)),
      tx
        .select({ id: anonimizacaoCliente.anonimizacaoId, n: count() })
        .from(anonimizacaoCliente)
        .groupBy(anonimizacaoCliente.anonimizacaoId),
      tx
        .select({ id: anonimizacaoDeal.anonimizacaoId, n: count() })
        .from(anonimizacaoDeal)
        .groupBy(anonimizacaoDeal.anonimizacaoId),
    ]),
  );
  const acessos = new Set(comAcesso.map((x) => x.id));
  const nClientes = new Map(clientes.map((x) => [x.id, x.n]));
  const nNegocios = new Map(negocios.map((x) => [x.id, x.n]));
  return {
    itens: linhas
      .filter(({ x }) => a.administrador || x.criadoPor === a.usuario.id || acessos.has(x.id))
      .map(({ x, autor }) => ({
        id: x.id,
        nome: x.nome,
        clientes: nClientes.get(x.id) ?? 0,
        negocios: nNegocios.get(x.id) ?? 0,
        criadoPor: autor,
        dono: a.administrador || x.criadoPor === a.usuario.id,
      })),
    podeCriar: await pode(a, "anonimizacoes", "criar"),
  };
}

const Nome = z.string().trim().min(2, "anonimizacao.erros.nome").max(120, "anonimizacao.erros.nome");

export async function criarAnonimizacao(acesso: Acesso | null, nome: string): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "criar");
  const n = Nome.safeParse(nome);
  if (!n.success) return { erro: n.error.issues[0].message };
  const [nova] = await comTenant(a.tenant.id, (tx) =>
    tx
      .insert(anonimizacao)
      .values({ tenantId: a.tenant.id, nome: n.data, criadoPor: a.usuario.id })
      .returning({ id: anonimizacao.id }),
  );
  await auditar(a, "anonimizacao.criada", "anonimizacao", nova.id, { nome: n.data });
  return { ok: true, id: nova.id };
}

export async function renomearAnonimizacao(
  acesso: Acesso | null,
  id: string,
  nome: string,
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "editar");
  const x = await anonimizacaoVisivel(a, id);
  if (!x?.dono) return { erro: "anonimizacao.erros.soQuemCriou" };
  const n = Nome.safeParse(nome);
  if (!n.success) return { erro: n.error.issues[0].message };
  await comTenant(a.tenant.id, (tx) =>
    tx.update(anonimizacao).set({ nome: n.data, atualizadoEm: new Date() }).where(eq(anonimizacao.id, id)),
  );
  await auditar(a, "anonimizacao.renomeada", "anonimizacao", id, { nome: n.data });
  return { ok: true };
}

export async function excluirAnonimizacao(acesso: Acesso | null, id: string): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "excluir");
  const x = await anonimizacaoVisivel(a, id);
  if (!x?.dono) return { erro: "anonimizacao.erros.soQuemCriou" };
  await comTenant(a.tenant.id, (tx) => tx.delete(anonimizacao).where(eq(anonimizacao.id, id)));
  await auditar(a, "anonimizacao.excluida", "anonimizacao", id, { nome: x.nome });
  return { ok: true };
}

export type DetalheDaAnonimizacao = {
  id: string;
  nome: string;
  dono: boolean;
  podeEditar: boolean;
  clientes: ClienteNaTela[];
  negocios: { id: string; nome: string; marcado: boolean }[];
  pessoas: { id: string; nome: string; marcado: boolean }[];
};

/** Detalhe com a tabela de correspondência (visualização de dado sigiloso: auditada). */
export async function detalheDaAnonimizacao(
  acesso: Acesso | null,
  id: string,
): Promise<DetalheDaAnonimizacao | null> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "ver");
  const x = await anonimizacaoVisivel(a, id);
  if (!x) {
    await registrarSeExistir(a, { tabela: anonimizacao, id: anonimizacao.id }, id, "anonimizacoes");
    return null;
  }
  const [clientes, negocios, marcados, pessoas, comAcesso] = await comTenant(a.tenant.id, (tx) =>
    Promise.all([
      tx
        .select()
        .from(anonimizacaoCliente)
        .where(eq(anonimizacaoCliente.anonimizacaoId, id))
        .orderBy(asc(anonimizacaoCliente.raiz), asc(anonimizacaoCliente.sufixo)),
      x.dono ? negociosQuePodeEscolher(a) : Promise.resolve([]),
      tx
        .select({ dealId: anonimizacaoDeal.dealId })
        .from(anonimizacaoDeal)
        .where(eq(anonimizacaoDeal.anonimizacaoId, id)),
      x.dono
        ? tx
            .select({ id: usuario.id, nome: usuario.name })
            .from(vinculoTenant)
            .innerJoin(usuario, eq(usuario.id, vinculoTenant.usuarioId))
            .where(eq(vinculoTenant.situacao, "ativo"))
            .orderBy(asc(usuario.name))
        : Promise.resolve([]),
      tx
        .select({ usuarioId: anonimizacaoAcesso.usuarioId })
        .from(anonimizacaoAcesso)
        .where(eq(anonimizacaoAcesso.anonimizacaoId, id)),
    ]),
  );
  const noNegocio = new Set(marcados.map((m) => m.dealId));
  const comAcessoIds = new Set(comAcesso.map((c) => c.usuarioId));
  await auditar(a, "anonimizacao.tabela_vista", "anonimizacao", id, { clientes: clientes.length });
  return {
    id,
    nome: x.nome,
    dono: x.dono,
    podeEditar: await pode(a, "anonimizacoes", "editar"),
    clientes: await Promise.all(
      clientes.map(async (c) => ({ id: c.id, codigo: c.codigo, ...(await lerDados(a.tenant.id, c.dados)) })),
    ),
    negocios: negocios.map((n) => ({ ...n, marcado: noNegocio.has(n.id) })),
    pessoas: pessoas
      .filter((p) => p.id !== x.criadoPor)
      .map((p) => ({ ...p, marcado: comAcessoIds.has(p.id) })),
  };
}

/** Negócios em andamento que a pessoa vê (administrador: todos; demais: onde participa). */
async function negociosQuePodeEscolher(a: AcessoTenant) {
  const linhas = await comTenant(a.tenant.id, (tx) =>
    a.administrador
      ? tx
          .select({ id: deal.id, numero: deal.numero, codinome: deal.codinome })
          .from(deal)
          .orderBy(asc(deal.numero))
      : tx
          .selectDistinct({ id: deal.id, numero: deal.numero, codinome: deal.codinome })
          .from(deal)
          .innerJoin(participacaoDeal, eq(participacaoDeal.dealId, deal.id))
          .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
          .where(eq(pessoa.usuarioId, a.usuario.id))
          .orderBy(asc(deal.numero)),
  );
  return linhas.map((d) => ({ id: d.id, nome: nomeVisivel(d.numero, d.codinome) }));
}

// --- Clientes --------------------------------------------------------------------------------

const limparLista = (v: string[]) =>
  [...new Set(v.map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length >= 2))].slice(0, 50);

const DadosCliente = z.object({
  razaoSocial: z.string().trim().min(2, "anonimizacao.erros.razaoSocial").max(300),
  cnpj: z
    .string()
    .default("")
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v === "" || v.length === 14, "anonimizacao.erros.cnpj"),
  nomeFantasia: z.string().trim().max(300).default(""),
  variacoes: z.array(z.string().max(300)).max(200).default([]).transform(limparLista),
  grupo: z.string().trim().max(200).default(""),
});

const codigoDe = (raiz: number, sufixo: number | null) =>
  `C${String(raiz).padStart(5, "0")}${sufixo ? `.${String(sufixo).padStart(3, "0")}` : ""}`;
const indiceDoGrupo = (tenantId: string, anonId: string, grupo: string) =>
  grupo ? indiceCego(tenantId, `anonimizacao:${anonId}:${normalizar(grupo)}`) : null;

/** Grava um cliente novo com o próximo código (ou no grupo, com sufixo). */
async function inserirCliente(a: AcessoTenant, anonId: string, d: DadosDoCliente) {
  const dados = await criptografar(a.tenant.id, JSON.stringify(d));
  const grupoIndice = indiceDoGrupo(a.tenant.id, anonId, d.grupo);
  return comTenant(a.tenant.id, async (tx) => {
    const [anon] = await tx.select().from(anonimizacao).where(eq(anonimizacao.id, anonId)).for("update");
    let raiz = anon.proximoNumero;
    let sufixo: number | null = null;
    let novaRaiz = true;
    if (grupoIndice) {
      const doGrupo = await tx
        .select({ raiz: anonimizacaoCliente.raiz, sufixo: anonimizacaoCliente.sufixo })
        .from(anonimizacaoCliente)
        .where(
          and(
            eq(anonimizacaoCliente.anonimizacaoId, anonId),
            eq(anonimizacaoCliente.grupoIndice, grupoIndice),
          ),
        );
      if (doGrupo.length) {
        raiz = doGrupo[0].raiz;
        sufixo = Math.max(...doGrupo.map((g) => g.sufixo ?? 0)) + 1;
        novaRaiz = false;
      } else sufixo = 1;
    }
    if (novaRaiz)
      await tx
        .update(anonimizacao)
        .set({ proximoNumero: raiz + 1, atualizadoEm: new Date() })
        .where(eq(anonimizacao.id, anonId));
    const codigo = codigoDe(raiz, sufixo);
    const [novo] = await tx
      .insert(anonimizacaoCliente)
      .values({ tenantId: a.tenant.id, anonimizacaoId: anonId, codigo, raiz, sufixo, grupoIndice, dados })
      .returning({ id: anonimizacaoCliente.id });
    return { id: novo.id, codigo };
  });
}

/**
 * Cria (sem id) ou edita um cliente. O código nunca muda (os documentos já
 * enviados usam o código); por isso o grupo só é definido na criação.
 */
export async function salvarCliente(
  acesso: Acesso | null,
  anonId: string,
  clienteId: string | null,
  dados: z.input<typeof DadosCliente>,
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", clienteId ? "editar" : "criar");
  const x = await anonimizacaoVisivel(a, anonId);
  if (!x) return { erro: "anonimizacao.erros.naoEncontrada" };
  const d = DadosCliente.safeParse(dados);
  if (!d.success) return { erro: d.error.issues[0].message };
  if (!clienteId) {
    const novo = await inserirCliente(a, anonId, d.data);
    await auditar(a, "anonimizacao.cliente_criado", "anonimizacao", anonId, { codigo: novo.codigo });
    return { ok: true, id: novo.id };
  }
  if (!uuidValido(clienteId)) return { erro: "anonimizacao.erros.naoEncontrada" };
  const [atual] = await comTenant(a.tenant.id, (tx) =>
    tx
      .select()
      .from(anonimizacaoCliente)
      .where(and(eq(anonimizacaoCliente.id, clienteId), eq(anonimizacaoCliente.anonimizacaoId, anonId))),
  );
  if (!atual) return { erro: "anonimizacao.erros.naoEncontrada" };
  const anteriores = await lerDados(a.tenant.id, atual.dados);
  const cifrado = await criptografar(a.tenant.id, JSON.stringify({ ...d.data, grupo: anteriores.grupo }));
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(anonimizacaoCliente)
      .set({ dados: cifrado, atualizadoEm: new Date() })
      .where(eq(anonimizacaoCliente.id, clienteId)),
  );
  await auditar(a, "anonimizacao.cliente_editado", "anonimizacao", anonId, { codigo: atual.codigo });
  return { ok: true, id: clienteId };
}

export async function excluirCliente(
  acesso: Acesso | null,
  anonId: string,
  clienteId: string,
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "excluir");
  const x = await anonimizacaoVisivel(a, anonId);
  if (!x || !uuidValido(clienteId)) return { erro: "anonimizacao.erros.naoEncontrada" };
  const [apagado] = await comTenant(a.tenant.id, (tx) =>
    tx
      .delete(anonimizacaoCliente)
      .where(and(eq(anonimizacaoCliente.id, clienteId), eq(anonimizacaoCliente.anonimizacaoId, anonId)))
      .returning({ codigo: anonimizacaoCliente.codigo }),
  );
  if (!apagado) return { erro: "anonimizacao.erros.naoEncontrada" };
  await auditar(a, "anonimizacao.cliente_excluido", "anonimizacao", anonId, { codigo: apagado.codigo });
  return { ok: true };
}

/** Acrescenta variações a clientes (nomes parecidos aprovados no envio de um documento). */
export async function acrescentarVariacoes(
  a: AcessoTenant,
  porCliente: Map<string, string[]>,
): Promise<number> {
  let n = 0;
  for (const [clienteId, novas] of porCliente) {
    const [c] = await comTenant(a.tenant.id, (tx) =>
      tx.select().from(anonimizacaoCliente).where(eq(anonimizacaoCliente.id, clienteId)),
    );
    if (!c) continue;
    const d = await lerDados(a.tenant.id, c.dados);
    const variacoes = limparLista([...d.variacoes, ...novas]);
    if (variacoes.length === d.variacoes.length) continue;
    const cifrado = await criptografar(a.tenant.id, JSON.stringify({ ...d, variacoes }));
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(anonimizacaoCliente)
        .set({ dados: cifrado, atualizadoEm: new Date() })
        .where(eq(anonimizacaoCliente.id, clienteId)),
    );
    await auditar(a, "anonimizacao.variacao_incluida", "anonimizacao", c.anonimizacaoId, {
      codigo: c.codigo,
    });
    n++;
  }
  return n;
}

// --- Negócios e acesso -----------------------------------------------------------------------

export async function definirNegocios(
  acesso: Acesso | null,
  anonId: string,
  dealIds: string[],
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "editar");
  const x = await anonimizacaoVisivel(a, anonId);
  if (!x?.dono) return { erro: "anonimizacao.erros.soQuemCriou" };
  const permitidos = new Set((await negociosQuePodeEscolher(a)).map((n) => n.id));
  const escolhidos = [...new Set(dealIds)].filter((id) => permitidos.has(id));
  await comTenant(a.tenant.id, async (tx) => {
    // Só mexe nos negócios que a pessoa vê; os demais continuam como estavam.
    if (permitidos.size)
      await tx
        .delete(anonimizacaoDeal)
        .where(
          and(eq(anonimizacaoDeal.anonimizacaoId, anonId), inArray(anonimizacaoDeal.dealId, [...permitidos])),
        );
    if (escolhidos.length)
      await tx
        .insert(anonimizacaoDeal)
        .values(escolhidos.map((dealId) => ({ tenantId: a.tenant.id, anonimizacaoId: anonId, dealId })));
  });
  await auditar(a, "anonimizacao.negocios_alterados", "anonimizacao", anonId, {
    negocios: escolhidos.length,
  });
  return { ok: true };
}

export async function definirAcesso(
  acesso: Acesso | null,
  anonId: string,
  usuarioIds: string[],
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "editar");
  const x = await anonimizacaoVisivel(a, anonId);
  if (!x?.dono) return { erro: "anonimizacao.erros.soQuemCriou" };
  const ativos = await comTenant(a.tenant.id, (tx) =>
    tx.select({ id: vinculoTenant.usuarioId }).from(vinculoTenant).where(eq(vinculoTenant.situacao, "ativo")),
  );
  const validos = new Set(ativos.map((v) => v.id));
  const escolhidos = [...new Set(usuarioIds)].filter((id) => validos.has(id) && id !== x.criadoPor);
  await comTenant(a.tenant.id, async (tx) => {
    await tx.delete(anonimizacaoAcesso).where(eq(anonimizacaoAcesso.anonimizacaoId, anonId));
    if (escolhidos.length)
      await tx
        .insert(anonimizacaoAcesso)
        .values(
          escolhidos.map((usuarioId) => ({ tenantId: a.tenant.id, anonimizacaoId: anonId, usuarioId })),
        );
  });
  await auditar(a, "anonimizacao.acesso_alterado", "anonimizacao", anonId, { pessoas: escolhidos.length });
  return { ok: true };
}

// --- Termos para os documentos ---------------------------------------------------------------

/**
 * Termos (nomes → códigos) de todas as anonimizações aplicadas ao negócio.
 * Uso interno da camada de serviços: quem chama já conferiu a permissão no
 * documento; os nomes nunca saem do servidor por aqui.
 */
export async function termosDoNegocio(tenantId: string, dealId: string): Promise<Termo[]> {
  const clientes = await comTenant(tenantId, (tx) =>
    tx
      .select({
        id: anonimizacaoCliente.id,
        codigo: anonimizacaoCliente.codigo,
        dados: anonimizacaoCliente.dados,
      })
      .from(anonimizacaoCliente)
      .innerJoin(anonimizacaoDeal, eq(anonimizacaoDeal.anonimizacaoId, anonimizacaoCliente.anonimizacaoId))
      .where(eq(anonimizacaoDeal.dealId, dealId)),
  );
  const termos: Termo[] = [];
  for (const c of clientes) {
    const d = await lerDados(tenantId, c.dados);
    for (const termo of [d.razaoSocial, d.nomeFantasia, ...d.variacoes, ...formasDoCnpj(d.cnpj)])
      if (termo.trim()) termos.push({ termo, codigo: c.codigo, clienteId: c.id });
  }
  return termos;
}

/** CNPJ como aparece nos documentos: com pontuação e só dígitos. */
function formasDoCnpj(cnpj: string): string[] {
  if (cnpj.length !== 14) return [];
  return [cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"), cnpj];
}

/** Nomes por código (para quem vê a tabela, na revisão do envio). */
export async function nomesPorCodigo(tenantId: string, dealId: string): Promise<Map<string, string>> {
  const termos = await termosDoNegocio(tenantId, dealId);
  const mapa = new Map<string, string>();
  for (const t of termos) if (!mapa.has(t.codigo)) mapa.set(t.codigo, t.termo);
  return mapa;
}

// --- Importação de planilha (também fora do modelo, V2) --------------------------------------

export const CAMPOS_DA_IMPORTACAO = [
  "razaoSocial",
  "cnpj",
  "nomeFantasia",
  "variacoes",
  "grupo",
  "ignorar",
] as const;
export type CampoDaImportacao = (typeof CAMPOS_DA_IMPORTACAO)[number];

const PALAVRAS: [CampoDaImportacao, RegExp][] = [
  ["cnpj", /cnpj|cgc/],
  ["nomeFantasia", /fantasia|apelido|marca|nome comercial/],
  ["variacoes", /varia|grafia|outros nomes|tamb[eé]m conhecid|alias|abrevia|sigla/],
  ["grupo", /grupo|holding|conglomerado/],
  ["razaoSocial", /raz[aã]o|denomina|cliente|empresa|nome/],
];

const LIMITE_DE_LINHAS = 5000;

/** Linhas do arquivo: planilha, CSV/TXT (separador detectado) ou texto de DOCX/PDF (uma por linha). */
/** Abas com conteúdo da planilha XLSX (para perguntar qual ler). */
function abasComConteudo(conteudo: Uint8Array) {
  return lerPlanilha(conteudo).filter((x) => x.linhas.some((l) => l.some((c) => c.trim())));
}

/**
 * Aba mais provável de ter a lista de clientes: a que tem cabeçalho com a
 * razão social reconhecida (entre elas, a com mais colunas reconhecidas e
 * mais linhas); sem nenhuma, a primeira com conteúdo.
 */
function abaProvavel(abas: { nome: string; linhas: string[][] }[]): string | undefined {
  const nota = (linhas: string[][]) => {
    const { cabecalho, mapeamento } = interpretarColunas(linhas);
    if (cabecalho < 0 || !mapeamento.includes("razaoSocial")) return 0;
    return 1000 + mapeamento.filter((m) => m !== "ignorar").length * 100 + Math.min(linhas.length, 99);
  };
  const melhor = [...abas].sort((x, y) => nota(y.linhas) - nota(x.linhas))[0];
  return melhor && nota(melhor.linhas) > 0 ? melhor.nome : abas[0]?.nome;
}

/** Linhas da planilha (só XLSX ou CSV): da aba escolhida ou da mais provável. */
async function linhasDoArquivo(
  conteudo: Uint8Array,
  nomeArquivo: string,
  aba?: string,
): Promise<string[][] | null> {
  const ext = nomeArquivo.toLowerCase().split(".").pop() ?? "";
  if (ext === "xlsx") {
    const abas = abasComConteudo(conteudo);
    const escolhida = aba && abas.some((x) => x.nome === aba) ? aba : abaProvavel(abas);
    return abas.find((x) => x.nome === escolhida)?.linhas ?? [];
  }
  if (ext === "csv") {
    const { texto } = lerTexto(conteudo);
    const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
    const amostra = linhas.slice(0, 20).join("\n");
    const sep = [";", "\t", ",", "|"].sort((x, y) => amostra.split(y).length - amostra.split(x).length)[0];
    return linhas.map((l) => dividirCsv(l, sep));
  }
  return null;
}

function dividirCsv(linha: string, sep: string): string[] {
  const saida: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') {
      if (aspas && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else aspas = !aspas;
    } else if (c === sep && !aspas) {
      saida.push(atual.trim());
      atual = "";
    } else atual += c;
  }
  saida.push(atual.trim());
  return saida;
}

/** Interpreta as colunas: procura o cabeçalho nas 10 primeiras linhas; sem cabeçalho, usa a ordem. */
export function interpretarColunas(linhas: string[][]): {
  cabecalho: number;
  mapeamento: CampoDaImportacao[];
} {
  const largura = Math.min(Math.max(0, ...linhas.slice(0, 50).map((l) => l.length)), 30);
  // Cabeçalho: a linha (entre as 10 primeiras) com mais colunas reconhecidas; título solto não conta.
  let melhor: { cabecalho: number; mapeamento: CampoDaImportacao[]; achou: number } | null = null;
  for (let i = 0; i < Math.min(10, linhas.length); i++) {
    const preenchidas = linhas[i].filter((c) => c.trim()).length;
    if (largura > 1 && preenchidas < 2) continue;
    const mapa: CampoDaImportacao[] = [];
    let achou = 0;
    for (let c = 0; c < largura; c++) {
      const texto = normalizar(linhas[i][c] ?? "");
      const campo = texto && texto.length < 60 ? PALAVRAS.find(([, re]) => re.test(texto))?.[0] : undefined;
      if (campo && !mapa.includes(campo)) {
        mapa.push(campo);
        achou++;
      } else mapa.push("ignorar");
    }
    if (achou && mapa.includes("razaoSocial") && (!melhor || achou > melhor.achou))
      melhor = { cabecalho: i, mapeamento: mapa, achou };
  }
  if (melhor) return { cabecalho: melhor.cabecalho, mapeamento: melhor.mapeamento };
  // Sem cabeçalho: primeira coluna com texto vira razão social; a segunda, nome fantasia.
  const mapa: CampoDaImportacao[] = Array.from({ length: largura }, () => "ignorar");
  const comTexto = [...Array(largura).keys()].filter((c) =>
    linhas.slice(0, 20).some((l) => /\p{L}{3,}/u.test(l[c] ?? "") && !/^\d[\d./-]*$/.test(l[c] ?? "")),
  );
  if (comTexto[0] !== undefined) mapa[comTexto[0]] = "razaoSocial";
  if (comTexto[1] !== undefined) mapa[comTexto[1]] = "nomeFantasia";
  return { cabecalho: -1, mapeamento: mapa };
}

export type PreviaDaImportacao = {
  colunas: string[];
  exemplos: string[][];
  mapeamento: CampoDaImportacao[];
  cabecalho: number;
  total: number;
  /** Abas com conteúdo (XLSX); com mais de uma, a tela pergunta qual ler. */
  abas: string[];
  aba: string | null;
};

export async function previaDaImportacao(
  acesso: Acesso | null,
  anonId: string,
  conteudo: Uint8Array,
  nomeArquivo: string,
  aba?: string,
): Promise<PreviaDaImportacao | ErroDeServico> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "criar");
  if (!(await anonimizacaoVisivel(a, anonId))) return { erro: "anonimizacao.erros.naoEncontrada" };
  const linhas = await linhasDoArquivo(conteudo, nomeArquivo, aba);
  const lidas = nomeArquivo.toLowerCase().endsWith(".xlsx") ? abasComConteudo(conteudo) : [];
  const abas = lidas.map((x) => x.nome);
  const abaUsada = aba && abas.includes(aba) ? aba : abaProvavel(lidas);
  if (!linhas) return { erro: "anonimizacao.erros.formatoDaImportacao" };
  if (!linhas.length) return { erro: "anonimizacao.erros.planilhaVazia" };
  const { cabecalho, mapeamento } = interpretarColunas(linhas);
  const dados = linhas.slice(cabecalho + 1);
  return {
    colunas: mapeamento.map((_, c) => (cabecalho >= 0 ? (linhas[cabecalho][c] ?? "") : "")),
    exemplos: dados.slice(0, 8).map((l) => mapeamento.map((_, c) => l[c] ?? "")),
    mapeamento,
    cabecalho,
    total: Math.min(dados.length, LIMITE_DE_LINHAS),
    abas,
    aba: abaUsada ?? null,
  };
}

/** Cria os clientes das linhas, com o mapeamento confirmado; ignora nomes já cadastrados. */
export async function importarClientes(
  acesso: Acesso | null,
  anonId: string,
  conteudo: Uint8Array,
  nomeArquivo: string,
  cabecalho: number,
  mapeamento: string[],
  aba?: string,
): Promise<{ ok: true; criados: number; repetidos: number; invalidos: number } | ErroDeServico> {
  const a = await exigirPermissao(acesso, "anonimizacoes", "criar");
  if (!(await anonimizacaoVisivel(a, anonId))) return { erro: "anonimizacao.erros.naoEncontrada" };
  const mapa = mapeamento.map((m) =>
    (CAMPOS_DA_IMPORTACAO as readonly string[]).includes(m) ? (m as CampoDaImportacao) : "ignorar",
  );
  if (!mapa.includes("razaoSocial")) return { erro: "anonimizacao.erros.semRazaoSocial" };
  const linhas = await linhasDoArquivo(conteudo, nomeArquivo, aba);
  if (!linhas) return { erro: "anonimizacao.erros.formatoDaImportacao" };
  const existentes = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ dados: anonimizacaoCliente.dados })
      .from(anonimizacaoCliente)
      .where(eq(anonimizacaoCliente.anonimizacaoId, anonId)),
  );
  const ja = new Set<string>();
  for (const e of existentes) ja.add(normalizar((await lerDados(a.tenant.id, e.dados)).razaoSocial));
  let criados = 0;
  let repetidos = 0;
  let invalidos = 0;
  for (const l of linhas.slice(Math.max(0, cabecalho + 1), Math.max(0, cabecalho + 1) + LIMITE_DE_LINHAS)) {
    const valor = (campo: CampoDaImportacao) =>
      mapa
        .map((m, c) => (m === campo ? (l[c] ?? "").trim() : ""))
        .filter(Boolean)
        .join(campo === "variacoes" ? ";" : " ");
    const d = DadosCliente.safeParse({
      razaoSocial: valor("razaoSocial"),
      cnpj: valor("cnpj"),
      nomeFantasia: valor("nomeFantasia"),
      variacoes: valor("variacoes").split(/[;|\n]/),
      grupo: valor("grupo"),
    });
    if (!d.success) {
      if (l.some((c) => c.trim())) invalidos++;
      continue;
    }
    const chave = normalizar(d.data.razaoSocial);
    if (ja.has(chave)) {
      repetidos++;
      continue;
    }
    ja.add(chave);
    await inserirCliente(a, anonId, d.data);
    criados++;
  }
  await auditar(a, "anonimizacao.importada", "anonimizacao", anonId, { criados, repetidos });
  return { ok: true, criados, repetidos, invalidos };
}

/** Modelo padrão da planilha de importação (XLSX). */
export function modeloDaPlanilha(rotulos: {
  razao: string;
  cnpj: string;
  fantasia: string;
  variacoes: string;
  grupo: string;
}) {
  return planilhaSimples("Clientes", [
    [rotulos.razao, rotulos.cnpj, rotulos.fantasia, rotulos.variacoes, rotulos.grupo],
    [
      "Exemplo Comércio de Alimentos Ltda",
      "11.222.333/0001-81",
      "Exemplo Alimentos",
      "Exemplo Com.; Ex. Alimentos",
      "Grupo Exemplo",
    ],
    ["Exemplo Logística S.A.", "", "Exemplo Log", "", "Grupo Exemplo"],
  ]);
}

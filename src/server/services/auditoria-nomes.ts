import { and, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import {
  anonimizacao,
  anonimizacaoAcesso,
  categoriaDocumento,
  contrato,
  contratoAcesso,
  deal,
  dealEtapa,
  documento,
  documentoVersao,
  empresa,
  grupoEconomico,
  oferta,
  ofertaAcesso,
  papelEmpresa,
  participacaoDeal,
  perfil,
  perfilUsuario,
  pessoa,
  templateDocumento,
  usuario,
  valuation,
  valuationAcesso,
  versaoAcesso,
} from "@/server/db/esquema";
import type { AcessoTenant } from "./acesso";
import { nomeVisivel } from "./negocios";
import type { Tx } from "./situacao-de-acesso";

/**
 * Nomes legíveis na auditoria: os eventos guardam só identificadores; na hora
 * de exibir, cada identificador conhecido vira o nome atual do registro,
 * "registro excluído" (não existe mais) ou "registro sem acesso" (a pessoa
 * não vê aquele registro). Em lote: uma consulta por tipo de registro, nunca
 * por linha. Só nomes e títulos: nenhum dado pessoal ou sensível (CPF, RG,
 * cônjuge, salário, conta bancária) é lido aqui.
 *
 * Regra de acesso (conservadora: na dúvida, "sem acesso"):
 * - administrador do tenant vê todos os nomes;
 * - negócio e etapa: só quem participa do negócio (participação válida);
 * - empresa, pessoa e grupo econômico: quem tem "Empresas × ver";
 * - documento, versão, oferta, contrato, anonimização e valuation: quem criou
 *   ou está na lista de acesso (por usuário ou por um dos seus perfis) e, se o
 *   registro é de um negócio, participa dele; valuation também exige
 *   "Valuations × ver";
 * - usuário, perfil, papel, categoria e template: cadastros de apoio, visíveis
 *   a quem consulta a auditoria.
 */

export type TipoDeReferencia =
  | "negocio"
  | "empresa"
  | "pessoa"
  | "usuario"
  | "perfil"
  | "papel"
  | "documento"
  | "versao"
  | "oferta"
  | "contrato"
  | "valuation"
  | "template"
  | "categoria"
  | "etapa"
  | "anonimizacao"
  | "grupo";

export type EstadoDaReferencia = "nome" | "excluido" | "semAcesso";

export type Referencia = {
  tipo: TipoDeReferencia;
  id: string;
  estado: EstadoDaReferencia;
  /** Só quando `estado` é "nome". */
  nome: string | null;
};

/** Chave dos detalhes do evento → tipo de registro que o identificador aponta. */
export const CHAVES_DE_REFERENCIA: Record<string, TipoDeReferencia> = {
  dealId: "negocio",
  negocioId: "negocio",
  empresaId: "empresa",
  removidaId: "empresa",
  sociaId: "empresa",
  compradoraId: "empresa",
  pessoaId: "pessoa",
  usuarioId: "usuario",
  perfilId: "perfil",
  papelId: "papel",
  documentoId: "documento",
  versaoId: "versao",
  ofertaId: "oferta",
  contratoId: "contrato",
  valuationId: "valuation",
  templateId: "template",
  categoriaId: "categoria",
  etapaId: "etapa",
  anonimizacaoId: "anonimizacao",
};

/** Tipo do alvo do evento (coluna alvo_tipo) → tipo de registro. */
export const ALVOS_DE_REFERENCIA: Record<string, TipoDeReferencia> = {
  deal: "negocio",
  empresa: "empresa",
  pessoa: "pessoa",
  usuario: "usuario",
  perfil: "perfil",
  papel_empresa: "papel",
  contrato: "contrato",
  valuation: "valuation",
  template: "template",
  anonimizacao: "anonimizacao",
  grupo_economico: "grupo",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PedidoDeReferencia = { tipo: TipoDeReferencia; id: string };
export const chaveDaReferencia = (tipo: TipoDeReferencia, id: string) => `${tipo}:${id}`;

/** Referências citadas por um evento: dos detalhes (por chave conhecida) e do alvo. */
export function referenciasDoEvento(e: {
  alvoTipo: string | null;
  alvoId: string | null;
  detalhes: Record<string, string | number | boolean | null> | null;
}): { origem: string; pedido: PedidoDeReferencia }[] {
  const r: { origem: string; pedido: PedidoDeReferencia }[] = [];
  const alvo = e.alvoTipo ? ALVOS_DE_REFERENCIA[e.alvoTipo] : undefined;
  if (alvo && e.alvoId && UUID.test(e.alvoId))
    r.push({ origem: "alvo", pedido: { tipo: alvo, id: e.alvoId } });
  for (const [k, v] of Object.entries(e.detalhes ?? {})) {
    const tipo = CHAVES_DE_REFERENCIA[k];
    if (tipo && typeof v === "string" && UUID.test(v)) r.push({ origem: k, pedido: { tipo, id: v } });
  }
  return r;
}

/** O que a pessoa pode ver, calculado uma vez por página (fora da transação). */
export type PodeVerNaAuditoria = { empresas: boolean; valuations: boolean };

type Linha = { id: string; nome: string | null; ok: boolean };
type Lista = { usuarioId: string | null; perfilId?: string | null }[];

/**
 * Resolve, em lote, os registros pedidos. Devolve um mapa `tipo:id` →
 * referência; todo pedido tem resposta (nome, excluído ou sem acesso).
 */
export async function resolverReferencias(
  tx: Tx,
  a: AcessoTenant,
  pedidos: PedidoDeReferencia[],
  pode: PodeVerNaAuditoria,
): Promise<Map<string, Referencia>> {
  const idsDe = (t: TipoDeReferencia) => [...new Set(pedidos.filter((p) => p.tipo === t).map((p) => p.id))];
  const adm = a.administrador;
  const eu = a.usuario.id;

  // Participação e perfis da pessoa (só para quem não é administrador).
  let meusNegocios = new Set<string>();
  let meusPerfis = new Set<string>();
  if (!adm && pedidos.length) {
    const [parts, doTenant] = await Promise.all([
      tx
        .select({ dealId: participacaoDeal.dealId, perfilId: participacaoDeal.perfilId })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .where(
          and(
            eq(pessoa.usuarioId, eu),
            or(isNull(participacaoDeal.prazo), gte(participacaoDeal.prazo, sql`current_date`)),
          ),
        ),
      tx.select({ id: perfilUsuario.perfilId }).from(perfilUsuario).where(eq(perfilUsuario.usuarioId, eu)),
    ]);
    meusNegocios = new Set(parts.map((p) => p.dealId));
    meusPerfis = new Set([
      ...doTenant.map((p) => p.id),
      ...parts.flatMap((p) => (p.perfilId ? [p.perfilId] : [])),
    ]);
  }
  const participa = (dealId: string | null) => adm || dealId === null || meusNegocios.has(dealId);
  const naLista = (criador: string | null, lista: Lista) =>
    adm ||
    criador === eu ||
    lista.some((x) => x.usuarioId === eu || (x.perfilId != null && meusPerfis.has(x.perfilId)));

  const achados = new Map<string, Linha[]>();
  const trabalhos: Promise<void>[] = [];
  const consulta = (t: TipoDeReferencia, f: (ids: string[]) => Promise<Linha[]>) => {
    const ids = idsDe(t);
    if (ids.length)
      trabalhos.push(
        f(ids).then((l) => {
          achados.set(t, l);
        }),
      );
  };

  consulta("negocio", async (ids) =>
    (
      await tx
        .select({ id: deal.id, n: deal.numero, c: deal.codinome })
        .from(deal)
        .where(inArray(deal.id, ids))
    ).map((d) => ({ id: d.id, nome: nomeVisivel(d.n, d.c), ok: participa(d.id) })),
  );
  consulta("empresa", async (ids) =>
    (
      await tx
        .select({ id: empresa.id, f: empresa.nomeFantasia, r: empresa.razaoSocial })
        .from(empresa)
        .where(inArray(empresa.id, ids))
    ).map((e) => ({ id: e.id, nome: e.f || e.r, ok: adm || pode.empresas })),
  );
  consulta("pessoa", async (ids) =>
    (await tx.select({ id: pessoa.id, nome: pessoa.nome }).from(pessoa).where(inArray(pessoa.id, ids))).map(
      (p) => ({ id: p.id, nome: p.nome, ok: adm || pode.empresas }),
    ),
  );
  consulta("grupo", async (ids) =>
    (
      await tx
        .select({ id: grupoEconomico.id, nome: grupoEconomico.nome })
        .from(grupoEconomico)
        .where(inArray(grupoEconomico.id, ids))
    ).map((g) => ({ id: g.id, nome: g.nome, ok: adm || pode.empresas })),
  );
  consulta("usuario", async (ids) =>
    (
      await tx.select({ id: usuario.id, nome: usuario.name }).from(usuario).where(inArray(usuario.id, ids))
    ).map((u) => ({ id: u.id, nome: u.nome, ok: true })),
  );
  consulta("perfil", async (ids) =>
    (await tx.select({ id: perfil.id, nome: perfil.nome }).from(perfil).where(inArray(perfil.id, ids))).map(
      (p) => ({ id: p.id, nome: p.nome, ok: true }),
    ),
  );
  consulta("papel", async (ids) =>
    (
      await tx
        .select({ id: papelEmpresa.id, nome: papelEmpresa.nome })
        .from(papelEmpresa)
        .where(inArray(papelEmpresa.id, ids))
    ).map((p) => ({ id: p.id, nome: p.nome, ok: true })),
  );
  consulta("categoria", async (ids) =>
    (
      await tx
        .select({ id: categoriaDocumento.id, nome: categoriaDocumento.nome })
        .from(categoriaDocumento)
        .where(inArray(categoriaDocumento.id, ids))
    ).map((c) => ({ id: c.id, nome: c.nome, ok: true })),
  );
  consulta("template", async (ids) =>
    (
      await tx
        .select({ id: templateDocumento.id, nome: templateDocumento.nome })
        .from(templateDocumento)
        .where(inArray(templateDocumento.id, ids))
    ).map((t) => ({ id: t.id, nome: t.nome, ok: true })),
  );
  consulta("etapa", async (ids) =>
    (
      await tx
        .select({ id: dealEtapa.id, nome: dealEtapa.nome, dealId: dealEtapa.dealId })
        .from(dealEtapa)
        .where(inArray(dealEtapa.id, ids))
    ).map((e) => ({ id: e.id, nome: e.nome, ok: participa(e.dealId) })),
  );

  // Documento e versão: a lista de acesso é a da versão.
  const idsDeVersao = idsDe("versao");
  const idsDeDocumento = idsDe("documento");
  if (idsDeVersao.length || idsDeDocumento.length) {
    trabalhos.push(
      (async () => {
        const versoes = await tx
          .select({
            id: documentoVersao.id,
            documentoId: documentoVersao.documentoId,
            numero: documentoVersao.numero,
            enviadoPor: documentoVersao.enviadoPor,
            titulo: documento.titulo,
            dealId: documento.dealId,
          })
          .from(documentoVersao)
          .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
          .where(
            or(
              idsDeVersao.length ? inArray(documentoVersao.id, idsDeVersao) : undefined,
              idsDeDocumento.length ? inArray(documentoVersao.documentoId, idsDeDocumento) : undefined,
            ),
          );
        const docs = idsDeDocumento.length
          ? await tx
              .select({
                id: documento.id,
                titulo: documento.titulo,
                dealId: documento.dealId,
                criadoPor: documento.criadoPor,
              })
              .from(documento)
              .where(inArray(documento.id, idsDeDocumento))
          : [];
        const acessos = versoes.length
          ? await tx
              .select({
                versaoId: versaoAcesso.versaoId,
                usuarioId: versaoAcesso.usuarioId,
                perfilId: versaoAcesso.perfilId,
              })
              .from(versaoAcesso)
              .where(
                inArray(
                  versaoAcesso.versaoId,
                  versoes.map((v) => v.id),
                ),
              )
          : [];
        const podeVer = (v: (typeof versoes)[number]) =>
          participa(v.dealId) &&
          naLista(
            v.enviadoPor,
            acessos.filter((x) => x.versaoId === v.id),
          );
        achados.set(
          "versao",
          versoes
            .filter((v) => idsDeVersao.includes(v.id))
            .map((v) => ({ id: v.id, nome: `${v.titulo} (v${v.numero})`, ok: podeVer(v) })),
        );
        achados.set(
          "documento",
          docs.map((d) => ({
            id: d.id,
            nome: d.titulo,
            ok:
              participa(d.dealId) &&
              (adm || d.criadoPor === eu || versoes.some((v) => v.documentoId === d.id && podeVer(v))),
          })),
        );
      })(),
    );
  }

  consulta("oferta", async (ids) => {
    const os = await tx
      .select({
        id: oferta.id,
        instrumento: oferta.instrumento,
        compradora: sql<string>`(select coalesce(e.nome_fantasia, e.razao_social) from empresa e where e.id = ${oferta.compradoraId})`,
        dealId: oferta.dealId,
        criadoPor: oferta.criadoPor,
      })
      .from(oferta)
      .where(inArray(oferta.id, ids));
    const ac = os.length
      ? await tx
          .select({
            id: ofertaAcesso.ofertaId,
            usuarioId: ofertaAcesso.usuarioId,
            perfilId: ofertaAcesso.perfilId,
          })
          .from(ofertaAcesso)
          .where(inArray(ofertaAcesso.ofertaId, ids))
      : [];
    return os.map((o) => ({
      id: o.id,
      nome: `${o.instrumento.toUpperCase().replace("_", " ")} · ${o.compradora}`,
      ok:
        participa(o.dealId) &&
        naLista(
          o.criadoPor,
          ac.filter((x) => x.id === o.id),
        ),
    }));
  });
  consulta("contrato", async (ids) => {
    const cs = await tx
      .select({
        id: contrato.id,
        titulo: contrato.titulo,
        dealId: contrato.dealId,
        criadoPor: contrato.criadoPor,
      })
      .from(contrato)
      .where(inArray(contrato.id, ids));
    const ac = cs.length
      ? await tx
          .select({
            id: contratoAcesso.contratoId,
            usuarioId: contratoAcesso.usuarioId,
            perfilId: contratoAcesso.perfilId,
          })
          .from(contratoAcesso)
          .where(inArray(contratoAcesso.contratoId, ids))
      : [];
    return cs.map((c) => ({
      id: c.id,
      nome: c.titulo,
      ok:
        participa(c.dealId) &&
        naLista(
          c.criadoPor,
          ac.filter((x) => x.id === c.id),
        ),
    }));
  });
  consulta("valuation", async (ids) => {
    const vs = await tx
      .select({
        id: valuation.id,
        titulo: valuation.titulo,
        dealId: valuation.dealId,
        criadoPor: valuation.criadoPor,
      })
      .from(valuation)
      .where(inArray(valuation.id, ids));
    const ac = vs.length
      ? await tx
          .select({
            id: valuationAcesso.valuationId,
            usuarioId: valuationAcesso.usuarioId,
            perfilId: valuationAcesso.perfilId,
          })
          .from(valuationAcesso)
          .where(inArray(valuationAcesso.valuationId, ids))
      : [];
    return vs.map((v) => ({
      id: v.id,
      nome: v.titulo,
      ok:
        (adm || pode.valuations) &&
        participa(v.dealId) &&
        naLista(
          v.criadoPor,
          ac.filter((x) => x.id === v.id),
        ),
    }));
  });
  consulta("anonimizacao", async (ids) => {
    const an = await tx
      .select({ id: anonimizacao.id, nome: anonimizacao.nome, criadoPor: anonimizacao.criadoPor })
      .from(anonimizacao)
      .where(inArray(anonimizacao.id, ids));
    const ac = an.length
      ? await tx
          .select({ id: anonimizacaoAcesso.anonimizacaoId, usuarioId: anonimizacaoAcesso.usuarioId })
          .from(anonimizacaoAcesso)
          .where(inArray(anonimizacaoAcesso.anonimizacaoId, ids))
      : [];
    return an.map((x) => ({
      id: x.id,
      nome: x.nome,
      ok: naLista(
        x.criadoPor,
        ac.filter((y) => y.id === x.id),
      ),
    }));
  });

  await Promise.all(trabalhos);

  const saida = new Map<string, Referencia>();
  for (const p of pedidos) {
    const linha = achados.get(p.tipo)?.find((l) => l.id === p.id);
    saida.set(chaveDaReferencia(p.tipo, p.id), {
      tipo: p.tipo,
      id: p.id,
      estado: !linha ? "excluido" : linha.ok ? "nome" : "semAcesso",
      nome: linha?.ok ? linha.nome : null,
    });
  }
  return saida;
}

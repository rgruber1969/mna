import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { previaDoEmail, type PreviaDoEmail } from "@/server/email/previa";
import { CATALOGO_DE_EMAILS } from "@/server/email/catalogo";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import { avisarPorEmail } from "./negocios-avisos";
import {
  deal,
  documento,
  documentoVersao,
  ebookVersao,
  envioExterno,
  envioExternoDownload,
  envioExternoItem,
  eventoAuditoria,
  participacaoDeal,
  pedidoDocumentos,
  perfil,
  pessoa,
  usuario,
  type SituacaoDoEnvioExterno,
} from "@/server/db/esquema";
import { chaveDoArquivo, gerarLinkDeDownload, gravarArquivo } from "@/server/arquivos/armazenamento";
import { enviarEmail } from "@/server/email/enviar";
import { montarEmail } from "@/server/email/modelo";
import { urlDaArea } from "@/server/enderecos";
import { AcessoNegado, exigirTenant, tenantPorSlug, type Acesso, type AcessoTenant } from "./acesso";
import { auditar } from "./empresas";
import { consumirLimite, devolverNoLimite, type RegraDeLimite } from "./limite-de-uso";
import { marcaParaEmail } from "./marca";
import {
  empresasDoNegocio,
  ladoDaParticipacao,
  negocioFechado,
  nomeVisivel,
  visaoDoNegocio,
} from "./negocios";
import { notificar } from "./notificacoes";
import { contextoDoDataRoom, versaoAcessivel } from "./documentos";
import { exigirPermissao, pode } from "./permissoes/verificador";
import { exportarPedido, pedidosDoNegocio } from "./pedidos";

/**
 * Envio de materiais para fora do sistema (decisão de 2026-12-02, alternativa A: link com prazo;
 * dominio.md, "Envio para fora").
 *
 * Fluxo: quem tem "Documentos × enviar para fora" (lado vendedor) escolhe versões do data room
 * (e-book e OnePager são versões do data room) que ela mesma pode baixar, o destinatário (nome e e-mail),
 * uma mensagem curta e o prazo (padrão 7 dias, máximo 30). Um coordenador do vendedor aprova (quem montou
 * não aprova o próprio envio, salvo administrador). Ao aprovar, o destinatário recebe um e-mail com o
 * link de uma página pública; ao abri-la, pede um código de 6 dígitos enviado ao mesmo e-mail. Nenhum
 * arquivo vai anexado. Desde 2026-12-08 o envio também leva pedidos de documentos: a planilha respondida,
 * gerada ao montar o envio (com as regras de "Pedidos × baixar") e guardada, para o coordenador aprovar
 * exatamente o arquivo que sai. O token do link, o código e a sessão ficam só como hash; o envio pode ser
 * revogado a qualquer momento; cada download é registrado e auditado.
 */

type Resultado = { ok: true } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;

export const PRAZO_PADRAO_DIAS = 7;
export const PRAZO_MAXIMO_DIAS = 30;
export const MAXIMO_DE_ITENS_POR_ENVIO = 50;
/** Validade do código de 6 dígitos e da sessão aberta com ele. */
const VALIDADE_DO_CODIGO_MS = 10 * 60_000;
export const VALIDADE_DA_SESSAO_MS = 30 * 60_000;
/** Limites (revisão de segurança: limite-de-uso.ts): erros de código e pedidos de código novo. */
export const LIMITE_DE_CODIGO = { porEnvio: 5, porIp: 20, janelaS: 15 * 60 };
export const LIMITE_DE_PEDIDO_DE_CODIGO = { porEnvio: 5, porIp: 20, janelaS: 60 * 60 };

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const hashDoToken = sha256;
const hashDoCodigo = (envioId: string, codigo: string) => sha256(`${envioId}:${codigo}`);
const iguais = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// --- Regras de quem pode o quê --------------------------------------------------------------

/** Coordenador do negócio (perfil "coordenador-deal") que está do lado vendedor, ou administrador. */
async function eCoordenadorDoVendedor(a: AcessoTenant, dealId: string): Promise<boolean> {
  if (a.administrador) return true;
  const [empresas, linhas] = await Promise.all([
    empresasDoNegocio(a, dealId),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({ empresaId: participacaoDeal.empresaId, lado: participacaoDeal.lado })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .innerJoin(perfil, eq(perfil.id, participacaoDeal.perfilId))
        .where(
          and(
            eq(participacaoDeal.dealId, dealId),
            eq(pessoa.usuarioId, a.usuario.id),
            eq(perfil.padrao, "coordenador-deal"),
            sql`(${participacaoDeal.prazo} is null or ${participacaoDeal.prazo} >= current_date)`,
          ),
        ),
    ),
  ]);
  return linhas.some((p) => ladoDaParticipacao(empresas, p) === "vendedor");
}

/** Lado vendedor do negócio (ou administrador). Nega (AcessoNegado) a quem não vê o negócio. */
async function doLadoVendedor(a: AcessoTenant, dealId: string): Promise<boolean> {
  const { visao } = await visaoDoNegocio(a, dealId);
  return a.administrador || visao.lados.has("vendedor");
}

type EnvioGravado = typeof envioExterno.$inferSelect;

/** Situação mostrada: "expirado" não é gravado, vem da data. */
export type SituacaoMostrada = SituacaoDoEnvioExterno | "expirado";
const situacaoMostrada = (e: Pick<EnvioGravado, "situacao" | "expiraEm">): SituacaoMostrada =>
  e.situacao === "enviado" && e.expiraEm && e.expiraEm.getTime() <= Date.now() ? "expirado" : e.situacao;

async function carregarEnvio(a: AcessoTenant, envioId: string): Promise<EnvioGravado | null> {
  if (!uuidValido(envioId)) return null;
  const [e] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(envioExterno).where(eq(envioExterno.id, envioId)),
  );
  return e ?? null;
}

// --- Opções para montar o envio ---------------------------------------------------------------

export type ItemEnviavel = {
  versaoId: string;
  titulo: string;
  numero: number;
  nomeArquivo: string;
  /** E-book ou OnePager liberado (também é uma versão do data room). */
  material: string | null;
};

/**
 * Versões que a pessoa pode incluir num envio: disponíveis (antivírus), que ela vê, pode baixar e pode
 * enviar para fora na etapa do documento; e-book e OnePager só depois de liberados e para quem pode liberar.
 */
export async function itensEnviaveis(a: AcessoTenant, dealId: string): Promise<ItemEnviavel[]> {
  const ctx = await contextoDoDataRoom(a, dealId);
  const [docs, materiais, podeLiberar] = await Promise.all([
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          versaoId: documentoVersao.id,
          titulo: documento.titulo,
          etapaId: documento.etapaId,
          numero: documentoVersao.numero,
          nomeArquivo: documentoVersao.nomeArquivo,
          situacao: documentoVersao.situacao,
        })
        .from(documentoVersao)
        .innerJoin(documento, eq(documento.id, documentoVersao.documentoId))
        .where(and(eq(documento.dealId, dealId), eq(documentoVersao.situacao, "disponivel")))
        .orderBy(asc(documento.titulo), desc(documentoVersao.numero)),
    ),
    comTenant(a.tenant.id, (tx) =>
      tx
        .select({
          versaoId: ebookVersao.documentoVersaoId,
          material: ebookVersao.material,
          situacao: ebookVersao.situacao,
        })
        .from(ebookVersao)
        .where(and(eq(ebookVersao.dealId, dealId), isNotNull(ebookVersao.documentoVersaoId))),
    ),
    pode(a, "ebook", "liberar", { dealId }),
  ]);
  const materialDe = new Map(materiais.map((m) => [m.versaoId!, m]));
  const lista: ItemEnviavel[] = [];
  for (const d of docs) {
    if (!ctx.podeDoc(d.etapaId, "baixar") || !ctx.podeDoc(d.etapaId, "enviarFora")) continue;
    const m = materialDe.get(d.versaoId);
    if (m && (m.situacao !== "disponivel" || !podeLiberar)) continue;
    // Só o que a pessoa vê (lista de acesso por versão): a regra única é a do data room.
    if (!(await versaoAcessivel(a, d.versaoId))) continue;
    lista.push({
      versaoId: d.versaoId,
      titulo: d.titulo,
      numero: d.numero,
      nomeArquivo: d.nomeArquivo,
      material: m?.material ?? null,
    });
  }
  return lista;
}

/** Pedido de documentos que pode ir no envio (a planilha respondida). */
export type PedidoEnviavel = { pedidoId: string; numero: number; titulo: string };

/** Pedidos do negócio que a pessoa vê e pode exportar ("Pedidos × baixar"). */
export async function pedidosEnviaveis(a: AcessoTenant, dealId: string): Promise<PedidoEnviavel[]> {
  if (!(await pode(a, "pedidos", "baixar", { dealId }))) return [];
  const lista = await pedidosDoNegocio(a, dealId);
  return (lista?.pedidos ?? []).map((p) => ({ pedidoId: p.id, numero: p.numero, titulo: p.titulo }));
}

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type EnvioNaTela = {
  id: string;
  destinatarioNome: string;
  destinatarioEmail: string;
  mensagem: string | null;
  prazoDias: number;
  situacao: SituacaoMostrada;
  criadoPor: string | null;
  criadoEm: string;
  decididoPor: string | null;
  decididoEm: string | null;
  expiraEm: string | null;
  /** Número da versão (null nos pedidos de documentos). */
  itens: { id: string; nomeArquivo: string; numero: number | null; titulo: string; downloads: number }[];
  downloads: { itemId: string; em: string }[];
  podeDecidir: boolean;
  podeRevogar: boolean;
};

export type EnviosDoNegocio = {
  envios: EnvioNaTela[];
  podeMontar: boolean;
  fechado: boolean;
  /** Versões que a pessoa pode incluir (vazio se não pode montar). */
  opcoes: ItemEnviavel[];
  /** Pedidos de documentos que a pessoa pode incluir (planilha respondida). */
  pedidos: PedidoEnviavel[];
};

/**
 * Envios do negócio, só para o lado vendedor: quem pode montar ("Documentos × enviar para fora"),
 * os coordenadores (que aprovam) e os administradores. Null para os demais (e para o lado comprador).
 */
export async function enviosDoNegocio(
  acesso: Acesso | null,
  dealId: string,
): Promise<EnviosDoNegocio | null> {
  const a = exigirTenant(acesso);
  if (!uuidValido(dealId)) return null;
  let vendedor = false;
  try {
    vendedor = await doLadoVendedor(a, dealId);
  } catch (e) {
    if (e instanceof AcessoNegado) return null;
    throw e;
  }
  if (!vendedor) return null;
  const [podeMontar, coordenador, fechado] = await Promise.all([
    pode(a, "documentos", "enviarFora", { dealId }),
    eCoordenadorDoVendedor(a, dealId),
    negocioFechado(a, dealId),
  ]);
  if (!podeMontar && !coordenador) return null;
  const linhas = await comTenant(a.tenant.id, async (tx) => {
    const envios = await tx
      .select({ e: envioExterno, criador: usuario.name })
      .from(envioExterno)
      .leftJoin(usuario, eq(usuario.id, envioExterno.criadoPor))
      .where(eq(envioExterno.dealId, dealId))
      .orderBy(desc(envioExterno.criadoEm));
    const ids = envios.map((x) => x.e.id);
    if (ids.length === 0) return { envios, itens: [], downloads: [], decisores: new Map<string, string>() };
    const [itens, downloads, decisores] = await Promise.all([
      tx
        .select({
          id: envioExternoItem.id,
          envioId: envioExternoItem.envioId,
          nomeArquivo: sql<string>`coalesce(${documentoVersao.nomeArquivo}, ${envioExternoItem.nomeArquivo})`,
          numero: documentoVersao.numero,
          titulo: sql<string>`coalesce(${documento.titulo}, ${envioExternoItem.titulo})`,
        })
        .from(envioExternoItem)
        .leftJoin(documentoVersao, eq(documentoVersao.id, envioExternoItem.versaoId))
        .leftJoin(documento, eq(documento.id, documentoVersao.documentoId))
        .where(inArray(envioExternoItem.envioId, ids)),
      tx
        .select()
        .from(envioExternoDownload)
        .where(inArray(envioExternoDownload.envioId, ids))
        .orderBy(desc(envioExternoDownload.em)),
      tx
        .select({ id: usuario.id, nome: usuario.name })
        .from(usuario)
        .where(
          inArray(
            usuario.id,
            envios.map((x) => x.e.decididoPor).filter((x): x is string => Boolean(x)),
          ),
        ),
    ]);
    return { envios, itens, downloads, decisores: new Map(decisores.map((d) => [d.id, d.nome])) };
  });
  return {
    podeMontar,
    fechado: Boolean(fechado),
    opcoes: podeMontar && !fechado ? await itensEnviaveis(a, dealId) : [],
    pedidos: podeMontar && !fechado ? await pedidosEnviaveis(a, dealId) : [],
    envios: linhas.envios.map(({ e, criador }) => {
      const situacao = situacaoMostrada(e);
      const meus = e.criadoPor === a.usuario.id;
      return {
        id: e.id,
        destinatarioNome: e.destinatarioNome,
        destinatarioEmail: e.destinatarioEmail,
        mensagem: e.mensagem,
        prazoDias: e.prazoDias,
        situacao,
        criadoPor: criador,
        criadoEm: e.criadoEm.toISOString(),
        decididoPor: e.decididoPor ? (linhas.decisores.get(e.decididoPor) ?? null) : null,
        decididoEm: e.decididoEm?.toISOString() ?? null,
        expiraEm: e.expiraEm?.toISOString() ?? null,
        itens: linhas.itens
          .filter((i) => i.envioId === e.id)
          .map((i) => ({
            id: i.id,
            nomeArquivo: i.nomeArquivo,
            numero: i.numero,
            titulo: i.titulo,
            downloads: linhas.downloads.filter((d) => d.itemId === i.id).length,
          })),
        downloads: linhas.downloads
          .filter((d) => d.envioId === e.id)
          .map((d) => ({ itemId: d.itemId, em: d.em.toISOString() })),
        podeDecidir:
          !fechado && e.situacao === "aguardando_aprovacao" && coordenador && (a.administrador || !meus),
        podeRevogar:
          (e.situacao === "enviado" || e.situacao === "aguardando_aprovacao") &&
          (a.administrador || coordenador || meus),
      };
    }),
  };
}

// --- Montar o envio ---------------------------------------------------------------------------

const DadosDoEnvio = z.object({
  versaoIds: z.array(z.string()).max(MAXIMO_DE_ITENS_POR_ENVIO, "envios.erros.itensDemais"),
  pedidoIds: z.array(z.string()).max(MAXIMO_DE_ITENS_POR_ENVIO, "envios.erros.itensDemais").default([]),
  nome: z.string().trim().min(2, "envios.erros.nomeObrigatorio").max(120, "envios.erros.textoLongo"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200, "envios.erros.textoLongo")
    .pipe(z.email("envios.erros.emailInvalido")),
  mensagem: z
    .string()
    .trim()
    .max(1000, "envios.erros.textoLongo")
    .transform((v) => v || null),
  prazoDias: z.coerce
    .number()
    .int("envios.erros.prazoInvalido")
    .min(1, "envios.erros.prazoInvalido")
    .max(PRAZO_MAXIMO_DIAS, "envios.erros.prazoInvalido"),
});
export type DadosDoEnvioExterno = z.input<typeof DadosDoEnvio>;

/** Cria o envio (aguardando a aprovação de um coordenador do vendedor) e avisa os aprovadores. */
export async function criarEnvioExterno(
  acesso: Acesso | null,
  dealId: string,
  dados: DadosDoEnvioExterno,
): Promise<{ id: string } | ErroDeServico> {
  const a = await exigirPermissao(acesso, "documentos", "enviarFora", { dealId });
  if (!uuidValido(dealId)) return { erro: "envios.erros.naoEncontrado" };
  // O lado comprador nunca envia para fora, qualquer que seja o perfil.
  if (!(await doLadoVendedor(a, dealId))) throw new AcessoNegado();
  const fechado = await negocioFechado(a, dealId);
  if (fechado) return fechado;
  const r = DadosDoEnvio.safeParse(dados);
  if (!r.success) {
    const i = r.error.issues[0];
    return { erro: i.message.startsWith("envios.") ? i.message : "envios.erros.dadosInvalidos" };
  }
  const d = r.data;
  const ids = [...new Set(d.versaoIds)];
  const pedidoIds = [...new Set(d.pedidoIds)];
  if (ids.length + pedidoIds.length === 0) return { erro: "envios.erros.escolhaItens" };
  if (ids.length + pedidoIds.length > MAXIMO_DE_ITENS_POR_ENVIO) return { erro: "envios.erros.itensDemais" };
  if (![...ids, ...pedidoIds].every(uuidValido)) return { erro: "envios.erros.itemInvalido" };
  // Pedidos: só os que a pessoa vê e pode exportar; a planilha é gerada agora e guardada.
  const pedidosOk = new Set((await pedidosEnviaveis(a, dealId)).map((p) => p.pedidoId));
  if (pedidoIds.some((id) => !pedidosOk.has(id))) return { erro: "envios.erros.itemSemPermissao" };
  const planilhas: { id: string; pedidoId: string; titulo: string; nomeArquivo: string; conteudo: Buffer }[] =
    [];
  for (const pedidoId of pedidoIds) {
    const x = await exportarPedido(a, pedidoId);
    if ("erro" in x) return x;
    const [p] = await comTenant(a.tenant.id, (tx) =>
      tx
        .select({ titulo: pedidoDocumentos.titulo })
        .from(pedidoDocumentos)
        .where(eq(pedidoDocumentos.id, pedidoId)),
    );
    planilhas.push({
      id: randomUUID(),
      pedidoId,
      titulo: p?.titulo ?? x.nome,
      nomeArquivo: x.nome,
      conteudo: Buffer.from(x.conteudo, "base64"),
    });
  }
  // Cada item passa pelas mesmas regras do download no data room, mais "enviar para fora".
  const enviaveis = new Set((await itensEnviaveis(a, dealId)).map((i) => i.versaoId));
  for (const id of ids) {
    if (enviaveis.has(id)) continue;
    const x = await versaoAcessivel(a, id);
    if (!x || x.dealId !== dealId) return { erro: "envios.erros.itemInvalido" };
    if (x.v.situacao !== "disponivel") return { erro: "envios.erros.itemIndisponivel" };
    return { erro: "envios.erros.itemSemPermissao" };
  }
  const envioId = await comTenant(a.tenant.id, async (tx) => {
    const [e] = await tx
      .insert(envioExterno)
      .values({
        tenantId: a.tenant.id,
        dealId,
        criadoPor: a.usuario.id,
        destinatarioNome: d.nome,
        destinatarioEmail: d.email,
        mensagem: d.mensagem,
        prazoDias: d.prazoDias,
      })
      .returning({ id: envioExterno.id });
    if (ids.length)
      await tx
        .insert(envioExternoItem)
        .values(ids.map((versaoId) => ({ tenantId: a.tenant.id, envioId: e.id, versaoId })));
    for (const pl of planilhas) {
      const chave = chaveDoArquivo(a.tenant.id, "envios", e.id, `${pl.id}.xlsx`);
      await gravarArquivo(chave, pl.conteudo, XLSX);
      await tx.insert(envioExternoItem).values({
        id: pl.id,
        tenantId: a.tenant.id,
        envioId: e.id,
        pedidoId: pl.pedidoId,
        titulo: pl.titulo,
        nomeArquivo: pl.nomeArquivo,
        chave,
        tamanho: pl.conteudo.length,
      });
    }
    return e.id;
  });
  // Auditoria sem nome nem e-mail do destinatário (ADR-0007): só o código do envio e as contagens.
  await auditar(a, "envio_externo.criado", "deal", dealId, {
    envioId,
    itens: ids.length + pedidoIds.length,
    pedidos: pedidoIds.length,
    prazoDias: d.prazoDias,
  });
  await avisarAprovadores(a, dealId);
  return { id: envioId };
}

/** Avisa os coordenadores do lado vendedor (menos quem montou), no sino e por e-mail, de que há um envio para aprovar. */
async function avisarAprovadores(a: AcessoTenant, dealId: string) {
  const empresas = await empresasDoNegocio(a, dealId);
  const aviso = await comTenant(a.tenant.id, async (tx) => {
    const [n] = await tx
      .select({ numero: deal.numero, codinome: deal.codinome })
      .from(deal)
      .where(eq(deal.id, dealId));
    const coordenadores = await tx
      .select({
        usuarioId: pessoa.usuarioId,
        empresaId: participacaoDeal.empresaId,
        lado: participacaoDeal.lado,
      })
      .from(participacaoDeal)
      .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
      .innerJoin(perfil, eq(perfil.id, participacaoDeal.perfilId))
      .where(
        and(
          eq(participacaoDeal.dealId, dealId),
          eq(perfil.padrao, "coordenador-deal"),
          isNotNull(pessoa.usuarioId),
          sql`(${participacaoDeal.prazo} is null or ${participacaoDeal.prazo} >= current_date)`,
        ),
      );
    const destinos = new Set(
      coordenadores
        .filter((c) => ladoDaParticipacao(empresas, c) === "vendedor")
        .map((c) => c.usuarioId!)
        .filter((u) => u !== a.usuario.id),
    );
    for (const u of destinos)
      await notificar(
        tx,
        a.tenant.id,
        u,
        "envio_externo_aguardando",
        { negocio: n ? nomeVisivel(n.numero, n.codinome) : "" },
        `/negocios/${dealId}?aba=envios`,
      );
    return { destinos: [...destinos], negocio: n ? nomeVisivel(n.numero, n.codinome) : "" };
  });
  // Também por e-mail (2026-12-07), sem o que vai nem para quem (sigilo).
  await avisarPorEmail(
    a,
    aviso.destinos,
    "envioExternoAguardando",
    aviso.negocio,
    dealId,
    { autor: a.usuario.nome },
    `/negocios/${dealId}?aba=envios`,
  );
}

// --- Decidir e revogar ------------------------------------------------------------------------

/** Carrega o envio e confere que a pessoa pode decidir (coordenador do vendedor; não o próprio, salvo administrador). */
async function envioParaDecidir(a: AcessoTenant, envioId: string) {
  const e = await carregarEnvio(a, envioId);
  if (!e) return { erro: "envios.erros.naoEncontrado" } as ErroDeServico;
  if (!(await doLadoVendedor(a, e.dealId)) || !(await eCoordenadorDoVendedor(a, e.dealId)))
    return { erro: "envios.erros.soCoordenador" } as ErroDeServico;
  if (e.criadoPor === a.usuario.id && !a.administrador)
    return { erro: "envios.erros.proprioEnvio" } as ErroDeServico;
  if (e.situacao !== "aguardando_aprovacao")
    return { erro: "envios.erros.situacaoNaoPermite" } as ErroDeServico;
  const fechado = await negocioFechado(a, e.dealId);
  if (fechado) return fechado;
  return e;
}

/** Aprova: gera o link (só o hash fica guardado) e manda o e-mail ao destinatário, sem anexo. */
export async function aprovarEnvioExterno(acesso: Acesso | null, envioId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const e = await envioParaDecidir(a, envioId);
  if ("erro" in e) return e;
  // Os arquivos precisam continuar disponíveis (antivírus) na hora da aprovação.
  const itens = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ situacao: documentoVersao.situacao, chave: envioExternoItem.chave })
      .from(envioExternoItem)
      .leftJoin(documentoVersao, eq(documentoVersao.id, envioExternoItem.versaoId))
      .where(eq(envioExternoItem.envioId, e.id)),
  );
  // A planilha do pedido já foi gerada e guardada ao montar o envio.
  if (itens.length === 0 || itens.some((i) => !i.chave && i.situacao !== "disponivel"))
    return { erro: "envios.erros.itemIndisponivel" };

  const token = randomBytes(24).toString("base64url");
  const agora = new Date();
  const expiraEm = new Date(agora.getTime() + e.prazoDias * 86_400_000);
  const marcado = await comTenant(a.tenant.id, (tx) =>
    tx
      .update(envioExterno)
      .set({
        situacao: "enviado",
        tokenHash: hashDoToken(token),
        decididoPor: a.usuario.id,
        decididoEm: agora,
        expiraEm,
      })
      .where(and(eq(envioExterno.id, e.id), eq(envioExterno.situacao, "aguardando_aprovacao")))
      .returning({ id: envioExterno.id }),
  );
  if (marcado.length === 0) return { erro: "envios.erros.situacaoNaoPermite" };

  const [tr, marca] = await Promise.all([tradutor(), marcaParaEmail(a.tenant.id)]);
  const escritorio = marca?.nome ?? a.tenant.nomeExibido;
  const data = expiraEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  try {
    await enviarEmail(
      montarEmail({
        para: e.destinatarioEmail,
        ...CATALOGO_DE_EMAILS.envioParaFora.montar(tr, {
          nome: e.destinatarioNome,
          escritorio,
          n: itens.length,
          mensagem: e.mensagem,
          data,
          url: urlDaArea({ tipo: "tenant", slug: a.tenant.slug }, `/e/${token}`),
        }),
        marca,
      }),
    );
  } catch {
    // Sem log do destinatário nem do conteúdo (ADR-0007). Sem e-mail não há envio: volta a aguardar.
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(envioExterno)
        .set({
          situacao: "aguardando_aprovacao",
          tokenHash: null,
          decididoPor: null,
          decididoEm: null,
          expiraEm: null,
        })
        .where(eq(envioExterno.id, e.id)),
    );
    return { erro: "envios.erros.emailFalhou" };
  }
  await auditar(a, "envio_externo.aprovado", "deal", e.dealId, {
    envioId: e.id,
    itens: itens.length,
    prazoDias: e.prazoDias,
  });
  await avisarDecisao(a, e, "aprovado");
  return { ok: true };
}

export async function recusarEnvioExterno(acesso: Acesso | null, envioId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const e = await envioParaDecidir(a, envioId);
  if ("erro" in e) return e;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(envioExterno)
      .set({ situacao: "recusado", decididoPor: a.usuario.id, decididoEm: new Date() })
      .where(eq(envioExterno.id, e.id)),
  );
  await auditar(a, "envio_externo.recusado", "deal", e.dealId, { envioId: e.id });
  await avisarDecisao(a, e, "recusado");
  return { ok: true };
}

async function avisarDecisao(a: AcessoTenant, e: EnvioGravado, resultado: "aprovado" | "recusado") {
  if (!e.criadoPor || e.criadoPor === a.usuario.id) return;
  await comTenant(a.tenant.id, async (tx) => {
    const [n] = await tx
      .select({ numero: deal.numero, codinome: deal.codinome })
      .from(deal)
      .where(eq(deal.id, e.dealId));
    await notificar(
      tx,
      a.tenant.id,
      e.criadoPor!,
      resultado === "aprovado" ? "envio_externo_aprovado" : "envio_externo_recusado",
      { negocio: n ? nomeVisivel(n.numero, n.codinome) : "" },
      `/negocios/${e.dealId}?aba=envios`,
    );
  });
}

/** Revoga a qualquer momento (o link deixa de valer na hora): quem montou, coordenador do vendedor ou administrador. */
export async function revogarEnvioExterno(acesso: Acesso | null, envioId: string): Promise<Resultado> {
  const a = exigirTenant(acesso);
  const e = await carregarEnvio(a, envioId);
  if (!e || !(await doLadoVendedor(a, e.dealId))) return { erro: "envios.erros.naoEncontrado" };
  const autorizado =
    a.administrador || e.criadoPor === a.usuario.id || (await eCoordenadorDoVendedor(a, e.dealId));
  if (!autorizado) throw new AcessoNegado();
  if (e.situacao !== "enviado" && e.situacao !== "aguardando_aprovacao")
    return { erro: "envios.erros.situacaoNaoPermite" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(envioExterno)
      .set({
        situacao: "revogado",
        tokenHash: null,
        codigoHash: null,
        codigoExpiraEm: null,
        sessaoHash: null,
        sessaoExpiraEm: null,
        revogadoPor: a.usuario.id,
        revogadoEm: new Date(),
      })
      .where(eq(envioExterno.id, e.id)),
  );
  await auditar(a, "envio_externo.revogado", "deal", e.dealId, { envioId: e.id });
  return { ok: true };
}

// --- Página pública (sem login) ---------------------------------------------------------------

const FORMATO_DO_TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

/** Registro de auditoria de quem não tem conta (ator nulo; nunca e-mail, nome nem IP). */
async function auditarPublico(
  tenantId: string,
  tipo: string,
  dealId: string,
  detalhes: Record<string, string | number | boolean>,
) {
  await comTenant(tenantId, (tx) =>
    tx.insert(eventoAuditoria).values({
      tenantId,
      tipo,
      atorId: null,
      alvoTipo: "deal",
      alvoId: dealId,
      detalhes,
    }),
  );
}

/** Envio válido para o link: do tenant do endereço, enviado, dentro do prazo e não revogado. */
async function envioDoLink(slug: string, token: string) {
  if (!FORMATO_DO_TOKEN.test(token)) return null;
  const t = await tenantPorSlug(slug);
  if (!t) return null;
  const [e] = await comTenant(t.id, (tx) =>
    tx
      .select()
      .from(envioExterno)
      .where(and(eq(envioExterno.tokenHash, hashDoToken(token)), eq(envioExterno.situacao, "enviado"))),
  );
  if (!e || !e.expiraEm || e.expiraEm.getTime() <= Date.now()) return null;
  return { t, e };
}

export type SituacaoDoLink =
  | { estado: "invalido" }
  | { estado: "codigo"; escritorio: string; expiraEm: string }
  | {
      estado: "liberado";
      escritorio: string;
      expiraEm: string;
      mensagem: string | null;
      itens: { id: string; nomeArquivo: string; tamanho: number }[];
    };

/**
 * O que a página pública mostra: link inválido (inexistente, expirado, revogado: sem distinguir), o pedido do
 * código, ou a lista de arquivos (com a sessão aberta pelo código certo). Só o nome do escritório, a mensagem de
 * quem enviou e os arquivos: nunca o negócio, as empresas nem outras pessoas.
 */
export async function situacaoDoLink(slug: string, token: string, sessao?: string): Promise<SituacaoDoLink> {
  const r = await envioDoLink(slug, token);
  if (!r) return { estado: "invalido" };
  const escritorio = r.t.nomeExibido;
  const expiraEm = r.e.expiraEm!.toISOString();
  if (!sessaoValida(r.e, sessao)) return { estado: "codigo", escritorio, expiraEm };
  const itens = await comTenant(r.t.id, (tx) =>
    tx
      .select({
        id: envioExternoItem.id,
        nomeArquivo: sql<string>`coalesce(${documentoVersao.nomeArquivo}, ${envioExternoItem.nomeArquivo})`,
        tamanho: sql<number>`coalesce(${documentoVersao.tamanho}, ${envioExternoItem.tamanho})`.mapWith(
          Number,
        ),
      })
      .from(envioExternoItem)
      .leftJoin(documentoVersao, eq(documentoVersao.id, envioExternoItem.versaoId))
      .where(
        and(
          eq(envioExternoItem.envioId, r.e.id),
          sql`(${documentoVersao.situacao} = 'disponivel' or ${envioExternoItem.chave} is not null)`,
        ),
      )
      .orderBy(sql`2`),
  );
  return { estado: "liberado", escritorio, expiraEm, mensagem: r.e.mensagem, itens };
}

function sessaoValida(e: EnvioGravado, sessao: string | undefined): boolean {
  return Boolean(
    sessao &&
    e.sessaoHash &&
    e.sessaoExpiraEm &&
    e.sessaoExpiraEm.getTime() > Date.now() &&
    iguais(e.sessaoHash, sha256(sessao)),
  );
}

const regrasDeCodigo = (tenantId: string, envioId: string, ip: string | null): RegraDeLimite[] => [
  {
    partes: ["envio:codigo", envioId],
    maximo: LIMITE_DE_CODIGO.porEnvio,
    janelaS: LIMITE_DE_CODIGO.janelaS,
    tenantId,
  },
  ...(ip
    ? [
        {
          partes: ["envio:codigo:ip", ip],
          maximo: LIMITE_DE_CODIGO.porIp,
          janelaS: LIMITE_DE_CODIGO.janelaS,
          tenantId,
        },
      ]
    : []),
];

export type RespostaPublica = { ok: true } | { erro: string; esperarS?: number };

/** Manda o código de 6 dígitos ao e-mail do destinatário (limite de pedidos por envio e por IP). */
export async function pedirCodigoDoLink(
  slug: string,
  token: string,
  ip: string | null,
): Promise<RespostaPublica> {
  const r = await envioDoLink(slug, token);
  if (!r) return { erro: "envios.publico.erros.invalido" };
  const { t, e } = r;
  const limite = await consumirLimite([
    {
      partes: ["envio:pedido", e.id],
      maximo: LIMITE_DE_PEDIDO_DE_CODIGO.porEnvio,
      janelaS: LIMITE_DE_PEDIDO_DE_CODIGO.janelaS,
      tenantId: t.id,
    },
    ...(ip
      ? [
          {
            partes: ["envio:pedido:ip", ip],
            maximo: LIMITE_DE_PEDIDO_DE_CODIGO.porIp,
            janelaS: LIMITE_DE_PEDIDO_DE_CODIGO.janelaS,
            tenantId: t.id,
          },
        ]
      : []),
  ]);
  if (limite.bloqueado) {
    await auditarPublico(t.id, "envio_externo.codigo_bloqueado", e.dealId, {
      envioId: e.id,
      motivo: "pedidos",
    });
    return { erro: "envios.publico.erros.limite", esperarS: limite.esperarS };
  }
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await comTenant(t.id, (tx) =>
    tx
      .update(envioExterno)
      .set({
        codigoHash: hashDoCodigo(e.id, codigo),
        codigoExpiraEm: new Date(Date.now() + VALIDADE_DO_CODIGO_MS),
      })
      .where(eq(envioExterno.id, e.id)),
  );
  const [tr, marca] = await Promise.all([tradutor(), marcaParaEmail(t.id)]);
  try {
    await enviarEmail(
      montarEmail({
        para: e.destinatarioEmail,
        ...CATALOGO_DE_EMAILS.codigoDoEnvio.montar(tr, {
          nome: e.destinatarioNome,
          escritorio: marca?.nome ?? t.nomeExibido,
          codigo,
          minutos: VALIDADE_DO_CODIGO_MS / 60_000,
        }),
        marca,
      }),
    );
  } catch {
    // Sem log do destinatário nem do código (ADR-0007).
    return { erro: "envios.publico.erros.emailFalhou" };
  }
  await auditarPublico(t.id, "envio_externo.codigo_enviado", e.dealId, { envioId: e.id });
  return { ok: true };
}

/**
 * Confere o código (6 dígitos, validade curta, uso único) e abre a sessão do destinatário. Cada tentativa
 * conta no limite ANTES de conferir; só o acerto desconta (limite-de-uso.ts).
 */
export async function verificarCodigoDoLink(
  slug: string,
  token: string,
  codigo: string,
  ip: string | null,
): Promise<{ ok: true; sessao: string } | { erro: string; esperarS?: number }> {
  const r = await envioDoLink(slug, token);
  if (!r) return { erro: "envios.publico.erros.invalido" };
  const { t, e } = r;
  const regras = regrasDeCodigo(t.id, e.id, ip);
  const limite = await consumirLimite(regras);
  if (limite.bloqueado) {
    await auditarPublico(t.id, "envio_externo.codigo_bloqueado", e.dealId, {
      envioId: e.id,
      motivo: "erros",
    });
    return { erro: "envios.publico.erros.limite", esperarS: limite.esperarS };
  }
  const limpo = codigo.replace(/\s/g, "");
  const certo =
    /^\d{6}$/.test(limpo) &&
    e.codigoHash !== null &&
    e.codigoExpiraEm !== null &&
    e.codigoExpiraEm.getTime() > Date.now() &&
    iguais(e.codigoHash, hashDoCodigo(e.id, limpo));
  if (!certo) {
    await auditarPublico(t.id, "envio_externo.codigo_errado", e.dealId, { envioId: e.id });
    return { erro: "envios.publico.erros.codigoErrado" };
  }
  await devolverNoLimite(regras);
  const sessao = randomBytes(32).toString("base64url");
  // Uso único: o código só vale uma vez; a sessão vale pouco tempo.
  const ok = await comTenant(t.id, (tx) =>
    tx
      .update(envioExterno)
      .set({
        codigoHash: null,
        codigoExpiraEm: null,
        sessaoHash: sha256(sessao),
        sessaoExpiraEm: new Date(Date.now() + VALIDADE_DA_SESSAO_MS),
      })
      .where(and(eq(envioExterno.id, e.id), eq(envioExterno.codigoHash, e.codigoHash!)))
      .returning({ id: envioExterno.id }),
  );
  if (ok.length === 0) return { erro: "envios.publico.erros.codigoErrado" };
  await auditarPublico(t.id, "envio_externo.acesso_liberado", e.dealId, { envioId: e.id });
  return { ok: true, sessao };
}

/** Link temporário do arquivo, só com a sessão aberta e para arquivo "Disponível"; registra e audita o download. */
export async function baixarPeloLink(
  slug: string,
  token: string,
  sessao: string | undefined,
  itemId: string,
): Promise<{ url: string } | { erro: string }> {
  const r = await envioDoLink(slug, token);
  if (!r || !sessaoValida(r.e, sessao)) return { erro: "envios.publico.erros.invalido" };
  if (!uuidValido(itemId)) return { erro: "envios.publico.erros.invalido" };
  const [item] = await comTenant(r.t.id, (tx) =>
    tx
      .select({
        chave: sql<string>`coalesce(${envioExternoItem.chave}, ${documentoVersao.chave})`,
        nomeArquivo: sql<string>`coalesce(${envioExternoItem.nomeArquivo}, ${documentoVersao.nomeArquivo})`,
        situacao: documentoVersao.situacao,
        guardado: sql<boolean>`${envioExternoItem.chave} is not null`,
      })
      .from(envioExternoItem)
      .leftJoin(documentoVersao, eq(documentoVersao.id, envioExternoItem.versaoId))
      .where(and(eq(envioExternoItem.id, itemId), eq(envioExternoItem.envioId, r.e.id))),
  );
  if (!item || (!item.guardado && item.situacao !== "disponivel"))
    return { erro: "envios.publico.erros.indisponivel" };
  await comTenant(r.t.id, (tx) =>
    tx.insert(envioExternoDownload).values({ tenantId: r.t.id, envioId: r.e.id, itemId }),
  );
  await auditarPublico(r.t.id, "envio_externo.baixado", r.e.dealId, { envioId: r.e.id, itemId });
  return { url: await gerarLinkDeDownload(item.chave, item.nomeArquivo) };
}

/**
 * Prévia do e-mail que o destinatário recebe quando um coordenador aprova o
 * envio (mesmas regras de quem pode montar o envio). O link só é criado na
 * aprovação; a data de validade é contada a partir de hoje.
 */
export async function previaDoEnvioExterno(
  acesso: Acesso | null,
  dealId: string,
  dados: { nome: string; email: string; itens: number; mensagem: string; prazoDias: number },
): Promise<PreviaDoEmail | ErroDeServico> {
  const a = await exigirPermissao(acesso, "documentos", "enviarFora", { dealId });
  if (!uuidValido(dealId)) return { erro: "envios.erros.naoEncontrado" };
  if (!(await doLadoVendedor(a, dealId))) throw new AcessoNegado();
  const [tr, marca] = await Promise.all([tradutor(), marcaParaEmail(a.tenant.id)]);
  const dias = Math.min(Math.max(Math.trunc(dados.prazoDias) || 7, 1), 30);
  const data = new Date(Date.now() + dias * 86_400_000).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });
  const nome = dados.nome.trim().slice(0, 120) || tr("emails.previa.semNome");
  return previaDoEmail({
    para: [dados.email.trim().slice(0, 200) || tr("emails.previa.semEmail")],
    conteudo: CATALOGO_DE_EMAILS.envioParaFora.montar(tr, {
      nome,
      escritorio: marca?.nome ?? a.tenant.nomeExibido,
      n: Math.max(dados.itens, 1),
      mensagem: dados.mensagem.trim().slice(0, 1000) || null,
      data,
      url: urlDaArea({ tipo: "tenant", slug: a.tenant.slug }, "/e/…"),
    }),
    marca,
  });
}

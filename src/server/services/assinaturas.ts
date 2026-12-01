import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import { lerArquivo } from "@/server/arquivos/armazenamento";
import { banco, comTenant } from "@/server/db/cliente";
import {
  assinatura,
  dealEmpresa,
  participacaoDeal,
  pessoa,
  tenant,
  versaoAcesso,
  vinculoPessoaEmpresa,
} from "@/server/db/esquema";
import { dominio, protocolo } from "@/server/enderecos";
import { exigirAdministrador, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { criptografar, descriptografar } from "./cripto/cripto";
import { versaoAcessivel } from "./documentos";
import { compradoraDaEmpresa, empresasDoNegocio, ladoDaParticipacao } from "./negocios";
import { pode } from "./permissoes/verificador";
import { auditar } from "./empresas";
import {
  ErroDaPlataforma,
  zapsign,
  type Ambiente,
  type Buscar,
  type DocumentoNaPlataforma,
  type SituacaoDaAssinatura,
} from "./assinatura/zapsign";

/**
 * Assinatura eletrônica (ADR-0024): módulo único; a primeira plataforma é a
 * ZapSign (assinatura/zapsign.ts). Configuração por tenant com o token
 * criptografado (nunca devolvido); envio a partir de versões em PDF do data
 * room; situação sempre consultada na plataforma.
 */

const PLATAFORMAS = { zapsign } as const;
type Plataforma = keyof typeof PLATAFORMAS;
const MAXIMO_DE_SIGNATARIOS = 20;
const TAMANHO_MAXIMO = 10 * 1024 * 1024;

/** Para testes: troca o fetch da plataforma (sem rede). */
let buscarDaPlataforma: Buscar | undefined;
export function usarBuscaDaPlataforma(b: Buscar | undefined) {
  buscarDaPlataforma = b;
}

// --- Configuração ----------------------------------------------------------------------------

export type ConfiguracaoDaAssinatura = {
  plataforma: Plataforma | null;
  ambiente: Ambiente;
  tokenConfigurado: boolean;
  /** Endereço do aviso automático (webhook) a cadastrar na plataforma. */
  enderecoDoAviso: string;
};

async function lerConfiguracao(tenantId: string) {
  const [t] = await banco()
    .select({
      plataforma: tenant.assinaturaPlataforma,
      ambiente: tenant.assinaturaAmbiente,
      token: tenant.assinaturaToken,
    })
    .from(tenant)
    .where(eq(tenant.id, tenantId));
  return t;
}

export async function configuracaoDaAssinatura(acesso: Acesso | null): Promise<ConfiguracaoDaAssinatura> {
  const a = exigirAdministrador(acesso);
  const t = await lerConfiguracao(a.tenant.id);
  return {
    plataforma: t?.plataforma ?? null,
    ambiente: t?.ambiente ?? "teste",
    tokenConfigurado: Boolean(t?.token),
    enderecoDoAviso: `${protocolo()}://${a.tenant.slug}.${dominio()}/api/assinatura/aviso`,
  };
}

const DadosDaConfiguracao = z.object({
  plataforma: z.enum(["zapsign", ""]),
  ambiente: z.enum(["teste", "producao"]),
  /** Vazio = manter o token atual. */
  token: z.string().trim().max(500),
});

/** Salva a configuração (só administrador). Token novo é testado antes de gravar. */
export async function salvarConfiguracaoDaAssinatura(
  acesso: Acesso | null,
  dados: z.input<typeof DadosDaConfiguracao>,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const d = DadosDaConfiguracao.safeParse(dados);
  if (!d.success) return { erro: "assinatura.erros.dadosInvalidos" };
  const { plataforma, ambiente, token } = d.data;
  if (!plataforma) {
    await banco()
      .update(tenant)
      .set({ assinaturaPlataforma: null, assinaturaAmbiente: null, assinaturaToken: null })
      .where(eq(tenant.id, a.tenant.id));
    await auditar(a, "assinatura.configuracao", "tenant", a.tenant.id, { plataforma: "nenhuma" });
    return { ok: true };
  }
  const atual = await lerConfiguracao(a.tenant.id);
  if (!token && !atual?.token) return { erro: "assinatura.erros.tokenObrigatorio" };
  if (token) {
    const valido = await PLATAFORMAS[plataforma]
      .testar(ambiente, token, buscarDaPlataforma)
      .catch(() => null);
    if (valido === null) return { erro: "assinatura.erros.plataformaForaDoAr" };
    if (!valido) return { erro: "assinatura.erros.tokenInvalido" };
  }
  await banco()
    .update(tenant)
    .set({
      assinaturaPlataforma: plataforma,
      assinaturaAmbiente: ambiente,
      ...(token ? { assinaturaToken: await criptografar(a.tenant.id, token) } : {}),
    })
    .where(eq(tenant.id, a.tenant.id));
  await auditar(a, "assinatura.configuracao", "tenant", a.tenant.id, {
    plataforma,
    ambiente,
    tokenTrocado: Boolean(token),
  });
  return { ok: true };
}

/** Testa a conexão com o token salvo. */
export async function testarConexaoDaAssinatura(
  acesso: Acesso | null,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  const c = await credenciais(a.tenant.id);
  if (!c) return { erro: "assinatura.erros.naoConfigurada" };
  const valido = await PLATAFORMAS[c.plataforma]
    .testar(c.ambiente, c.token, buscarDaPlataforma)
    .catch(() => null);
  if (valido === null) return { erro: "assinatura.erros.plataformaForaDoAr" };
  return valido ? { ok: true } : { erro: "assinatura.erros.tokenInvalido" };
}

async function credenciais(tenantId: string) {
  const t = await lerConfiguracao(tenantId);
  if (!t?.plataforma || !t.token) return null;
  return {
    plataforma: t.plataforma,
    ambiente: (t.ambiente ?? "teste") as Ambiente,
    token: await descriptografar(tenantId, t.token),
  };
}

// --- Envio e acompanhamento ------------------------------------------------------------------

export type AssinaturaNaTela = {
  id: string;
  ambiente: Ambiente;
  situacao: SituacaoDaAssinatura;
  signatarios: {
    nome: string;
    email: string;
    situacao: string;
    assinadoEm: string | null;
    link: string | null;
  }[];
  criadoEm: string;
  atualizadoEm: string;
  podeCancelar: boolean;
};

export type AssinaturasDaVersao = {
  configurada: boolean;
  ambiente: Ambiente | null;
  podeEnviar: boolean;
  assinaturas: AssinaturaNaTela[];
};

/** Assinaturas de uma versão (quem vê a versão vê o acompanhamento). */
/**
 * Lado comprador: empresas da própria equipe (a compradora e quem trabalha para ela). Para o lado
 * vendedor e administradores, null (sem recorte).
 */
async function empresasDaMinhaEquipe(
  a: AcessoTenant,
  x: NonNullable<Awaited<ReturnType<typeof versaoAcessivel>>>,
): Promise<Set<string> | null> {
  if (!x.ctx.soComprador) return null;
  const empresas = await empresasDoNegocio(a, x.dealId);
  return new Set(
    empresas
      .filter((e) => {
        const c = compradoraDaEmpresa(empresas, e.empresaId);
        return c !== null && x.ctx.meusGrupos.has(`c:${c}`);
      })
      .map((e) => e.empresaId),
  );
}

/** E-mails das pessoas da própria equipe (participantes e pessoas das empresas dela). */
async function emailsDaEquipe(a: AcessoTenant, dealId: string, equipe: Set<string>) {
  if (equipe.size === 0) return new Set<string>();
  const [part, vinc] = await comTenant(a.tenant.id, (tx) =>
    Promise.all([
      tx
        .select({ email: pessoa.email, empresaId: participacaoDeal.empresaId })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .where(eq(participacaoDeal.dealId, dealId)),
      tx
        .select({ email: pessoa.email, empresaId: vinculoPessoaEmpresa.empresaId })
        .from(vinculoPessoaEmpresa)
        .innerJoin(pessoa, eq(pessoa.id, vinculoPessoaEmpresa.pessoaId))
        .where(inArray(vinculoPessoaEmpresa.empresaId, [...equipe])),
    ]),
  );
  return new Set(
    [...part, ...vinc]
      .filter((p) => p.email && p.empresaId && equipe.has(p.empresaId))
      .map((p) => p.email!.trim().toLowerCase()),
  );
}

export async function assinaturasDaVersao(
  acesso: Acesso | null,
  versaoId: string,
): Promise<AssinaturasDaVersao | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await versaoAcessivel(a, versaoId);
  if (!x) return { erro: "assinatura.erros.naoEncontrada" };
  const t = await lerConfiguracao(a.tenant.id);
  const podeEditar = x.ctx.podeDoc(x.etapaId, "editar");
  const todas = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(assinatura).where(eq(assinatura.versaoId, versaoId)).orderBy(desc(assinatura.criadoEm)),
  );
  // Lado comprador: envios da própria equipe; dos envios do vendedor, só os signatários da
  // própria equipe; envios de outra compradora não aparecem.
  const equipe = await empresasDaMinhaEquipe(a, x);
  const emails = equipe ? await emailsDaEquipe(a, x.dealId, equipe) : null;
  const linhas = equipe
    ? todas.flatMap((l) => {
        if (x.ctx.mesmoGrupo(l.criadoPor)) return [l];
        if (!x.ctx.doLadoVendedor(l.criadoPor)) return [];
        const minhas = l.signatarios.filter((s) => emails!.has(s.email.trim().toLowerCase()));
        return minhas.length ? [{ ...l, signatarios: minhas }] : [];
      })
    : todas;
  return {
    configurada: Boolean(t?.plataforma && t.token),
    ambiente: t?.ambiente ?? null,
    podeEnviar: podeEditar && x.v.situacao === "disponivel" && x.v.tipoDeConteudo === "application/pdf",
    assinaturas: linhas.map((l) => ({
      id: l.id,
      ambiente: l.ambiente,
      situacao: l.situacao,
      // O link de assinatura só aparece para quem pode enviar (é pessoal de cada signatário).
      signatarios: l.signatarios.map((s) => ({ ...s, link: podeEditar ? s.link : null })),
      criadoEm: l.criadoEm.toISOString(),
      atualizadoEm: l.atualizadoEm.toISOString(),
      podeCancelar: podeEditar && l.situacao === "pendente",
    })),
  };
}

export type CandidatoASignatario = {
  pessoaId: string;
  nome: string;
  email: string | null;
  /** É usuário do sistema (tem conta). */
  usuario: boolean;
  /** Participa do negócio (senão, só está ligado a uma empresa do negócio). */
  participante: boolean;
  /** Vê esta versão do documento. */
  veDocumento: boolean;
};

/**
 * Pessoas ligadas ao negócio para escolher como signatários: participantes
 * (usuários ou não) e pessoas das empresas do negócio. Ordem: quem vê o
 * documento, depois os demais usuários, depois as outras pessoas; por nome.
 */
export async function candidatosASignatario(
  acesso: Acesso | null,
  versaoId: string,
): Promise<{ candidatos: CandidatoASignatario[]; podeEditarEmail: boolean } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await versaoAcessivel(a, versaoId);
  if (!x) return { erro: "assinatura.erros.naoEncontrada" };
  if (!x.ctx.podeDoc(x.etapaId, "editar")) return { erro: "assinatura.erros.semPermissao" };
  const [participantes, daEmpresa, acessos] = await comTenant(a.tenant.id, (tx) =>
    Promise.all([
      tx
        .select({
          id: pessoa.id,
          nome: pessoa.nome,
          email: pessoa.email,
          usuarioId: pessoa.usuarioId,
          perfilId: participacaoDeal.perfilId,
          empresaId: participacaoDeal.empresaId,
          lado: participacaoDeal.lado,
        })
        .from(participacaoDeal)
        .innerJoin(pessoa, eq(pessoa.id, participacaoDeal.pessoaId))
        .where(eq(participacaoDeal.dealId, x.dealId)),
      tx
        .select({
          id: pessoa.id,
          nome: pessoa.nome,
          email: pessoa.email,
          usuarioId: pessoa.usuarioId,
          empresaId: dealEmpresa.empresaId,
        })
        .from(dealEmpresa)
        .innerJoin(vinculoPessoaEmpresa, eq(vinculoPessoaEmpresa.empresaId, dealEmpresa.empresaId))
        .innerJoin(pessoa, eq(pessoa.id, vinculoPessoaEmpresa.pessoaId))
        .where(eq(dealEmpresa.dealId, x.dealId)),
      tx
        .select({ perfilId: versaoAcesso.perfilId, usuarioId: versaoAcesso.usuarioId })
        .from(versaoAcesso)
        .where(eq(versaoAcesso.versaoId, versaoId)),
    ]),
  );
  const perfis = new Set(acessos.map((y) => y.perfilId).filter(Boolean));
  const usuarios = new Set(acessos.map((y) => y.usuarioId).filter(Boolean));
  // Lado comprador: só pessoas da própria equipe (nunca de outra compradora nem do vendedor).
  const equipe = await empresasDaMinhaEquipe(a, x);
  const empresas = equipe ? await empresasDoNegocio(a, x.dealId) : [];
  const daEquipe = (q: { empresaId: string | null; lado?: "vendedor" | "comprador" | null }) =>
    !equipe ||
    (q.empresaId !== null &&
      equipe.has(q.empresaId) &&
      (q.lado === undefined ||
        ladoDaParticipacao(empresas, { empresaId: q.empresaId, lado: q.lado }) === "comprador"));
  const mapa = new Map<string, CandidatoASignatario>();
  for (const q of participantes.filter(daEquipe)) {
    const ve =
      Boolean(q.usuarioId) &&
      (x.v.todos ||
        q.usuarioId === x.v.enviadoPor ||
        usuarios.has(q.usuarioId) ||
        (q.perfilId !== null && perfis.has(q.perfilId)));
    const ja = mapa.get(q.id);
    mapa.set(q.id, {
      pessoaId: q.id,
      nome: q.nome,
      email: q.email,
      usuario: Boolean(q.usuarioId),
      participante: true,
      veDocumento: Boolean(ja?.veDocumento) || ve,
    });
  }
  for (const q of daEmpresa.filter(daEquipe))
    if (!mapa.has(q.id))
      mapa.set(q.id, {
        pessoaId: q.id,
        nome: q.nome,
        email: q.email,
        usuario: Boolean(q.usuarioId),
        participante: false,
        veDocumento: false,
      });
  const peso = (c: CandidatoASignatario) => (c.veDocumento ? 0 : c.usuario ? 1 : 2);
  const candidatos = [...mapa.values()].sort(
    (p1, p2) => peso(p1) - peso(p2) || p1.nome.localeCompare(p2.nome, "pt-BR"),
  );
  return { candidatos, podeEditarEmail: await pode(a, "empresas", "editar") };
}

const Signatarios = z
  .array(z.object({ nome: z.string().trim().min(2).max(200), email: z.email().max(200) }))
  .min(1)
  .max(MAXIMO_DE_SIGNATARIOS);

/** Envia a versão (PDF disponível) para assinatura. Auditado (sem nomes nem e-mails). */
export async function enviarParaAssinatura(
  acesso: Acesso | null,
  versaoId: string,
  signatarios: { nome: string; email: string }[],
): Promise<{ id: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const x = await versaoAcessivel(a, versaoId);
  if (!x) return { erro: "assinatura.erros.naoEncontrada" };
  if (!x.ctx.podeDoc(x.etapaId, "editar")) return { erro: "assinatura.erros.semPermissao" };
  if (x.v.situacao !== "disponivel") return { erro: "assinatura.erros.naoDisponivel" };
  if (x.v.tipoDeConteudo !== "application/pdf") return { erro: "assinatura.erros.soPdf" };
  if (x.v.tamanho > TAMANHO_MAXIMO) return { erro: "assinatura.erros.grandeDemais" };
  const s = Signatarios.safeParse(signatarios);
  if (!s.success) return { erro: "assinatura.erros.signatariosInvalidos" };
  const c = await credenciais(a.tenant.id);
  if (!c) return { erro: "assinatura.erros.naoConfigurada" };
  const pdf = await lerArquivo(x.v.chave);
  if (!pdf) return { erro: "assinatura.erros.naoEncontrada" };
  const id = crypto.randomUUID();
  let doc: DocumentoNaPlataforma;
  try {
    doc = await PLATAFORMAS[c.plataforma].criar(
      c.ambiente,
      c.token,
      { nome: `${x.titulo} (v${x.v.numero})`, pdf, signatarios: s.data, idInterno: id },
      buscarDaPlataforma,
    );
  } catch (e) {
    return { erro: falhaDaPlataforma(e) };
  }
  if (!doc.externoId) return { erro: "assinatura.erros.plataformaForaDoAr" };
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(assinatura).values({
      id,
      tenantId: a.tenant.id,
      dealId: x.dealId,
      versaoId,
      plataforma: c.plataforma,
      ambiente: c.ambiente,
      externoId: doc.externoId,
      situacao: doc.situacao,
      signatarios: doc.signatarios.length
        ? doc.signatarios
        : s.data.map((p) => ({ ...p, situacao: "", assinadoEm: null, link: null })),
      criadoPor: a.usuario.id,
    }),
  );
  await auditar(a, "assinatura.enviada", "deal", x.dealId, {
    documentoId: x.v.documentoId,
    versao: x.v.numero,
    signatarios: s.data.length,
    ambiente: c.ambiente,
  });
  return { id };
}

function falhaDaPlataforma(e: unknown) {
  if (e instanceof ErroDaPlataforma && (e.status === 401 || e.status === 403))
    return "assinatura.erros.tokenInvalido";
  if (e instanceof ErroDaPlataforma && e.status === 402) return "assinatura.erros.semPlano";
  return "assinatura.erros.plataformaForaDoAr";
}

async function linhaVisivel(a: AcessoTenant, assinaturaId: string) {
  if (!z.uuid().safeParse(assinaturaId).success) return null;
  const [l] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(assinatura).where(eq(assinatura.id, assinaturaId)),
  );
  if (!l) return null;
  const x = await versaoAcessivel(a, l.versaoId);
  return x ? { l, x } : null;
}

/** Consulta a plataforma e grava a situação (botão "Atualizar" e aviso automático). */
async function sincronizar(tenantId: string, l: typeof assinatura.$inferSelect) {
  const c = await credenciais(tenantId);
  if (!c) return null;
  const doc = await PLATAFORMAS[c.plataforma].detalhar(l.ambiente, c.token, l.externoId, buscarDaPlataforma);
  await comTenant(tenantId, (tx) =>
    tx
      .update(assinatura)
      .set({ situacao: doc.situacao, signatarios: doc.signatarios, atualizadoEm: new Date() })
      .where(eq(assinatura.id, l.id)),
  );
  return doc;
}

export async function atualizarAssinatura(
  acesso: Acesso | null,
  assinaturaId: string,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const r = await linhaVisivel(a, assinaturaId);
  if (!r) return { erro: "assinatura.erros.naoEncontrada" };
  try {
    if (!(await sincronizar(a.tenant.id, r.l))) return { erro: "assinatura.erros.naoConfigurada" };
  } catch (e) {
    return { erro: falhaDaPlataforma(e) };
  }
  return { ok: true };
}

export async function cancelarAssinatura(
  acesso: Acesso | null,
  assinaturaId: string,
): Promise<{ ok: true } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const r = await linhaVisivel(a, assinaturaId);
  if (!r) return { erro: "assinatura.erros.naoEncontrada" };
  if (!r.x.ctx.podeDoc(r.x.etapaId, "editar")) return { erro: "assinatura.erros.semPermissao" };
  if (r.l.situacao !== "pendente") return { erro: "assinatura.erros.naoPendente" };
  const c = await credenciais(a.tenant.id);
  if (!c) return { erro: "assinatura.erros.naoConfigurada" };
  try {
    await PLATAFORMAS[c.plataforma].cancelar(
      r.l.ambiente,
      c.token,
      r.l.externoId,
      "Cancelado pelo escritório",
      buscarDaPlataforma,
    );
  } catch (e) {
    return { erro: falhaDaPlataforma(e) };
  }
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(assinatura)
      .set({ situacao: "cancelado", atualizadoEm: new Date() })
      .where(eq(assinatura.id, r.l.id)),
  );
  await auditar(a, "assinatura.cancelada", "deal", r.l.dealId, { assinaturaId: r.l.id });
  return { ok: true };
}

/** Link temporário do PDF assinado (pedido na hora à plataforma; mesma regra de baixar). Auditado. */
export async function linkDoArquivoAssinado(
  acesso: Acesso | null,
  assinaturaId: string,
): Promise<{ url: string } | ErroDeServico> {
  const a = exigirTenant(acesso);
  const r = await linhaVisivel(a, assinaturaId);
  if (!r) return { erro: "assinatura.erros.naoEncontrada" };
  if (!r.x.ctx.podeDoc(r.x.etapaId, "baixar")) return { erro: "assinatura.erros.semPermissao" };
  let doc: DocumentoNaPlataforma | null;
  try {
    doc = await sincronizar(a.tenant.id, r.l);
  } catch (e) {
    return { erro: falhaDaPlataforma(e) };
  }
  if (!doc?.arquivoAssinado) return { erro: "assinatura.erros.aindaNaoAssinado" };
  await auditar(a, "assinatura.baixada", "deal", r.l.dealId, { assinaturaId: r.l.id });
  return { url: doc.arquivoAssinado };
}

/**
 * Aviso automático da plataforma (webhook): não confia no conteúdo; só usa o
 * identificador para consultar a plataforma com o token do tenant do endereço.
 */
export async function receberAvisoDaPlataforma(slug: string, corpo: unknown): Promise<void> {
  const externoId = (corpo as { token?: unknown } | null)?.token;
  if (typeof externoId !== "string" || !/^[\w-]{8,80}$/.test(externoId)) return;
  const [t] = await banco().select({ id: tenant.id }).from(tenant).where(eq(tenant.slug, slug));
  if (!t) return;
  const [l] = await comTenant(t.id, (tx) =>
    tx
      .select()
      .from(assinatura)
      .where(and(eq(assinatura.tenantId, t.id), eq(assinatura.externoId, externoId))),
  );
  if (!l) return;
  await sincronizar(t.id, l).catch(() => null);
}

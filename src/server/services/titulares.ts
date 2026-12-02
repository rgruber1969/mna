import { and, asc, count, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { ErroDeServico } from "@/i18n/servidor";
import {
  CANAIS_DO_TITULAR,
  DIAS_DE_ALERTA_DO_TITULAR,
  nomeDeTitularAnonimizado,
  PRAZO_LEGAL_DO_TITULAR_DIAS,
} from "@/config/titulares";
import { comTenant } from "@/server/db/cliente";
import { apagarArquivo } from "@/server/arquivos/armazenamento";
import {
  anexoCadastro,
  assinatura,
  contaBancaria,
  contrato,
  contratoParte,
  envioExterno,
  participacaoDeal,
  pedidoTitular,
  pessoa,
  vinculoPessoaEmpresa,
  type ExcecaoDoPedidoDoTitular,
  type SituacaoDoPedidoDoTitular,
} from "@/server/db/esquema";
import type { Acesso } from "./acesso";
import { auditar } from "./empresas";
import { hojeEmSaoPaulo, somarDias } from "./negocios-andamento";
import { exigirPermissao, pode } from "./permissoes/verificador";
import type { Tx } from "./situacao-de-acesso";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";

/**
 * Pedido do titular de dados (LGPD art. 18 e 19; decisão de 2026-12-02, alternativa A: anonimizar no
 * lugar). Registrar e atender exigem "Empresas e pessoas × atender titular" (ou administrador).
 *
 * Atender é irreversível e só acontece com a confirmação digitada do nome do titular. A pessoa continua
 * existindo (os registros de negócio seguem), mas sem nenhum dado pessoal do inventário, inclusive os
 * criptografados; contas bancárias e anexos do cadastro são apagados (arquivos também, do armazenamento).
 * Ficam, como exceção por obrigação legal, os vínculos com empresas que são parte de contrato assinado
 * ou com arquivo de contrato, as contas bancárias usadas num contrato assinado e os registros de
 * assinatura eletrônica. Arquivos do data room, mensagens e notas não são reescritos: a exceção avisa
 * que podem conter o nome. Nada do nome vai para a auditoria: só o número do titular anonimizado.
 */

type Resultado = { ok: true } | ErroDeServico;
const uuidValido = (id: string) => z.uuid().safeParse(id).success;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const diasEntre = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);
const normalizar = (n: string) => n.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

export const TIPOS_DE_EXCECAO = [
  "contratos",
  "contas_de_contrato",
  "assinaturas",
  "documentos_do_negocio",
] as const;

export type AlertaDoPrazo = "vencido" | "perto" | null;

export type PedidoDoTitular = {
  id: string;
  pessoaId: string | null;
  /** Nome atual do cadastro (já anônimo depois de atendido) ou o número do titular se a pessoa foi excluída. */
  titular: string;
  recebidoEm: string;
  canal: string;
  situacao: SituacaoDoPedidoDoTitular;
  prazoEm: string;
  /** Dias até o fim do prazo (negativo = vencido); só enquanto "recebido". */
  diasRestantes: number | null;
  alerta: AlertaDoPrazo;
  motivoRecusa: string | null;
  decididoEm: string | null;
  numeroTitular: number | null;
  excecoes: ExcecaoDoPedidoDoTitular[];
  avisos: string[];
};

function alertaDe(situacao: string, prazoEm: string, hoje: string) {
  if (situacao !== "recebido") return { diasRestantes: null, alerta: null as AlertaDoPrazo };
  const diasRestantes = diasEntre(hoje, prazoEm);
  const alerta: AlertaDoPrazo =
    diasRestantes < 0 ? "vencido" : diasRestantes <= DIAS_DE_ALERTA_DO_TITULAR ? "perto" : null;
  return { diasRestantes, alerta };
}

type LinhaDoPedido = typeof pedidoTitular.$inferSelect;
function paraPedido(l: LinhaDoPedido, nome: string | null, hoje: string): PedidoDoTitular {
  return {
    id: l.id,
    pessoaId: l.pessoaId,
    titular: nome ?? (l.numeroTitular ? nomeDeTitularAnonimizado(l.numeroTitular) : ""),
    recebidoEm: l.recebidoEm,
    canal: l.canal,
    situacao: l.situacao,
    prazoEm: l.prazoEm,
    ...alertaDe(l.situacao, l.prazoEm, hoje),
    motivoRecusa: l.motivoRecusa,
    decididoEm: l.decididoEm?.toISOString() ?? null,
    numeroTitular: l.numeroTitular,
    excecoes: l.excecoes,
    avisos: l.avisos,
  };
}

// --- Consulta --------------------------------------------------------------------

/** Todos os pedidos do tenant: os abertos primeiro (pelo prazo), depois os decididos. */
export async function listarPedidosDoTitular(acesso: Acesso | null): Promise<PedidoDoTitular[]> {
  const a = await exigirPermissao(acesso, "empresas", "atenderTitular");
  const hoje = hojeEmSaoPaulo();
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ p: pedidoTitular, nome: pessoa.nome })
      .from(pedidoTitular)
      .leftJoin(pessoa, eq(pessoa.id, pedidoTitular.pessoaId))
      .orderBy(asc(pedidoTitular.prazoEm), desc(pedidoTitular.criadoEm)),
  );
  const itens = linhas.map((l) => paraPedido(l.p, l.nome, hoje));
  const aberto = (x: PedidoDoTitular) => (x.situacao === "recebido" ? 0 : 1);
  return itens.sort((x, y) => aberto(x) - aberto(y));
}

/** Pedidos de uma pessoa (tela do cadastro). */
export async function pedidosDaPessoa(acesso: Acesso | null, pessoaId: string): Promise<PedidoDoTitular[]> {
  const a = await exigirPermissao(acesso, "empresas", "atenderTitular");
  if (!uuidValido(pessoaId)) return [];
  const hoje = hojeEmSaoPaulo();
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ p: pedidoTitular, nome: pessoa.nome })
      .from(pedidoTitular)
      .leftJoin(pessoa, eq(pessoa.id, pedidoTitular.pessoaId))
      .where(eq(pedidoTitular.pessoaId, pessoaId))
      .orderBy(desc(pedidoTitular.criadoEm)),
  );
  return linhas.map((l) => paraPedido(l.p, l.nome, hoje));
}

/** Quantos pedidos abertos estão vencidos ou perto do prazo (aviso na aba). */
export async function alertasDosPedidosDoTitular(
  acesso: Acesso | null,
): Promise<{ abertos: number; comAlerta: number }> {
  if (!(await pode(acesso, "empresas", "atenderTitular"))) return { abertos: 0, comAlerta: 0 };
  const itens = await listarPedidosDoTitular(acesso);
  const abertos = itens.filter((i) => i.situacao === "recebido");
  return { abertos: abertos.length, comAlerta: abertos.filter((i) => i.alerta).length };
}

// --- Exceções ----------------------------------------------------------------------

const comContratoAssinado = or(
  isNotNull(contrato.dataAssinatura),
  sql`exists (select 1 from contrato_arquivo ca where ca.contrato_id = ${contrato.id})`,
);

type Analise = {
  email: string | null;
  usuarioId: string | null;
  vinculosApagados: string[];
  contasApagadas: string[];
  anexos: { id: string; chave: string }[];
  excecoes: ExcecaoDoPedidoDoTitular[];
  avisos: string[];
};

/** O que será apagado e o que fica (e por quê) para uma pessoa; não altera nada. */
async function analisar(tx: Tx, pessoaId: string): Promise<Analise | null> {
  const [p] = await tx
    .select({ email: pessoa.email, usuarioId: pessoa.usuarioId })
    .from(pessoa)
    .where(eq(pessoa.id, pessoaId));
  if (!p) return null;
  // Vínculos com empresas que são parte de contrato assinado (ou com arquivo de contrato) ficam.
  const vinculos = await tx
    .select({ id: vinculoPessoaEmpresa.id, empresaId: vinculoPessoaEmpresa.empresaId })
    .from(vinculoPessoaEmpresa)
    .where(eq(vinculoPessoaEmpresa.pessoaId, pessoaId));
  const empresasIds = [...new Set(vinculos.map((v) => v.empresaId))];
  const empresasComContrato = empresasIds.length
    ? new Set(
        (
          await tx
            .selectDistinct({ empresaId: contratoParte.empresaId })
            .from(contratoParte)
            .innerJoin(contrato, eq(contrato.id, contratoParte.contratoId))
            .where(and(inArray(contratoParte.empresaId, empresasIds), comContratoAssinado))
        ).map((r) => r.empresaId),
      )
    : new Set<string>();
  const mantidos = vinculos.filter((v) => empresasComContrato.has(v.empresaId));
  // Contas bancárias usadas como conta de pagamento num contrato assinado também ficam.
  const contas = await tx
    .select({ id: contaBancaria.id })
    .from(contaBancaria)
    .where(eq(contaBancaria.pessoaId, pessoaId));
  const contasIds = contas.map((c) => c.id);
  const contasEmContrato = contasIds.length
    ? new Set(
        (
          await tx
            .selectDistinct({ id: contrato.contaBancariaId })
            .from(contrato)
            .where(and(inArray(contrato.contaBancariaId, contasIds), comContratoAssinado))
        ).map((r) => r.id as string),
      )
    : new Set<string>();
  const anexos = await tx
    .select({ id: anexoCadastro.id, chave: anexoCadastro.chave })
    .from(anexoCadastro)
    .where(eq(anexoCadastro.pessoaId, pessoaId));
  const [{ assinaturas }] = p.email
    ? await tx
        .select({ assinaturas: count() })
        .from(assinatura)
        .where(
          sql`exists (select 1 from jsonb_array_elements(${assinatura.signatarios}) s where lower(s->>'email') = ${p.email})`,
        )
    : [{ assinaturas: 0 }];
  const [{ negocios }] = await tx
    .select({ negocios: sql<number>`count(distinct ${participacaoDeal.dealId})::int` })
    .from(participacaoDeal)
    .where(eq(participacaoDeal.pessoaId, pessoaId));
  const excecoes: ExcecaoDoPedidoDoTitular[] = [];
  if (mantidos.length) excecoes.push({ tipo: "contratos", quantidade: mantidos.length });
  if (contasEmContrato.size) excecoes.push({ tipo: "contas_de_contrato", quantidade: contasEmContrato.size });
  if (assinaturas) excecoes.push({ tipo: "assinaturas", quantidade: assinaturas });
  if (negocios) excecoes.push({ tipo: "documentos_do_negocio", quantidade: negocios });
  const manter = new Set(mantidos.map((v) => v.id));
  return {
    email: p.email,
    usuarioId: p.usuarioId,
    vinculosApagados: vinculos.filter((v) => !manter.has(v.id)).map((v) => v.id),
    contasApagadas: contasIds.filter((id) => !contasEmContrato.has(id)),
    anexos,
    excecoes,
    avisos: p.usuarioId ? ["conta_de_usuario"] : [],
  };
}

export type PreviaDoAtendimento = {
  excecoes: ExcecaoDoPedidoDoTitular[];
  avisos: string[];
  /** Quantos anexos, contas bancárias e vínculos serão apagados. */
  anexosApagados: number;
  contasApagadas: number;
  vinculosApagados: number;
  /** Número que o titular terá (definido de fato ao atender). */
  proximoNumero: number;
};

/** Mostra o que o atendimento vai fazer, antes da confirmação (não altera nada). */
export async function previaDoAtendimento(
  acesso: Acesso | null,
  pedidoId: string,
): Promise<PreviaDoAtendimento | ErroDeServico> {
  const a = await exigirPermissao(acesso, "empresas", "atenderTitular");
  if (!uuidValido(pedidoId)) return { erro: "titulares.erros.naoEncontrado" };
  return comTenant(a.tenant.id, async (tx): Promise<PreviaDoAtendimento | ErroDeServico> => {
    const [pedido] = await tx.select().from(pedidoTitular).where(eq(pedidoTitular.id, pedidoId));
    if (!pedido?.pessoaId) return { erro: "titulares.erros.naoEncontrado" };
    const an = await analisar(tx, pedido.pessoaId);
    if (!an) return { erro: "titulares.erros.naoEncontrado" };
    const [{ maior }] = await tx
      .select({ maior: sql<number>`coalesce(max(${pedidoTitular.numeroTitular}), 0)::int` })
      .from(pedidoTitular);
    return {
      excecoes: an.excecoes,
      avisos: an.avisos,
      anexosApagados: an.anexos.length,
      contasApagadas: an.contasApagadas.length,
      vinculosApagados: an.vinculosApagados.length,
      proximoNumero: maior + 1,
    };
  });
}

// --- Registro, recusa e atendimento --------------------------------------------------

const DadosDoPedido = z.object({
  pessoaId: z.uuid("titulares.erros.pessoaInvalida"),
  recebidoEm: z.string().regex(DATA, "titulares.erros.dataInvalida"),
  canal: z.enum(CANAIS_DO_TITULAR, "titulares.erros.canalInvalido"),
});
export type DadosDoPedidoDoTitular = z.input<typeof DadosDoPedido>;

export async function registrarPedidoDoTitular(
  acesso: Acesso | null,
  dados: DadosDoPedidoDoTitular,
): Promise<{ id: string } | ErroDeServico> {
  const a = await exigirPermissao(acesso, "empresas", "atenderTitular");
  const r = DadosDoPedido.safeParse(dados);
  if (!r.success) return { erro: r.error.issues[0]?.message ?? "titulares.erros.dadosInvalidos" };
  const d = r.data;
  if (Number.isNaN(Date.parse(`${d.recebidoEm}T12:00:00Z`)) || d.recebidoEm > hojeEmSaoPaulo())
    return { erro: "titulares.erros.dataInvalida" };
  const resultado = await comTenant(a.tenant.id, async (tx): Promise<{ id: string } | ErroDeServico> => {
    const [p] = await tx.select({ id: pessoa.id }).from(pessoa).where(eq(pessoa.id, d.pessoaId));
    if (!p) return { erro: "titulares.erros.pessoaNaoEncontrada" };
    const anteriores = await tx
      .select({ situacao: pedidoTitular.situacao, numero: pedidoTitular.numeroTitular })
      .from(pedidoTitular)
      .where(eq(pedidoTitular.pessoaId, d.pessoaId));
    if (anteriores.some((x) => x.numero !== null)) return { erro: "titulares.erros.jaAnonimizada" };
    if (anteriores.some((x) => x.situacao === "recebido"))
      return { erro: "titulares.erros.jaTemPedidoAberto" };
    const [novo] = await tx
      .insert(pedidoTitular)
      .values({
        tenantId: a.tenant.id,
        pessoaId: d.pessoaId,
        recebidoEm: d.recebidoEm,
        canal: d.canal,
        registradoPor: a.usuario.id,
        prazoEm: somarDias(d.recebidoEm, PRAZO_LEGAL_DO_TITULAR_DIAS),
      })
      .returning({ id: pedidoTitular.id });
    return novo;
  });
  if ("erro" in resultado) return resultado;
  await auditar(a, "pedido_titular.registrado", "pedido_titular", resultado.id, { canal: d.canal });
  return resultado;
}

/** Recusa com o motivo (sem dados pessoais): o pedido fica registrado e nada é alterado no cadastro. */
export async function recusarPedidoDoTitular(
  acesso: Acesso | null,
  pedidoId: string,
  motivo: string,
): Promise<Resultado> {
  const a = await exigirPermissao(acesso, "empresas", "atenderTitular");
  if (!uuidValido(pedidoId)) return { erro: "titulares.erros.naoEncontrado" };
  const m = motivo.trim();
  if (m.length < 10) return { erro: "titulares.erros.motivoCurto" };
  if (m.length > 1000) return { erro: "titulares.erros.motivoLongo" };
  const feito = await comTenant(a.tenant.id, (tx) =>
    tx
      .update(pedidoTitular)
      .set({ situacao: "recusado", motivoRecusa: m, decididoPor: a.usuario.id, decididoEm: new Date() })
      .where(and(eq(pedidoTitular.id, pedidoId), eq(pedidoTitular.situacao, "recebido")))
      .returning({ id: pedidoTitular.id }),
  );
  if (!feito.length) return { erro: "titulares.erros.naoEncontradoOuDecidido" };
  await auditar(a, "pedido_titular.recusado", "pedido_titular", pedidoId);
  return { ok: true };
}

export type ResultadoDoAtendimento = {
  numeroTitular: number;
  situacao: SituacaoDoPedidoDoTitular;
  excecoes: ExcecaoDoPedidoDoTitular[];
  avisos: string[];
};

/**
 * Anonimiza a pessoa no lugar (irreversível). `confirmacaoDoNome` precisa ser o nome atual do
 * cadastro (sem diferenciar maiúsculas); o nome nunca é gravado nem auditado.
 */
export async function atenderPedidoDoTitular(
  acesso: Acesso | null,
  pedidoId: string,
  confirmacaoDoNome: string,
): Promise<ResultadoDoAtendimento | ErroDeServico> {
  const a = await exigirPermissao(acesso, "empresas", "atenderTitular");
  if (!uuidValido(pedidoId)) return { erro: "titulares.erros.naoEncontrado" };
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const feito = await comTenant(
    a.tenant.id,
    async (tx): Promise<{ resultado: ResultadoDoAtendimento; chaves: string[] } | ErroDeServico> => {
      const [pedido] = await tx.select().from(pedidoTitular).where(eq(pedidoTitular.id, pedidoId));
      if (!pedido || pedido.situacao !== "recebido" || !pedido.pessoaId)
        return { erro: "titulares.erros.naoEncontradoOuDecidido" };
      const pessoaId = pedido.pessoaId;
      const [p] = await tx.select({ nome: pessoa.nome }).from(pessoa).where(eq(pessoa.id, pessoaId));
      if (!p) return { erro: "titulares.erros.pessoaNaoEncontrada" };
      if (normalizar(confirmacaoDoNome) !== normalizar(p.nome))
        return { erro: "titulares.erros.confirmacaoNaoConfere", campo: "confirmacao" };
      const an = await analisar(tx, pessoaId);
      if (!an) return { erro: "titulares.erros.pessoaNaoEncontrada" };
      // Número sequencial por tenant, sem repetir mesmo com dois atendimentos ao mesmo tempo.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"titular:" + a.tenant.id}))`);
      const [{ maior }] = await tx
        .select({ maior: sql<number>`coalesce(max(${pedidoTitular.numeroTitular}), 0)::int` })
        .from(pedidoTitular);
      const numero = maior + 1;
      await tx
        .update(pessoa)
        .set({
          nome: nomeDeTitularAnonimizado(numero),
          email: null,
          telefone: null,
          nacionalidade: null,
          estadoCivil: null,
          profissao: null,
          dataNascimento: null,
          cep: null,
          logradouro: null,
          numero: null,
          complemento: null,
          bairro: null,
          cidade: null,
          uf: null,
          pais: "Brasil",
          cpfCifrado: null,
          cpfIndice: null,
          rgCifrado: null,
          rgOrgao: null,
          rgUf: null,
          documentoEstrangeiroCifrado: null,
          conjugeNome: null,
          conjugeEmail: null,
          conjugeCpfCifrado: null,
          conjugeRgCifrado: null,
          conjugeRegimeCifrado: null,
          // Quem tem conta continua ativo: a conta não é apagada automaticamente (aviso no resultado).
          inativaEm: an.usuarioId ? undefined : new Date(),
          atualizadoEm: new Date(),
        })
        .where(eq(pessoa.id, pessoaId));
      if (an.vinculosApagados.length)
        await tx.delete(vinculoPessoaEmpresa).where(inArray(vinculoPessoaEmpresa.id, an.vinculosApagados));
      if (an.contasApagadas.length)
        await tx.delete(contaBancaria).where(inArray(contaBancaria.id, an.contasApagadas));
      if (an.anexos.length)
        await tx.delete(anexoCadastro).where(
          inArray(
            anexoCadastro.id,
            an.anexos.map((x) => x.id),
          ),
        );
      // Quem recebeu um envio para fora com este e-mail deixa de ser identificável nele.
      if (an.email)
        await tx
          .update(envioExterno)
          .set({
            destinatarioNome: nomeDeTitularAnonimizado(numero),
            destinatarioEmail: `titular-anonimizado-${numero}@anonimizado.invalid`,
          })
          .where(sql`lower(${envioExterno.destinatarioEmail}) = ${an.email}`);
      const situacao: SituacaoDoPedidoDoTitular = an.excecoes.length ? "atendido_com_excecoes" : "atendido";
      await tx
        .update(pedidoTitular)
        .set({
          situacao,
          numeroTitular: numero,
          excecoes: an.excecoes,
          avisos: an.avisos,
          decididoPor: a.usuario.id,
          decididoEm: new Date(),
        })
        .where(eq(pedidoTitular.id, pedidoId));
      return {
        resultado: { numeroTitular: numero, situacao, excecoes: an.excecoes, avisos: an.avisos },
        chaves: an.anexos.map((x) => x.chave),
      };
    },
  );
  if ("erro" in feito) return feito;
  // Os arquivos saem do armazenamento só depois de o banco confirmar.
  await Promise.all(feito.chaves.map((c) => apagarArquivo(c).catch(() => undefined)));
  await auditar(a, "pedido_titular.atendido", "pedido_titular", pedidoId, {
    numeroTitular: feito.resultado.numeroTitular,
    situacao: feito.resultado.situacao,
    excecoes: feito.resultado.excecoes.length,
  });
  return feito.resultado;
}

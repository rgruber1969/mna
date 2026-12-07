import { inngest } from "./cliente";

/**
 * Eventos disparados pela camada de serviços (ADR-0015): só identificadores,
 * nunca dados pessoais nem o texto de mensagens. Se o Inngest estiver fora do
 * ar, a tarefa roda na hora (`naHora`), para o aviso não se perder.
 */

export type AvisoDeMensagemPorEmail = {
  tenantId: string;
  mensagemId: string;
  /** Candidatos a destinatário; a tarefa confere de novo quem vê a conversa. */
  usuarioIds: string[];
};

export const EVENTO_AVISO_DE_MENSAGEM = "mensagens/aviso-por-email";

export async function agendarAvisoDeMensagemPorEmail(
  dados: AvisoDeMensagemPorEmail,
  naHora: (dados: AvisoDeMensagemPorEmail) => Promise<unknown>,
): Promise<void> {
  try {
    await inngest.send({ name: EVENTO_AVISO_DE_MENSAGEM, data: dados });
  } catch {
    await naHora(dados);
  }
}

export type OcrDaVersao = { tenantId: string; versaoId: string };

export const EVENTO_OCR_DA_VERSAO = "documentos/ocr-da-versao";

/**
 * Pede a leitura por OCR de uma versão (ADR-0029). Se o Inngest estiver fora
 * do ar não há o que fazer na hora (OCR é lento): a versão fica "pendente" no
 * banco e a tarefa agendada de pendentes a pega depois.
 */
export async function agendarOcrDaVersao(dados: OcrDaVersao): Promise<void> {
  try {
    await inngest.send({ name: EVENTO_OCR_DA_VERSAO, data: dados });
  } catch {
    // Fica pendente; a varredura periódica retoma.
  }
}

export type VetoresDaVersao = { tenantId: string; versaoId: string };

export const EVENTO_VETORES_DA_VERSAO = "documentos/vetores-da-versao";

/**
 * Pede o cálculo dos vetores da busca por assunto de uma versão (ADR-0031),
 * quando o texto dela fica pronto. Se o Inngest estiver fora do ar, a versão
 * continua sem vetores no banco e a tarefa periódica a pega depois.
 */
export async function agendarVetoresDaVersao(dados: VetoresDaVersao): Promise<void> {
  try {
    await inngest.send({ name: EVENTO_VETORES_DA_VERSAO, data: dados });
  } catch {
    // A varredura periódica retoma.
  }
}

export type DocumentoDisponivel = {
  tenantId: string;
  versaoId: string;
  /** Quem agiu (enviou ou mudou a lista): não recebe aviso do que ele mesmo fez. */
  autorId: string;
  /** Só avisa quem é do mesmo lado de quem enviou (decisão da anonimização). */
  soMesmoLado?: boolean;
};

export const EVENTO_DOCUMENTO_DISPONIVEL = "documentos/disponivel";

/**
 * Avisa quem passou a ver uma versão do data room. Se o Inngest estiver fora
 * do ar, roda na hora (o aviso não se perde).
 */
export async function agendarAvisoDeDocumento(
  dados: DocumentoDisponivel,
  naHora: (dados: DocumentoDisponivel) => Promise<unknown>,
): Promise<void> {
  try {
    await inngest.send({ name: EVENTO_DOCUMENTO_DISPONIVEL, data: dados });
  } catch {
    await naHora(dados);
  }
}

import { inngest } from "./cliente";
import {
  avisarDocumentoDisponivel,
  enviarEmailsDeDocumentosNovos,
} from "@/server/services/documentos-avisos";
import { obterStatusDoSistema } from "@/server/services/sistema";
import { enviarAvisosDePrazoDeTodos } from "@/server/services/negocios-andamento";
import { enviarAvisoDeMensagemPorEmail, enviarResumosDeMensagens } from "@/server/services/mensagens";
import {
  indexarVetoresDaVersao,
  processarVetoresPendentesDeTodos,
} from "@/server/services/vetores-de-documentos";
import { executarOcrDaVersao, processarOcrPendentesDeTodos } from "@/server/services/ocr-de-documentos";
import {
  EVENTO_AVISO_DE_MENSAGEM,
  EVENTO_OCR_DA_VERSAO,
  type AvisoDeMensagemPorEmail,
  type OcrDaVersao,
  type VetoresDaVersao,
  EVENTO_VETORES_DA_VERSAO,
  EVENTO_DOCUMENTO_DISPONIVEL,
  type DocumentoDisponivel,
} from "./eventos";

/**
 * Tarefa de verificação: confirma que o ciclo evento → Inngest → aplicação
 * funciona. Retorna só o status, sem dados pessoais (ADR-0015).
 */
export const verificarSistema = inngest.createFunction(
  { id: "sistema-verificar", triggers: [{ event: "sistema/verificar" }] },
  async ({ step }) => {
    const status = await step.run("obter-status", () => obterStatusDoSistema().status);
    return { status };
  },
);

/**
 * Avisos de prazo dos negócios (exclusividade e vencimento de participação),
 * todo dia às 8 h de Brasília. Idempotente: cada aviso sai uma vez.
 */
export const avisosDePrazo = inngest.createFunction(
  { id: "negocios-avisos-de-prazo", triggers: [{ cron: "TZ=America/Sao_Paulo 0 8 * * *" }] },
  async ({ step }) => {
    const enviados = await step.run("enviar", () => enviarAvisosDePrazoDeTodos());
    return { enviados };
  },
);

/**
 * Resumo de mensagens novas por e-mail (M2): roda a cada 15 minutos; cada
 * pessoa recebe no máximo um a cada intervalo do tenant (padrão 1 hora).
 */
export const resumoDeMensagens = inngest.createFunction(
  { id: "mensagens-resumo", triggers: [{ cron: "TZ=America/Sao_Paulo */15 * * * *" }] },
  async ({ step }) => {
    const enviados = await step.run("enviar", () => enviarResumosDeMensagens());
    return { enviados };
  },
);

/**
 * "Enviar também por e-mail" nas mensagens: aviso em lote aos participantes
 * da conversa. O evento traz só identificadores; a função confere de novo
 * quem vê a conversa e não leva o texto da mensagem.
 */
export const avisoDeMensagemPorEmail = inngest.createFunction(
  { id: "mensagens-aviso-por-email", retries: 0, triggers: [{ event: EVENTO_AVISO_DE_MENSAGEM }] },
  async ({ event, step }) => {
    const d = event.data as AvisoDeMensagemPorEmail;
    // Sem novas tentativas: um erro no meio não reenvia a quem já recebeu.
    const enviados = await step.run("enviar", () =>
      enviarAvisoDeMensagemPorEmail(d.tenantId, d.mensagemId, d.usuarioIds),
    );
    return { enviados };
  },
);

/**
 * OCR de imagem ou PDF escaneado (ADR-0029): uma vez por versão, só com
 * identificadores no evento e no retorno. Uma leitura por vez por tarefa
 * (a leitura é pesada em memória e processador); idempotente.
 */
export const ocrDaVersao = inngest.createFunction(
  {
    id: "documentos-ocr-da-versao",
    retries: 1,
    concurrency: { limit: 2 },
    triggers: [{ event: EVENTO_OCR_DA_VERSAO }],
  },
  async ({ event, step }) => {
    const d = event.data as OcrDaVersao;
    const situacao = await step.run("ler", () => executarOcrDaVersao(d.tenantId, d.versaoId));
    return { situacao };
  },
);

/** Retoma versões que ficaram pendentes de OCR (evento perdido ou tarefa interrompida). */
export const ocrPendentes = inngest.createFunction(
  { id: "documentos-ocr-pendentes", triggers: [{ cron: "TZ=America/Sao_Paulo */30 * * * *" }] },
  async ({ step }) => {
    const lidas = await step.run("ler", () => processarOcrPendentesDeTodos());
    return { lidas };
  },
);

/**
 * Vetores da busca por assunto (ADR-0031): uma vez por versão, quando o texto
 * fica pronto. Só identificadores no evento e no retorno; uma por vez (o
 * modelo local pesa em memória e processador); idempotente.
 */
export const vetoresDaVersao = inngest.createFunction(
  {
    id: "documentos-vetores-da-versao",
    retries: 1,
    concurrency: { limit: 1 },
    triggers: [{ event: EVENTO_VETORES_DA_VERSAO }],
  },
  async ({ event, step }) => {
    const d = event.data as VetoresDaVersao;
    const situacao = await step.run("calcular", () => indexarVetoresDaVersao(d.tenantId, d.versaoId));
    return { situacao };
  },
);

/** Preenche aos poucos as versões antigas (e as que perderam o evento) sem vetores. */
export const vetoresPendentes = inngest.createFunction(
  { id: "documentos-vetores-pendentes", triggers: [{ cron: "TZ=America/Sao_Paulo */20 * * * *" }] },
  async ({ step }) => {
    const feitas = await step.run("calcular", () => processarVetoresPendentesDeTodos());
    return { feitas };
  },
);

/** Todas as tarefas registradas na aplicação. */
/** Aviso no sino de quem passou a ver uma versão do data room (só identificadores no evento). */
export const documentoDisponivel = inngest.createFunction(
  { id: "documentos-disponivel", retries: 1, triggers: [{ event: EVENTO_DOCUMENTO_DISPONIVEL }] },
  async ({ event, step }) => {
    const d = event.data as DocumentoDisponivel;
    const avisados = await step.run("avisar", () =>
      avisarDocumentoDisponivel(d.tenantId, d.versaoId, d.autorId, d.soMesmoLado),
    );
    return { avisados };
  },
);

/** E-mail agrupado dos documentos novos ainda não vistos no sino (a cada 15 minutos). */
export const emailsDeDocumentosNovos = inngest.createFunction(
  { id: "documentos-emails-de-novos", triggers: [{ cron: "TZ=America/Sao_Paulo */15 * * * *" }] },
  async ({ step }) => {
    const enviados = await step.run("enviar", () => enviarEmailsDeDocumentosNovos());
    return { enviados };
  },
);

export const funcoes = [
  documentoDisponivel,
  emailsDeDocumentosNovos,
  verificarSistema,
  avisosDePrazo,
  resumoDeMensagens,
  avisoDeMensagemPorEmail,
  ocrDaVersao,
  ocrPendentes,
  vetoresDaVersao,
  vetoresPendentes,
];

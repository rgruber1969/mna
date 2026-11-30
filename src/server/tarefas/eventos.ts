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

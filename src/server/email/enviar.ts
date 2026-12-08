import nodemailer, { type Transporter } from "nodemailer";

/**
 * Módulo de e-mail (ADR-0014). Desenvolvimento: SMTP do Mailpit (nada sai da
 * máquina). Demonstração e produção trocam apenas o transporte.
 * Regra: nunca registrar em log o conteúdo nem o destinatário (ADR-0007).
 */
export type Email = {
  para: string;
  /** Remetente próprio do tenant, verificado (ADR-0032); sem ele, o da plataforma. */
  de?: string;
  assunto: string;
  texto: string;
  html?: string;
  /** Imagens embutidas no HTML (ex.: logo do tenant), referidas por "cid:<cid>". */
  anexos?: { nome: string; conteudo: Uint8Array; tipo: string; cid: string }[];
};

let transporte: Transporter | undefined;

function obterTransporte(): Transporter {
  transporte ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "localhost",
    port: Number(process.env.SMTP_PORT ?? 1025),
    secure: false,
  });
  return transporte;
}

/** Endereço que aparece como remetente (o mesmo para todos os e-mails do ambiente). */
export const remetenteDosEmails = () => process.env.EMAIL_REMETENTE ?? "nao-responda@localhost";

export async function enviarEmail(email: Email): Promise<void> {
  // Usuários de serviço (chaves de API) têm e-mail técnico no domínio reservado .invalid.
  if (email.para.endsWith(".invalid")) return;
  await obterTransporte().sendMail({
    from: email.de ?? remetenteDosEmails(),
    to: email.para,
    subject: email.assunto,
    text: email.texto,
    html: email.html,
    attachments: email.anexos?.map((a) => ({
      filename: a.nome,
      content: Buffer.from(a.conteudo),
      contentType: a.tipo,
      cid: a.cid,
    })),
  });
}

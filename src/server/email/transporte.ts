import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { emProducaoReal } from "@/config/ambiente";

/**
 * Transporte SMTP do e-mail (ADR-0014; ADR-0034, regra 7). Local: Mailpit,
 * sem usuário e sem TLS. Produção: Amazon SES (ou outro provedor) por SMTP
 * **com usuário, senha e conexão segura**:
 * - `SMTP_SEGURANCA=tls`: conexão já criptografada (porta 465);
 * - `SMTP_SEGURANCA=starttls`: começa aberta e exige a troca para TLS antes
 *   de mandar qualquer coisa (porta 587); recusa servidor que não ofereça;
 * - `SMTP_SEGURANCA=nenhuma` (padrão): só para o Mailpit local.
 * Certificado do servidor sempre conferido; TLS 1.2 ou mais novo.
 */

type Ambiente = Record<string, string | undefined> &
  Partial<
    Record<"SMTP_HOST" | "SMTP_PORT" | "SMTP_USUARIO" | "SMTP_SENHA" | "SMTP_SEGURANCA" | "AMBIENTE", string>
  >;

export type SegurancaSmtp = "nenhuma" | "starttls" | "tls";

function seguranca(ambiente: Ambiente): SegurancaSmtp | null {
  const v = (ambiente.SMTP_SEGURANCA ?? "").trim().toLowerCase();
  if (!v || v === "nenhuma") return "nenhuma";
  return v === "starttls" || v === "tls" ? v : null;
}

/** Opções do nodemailer a partir das variáveis do ambiente. */
export function opcoesDoSmtp(ambiente: Ambiente = process.env): SMTPTransport.Options {
  const modo = seguranca(ambiente) ?? "nenhuma";
  const usuario = ambiente.SMTP_USUARIO?.trim();
  const porta = Number(ambiente.SMTP_PORT ?? (modo === "tls" ? 465 : modo === "starttls" ? 587 : 1025));
  return {
    host: ambiente.SMTP_HOST ?? "localhost",
    port: porta,
    secure: modo === "tls",
    requireTLS: modo === "starttls",
    ...(modo === "nenhuma" ? {} : { tls: { minVersion: "TLSv1.2", rejectUnauthorized: true } }),
    ...(usuario ? { auth: { user: usuario, pass: ambiente.SMTP_SENHA ?? "" } } : {}),
  };
}

/**
 * Conferência de partida: em produção real, recusa iniciar sem usuário, senha
 * e TLS (os e-mails levam links de acesso). Nunca mostra a senha.
 */
export function conferirSmtp(ambiente: Ambiente = process.env): void {
  const modo = seguranca(ambiente);
  if (modo === null)
    throw new Error("SMTP_SEGURANCA inválido: use tls, starttls ou nenhuma (ver .env.example).");
  if (!emProducaoReal(ambiente)) return;
  const faltam = [
    !ambiente.SMTP_HOST?.trim() && "SMTP_HOST",
    !ambiente.SMTP_USUARIO?.trim() && "SMTP_USUARIO",
    !ambiente.SMTP_SENHA?.trim() && "SMTP_SENHA",
  ].filter(Boolean);
  if (faltam.length) throw new Error(`E-mail sem autenticação em produção: faltam ${faltam.join(", ")}.`);
  if (modo === "nenhuma")
    throw new Error("E-mail sem conexão segura em produção: SMTP_SEGURANCA deve ser tls ou starttls.");
}

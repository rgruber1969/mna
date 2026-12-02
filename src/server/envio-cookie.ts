import { createHash } from "node:crypto";

/** Cookie da sessão do destinatário de um envio para fora: um por link, só no caminho do link (httpOnly). */
export const nomeDoCookieDoEnvio = (token: string) =>
  `envio-${createHash("sha256").update(token).digest("hex").slice(0, 12)}`;
export const caminhoDoEnvio = (token: string) => `/e/${token}`;

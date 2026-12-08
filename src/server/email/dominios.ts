import { createHash } from "node:crypto";

/**
 * Remetente com o domínio do próprio tenant (ADR-0032). O provedor de envio
 * (ADR-0014) precisa "conhecer" o domínio: ele gera as chaves de assinatura
 * (DKIM) e o tenant publica no DNS do domínio os registros que comprovam que
 * o domínio é dele. Enquanto o provedor não confirma, os e-mails continuam
 * saindo pelo remetente da plataforma.
 *
 * Provedores (variável EMAIL_DOMINIOS):
 * - "simulado" (padrão; local e demonstração): gera registros de exemplo e
 *   a verificação é simulada (aceita na hora). Nada sai da máquina.
 * - "ses" (produção, Amazon SES São Paulo): ainda não ligado; pede a
 *   integração pela API do SES (pendência registrada no ADR-0032).
 */
export type RegistroDns = {
  tipo: "CNAME" | "TXT";
  nome: string;
  valor: string;
  /** dkim: obrigatório; dmarc: recomendado (se o domínio ainda não tiver). */
  finalidade: "dkim" | "dmarc";
};

export type ProvedorDeDominios = {
  nome: "simulado" | "ses";
  /** Cadastra o domínio no provedor e devolve os registros a publicar no DNS. */
  cadastrar: (dominio: string) => Promise<RegistroDns[]>;
  /** O provedor já confirmou os registros (pode enviar com este domínio). */
  verificar: (dominio: string) => Promise<boolean>;
  remover: (dominio: string) => Promise<void>;
};

const dmarc = (dominio: string): RegistroDns => ({
  tipo: "TXT",
  nome: `_dmarc.${dominio}`,
  valor: "v=DMARC1; p=none;",
  finalidade: "dmarc",
});

/** Três chaves DKIM de exemplo, sempre as mesmas para o mesmo domínio. */
export function registrosSimulados(dominio: string): RegistroDns[] {
  const chaves = [1, 2, 3].map((n) =>
    createHash("sha256").update(`${dominio}:${n}`).digest("hex").slice(0, 32),
  );
  return [
    ...chaves.map((c) => ({
      tipo: "CNAME" as const,
      nome: `${c}._domainkey.${dominio}`,
      valor: `${c}.dkim.simulado.invalid`,
      finalidade: "dkim" as const,
    })),
    dmarc(dominio),
  ];
}

const simulado: ProvedorDeDominios = {
  nome: "simulado",
  cadastrar: async (dominio) => registrosSimulados(dominio),
  verificar: async () => true,
  remover: async () => undefined,
};

const ses: ProvedorDeDominios = {
  nome: "ses",
  cadastrar: async () => {
    throw new Error("provedor_nao_configurado");
  },
  verificar: async () => false,
  remover: async () => undefined,
};

export function provedorDeDominios(): ProvedorDeDominios {
  return process.env.EMAIL_DOMINIOS === "ses" ? ses : simulado;
}

/**
 * Domínio aceitável para remetente: nome de domínio válido, não um provedor de
 * e-mail pessoal (o tenant não controla o DNS deles) e não o da plataforma.
 */
const PESSOAIS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "yahoo.com.br",
  "icloud.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
]);

export function dominioValido(dominio: string, dominioDaPlataforma: string | null): boolean {
  const d = dominio.trim().toLowerCase();
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) return false;
  if (PESSOAIS.has(d)) return false;
  const plataforma = dominioDaPlataforma?.split(":")[0].toLowerCase();
  if (plataforma && (d === plataforma || d.endsWith(`.${plataforma}`))) return false;
  return true;
}

/** Parte antes do @: letras, números, ponto, hífen e sublinhado. */
export const enderecoValido = (endereco: string) =>
  /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/i.test(endereco);

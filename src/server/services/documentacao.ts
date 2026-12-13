import { readdir } from "node:fs/promises";
import { connect as conectarTls } from "node:tls";
import { nomeDoAmbiente } from "@/config/ambiente";
import { ultimaCopiaDoBanco } from "@/server/arquivos/copias";
import { versaoDoClamav } from "./antivirus-clamav";
import { exigirConsole } from "./console";
import type { Acesso } from "./acesso";
import {
  lerAdrCompleto,
  montarDocumentacao,
  restauracaoRegistrada,
  type Documentacao,
} from "./documentacao/fontes";
import type { Bloco } from "./documentacao/markdown";

/**
 * Página Documentação do console (protótipo v2 aprovado em 2026-12-08): só
 * leitura e só para a equipe da plataforma. Lê os próprios arquivos de docs/
 * (sem dados pessoais nem segredos) e a situação real das rotinas.
 */

export async function documentacaoDoConsole(acesso: Acesso | null): Promise<Documentacao> {
  exigirConsole(acesso);
  return montarDocumentacao();
}

export async function adrDoConsole(
  acesso: Acesso | null,
  numero: string,
): Promise<{ titulo: string; blocos: Bloco[] } | null> {
  exigirConsole(acesso);
  return lerAdrCompleto(numero);
}

export type ChaveDaRotina =
  "copia" | "restauracao" | "antivirus" | "atualizacoes" | "certificados" | "backupLocal" | "disponibilidade";

export type SituacaoDaRotina = {
  chave: ChaveDaRotina;
  situacao: "ok" | "atencao" | "falha" | "naoSeAplica" | "naoLida";
  /** Momento da última execução (ISO), quando se sabe. */
  ultima: string | null;
  /** Complemento curto e sem dado pessoal: tamanho, versão, dias, commit. */
  detalhe: string | null;
};

const HORA = 3_600_000;

function comLimite<T>(p: Promise<T>, ms = 4_000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error("tempo esgotado")), ms)),
  ]);
}

async function copia(): Promise<SituacaoDaRotina> {
  const base = { chave: "copia" as const };
  try {
    const r = await comLimite(ultimaCopiaDoBanco());
    if (r === "sem-configuracao") return { ...base, situacao: "naoSeAplica", ultima: null, detalhe: null };
    if (!r) return { ...base, situacao: "falha", ultima: null, detalhe: null };
    const mb = (r.bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    const atrasada = Date.now() - r.em.getTime() > 26 * HORA;
    return {
      ...base,
      situacao: atrasada ? "atencao" : "ok",
      ultima: r.em.toISOString(),
      detalhe: `${mb} MB`,
    };
  } catch {
    return { ...base, situacao: "falha", ultima: null, detalhe: null };
  }
}

async function restauracao(): Promise<SituacaoDaRotina> {
  const r = await restauracaoRegistrada();
  return r
    ? { chave: "restauracao", situacao: "ok", ultima: null, detalhe: `${r.data} · ${r.resultado}`.trim() }
    : { chave: "restauracao", situacao: "atencao", ultima: null, detalhe: null };
}

async function antivirus(): Promise<SituacaoDaRotina> {
  const base = { chave: "antivirus" as const, ultima: null };
  if (process.env.ANTIVIRUS?.trim().toLowerCase() !== "clamav")
    return { ...base, situacao: "naoSeAplica", detalhe: null };
  try {
    const v = await versaoDoClamav({
      host: process.env.CLAMAV_HOST?.trim() || "127.0.0.1",
      porta: Number(process.env.CLAMAV_PORTA) || 3310,
    });
    const data = v.assinaturas ? new Date(v.assinaturas) : null;
    const velhas = data && !Number.isNaN(data.getTime()) && Date.now() - data.getTime() > 48 * HORA;
    return {
      ...base,
      situacao: velhas ? "atencao" : "ok",
      ultima: data && !Number.isNaN(data.getTime()) ? data.toISOString() : null,
      detalhe: v.versao,
    };
  } catch {
    return { ...base, situacao: "falha", detalhe: null };
  }
}

function validadeDoCertificado(host: string): Promise<Date> {
  return new Promise((resolver, rejeitar) => {
    const s = conectarTls({ host, port: 443, servername: host, timeout: 3_000 }, () => {
      const fim = s.getPeerCertificate()?.valid_to;
      s.end();
      if (fim) resolver(new Date(fim));
      else rejeitar(new Error("sem certificado"));
    });
    s.on("timeout", () => {
      s.destroy();
      rejeitar(new Error("tempo esgotado"));
    });
    s.on("error", rejeitar);
  });
}

async function certificados(): Promise<SituacaoDaRotina> {
  const base = { chave: "certificados" as const, ultima: null };
  const host = process.env.APP_DOMINIO?.trim().split(":")[0];
  if (nomeDoAmbiente() === "local" || !host) return { ...base, situacao: "naoSeAplica", detalhe: null };
  try {
    const fim = await comLimite(validadeDoCertificado(host));
    const dias = Math.floor((fim.getTime() - Date.now()) / (24 * HORA));
    return { ...base, situacao: dias < 15 ? "atencao" : "ok", detalhe: String(dias) };
  } catch {
    return { ...base, situacao: "falha", detalhe: null };
  }
}

async function backupLocal(): Promise<SituacaoDaRotina> {
  const base = { chave: "backupLocal" as const };
  if (nomeDoAmbiente() !== "local") return { ...base, situacao: "naoSeAplica", ultima: null, detalhe: null };
  // Desde 2026-12-13 os backups ficam fora do Git, na pasta BACKUP_LOCAL_PASTA,
  // com data e hora no nome (mna-backup-AAAA-MM-DD-HHMM.enc).
  const pasta = process.env.BACKUP_LOCAL_PASTA?.trim();
  if (!pasta) return { ...base, situacao: "falha", ultima: null, detalhe: null };
  try {
    const nomes = await comLimite(readdir(pasta));
    const [maisRecente] = nomes
      .filter((n) => /^mna-backup-\d{4}-\d{2}-\d{2}-\d{4}\.enc$/.test(n))
      .sort()
      .reverse();
    if (!maisRecente) return { ...base, situacao: "falha", ultima: null, detalhe: null };
    const [, a, m, d, h, min] = /(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})/.exec(maisRecente)!.map(Number);
    const quando = new Date(a!, m! - 1, d!, h!, min!);
    const atrasado = Date.now() - quando.getTime() > 30 * HORA;
    return {
      ...base,
      situacao: atrasado ? "atencao" : "ok",
      ultima: quando.toISOString(),
      detalhe: maisRecente,
    };
  } catch {
    return { ...base, situacao: "falha", ultima: null, detalhe: null };
  }
}

/** Situação real de cada rotina, lida na hora (cada leitura com limite de tempo). */
export async function situacaoDasRotinas(acesso: Acesso | null): Promise<SituacaoDaRotina[]> {
  exigirConsole(acesso);
  const naoLida = (chave: ChaveDaRotina): SituacaoDaRotina => ({
    chave,
    situacao: "naoLida",
    ultima: null,
    detalhe: null,
  });
  return Promise.all([
    copia(),
    restauracao(),
    antivirus(),
    Promise.resolve(naoLida("atualizacoes")),
    certificados(),
    backupLocal(),
    Promise.resolve(naoLida("disponibilidade")),
  ]);
}

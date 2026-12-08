import { emProducaoReal } from "@/config/ambiente";
import { verificarNoClamav } from "./antivirus-clamav";

/**
 * Módulo único de verificação de arquivos enviados (ADR-0016). Um verificador
 * por ambiente, escolhido por `ANTIVIRUS`:
 * - **simulado** (padrão; local e demonstração): aprova tudo, exceto o
 *   arquivo de teste EICAR, que bloqueia;
 * - **clamav** (produção restrita v0, ADR-0034): ClamAV em contêiner na
 *   mesma máquina (`CLAMAV_HOST`, `CLAMAV_PORTA`). Se o ClamAV não responder,
 *   o envio falha (nunca libera arquivo sem verificar).
 *
 * Arquivos que serão criptografados (anexos do cadastro) são verificados
 * ANTES da criptografia: depois dela, nenhum antivírus enxerga o conteúdo.
 */

export type ResultadoDaVerificacao = "disponivel" | "bloqueado";

/** Trecho da assinatura do arquivo de teste EICAR (padrão da indústria; inofensivo). */
const EICAR = "EICAR-STANDARD-ANTIVIRUS-TEST-FILE";

type Ambiente = Record<string, string | undefined>;

const motor = (ambiente: Ambiente) => (ambiente.ANTIVIRUS ?? "").trim().toLowerCase() || "simulado";

export async function verificarArquivo(
  conteudo: Uint8Array,
  ambiente: Ambiente = process.env,
): Promise<ResultadoDaVerificacao> {
  if (motor(ambiente) === "clamav") {
    const r = await verificarNoClamav(conteudo, {
      host: ambiente.CLAMAV_HOST?.trim() || "127.0.0.1",
      porta: Number(ambiente.CLAMAV_PORTA ?? 3310),
    });
    return r.limpo ? "disponivel" : "bloqueado";
  }
  const inicio = Buffer.from(conteudo.subarray(0, 4096)).toString("latin1");
  return inicio.includes(EICAR) ? "bloqueado" : "disponivel";
}

/** Conferência de partida: produção real só com antivírus de verdade. */
export function conferirAntivirus(ambiente: Ambiente = process.env): void {
  const m = motor(ambiente);
  if (m !== "simulado" && m !== "clamav")
    throw new Error("ANTIVIRUS inválido: use simulado ou clamav (ver .env.example).");
  if (emProducaoReal(ambiente) && m !== "clamav")
    throw new Error("Produção com antivírus simulado: defina ANTIVIRUS=clamav (ADR-0016).");
}

/**
 * Tipo real do arquivo pelo conteúdo (não pela extensão), entre os aceitos
 * nos anexos do cadastro. Executáveis, scripts e demais formatos: null.
 */
export function tipoRealDoArquivo(conteudo: Uint8Array, nome: string): string | null {
  const b = Buffer.from(conteudo.subarray(0, 16));
  const comeca = (assinatura: number[], deslocamento = 0) =>
    assinatura.every((x, i) => b[deslocamento + i] === x);
  if (comeca([0x25, 0x50, 0x44, 0x46])) return "application/pdf"; // %PDF
  if (comeca([0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (comeca([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (comeca([0x52, 0x49, 0x46, 0x46]) && comeca([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  // DOCX e XLSX são pacotes ZIP: aceitos só com a extensão correspondente.
  if (comeca([0x50, 0x4b, 0x03, 0x04])) {
    const n = nome.toLowerCase();
    if (n.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (n.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  return null;
}

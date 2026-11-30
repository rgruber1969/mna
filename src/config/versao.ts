import { FUNCIONALIDADES, modoDa, type Funcionalidade } from "@/config/funcionalidades";

/**
 * Versão mostrada na tela "Sobre" (tenant e console). Atualizar a cada entrega
 * ao cliente, junto com as novidades (mensagens: sobre.versao.novidades).
 */
export const VERSAO = { numero: "1.0.0-demo", data: "2026-11-26" } as const;

/** Ambiente mostrado na versão: local, demonstração (com simuladas) ou produção. */
export function ambienteDaVersao(): "local" | "demonstracao" | "producao" {
  if (process.env.NODE_ENV !== "production") return "local";
  const ids = Object.keys(FUNCIONALIDADES) as Funcionalidade[];
  return ids.some((id) => modoDa(id) === "simulada") ? "demonstracao" : "producao";
}

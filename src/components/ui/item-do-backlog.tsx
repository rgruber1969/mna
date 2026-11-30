"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { BACKLOG_NAS_TELAS, type TelaDoBacklog } from "@/config/backlog-nas-telas";

/**
 * Ícone "Próximas versões" (bandeira), ao lado da ajuda: abre a lista do que
 * está no backlog para esta tela, com a versão prevista (cliente ou futura).
 */
export function ItemDoBacklog({ tela }: { tela: TelaDoBacklog }) {
  const id = useId();
  const t = useTranslations("backlog");
  const itens = BACKLOG_NAS_TELAS[tela];
  if (!itens.length) return null;
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={t("rotulo")}
        title={t("rotulo")}
        className="border-border text-muted hover:text-primary hover:border-primary inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3 w-3"
          aria-hidden="true"
        >
          <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
        </svg>
      </button>
      <div
        id={id}
        popover="auto"
        role="note"
        className="bg-surface text-text border-border backdrop:bg-backdrop/40 m-auto max-w-sm rounded-lg border p-4 text-sm font-normal shadow-lg"
      >
        <p className="mb-2 font-semibold">{t("titulo")}</p>
        <ul className="space-y-2">
          {itens.map((i) => (
            <li key={i.chave}>
              • {t(`itens.${i.chave}`)}{" "}
              <span className="text-muted text-xs">({t(`versoes.${i.versao}`)})</span>
            </li>
          ))}
        </ul>
        <p className="text-muted mt-3 text-xs">{t("rodape")}</p>
      </div>
    </>
  );
}

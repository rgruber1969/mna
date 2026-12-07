"use client";

import { useId, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { consumoDaIaAcao } from "@/app/acoes/assistente";
import type { ConsumoDaIa, TotalDoPeriodo } from "@/server/services/uso-da-ia";

const numero = (n: number) => n.toLocaleString("pt-BR");
const dolares = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 });

/**
 * Ícone de consumo da IA (decisão menor "Consumo da IA", 2026-12-01), ao lado
 * da ajuda nas telas que usam a IA paga. Abre um balão: o administrador vê
 * tokens e custo estimado do escritório (hoje e no mês), o limite diário e o
 * modelo; os demais, só quantos usos restam hoje. Os números vêm do servidor
 * ao abrir (sem conteúdo de perguntas ou respostas).
 */
export function ConsumoDaIa() {
  const id = useId();
  const t = useTranslations("comum.consumoIa");
  const [dados, setDados] = useState<ConsumoDaIa | null>(null);
  const [carregando, iniciar] = useTransition();
  const periodo = (rotulo: string, p: TotalDoPeriodo) => (
    <div>
      <p className="text-text font-medium">
        {rotulo} · {t("usos", { n: p.usos })}
      </p>
      <p className="text-muted text-xs">
        {t("tokens", {
          entrada: numero(p.tokens.entrada),
          saida: numero(p.tokens.saida),
          cache: numero(p.tokens.cacheLeitura + p.tokens.cacheEscrita),
        })}
      </p>
      <p className="text-text text-xs">
        {p.custo === null ? t("semPreco") : t("custo", { valor: dolares(p.custo) })}
      </p>
    </div>
  );
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={t("rotulo")}
        title={t("rotulo")}
        onClick={() => iniciar(async () => setDados(await consumoDaIaAcao()))}
        className="border-border text-muted hover:text-primary hover:border-primary inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="h-3 w-3"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 18a8 8 0 1 1 16 0M12 18l4-6" />
        </svg>
      </button>
      <div
        id={id}
        popover="auto"
        role="note"
        className="bg-surface text-text border-border backdrop:bg-backdrop/40 m-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-lg border p-4 text-sm font-normal shadow-lg"
      >
        <p className="text-text mb-2 font-semibold">{t("titulo")}</p>
        {carregando || !dados ? (
          <p className="text-muted">{t("carregando")}</p>
        ) : !dados.administrador ? (
          <p>{t("restam", { n: dados.restamHoje, limite: dados.limiteDiario })}</p>
        ) : (
          <div className="space-y-3">
            {periodo(t("hoje"), dados.hoje)}
            {periodo(t("mes"), dados.mes)}
            <p className="text-xs">{t("limite", { limite: dados.limiteDiario, restam: dados.restamHoje })}</p>
            <p className="text-xs">{t("modelo", { modelo: dados.modelo })}</p>
            <p className="text-muted text-[11px]">
              {t("aviso", { data: dados.precosConsultadosEm.split("-").reverse().join("/") })}
            </p>
          </div>
        )}
      </div>
    </>
  );
}

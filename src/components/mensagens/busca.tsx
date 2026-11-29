"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { buscarMensagensAcao } from "@/app/acoes/mensagens";
import { rotuloDoCanal } from "@/components/negocios/mensagens";
import type { MensagemEncontrada } from "@/server/services/mensagens";

/** Busca no texto das mensagens (V2): só conversas e canais que a pessoa vê. */
export function BuscaDeMensagens({ dealId }: { dealId?: string }) {
  const t = useTranslations("mensagens");
  const formato = useFormatter();
  const [termo, setTermo] = useState("");
  const [achadas, setAchadas] = useState<MensagemEncontrada[] | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <div className="mb-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (termo.trim().length < 2) return;
          iniciar(async () => setAchadas(await buscarMensagensAcao(termo, dealId)));
        }}
        className="flex gap-2"
      >
        <input
          type="search"
          value={termo}
          onChange={(e) => {
            setTermo(e.target.value);
            if (!e.target.value) setAchadas(null);
          }}
          placeholder={t("busca.placeholder")}
          aria-label={t("busca.rotulo")}
          className="border-border bg-background text-text focus:border-primary min-w-0 flex-1 rounded-full border px-4 py-2 text-sm outline-none"
        />
        <button
          type="submit"
          disabled={pendente || termo.trim().length < 2}
          className="bg-primary text-primary-foreground rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60"
        >
          {pendente ? t("busca.buscando") : t("busca.buscar")}
        </button>
      </form>
      {achadas && (
        <div className="mt-3">
          <p className="text-muted mb-1 text-xs">{t("busca.resultado", { n: achadas.length })}</p>
          <ul className="divide-border divide-y">
            {achadas.map((m, i) => (
              <li key={`${m.link}-${i}`} className="py-2">
                <Link href={m.link} className="block">
                  <span className="text-text block truncate text-sm font-medium">
                    {m.negocio} ·{" "}
                    {m.alvoTipo === "deal" ? t("geral") : `${t(`tipos.${m.alvoTipo}`)}: ${m.rotulo}`}
                  </span>
                  <span className="text-muted block text-xs">
                    {rotuloDoCanal(t, m.canal)} · {m.autor ?? t("removido")} ·{" "}
                    {formato.dateTime(new Date(m.em), { dateStyle: "short", timeStyle: "short" })}
                  </span>
                  <span className="text-text block text-sm">{m.trecho}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

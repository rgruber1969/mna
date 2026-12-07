"use client";

import { createPortal } from "react-dom";
import type { ReactNode } from "react";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { modeloDoMaterialAcao } from "@/app/acoes/ebook";
import type { ModeloDoMaterial } from "@/server/services/ebook";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";

export type ConteudoMontado = { secoes: { titulo: string; texto: string }[]; valuationId: string | null };

/**
 * Montador do e-book ou OnePager (item 7 da V2): carrega o ponto de partida
 * (última versão montada ou estrutura padrão) e deixa editar, incluir,
 * remover e reordenar as seções; com "inclui valuation", escolhe o valuation
 * do negócio de onde vêm os números.
 */
export function MontadorDoMaterial({
  dealId,
  material,
  incluiValuation,
  mudar,
  lugarDoValuation,
  inicial,
}: {
  dealId: string;
  material: string;
  incluiValuation: boolean;
  mudar: (c: ConteudoMontado | null) => void;
  /** Onde mostrar a escolha do valuation (logo abaixo da caixa "Incluir os números do valuation"). */
  lugarDoValuation?: HTMLElement | null;
  /** Começa destas seções (editar uma versão ou partir dela), em vez do modelo. */
  inicial?: ConteudoMontado | null;
}) {
  const t = useTranslations("ebook.montar");
  const [modelo, setModelo] = useState<ModeloDoMaterial | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [c, setC] = useState<ConteudoMontado | null>(null);
  const [atual, setAtual] = useState(0);

  useEffect(() => {
    let ativo = true;
    modeloDoMaterialAcao(dealId, material).then((r) => {
      if (!ativo) return;
      if (r.erro || !r.modelo) return setErro(r.erro ?? null);
      setErro(null);
      setModelo(r.modelo);
      const comeco = inicial ?? { secoes: r.modelo.secoes, valuationId: r.modelo.valuationId };
      setC(comeco);
      mudar(comeco);
    });
    return () => {
      ativo = false;
    };
    // `mudar` muda a cada renderização do formulário; o modelo só recarrega com o material.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealId, material]);

  if (erro) return <p className="text-danger text-sm">{erro}</p>;
  if (!c || !modelo) return <p className="text-muted text-sm">{t("carregando")}</p>;
  const atualizar = (novo: ConteudoMontado) => {
    setC(novo);
    mudar(novo);
  };
  const mudaSecao = (i: number, p: Partial<ConteudoMontado["secoes"][number]>) =>
    atualizar({ ...c, secoes: c.secoes.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= c.secoes.length) return;
    const lista = [...c.secoes];
    [lista[i], lista[j]] = [lista[j], lista[i]];
    atualizar({ ...c, secoes: lista });
    setAtual(j);
  };
  const portal = (x: ReactNode) => (lugarDoValuation ? createPortal(x, lugarDoValuation) : x);
  const sel = Math.min(atual, c.secoes.length - 1);
  const secao = c.secoes[sel];

  return (
    <div className="space-y-3">
      <p className="text-muted text-xs">
        {modelo.origem === "versaoAnterior" ? t("origemAnterior") : t("origemPadrao")}
      </p>
      {incluiValuation &&
        portal(
          <label className="block text-sm">
            <span className="text-text mb-1 block font-medium">{t("valuation")}</span>
            {modelo.valuations.length === 0 ? (
              <span className="text-muted block text-xs">{t("semValuation")}</span>
            ) : (
              <select
                value={c.valuationId ?? ""}
                onChange={(e) => atualizar({ ...c, valuationId: e.target.value || null })}
                className={campo}
              >
                {modelo.valuations.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.titulo}
                  </option>
                ))}
              </select>
            )}
          </label>,
        )}
      <div className="grid gap-4 sm:grid-cols-[340px_1fr]">
        <nav aria-label={t("secoes")} className="border-border sm:border-r sm:pr-2">
          <ol className="max-h-[50vh] space-y-0.5 overflow-y-auto">
            {c.secoes.map((x, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => setAtual(i)}
                  aria-current={i === sel ? "true" : undefined}
                  className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm ${i === sel ? "bg-primary-soft text-primary font-semibold" : "text-text hover:bg-surface"}`}
                >
                  <span className="text-muted w-5 shrink-0 text-xs tabular-nums">{i + 1}.</span>
                  <span className="min-w-0 flex-1 break-words" title={x.titulo}>
                    {x.titulo || t("semTitulo")}
                  </span>
                  {!x.texto.trim() && (
                    <span className="text-warning shrink-0 text-xs" title={t("vazia")}>
                      •
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => {
              atualizar({ ...c, secoes: [...c.secoes, { titulo: t("novaSecao"), texto: "" }] });
              setAtual(c.secoes.length);
            }}
            className="text-primary mt-2 px-2 text-sm font-medium"
          >
            + {t("adicionarSecao")}
          </button>
        </nav>
        {secao && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                aria-label={t("tituloDaSecao", { n: sel + 1 })}
                value={secao.titulo}
                maxLength={120}
                onChange={(e) => mudaSecao(sel, { titulo: e.target.value })}
                className={`${campo} font-medium`}
              />
              <button
                type="button"
                onClick={() => mover(sel, -1)}
                aria-label={t("subir")}
                className="text-muted px-1 text-sm"
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => mover(sel, 1)}
                aria-label={t("descer")}
                className="text-muted px-1 text-sm"
              >
                ↓
              </button>
              <button
                type="button"
                disabled={c.secoes.length <= 1}
                onClick={() => {
                  atualizar({ ...c, secoes: c.secoes.filter((_, j) => j !== sel) });
                  setAtual(Math.max(0, sel - 1));
                }}
                className="text-danger text-xs disabled:opacity-40"
              >
                {t("remover")}
              </button>
            </div>
            <textarea
              aria-label={t("textoDaSecao", { n: sel + 1 })}
              rows={14}
              maxLength={8000}
              placeholder={t("textoPlaceholder")}
              value={secao.texto}
              onChange={(e) => mudaSecao(sel, { texto: e.target.value })}
              className={campo}
            />
            <p className="text-muted text-xs">{t("contagem", { atual: sel + 1, total: c.secoes.length })}</p>
          </div>
        )}
      </div>
    </div>
  );
}

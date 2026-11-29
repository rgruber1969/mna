"use client";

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
}: {
  dealId: string;
  material: string;
  incluiValuation: boolean;
  mudar: (c: ConteudoMontado | null) => void;
}) {
  const t = useTranslations("ebook.montar");
  const [modelo, setModelo] = useState<ModeloDoMaterial | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [c, setC] = useState<ConteudoMontado | null>(null);

  useEffect(() => {
    let ativo = true;
    modeloDoMaterialAcao(dealId, material).then((r) => {
      if (!ativo) return;
      if (r.erro || !r.modelo) return setErro(r.erro ?? null);
      setErro(null);
      setModelo(r.modelo);
      const inicial = { secoes: r.modelo.secoes, valuationId: r.modelo.valuationId };
      setC(inicial);
      mudar(inicial);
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
  };

  return (
    <div className="space-y-3">
      <p className="text-muted text-xs">
        {modelo.origem === "versaoAnterior" ? t("origemAnterior") : t("origemPadrao")}
      </p>
      {incluiValuation && (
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
        </label>
      )}
      <ol className="space-y-3">
        {c.secoes.map((s, i) => (
          <li key={i} className="border-border rounded-lg border p-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-muted w-6 text-xs tabular-nums">{i + 1}.</span>
              <input
                aria-label={t("tituloDaSecao", { n: i + 1 })}
                value={s.titulo}
                maxLength={120}
                onChange={(e) => mudaSecao(i, { titulo: e.target.value })}
                className={`${campo} font-medium`}
              />
              <button
                type="button"
                onClick={() => mover(i, -1)}
                aria-label={t("subir")}
                className="text-muted px-1 text-sm"
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => mover(i, 1)}
                aria-label={t("descer")}
                className="text-muted px-1 text-sm"
              >
                ↓
              </button>
              <button
                type="button"
                onClick={() => atualizar({ ...c, secoes: c.secoes.filter((_, j) => j !== i) })}
                className="text-danger text-xs"
              >
                {t("remover")}
              </button>
            </div>
            <textarea
              aria-label={t("textoDaSecao", { n: i + 1 })}
              rows={3}
              maxLength={8000}
              placeholder={t("textoPlaceholder")}
              value={s.texto}
              onChange={(e) => mudaSecao(i, { texto: e.target.value })}
              className={campo}
            />
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => atualizar({ ...c, secoes: [...c.secoes, { titulo: t("novaSecao"), texto: "" }] })}
        className="text-primary text-sm font-medium"
      >
        + {t("adicionarSecao")}
      </button>
    </div>
  );
}

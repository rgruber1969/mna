"use client";

import { useTranslations } from "next-intl";
import { CampoDeValor } from "@/components/ui/campo-de-valor";
import type { TermosDaOferta } from "@/server/services/ofertas";

/**
 * Termos da carta de intenções (2026-11-30): prazos, multas,
 * confidencialidade, validade, apelidos e testemunhas. Usado no formulário
 * da oferta e nas Condições da oferta escolhida.
 */

const campo = "border-border bg-background text-text w-full rounded-md border px-3 py-2 text-sm";
const rotulo = "text-text mb-1 block text-sm font-medium";
const moeda = (v: string) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (d: string) => d.split("-").reverse().join("/");

const NUMEROS = [
  "exclusividadeDias",
  "confidencialidadeAnos",
  "negociacaoDias",
  "renovacaoDias",
  "validadeDias",
  "retencaoMeses",
  "earnoutMeses",
] as const;
const VALORES = ["exclusividadeMulta", "naoConcorrenciaMulta"] as const;
const PERCENTUAIS = ["exclusividadeMultaPercentual", "naoConcorrenciaMultaPercentual"] as const;
const TEXTOS = [
  "naoConcorrenciaPrazo",
  "naoConcorrenciaLimite",
  "prazoClosing",
  "retencaoPrazo",
  "earnoutApuracao",
  "apelidoVendedoras",
  "apelidoCompradora",
] as const;

type Chave =
  | (typeof NUMEROS)[number]
  | (typeof VALORES)[number]
  | (typeof PERCENTUAIS)[number]
  | (typeof TEXTOS)[number]
  | "dataAlvo";

export type TermosNoFormulario = Record<Chave, string> & { testemunhas: { nome: string; email: string }[] };

const decimalParaCampo = (v: string | null | undefined) => (v ? String(Number(v)).replace(".", ",") : "");

export function termosParaFormulario(t: TermosDaOferta | undefined): TermosNoFormulario {
  const x = t ?? {};
  const f = {
    testemunhas: (x.testemunhas ?? []).map((w) => ({ nome: w.nome, email: w.email ?? "" })),
  } as TermosNoFormulario;
  for (const k of NUMEROS) f[k] = x[k] === null || x[k] === undefined ? "" : String(x[k]);
  for (const k of [...VALORES, ...PERCENTUAIS]) f[k] = decimalParaCampo(x[k]);
  for (const k of TEXTOS) f[k] = x[k] ?? "";
  f.dataAlvo = x.dataAlvo ?? "";
  return f;
}

/** Envio ao serviço (ele valida e converte). */
export const termosParaEnvio = (f: TermosNoFormulario) => ({
  ...f,
  testemunhas: f.testemunhas.filter((w) => w.nome.trim()),
});

/** Editor dos termos, em grupos. */
export function EditorDeTermos({
  termos,
  mudar,
}: {
  termos: TermosNoFormulario;
  mudar: (t: TermosNoFormulario) => void;
}) {
  const t = useTranslations("ofertas.termos");
  const set = (k: Chave, v: string) => mudar({ ...termos, [k]: v });
  const numero = (k: Chave) => (
    <label key={k}>
      <span className={rotulo}>{t(k)}</span>
      <input
        inputMode="numeric"
        value={termos[k]}
        onChange={(e) => set(k, e.target.value.replace(/\D/g, ""))}
        className={campo}
      />
    </label>
  );
  const texto = (k: Chave) => (
    <label key={k}>
      <span className={rotulo}>{t(k)}</span>
      <input value={termos[k]} maxLength={300} onChange={(e) => set(k, e.target.value)} className={campo} />
    </label>
  );
  const valor = (k: Chave) => (
    <label key={k}>
      <span className={rotulo}>{t(k)}</span>
      <CampoDeValor valor={termos[k]} mudar={(v) => set(k, v)} />
    </label>
  );
  const percentual = (k: Chave) => (
    <label key={k}>
      <span className={rotulo}>{t(k)}</span>
      <input
        inputMode="decimal"
        value={termos[k]}
        onChange={(e) => set(k, e.target.value.replace(/[^\d,]/g, ""))}
        className={campo}
        placeholder="0,00"
      />
    </label>
  );
  const grupo = (titulo: string, filhos: React.ReactNode) => (
    <fieldset className="border-border rounded-md border p-3">
      <legend className="text-muted px-1 text-xs font-semibold uppercase">{titulo}</legend>
      <div className="grid gap-3 sm:grid-cols-3">{filhos}</div>
    </fieldset>
  );
  return (
    <div className="space-y-4">
      {grupo(t("grupos.negociacao"), [
        numero("negociacaoDias"),
        numero("renovacaoDias"),
        <label key="dataAlvo">
          <span className={rotulo}>{t("dataAlvo")}</span>
          <input
            type="date"
            value={termos.dataAlvo}
            onChange={(e) => set("dataAlvo", e.target.value)}
            className={campo}
          />
        </label>,
        numero("validadeDias"),
        texto("prazoClosing"),
      ])}
      {grupo(t("grupos.exclusividade"), [
        numero("exclusividadeDias"),
        valor("exclusividadeMulta"),
        percentual("exclusividadeMultaPercentual"),
      ])}
      {grupo(t("grupos.naoConcorrencia"), [
        texto("naoConcorrenciaPrazo"),
        texto("naoConcorrenciaLimite"),
        valor("naoConcorrenciaMulta"),
        percentual("naoConcorrenciaMultaPercentual"),
      ])}
      {grupo(t("grupos.outros"), [
        numero("confidencialidadeAnos"),
        texto("retencaoPrazo"),
        numero("retencaoMeses"),
        numero("earnoutMeses"),
        texto("earnoutApuracao"),
        texto("apelidoVendedoras"),
        texto("apelidoCompradora"),
      ])}
      <fieldset className="border-border rounded-md border p-3">
        <legend className="text-muted px-1 text-xs font-semibold uppercase">{t("grupos.testemunhas")}</legend>
        <div className="space-y-2">
          {termos.testemunhas.map((w, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                aria-label={t("testemunhaNome")}
                placeholder={t("testemunhaNome")}
                value={w.nome}
                maxLength={150}
                onChange={(e) =>
                  mudar({
                    ...termos,
                    testemunhas: termos.testemunhas.map((x, j) =>
                      j === i ? { ...x, nome: e.target.value } : x,
                    ),
                  })
                }
                className={campo}
              />
              <input
                aria-label={t("testemunhaEmail")}
                placeholder={t("testemunhaEmail")}
                type="email"
                value={w.email}
                maxLength={200}
                onChange={(e) =>
                  mudar({
                    ...termos,
                    testemunhas: termos.testemunhas.map((x, j) =>
                      j === i ? { ...x, email: e.target.value } : x,
                    ),
                  })
                }
                className={campo}
              />
              <button
                type="button"
                onClick={() =>
                  mudar({ ...termos, testemunhas: termos.testemunhas.filter((_, j) => j !== i) })
                }
                className="text-muted text-sm"
              >
                {t("remover")}
              </button>
            </div>
          ))}
          {termos.testemunhas.length < 10 && (
            <button
              type="button"
              onClick={() =>
                mudar({ ...termos, testemunhas: [...termos.testemunhas, { nome: "", email: "" }] })
              }
              className="text-primary text-sm font-medium"
            >
              {t("adicionarTestemunha")}
            </button>
          )}
        </div>
      </fieldset>
    </div>
  );
}

/** Linhas de consulta dos termos preenchidos (rótulo, valor). */
export function linhasDosTermos(
  termos: TermosDaOferta | undefined,
  t: (k: string, p?: Record<string, string | number>) => string,
): [string, string][] {
  const x = termos ?? {};
  const linhas: [string, string][] = [];
  const add = (k: string, v: string | null | undefined) => v && linhas.push([t(k), v]);
  add("negociacaoDias", x.negociacaoDias ? t("dias", { n: x.negociacaoDias }) : null);
  add("renovacaoDias", x.renovacaoDias ? t("dias", { n: x.renovacaoDias }) : null);
  add("dataAlvo", x.dataAlvo ? br(x.dataAlvo) : null);
  add("validadeDias", x.validadeDias ? t("dias", { n: x.validadeDias }) : null);
  add("prazoClosing", x.prazoClosing);
  add("exclusividadeDias", x.exclusividadeDias ? t("dias", { n: x.exclusividadeDias }) : null);
  add("exclusividadeMulta", x.exclusividadeMulta ? moeda(x.exclusividadeMulta) : null);
  add(
    "exclusividadeMultaPercentual",
    x.exclusividadeMultaPercentual ? `${decimalParaCampo(x.exclusividadeMultaPercentual)}%` : null,
  );
  add("naoConcorrenciaPrazo", x.naoConcorrenciaPrazo);
  add("naoConcorrenciaLimite", x.naoConcorrenciaLimite);
  add("naoConcorrenciaMulta", x.naoConcorrenciaMulta ? moeda(x.naoConcorrenciaMulta) : null);
  add(
    "naoConcorrenciaMultaPercentual",
    x.naoConcorrenciaMultaPercentual ? `${decimalParaCampo(x.naoConcorrenciaMultaPercentual)}%` : null,
  );
  add("confidencialidadeAnos", x.confidencialidadeAnos ? t("anos", { n: x.confidencialidadeAnos }) : null);
  add("retencaoPrazo", x.retencaoPrazo);
  add("retencaoMeses", x.retencaoMeses ? t("meses", { n: x.retencaoMeses }) : null);
  add("earnoutMeses", x.earnoutMeses ? t("meses", { n: x.earnoutMeses }) : null);
  add("earnoutApuracao", x.earnoutApuracao);
  add("apelidoVendedoras", x.apelidoVendedoras);
  add("apelidoCompradora", x.apelidoCompradora);
  if (x.testemunhas?.length)
    linhas.push([
      t("grupos.testemunhas"),
      x.testemunhas.map((w) => (w.email ? `${w.nome} (${w.email})` : w.nome)).join("\n"),
    ]);
  return linhas;
}

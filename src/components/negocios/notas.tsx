"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { excluirNotaAcao, salvarNotaAcao } from "@/app/acoes/notas";
import { Janela } from "@/components/ui/janela";
import { Aviso } from "@/components/ui/basicos";
import type { NotaNaTela } from "@/server/services/notas-internas";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";

type Edicao = { id: string | null; titulo: string; texto: string; restrita: boolean; pessoas: string[] };

/** Aba "Notas internas" do negócio (áreas restritas: só o lado de quem cria). */
export function NotasInternas({
  dealId,
  dados,
}: {
  dealId: string;
  dados: { notas: NotaNaTela[]; pessoasDoLado: { id: string; nome: string }[]; podeCriar: boolean };
}) {
  const t = useTranslations("notas");
  const formato = useFormatter();
  const router = useRouter();
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const nomeDe = new Map(dados.pessoasDoLado.map((p) => [p.id, p.nome]));
  const executar = (fn: () => Promise<{ erro?: string }>) =>
    iniciar(async () => {
      const r = await fn();
      if (r.erro) return setErro(r.erro);
      setErro(null);
      setEdicao(null);
      router.refresh();
    });
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted max-w-2xl text-sm">{t("explicacao")}</p>
        {dados.podeCriar && (
          <button
            type="button"
            onClick={() => setEdicao({ id: null, titulo: "", texto: "", restrita: false, pessoas: [] })}
            className="bg-primary text-primary-foreground rounded-full px-4 py-2 text-sm font-semibold"
          >
            {t("nova")}
          </button>
        )}
      </div>
      {dados.notas.length === 0 ? (
        <p className="text-muted text-sm">{t("nenhuma")}</p>
      ) : (
        <ul className="space-y-3">
          {dados.notas.map((n) => (
            <li key={n.id} className="border-border rounded-xl border p-4">
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-text text-sm font-semibold">{n.titulo}</h3>
                <span className="text-muted text-xs">
                  {n.autor ?? "—"} ·{" "}
                  {formato.dateTime(new Date(n.atualizadoEm), { dateStyle: "short", timeStyle: "short" })}
                </span>
              </div>
              <p className="text-muted mb-2 text-xs">
                {n.restrita
                  ? t("visivelPara", { nomes: n.pessoas.map((p) => nomeDe.get(p) ?? "—").join(", ") || "—" })
                  : t("visivelLado")}
              </p>
              <p className="text-text text-sm whitespace-pre-line">{n.texto}</p>
              {n.podeEditar && (
                <div className="mt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setEdicao({
                        id: n.id,
                        titulo: n.titulo,
                        texto: n.texto,
                        restrita: n.restrita,
                        pessoas: n.pessoas,
                      })
                    }
                    className="text-primary text-xs font-medium"
                  >
                    {t("editar")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(t("confirmarExcluir", { titulo: n.titulo })))
                        executar(() => excluirNotaAcao(dealId, n.id));
                    }}
                    className="text-danger text-xs font-medium"
                  >
                    {t("excluir")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {edicao && (
        <Janela
          titulo={edicao.id ? t("editar") : t("nova")}
          rotuloFechar={t("fechar")}
          fechar={() => setEdicao(null)}
          largura="max-w-2xl"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const { id, ...d } = edicao;
              executar(() => salvarNotaAcao(dealId, id, d));
            }}
            className="space-y-3"
          >
            {erro && <Aviso>{erro}</Aviso>}
            <label className="block">
              <span className="text-text mb-1 block text-sm font-medium">{t("titulo")}</span>
              <input
                required
                maxLength={160}
                value={edicao.titulo}
                onChange={(e) => setEdicao({ ...edicao, titulo: e.target.value })}
                className={campo}
              />
            </label>
            <label className="block">
              <span className="text-text mb-1 block text-sm font-medium">{t("texto")}</span>
              <textarea
                required
                rows={8}
                maxLength={20000}
                value={edicao.texto}
                onChange={(e) => setEdicao({ ...edicao, texto: e.target.value })}
                className={campo}
              />
            </label>
            <fieldset className="text-sm">
              <legend className="text-text mb-1 font-medium">{t("quemVe")}</legend>
              <label className="text-text flex items-center gap-2">
                <input
                  type="radio"
                  checked={!edicao.restrita}
                  onChange={() => setEdicao({ ...edicao, restrita: false })}
                />
                {t("todoMeuLado")}
              </label>
              <label className="text-text flex items-center gap-2">
                <input
                  type="radio"
                  checked={edicao.restrita}
                  onChange={() => setEdicao({ ...edicao, restrita: true })}
                />
                {t("soEscolhidas")}
              </label>
              {edicao.restrita && (
                <div className="border-border mt-2 grid gap-1 rounded-md border p-2 sm:grid-cols-2">
                  {dados.pessoasDoLado.map((p) => (
                    <label key={p.id} className="text-text flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={edicao.pessoas.includes(p.id)}
                        onChange={() =>
                          setEdicao({
                            ...edicao,
                            pessoas: edicao.pessoas.includes(p.id)
                              ? edicao.pessoas.filter((x) => x !== p.id)
                              : [...edicao.pessoas, p.id],
                          })
                        }
                      />
                      {p.nome}
                    </label>
                  ))}
                </div>
              )}
              <p className="text-muted mt-1 text-xs">{t("quemVeAjuda")}</p>
            </fieldset>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={pendente}
                className="bg-primary text-primary-foreground rounded-full px-5 py-2 text-sm font-semibold disabled:opacity-60"
              >
                {pendente ? t("salvando") : t("salvar")}
              </button>
            </div>
          </form>
        </Janela>
      )}
    </div>
  );
}

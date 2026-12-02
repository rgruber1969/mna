"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Aviso } from "@/components/ui/basicos";
import { pedirCodigoAcao, sairDoEnvioAcao, verificarCodigoAcao } from "@/app/acoes/envio-publico";
import type { SituacaoDoLink } from "@/server/services/envios-externos";

const tamanho = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

/** Página pública do envio para fora: pede o código de 6 dígitos e, com ele, lista os arquivos para baixar. */
export function PaginaDoEnvio({
  token,
  situacao,
}: {
  token: string;
  situacao: Exclude<SituacaoDoLink, { estado: "invalido" }>;
}) {
  const t = useTranslations("envios.publico");
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");
  const [pendente, iniciar] = useTransition();
  const ate = new Date(situacao.expiraEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

  const pedir = () =>
    iniciar(async () => {
      setErro(null);
      const r = await pedirCodigoAcao(token);
      if (r.erro) return setErro(r.erro);
      setAviso(t("codigoEnviado"));
    });
  const entrar = () =>
    iniciar(async () => {
      setErro(null);
      const r = await verificarCodigoAcao(token, codigo);
      if (r.erro) return setErro(r.erro);
      router.refresh();
    });

  return (
    <main className="bg-surface min-h-screen px-4 py-8 sm:py-12">
      <article className="bg-background border-border mx-auto max-w-xl rounded-2xl border">
        <header className="bg-primary text-primary-foreground rounded-t-2xl px-6 py-6">
          <p className="text-sm font-semibold tracking-widest uppercase opacity-80">{t("titulo")}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">{situacao.escritorio}</h1>
        </header>
        <div className="space-y-4 px-6 py-6">
          {erro && <Aviso>{erro}</Aviso>}
          {aviso && <Aviso tipo="ok">{aviso}</Aviso>}
          {situacao.estado === "codigo" ? (
            <>
              <p className="text-text text-sm">{t("introCodigo", { escritorio: situacao.escritorio })}</p>
              <button
                type="button"
                disabled={pendente}
                onClick={pedir}
                className="border-primary text-primary rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                {t("pedirCodigo")}
              </button>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  entrar();
                }}
                className="space-y-3"
              >
                <label className="block">
                  <span className="text-text mb-1 block text-sm font-medium">{t("codigo")}</span>
                  <input
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    className="border-border bg-background text-text focus:border-primary w-40 rounded-md border px-3 py-2 text-center text-lg tracking-widest outline-none"
                  />
                </label>
                <button
                  type="submit"
                  disabled={pendente || codigo.length !== 6}
                  className="bg-primary text-primary-foreground rounded-md px-4 py-2.5 text-sm font-medium disabled:opacity-60"
                >
                  {t("entrar")}
                </button>
              </form>
            </>
          ) : (
            <>
              {situacao.mensagem && (
                <section>
                  <h2 className="text-text mb-1 text-sm font-semibold">
                    {t("mensagemDe", { escritorio: situacao.escritorio })}
                  </h2>
                  <p className="text-text text-sm whitespace-pre-line">{situacao.mensagem}</p>
                </section>
              )}
              <section>
                <h2 className="text-text mb-2 text-sm font-semibold">{t("arquivos")}</h2>
                {situacao.itens.length === 0 ? (
                  <p className="text-muted text-sm">{t("semArquivos")}</p>
                ) : (
                  <ul className="divide-border border-border divide-y rounded-md border">
                    {situacao.itens.map((i) => (
                      <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <span className="text-text min-w-0 break-words">
                          {i.nomeArquivo}
                          <span className="text-muted block text-xs">{tamanho(i.tamanho)}</span>
                        </span>
                        <a
                          href={`/e/${token}/baixar/${i.id}`}
                          className="bg-primary text-primary-foreground shrink-0 rounded-md px-3 py-1.5 text-xs font-medium"
                        >
                          {t("baixar")}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <button
                type="button"
                onClick={() =>
                  iniciar(async () => {
                    await sairDoEnvioAcao(token);
                    router.refresh();
                  })
                }
                className="text-muted text-xs underline"
              >
                {t("sair")}
              </button>
            </>
          )}
          <p className="text-muted border-border border-t pt-3 text-xs">{t("validoAte", { data: ate })}</p>
        </div>
      </article>
    </main>
  );
}

"use client";

import { useMemo, useState, useTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { salvarTemaAvancadoAcao } from "@/app/acoes/identidade-visual";
import { Aviso } from "@/components/ui/basicos";
import { corValida, type Cores } from "@/config/marca";
import {
  baseDoTema,
  conferirTema,
  TOKENS_DO_TEMA,
  type ModoDoTema,
  type TemaAvancado,
  type TokenDoTema,
} from "@/config/tema-avancado";

const MODOS: ModoDoTema[] = ["claro", "escuro"];

/**
 * Editor completo de tema, modo avançado (ADR-0025): cada token de cor em
 * claro e escuro, prévia ao vivo, contraste verificado enquanto edita (o
 * servidor confere de novo ao salvar) e "voltar ao modo simples".
 */
export function EditorDeTemaAvancado({
  cores,
  atual,
}: {
  cores: Partial<Cores>;
  atual: TemaAvancado | null;
}) {
  const t = useTranslations("administracao.identidade.avancado");
  const router = useRouter();
  const base = useMemo(() => baseDoTema(cores), [cores]);
  const [aberto, setAberto] = useState(Boolean(atual));
  const [valores, setValores] = useState<TemaAvancado>(atual ?? { claro: {}, escuro: {} });
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();
  const conferido = conferirTema(valores, cores);
  const valor = (modo: ModoDoTema, k: TokenDoTema) => valores[modo][k] ?? base[modo][k];
  const mudar = (modo: ModoDoTema, k: TokenDoTema, cor: string) =>
    setValores((v) => ({ ...v, [modo]: { ...v[modo], [k]: cor.trim().toLowerCase() } }));
  const salvar = (tema: TemaAvancado | null, mensagem: string) =>
    iniciar(async () => {
      setErro(null);
      setOk(null);
      const r = await salvarTemaAvancadoAcao(tema);
      if (r.erro) return setErro(r.erro);
      setOk(mensagem);
      if (!tema) {
        setValores({ claro: {}, escuro: {} });
        setAberto(false);
      }
      router.refresh();
    });

  if (!aberto)
    return (
      <div className="border-border mt-6 rounded-lg border p-4">
        <p className="text-text text-sm font-medium">{t("titulo")}</p>
        <p className="text-muted mb-3 text-xs">{t("explicacao")}</p>
        <button
          type="button"
          onClick={() => setAberto(true)}
          className="border-primary text-primary rounded-md border px-3 py-1.5 text-sm font-medium"
        >
          {t("abrir")}
        </button>
      </div>
    );

  return (
    <div className="border-border mt-6 space-y-4 rounded-lg border p-4">
      <div>
        <p className="text-text text-sm font-medium">{t("titulo")}</p>
        <p className="text-muted text-xs">{t("explicacao")}</p>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <div className="grid gap-6 xl:grid-cols-2">
        {MODOS.map((modo) => {
          const estilo = Object.fromEntries(
            TOKENS_DO_TEMA.map((k) => [`--${k}`, conferido.completo[modo][k]]),
          ) as CSSProperties;
          return (
            <div key={modo}>
              <p className="text-text mb-2 text-sm font-semibold">{t(`modos.${modo}`)}</p>
              <ul className="space-y-1.5">
                {TOKENS_DO_TEMA.map((k) => (
                  <li key={k} className="flex items-center gap-2 text-xs">
                    <input
                      type="color"
                      value={corValida(valor(modo, k)) ? valor(modo, k) : base[modo][k]}
                      onChange={(e) => mudar(modo, k, e.target.value)}
                      aria-label={`${t(`tokens.${k}`)} (${t(`modos.${modo}`)})`}
                      className="border-border h-7 w-9 shrink-0 cursor-pointer rounded border"
                    />
                    <input
                      value={valor(modo, k)}
                      onChange={(e) => mudar(modo, k, e.target.value)}
                      maxLength={7}
                      aria-label={`${t(`tokens.${k}`)} (${t(`modos.${modo}`)}), #RRGGBB`}
                      className={`border-border bg-background text-text w-24 rounded-md border px-2 py-1 font-mono ${corValida(valor(modo, k)) ? "" : "border-danger"}`}
                    />
                    <span className="text-text">{t(`tokens.${k}`)}</span>
                  </li>
                ))}
              </ul>
              {/* Prévia ao vivo: amostra com os tokens deste modo. */}
              <div
                style={estilo}
                className="border-border mt-3 rounded-lg border p-3"
                aria-label={t("previa")}
              >
                <div className="rounded-md bg-[var(--surface)] p-3">
                  <div className="rounded-md bg-[var(--background)] p-3">
                    <p className="text-sm font-semibold text-[var(--text)]">{t("amostraTitulo")}</p>
                    <p className="text-xs text-[var(--text-muted)]">{t("amostraTexto")}</p>
                    <input
                      readOnly
                      value={t("amostraCampo")}
                      className="mt-2 w-full rounded-md border border-[var(--border-campo)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--text)]"
                    />
                    <div className="mt-2 flex flex-wrap gap-2 border-t border-[var(--border)] pt-2">
                      <span className="rounded-md bg-[var(--cta)] px-2 py-1 text-xs font-semibold text-[var(--cta-foreground)]">
                        {t("amostraAcao")}
                      </span>
                      <span className="rounded-md bg-[var(--primary)] px-2 py-1 text-xs text-[var(--primary-foreground)]">
                        {t("amostraPrimaria")}
                      </span>
                      <span className="rounded-md bg-[var(--accent)] px-2 py-1 text-xs text-[var(--accent-foreground)]">
                        {t("amostraDestaque")}
                      </span>
                      <span className="text-xs text-[var(--primary)] underline">{t("amostraLink")}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {conferido.formatoInvalido && <p className="text-danger text-xs">{t("formato")}</p>}
      {conferido.problemas.length > 0 && (
        <div className="text-danger text-xs">
          <p className="font-semibold">{t("problemas")}</p>
          <ul className="list-disc pl-4">
            {conferido.problemas.map((p, i) => (
              <li key={i}>
                {t("problema", {
                  modo: t(`modos.${p.modo}`),
                  frente: t(`tokens.${p.frente}`),
                  fundo: t(`tokens.${p.fundo}`),
                  razao: p.razao.toLocaleString("pt-BR"),
                  minimo: p.minimo.toLocaleString("pt-BR"),
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={salvando || conferido.problemas.length > 0 || conferido.formatoInvalido}
          onClick={() => salvar(valores, t("salvo"))}
          className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {salvando ? t("salvando") : t("salvar")}
        </button>
        <button
          type="button"
          disabled={salvando}
          onClick={() => window.confirm(t("confirmarVoltar")) && salvar(null, t("voltou"))}
          className="border-border text-text rounded-md border px-4 py-2 text-sm font-medium"
        >
          {t("voltar")}
        </button>
      </div>
    </div>
  );
}

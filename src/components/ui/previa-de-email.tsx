"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { RespostaDaPrevia } from "@/app/acoes/emails";
import type { PreviaDoEmail } from "@/server/email/previa";
import { Janela } from "@/components/ui/janela";

/**
 * Botão "Ver prévia do e-mail": pede ao servidor o e-mail montado (o mesmo
 * modelo do envio real) e o mostra numa janela, com remetente, destinatários,
 * cópias, anexos, assunto e o corpo como chega (e em texto puro). Nada é
 * enviado.
 */
export function BotaoDePreviaDeEmail({
  carregar,
  rotulo,
  desabilitado,
}: {
  carregar: () => Promise<RespostaDaPrevia>;
  rotulo?: string;
  desabilitado?: boolean;
}) {
  const t = useTranslations("emails.previa");
  const [previa, setPrevia] = useState<PreviaDoEmail | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const abrir = async () => {
    setErro(null);
    setCarregando(true);
    try {
      const r = await carregar();
      if ("erro" in r) setErro(r.erro);
      else setPrevia(r);
    } catch {
      setErro(t("falhou"));
    } finally {
      setCarregando(false);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={desabilitado || carregando}
        className="border-border text-text hover:border-primary hover:text-primary rounded-md border px-3 py-1.5 text-sm disabled:opacity-60"
      >
        {carregando ? t("carregando") : (rotulo ?? t("botao"))}
      </button>
      {erro && (
        <span role="alert" className="text-danger ml-2 text-sm">
          {erro}
        </span>
      )}
      {previa && <JanelaDaPrevia previa={previa} fechar={() => setPrevia(null)} />}
    </>
  );
}

export function JanelaDaPrevia({ previa, fechar }: { previa: PreviaDoEmail; fechar: () => void }) {
  const t = useTranslations("emails.previa");
  const [vista, setVista] = useState<"html" | "texto">("html");
  const lista = (l: string[], vazio: string) => (l.length ? l.join(", ") : vazio);
  const linhas: [string, string][] = [
    [t("de"), previa.remetente],
    [t("para"), lista(previa.para, "—")],
    [t("cc"), lista(previa.cc, t("nenhuma"))],
    [t("cco"), lista(previa.cco, t("nenhuma"))],
    [t("anexos"), lista(previa.anexos, t("nenhum"))],
    [t("assunto"), previa.assunto],
  ];
  const aba = (v: "html" | "texto", texto: string) => (
    <button
      type="button"
      onClick={() => setVista(v)}
      aria-pressed={vista === v}
      className={`rounded-md px-3 py-1 text-sm ${vista === v ? "bg-primary text-primary-foreground" : "text-muted hover:text-text"}`}
    >
      {texto}
    </button>
  );
  return (
    <Janela titulo={t("titulo")} rotuloFechar={t("fechar")} fechar={fechar} largura="max-w-3xl">
      <p className="text-muted mb-3 text-sm">{t("nadaEnviado")}</p>
      <dl className="border-border mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border p-3 text-sm">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="contents">
            <dt className="text-muted">{rotulo}</dt>
            <dd className="text-text break-words">{valor}</dd>
          </div>
        ))}
      </dl>
      <div className="mb-2 flex gap-1" role="group" aria-label={t("comoVer")}>
        {aba("html", t("comoChega"))}
        {aba("texto", t("textoPuro"))}
      </div>
      {vista === "html" ? (
        <iframe
          title={t("corpo")}
          srcDoc={previa.html}
          sandbox=""
          className="border-border h-[28rem] w-full rounded-md border"
        />
      ) : (
        <pre className="border-border bg-background text-text h-[28rem] overflow-auto rounded-md border p-3 text-xs whitespace-pre-wrap">
          {previa.texto}
        </pre>
      )}
      <p className="text-muted mt-2 text-xs">{t("nota")}</p>
    </Janela>
  );
}

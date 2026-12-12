"use client";

import { useState, useTransition } from "react";
import { comConfirmacao } from "@/components/acesso/confirmacao-recente";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { documentosPadraoDaEtapaAcao, gerarDocumentoPadraoAcao } from "@/app/acoes/etapas";
import type { DocumentoPadraoDaEtapa } from "@/server/services/etapas-documentos";

/**
 * Documentos padrão de uma etapa do negócio; os que têm template mostram
 * "Gerar do template" (grava a versão no data room, na etapa).
 */
export function DocumentosPadraoDaEtapa({ dealId, etapaId }: { dealId: string; etapaId: string }) {
  const t = useTranslations("etapas.documentos");
  const router = useRouter();
  const [lista, setLista] = useState<DocumentoPadraoDaEtapa[] | null>(null);
  const [aberta, setAberta] = useState(false);
  const [msg, setMsg] = useState<{ erro?: string; ok?: string }>();
  const [pendente, iniciar] = useTransition();

  function alternar() {
    const abrir = !aberta;
    setAberta(abrir);
    if (abrir && !lista) iniciar(async () => setLista(await documentosPadraoDaEtapaAcao(dealId, etapaId)));
  }
  function gerar(documentoId: string) {
    const f = new FormData();
    f.set("dealId", dealId);
    f.set("etapaId", etapaId);
    f.set("documentoId", documentoId);
    setMsg(undefined);
    iniciar(async () => {
      const r = await comConfirmacao(() => gerarDocumentoPadraoAcao(undefined, f));
      setMsg(r);
      if (r?.ok) router.refresh();
    });
  }
  return (
    <div className="mt-1">
      <button type="button" onClick={alternar} aria-expanded={aberta} className="text-primary text-xs">
        {t("ver")}
      </button>
      {aberta && (
        <div className="mt-1 space-y-1">
          {lista?.length === 0 && <p className="text-muted text-xs">{t("nenhum")}</p>}
          {lista?.map((d) => (
            <p key={d.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-text">{d.nome}</span>
              {d.templateId && (
                <>
                  <span className="text-muted">{t("comTemplate", { nome: d.templateNome ?? "" })}</span>
                  <button
                    type="button"
                    disabled={pendente}
                    onClick={() => gerar(d.id)}
                    className="text-primary font-medium disabled:opacity-60"
                  >
                    {pendente ? t("gerando") : t("gerar")}
                  </button>
                </>
              )}
            </p>
          ))}
          {msg?.erro && (
            <p role="alert" className="text-danger text-xs">
              {msg.erro}
            </p>
          )}
          {msg?.ok && (
            <p role="status" className="text-success text-xs">
              {msg.ok}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

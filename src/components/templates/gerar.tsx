"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { gerarDoTemplateAcao, templatesParaGerarAcao } from "@/app/acoes/templates";
import { linkDeDownloadAcao } from "@/app/acoes/documentos";
import { linkDoArquivoDoContratoAcao } from "@/app/acoes/contratos";
import { Aviso } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import type { AlvoDoTemplate, CampoLivre } from "@/config/templates";
import type { DocumentoGerado } from "@/server/services/templates";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-1.5 text-sm outline-none";
const botaoPrimario =
  "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60";
const botaoSecundario =
  "border-border text-text hover:border-primary rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60";

/**
 * "Gerar de template" (ADR-0027) nas telas de Negócio e de Contrato: escolhe
 * o template do destino, gera e mostra os links do documento gerado (no
 * data room ou nos arquivos do contrato).
 */
export function GerarDoTemplate({
  alvo,
  alvoId,
  destinos,
  editorDocx = false,
  aoGerar,
}: {
  alvo: AlvoDoTemplate;
  alvoId: string;
  /** Negócio: etapas em que a pessoa pode enviar (null = geral). */
  destinos?: { id: string | null; nome: string }[];
  editorDocx?: boolean;
  aoGerar?: () => void;
}) {
  const t = useTranslations("templates.gerar");
  const [templateId, setTemplateId] = useState("");
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [templates, setTemplates] = useState<
    { id: string; nome: string; camposLivres: CampoLivre[] }[] | null
  >(null);
  /** Campos livres do template escolhido (pré-preenchidos com o exemplo do modelo). */
  const [campos, setCampos] = useState<Record<string, string>>({});
  const escolhido = templates?.find((x) => x.id === templateId);

  const [etapaId, setEtapaId] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [gerado, setGerado] = useState<DocumentoGerado | null>(null);

  async function abrir() {
    setAberta(true);
    setGerado(null);
    setErro(null);
    setEtapaId(destinos?.[0]?.id ?? "");
    const r = await templatesParaGerarAcao(alvo);
    if (r.erro) return setErro(r.erro);
    setTemplates(r.templates ?? []);
    escolher(r.templates?.[0]);
  }
  function escolher(x: { id: string; camposLivres: CampoLivre[] } | undefined) {
    setTemplateId(x?.id ?? "");
    setCampos(Object.fromEntries((x?.camposLivres ?? []).map((c) => [c.nome, c.exemplo])));
  }
  async function gerar() {
    setGerando(true);
    setErro(null);
    const r = await gerarDoTemplateAcao(templateId, alvoId, etapaId || null, campos);
    setGerando(false);
    if (r.erro || !r.gerado) return setErro(r.erro ?? "");
    setGerado(r.gerado);
    router.refresh();
    aoGerar?.();
  }
  async function baixar() {
    if (!gerado) return;
    const r =
      gerado.alvo !== "contrato"
        ? await linkDeDownloadAcao(gerado.versaoId)
        : await linkDoArquivoDoContratoAcao(gerado.arquivoId);
    if (r.erro || !r.url) return setErro(r.erro ?? "");
    window.location.assign(r.url);
  }

  return (
    <>
      <button type="button" onClick={abrir} className={botaoSecundario}>
        {t(alvo === "oferta" ? "botaoOferta" : "botao")}
      </button>
      {aberta && (
        <Janela
          titulo={t("titulo")}
          rotuloFechar={t("fechar")}
          fechar={() => setAberta(false)}
          largura="max-w-lg"
        >
          <div className="space-y-4 text-sm">
            {erro && <Aviso>{erro}</Aviso>}
            {gerado ? (
              <>
                <Aviso tipo="ok">
                  {t("gerado", { nome: gerado.nomeArquivo })}{" "}
                  {t(
                    gerado.alvo === "oferta"
                      ? "naOferta"
                      : gerado.alvo === "negocio"
                        ? "noDataRoom"
                        : "nosArquivos",
                  )}
                </Aviso>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={baixar} className={botaoPrimario}>
                    {t("baixar")}
                  </button>
                  {gerado.alvo !== "contrato" && editorDocx && (
                    <a
                      href={`/documentos/editar/${gerado.versaoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={botaoSecundario}
                    >
                      {t("editar")}
                    </a>
                  )}
                  <button type="button" onClick={() => setAberta(false)} className={botaoSecundario}>
                    {t("fechar")}
                  </button>
                </div>
              </>
            ) : templates === null ? (
              !erro && <p className="text-muted">{t("carregando")}</p>
            ) : templates.length === 0 ? (
              <p className="text-muted">{t(alvo === "oferta" ? "nenhumOferta" : "nenhum")}</p>
            ) : (
              <>
                <label className="block">
                  <span className="text-text mb-1 block font-medium">{t("template")}</span>
                  <select
                    value={templateId}
                    onChange={(e) => escolher(templates.find((x) => x.id === e.target.value))}
                    className={campo}
                  >
                    {templates.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.nome}
                      </option>
                    ))}
                  </select>
                </label>
                {escolhido && escolhido.camposLivres.length > 0 && (
                  <fieldset className="border-border space-y-3 rounded-md border p-3">
                    <legend className="text-text px-1 font-medium">{t("camposLivres")}</legend>
                    <p className="text-muted text-xs">{t("camposLivresExplica")}</p>
                    {escolhido.camposLivres.map((c) => (
                      <label key={c.nome} className="block">
                        <span className="text-text mb-1 block text-sm">
                          {c.rotulo}{" "}
                          <span className="text-muted font-mono text-xs">{`{{livre.${c.nome}}}`}</span>
                        </span>
                        <input
                          value={campos[c.nome] ?? ""}
                          maxLength={1000}
                          onChange={(e) => setCampos((x) => ({ ...x, [c.nome]: e.target.value }))}
                          className={campo}
                        />
                      </label>
                    ))}
                  </fieldset>
                )}
                {destinos && destinos.length > 0 && (
                  <label className="block">
                    <span className="text-text mb-1 block font-medium">{t("etapa")}</span>
                    <select value={etapaId} onChange={(e) => setEtapaId(e.target.value)} className={campo}>
                      {destinos.map((d) => (
                        <option key={d.id ?? ""} value={d.id ?? ""}>
                          {d.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  onClick={gerar}
                  disabled={gerando || !templateId}
                  className={botaoPrimario}
                >
                  {gerando ? t("gerando") : t("gerar")}
                </button>
              </>
            )}
          </div>
        </Janela>
      )}
    </>
  );
}

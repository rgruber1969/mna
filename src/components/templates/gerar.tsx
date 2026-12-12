"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { comConfirmacao } from "@/components/acesso/confirmacao-recente";
import {
  avisosDaGeracaoAcao,
  configuracaoDeTemplatesAcao,
  converterEmPdfAcao,
  gerarDoTemplateAcao,
  templatesParaGerarAcao,
} from "@/app/acoes/templates";
import { linkDeDownloadAcao } from "@/app/acoes/documentos";
import { linkDoArquivoDoContratoAcao } from "@/app/acoes/contratos";
import { Aviso } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import { aceitaCpf, ehMaterial, type AlvoDoTemplate, type CampoLivre } from "@/config/templates";
import type { DocumentoGerado } from "@/server/services/templates";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-1.5 text-sm outline-none";
const botaoPrimario =
  "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60";
const botaoSecundario =
  "border-border text-text hover:border-primary rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60";

export type ConfiguracaoDeTemplates = { ligado: boolean; podeCriar: boolean; editorDocx: boolean };

let emCache: Promise<ConfiguracaoDeTemplates> | null = null;
/** Configuração dos templates na tela (uma consulta por carga da página). */
export function useConfiguracaoDeTemplates(): ConfiguracaoDeTemplates | null {
  const [c, setC] = useState<ConfiguracaoDeTemplates | null>(null);
  useEffect(() => {
    let vivo = true;
    (emCache ??= configuracaoDeTemplatesAcao()).then((x) => vivo && setC(x));
    return () => {
      vivo = false;
    };
  }, []);
  return c;
}

/** Endereço do editor no navegador para o documento gerado (se houver). */
function enderecoDoEditor(g: DocumentoGerado): string | null {
  if (g.formato !== "docx") return null;
  if (g.alvo === "negocio" || g.alvo === "oferta") return `/documentos/editar/${g.versaoId}`;
  if (g.alvo === "contrato") return `/contratos/arquivos/editar/${g.arquivoId}`;
  return `/negocios/materiais/editar/${g.ebookVersaoId}`;
}

/**
 * "Gerar documento" a partir de template (ADR-0027) nas telas de assunto:
 * lista só os templates do tipo da tela, pergunta o formato ("Gerar em PDF",
 * sem edição, ou "Gerar em Word", para conferir no navegador e converter em
 * PDF depois) e mostra os próximos passos do documento gerado.
 */
export function GerarDoTemplate({
  alvo,
  alvoId,
  destinos,
  aoGerar,
}: {
  alvo: AlvoDoTemplate;
  /** Negócio, oferta ou contrato; nos materiais, o negócio. */
  alvoId: string;
  /** Negócio: etapas em que a pessoa pode enviar (null = geral). */
  destinos?: { id: string | null; nome: string }[];
  aoGerar?: () => void;
}) {
  const t = useTranslations("templates.gerar");
  const ta = useTranslations("templates.alvos");
  const config = useConfiguracaoDeTemplates();
  const editor = Boolean(config?.editorDocx);
  const material = ehMaterial(alvo);
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [templates, setTemplates] = useState<
    { id: string; nome: string; camposLivres: CampoLivre[] }[] | null
  >(null);
  const [templateId, setTemplateId] = useState("");
  /** Campos livres do template escolhido (pré-preenchidos com o exemplo do modelo). */
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [formato, setFormato] = useState<"docx" | "pdf">("docx");
  const [identidade, setIdentidade] = useState("tenant");
  const [incluiValuation, setIncluiValuation] = useState(false);
  const [etapaId, setEtapaId] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [gerado, setGerado] = useState<DocumentoGerado | null>(null);
  const [convertido, setConvertido] = useState(false);
  const escolhido = templates?.find((x) => x.id === templateId);
  /** O template tem CPF e a pessoa não pode ver dado sensível: o CPF sairá em branco. */
  const [avisoDeCpf, setAvisoDeCpf] = useState<{ id: string; emBranco: boolean } | null>(null);
  const cpfEmBranco = avisoDeCpf?.id === templateId && avisoDeCpf.emBranco;
  useEffect(() => {
    let vivo = true;
    if (aberta && aceitaCpf(alvo) && templateId)
      void avisosDaGeracaoAcao(templateId).then(
        (r) => vivo && setAvisoDeCpf({ id: templateId, emBranco: Boolean(r.cpfEmBranco) }),
      );
    return () => {
      vivo = false;
    };
  }, [aberta, alvo, templateId]);

  async function abrir() {
    setAberta(true);
    setGerado(null);
    setConvertido(false);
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
    // Com CPF preenchido, o serviço pede "Confirme que é você" e a geração é repetida.
    const r = await comConfirmacao(() =>
      gerarDoTemplateAcao(templateId, alvoId, {
        etapaId: etapaId || null,
        campos,
        formato,
        material: material ? { identidade, incluiValuation } : undefined,
      }),
    );
    setGerando(false);
    if (r.erro || !r.gerado) return setErro(r.erro ?? "");
    setGerado(r.gerado);
    router.refresh();
    aoGerar?.();
  }
  async function baixar() {
    if (!gerado || gerado.alvo === "material") return;
    const r =
      gerado.alvo === "contrato"
        ? await linkDoArquivoDoContratoAcao(gerado.arquivoId)
        : await linkDeDownloadAcao(gerado.versaoId);
    if (r.erro || !r.url) return setErro(r.erro ?? "");
    window.location.assign(r.url);
  }
  async function converter() {
    if (!gerado || gerado.alvo === "material") return;
    setGerando(true);
    setErro(null);
    const r = await converterEmPdfAcao(
      gerado.alvo === "contrato"
        ? { tipo: "contrato", id: gerado.arquivoId }
        : { tipo: "versao", id: gerado.versaoId },
    );
    setGerando(false);
    if (r.erro) return setErro(r.erro);
    setConvertido(true);
    router.refresh();
    aoGerar?.();
  }
  const editar = gerado && editor ? enderecoDoEditor(gerado) : null;
  const emAnonimizacao = (gerado?.alvo === "negocio" || gerado?.alvo === "oferta") && gerado.anonimizacao;

  return (
    <>
      <button type="button" onClick={abrir} className={botaoSecundario}>
        {t(alvo === "negocio" ? "botao" : "botaoOferta")}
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
                        : gerado.alvo === "material"
                          ? "noMaterial"
                          : "nosArquivos",
                    gerado.alvo === "material" ? { n: gerado.numero } : undefined,
                  )}
                </Aviso>
                {gerado.alvo !== "material" && gerado.restrito && <Aviso tipo="ok">{t("restrito")}</Aviso>}
                {gerado.alvo !== "material" && gerado.cpfEmBranco && <Aviso>{t("cpfEmBrancoGerado")}</Aviso>}
                {convertido && <Aviso tipo="ok">{t("convertido")}</Aviso>}
                {emAnonimizacao && <Aviso>{t("emAnonimizacao")}</Aviso>}
                <div className="flex flex-wrap gap-2">
                  {gerado.alvo !== "material" && !emAnonimizacao && (
                    <button type="button" onClick={baixar} className={botaoPrimario}>
                      {t("baixar")}
                    </button>
                  )}
                  {editar && !emAnonimizacao && (
                    <a href={editar} target="_blank" rel="noopener noreferrer" className={botaoSecundario}>
                      {t("editar")}
                    </a>
                  )}
                  {gerado.formato === "docx" &&
                    gerado.alvo !== "material" &&
                    editor &&
                    !convertido &&
                    !emAnonimizacao && (
                      <button
                        type="button"
                        onClick={converter}
                        disabled={gerando}
                        className={botaoSecundario}
                      >
                        {gerando ? t("convertendo") : t("converterEmPdf")}
                      </button>
                    )}
                  <button type="button" onClick={() => setAberta(false)} className={botaoSecundario}>
                    {t("fechar")}
                  </button>
                </div>
              </>
            ) : templates === null ? (
              !erro && <p className="text-muted">{t("carregando")}</p>
            ) : templates.length === 0 ? (
              <p className="text-muted">{t("nenhumDoTipo", { tipo: ta(alvo) })}</p>
            ) : material && !editor ? (
              <Aviso>{t("materialSemEditor")}</Aviso>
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
                <fieldset className="space-y-2">
                  <legend className="text-text mb-1 font-medium">{t("formato")}</legend>
                  {(["docx", "pdf"] as const).map((f) => {
                    const indisponivel = f === "pdf" && !editor;
                    return (
                      <label key={f} className={`flex items-start gap-2 ${indisponivel ? "opacity-60" : ""}`}>
                        <input
                          type="radio"
                          name="formato"
                          checked={formato === f}
                          disabled={indisponivel}
                          onChange={() => setFormato(f)}
                          className="mt-1"
                        />
                        <span>
                          <span className="text-text block">{t(f === "pdf" ? "emPdf" : "emWord")}</span>
                          <span className="text-muted block text-xs">
                            {indisponivel
                              ? t("pdfSemEditor")
                              : t(
                                  material
                                    ? f === "pdf"
                                      ? "emPdfMaterialExplica"
                                      : "emWordMaterialExplica"
                                    : f === "pdf"
                                      ? "emPdfExplica"
                                      : editor
                                        ? "emWordExplica"
                                        : "emWordSemEditor",
                                )}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </fieldset>
                {material && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-text mb-1 block font-medium">{t("identidade")}</span>
                      <select
                        value={identidade}
                        onChange={(e) => setIdentidade(e.target.value)}
                        className={campo}
                      >
                        {(["tenant", "vendedora", "advisor", "combinada"] as const).map((x) => (
                          <option key={x} value={x}>
                            {t(`identidades.${x}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2 pt-6">
                      <input
                        type="checkbox"
                        checked={incluiValuation}
                        onChange={(e) => setIncluiValuation(e.target.checked)}
                      />
                      {t("incluiValuation")}
                    </label>
                  </div>
                )}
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
                {cpfEmBranco && <Aviso>{t("cpfEmBranco")}</Aviso>}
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

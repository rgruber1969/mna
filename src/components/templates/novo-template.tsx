"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { arquivoParaTemplateAcao, criarTemplateAcao, previaDoTemplateAcao } from "@/app/acoes/templates";
import { BotaoDeIcone } from "@/components/ui/icone-de-acao";
import { useConfiguracaoDeTemplates } from "./gerar";
import { Ajuda, Aviso, estiloTabela } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import {
  ALVOS_DE_TEMPLATE,
  APAGAR_TRECHO,
  ASSUNTOS,
  TIPOS_DE_CAMPO_LIVRE,
  comExtenso,
  opcoesDeTag,
  type AlvoDoTemplate,
  type CampoLivre,
  type TipoDeCampoLivre,
} from "@/config/templates";
import type { OrigemDoTemplate, PreviaDoTemplate } from "@/server/services/templates";

/**
 * Criação de template (ADR-0027): envio do modelo, análise, revisão das tags
 * e campos livres, confirmação. Usado na tela Templates e nas telas de
 * assunto ("Transformar em template" e "Gravar também como template"), com o
 * destino e o arquivo já preenchidos.
 */

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-1.5 text-sm outline-none";
const botaoPrimario =
  "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60";
const botaoSecundario =
  "border-border text-text hover:border-primary rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60";

type Achado = PreviaDoTemplate["achados"][number];
type Linha = { a: Achado; tag: string; aplicar: boolean };

/** Tipo do campo livre a partir do tipo do achado. */
const tipoLivreDe = (t: Achado["tipo"]): TipoDeCampoLivre =>
  t === "valor"
    ? "valor"
    : t === "percentual"
      ? "percentual"
      : t === "data"
        ? "data"
        : t === "prazo"
          ? "prazo"
          : "texto";
const nomeDoLivre = (tag: string) => /^\{\{livre\.(\w+?)(Extenso)?\}\}$/.exec(tag);
const ORDEM_DOS_GRUPOS = ["sensiveis", ...ASSUNTOS, "livres", "outros", "ignorados"];
/** CPF ou RG que ainda ficaria no modelo (sem escolha ou sem "Aplicar"): bloqueia salvar. */
const pendenteSensivel = (l: Linha) => Boolean(l.a.sensivel) && !(l.aplicar && l.tag);

/**
 * Revisão das tags propostas (ADR-0027): trechos agrupados por assunto, com
 * o achado destacado no contexto, a tag sugerida editável (catálogo, campo
 * livre ou ignorar) e "aplicar a todas" as ocorrências do mesmo valor. O log
 * da plataforma de assinatura chega ignorado. CPF e RG (ADR-0007, adendo de
 * 2026-12-12) chegam marcados, só com as escolhas permitidas: a tag de CPF do
 * destino (a da pessoa reconhecida, se houver) ou "Apagar o trecho".
 */
function RevisaoDasTags({
  alvo,
  linhas,
  setLinhas,
  livres,
  setLivres,
}: {
  alvo: AlvoDoTemplate;
  linhas: Linha[];
  setLinhas: (f: (ls: Linha[]) => Linha[]) => void;
  livres: Record<string, CampoLivre>;
  setLivres: (f: (ls: Record<string, CampoLivre>) => Record<string, CampoLivre>) => void;
}) {
  const t = useTranslations("templates");
  const opcoes = opcoesDeTag(alvo);
  const mudar = (id: string, x: Partial<Linha>) =>
    setLinhas((ls) => ls.map((l) => (l.a.id === id ? { ...l, ...x } : l)));
  function novoLivre(l: Linha) {
    const base = l.a.livre?.nome ?? `campo_${l.a.tipo}`;
    let nome = base;
    for (let i = 2; livres[nome]; i++) nome = `${base}_${i}`;
    setLivres((ls) => ({
      ...ls,
      [nome]: { nome, rotulo: nome.replace(/_/g, " "), exemplo: l.a.valor, tipo: tipoLivreDe(l.a.tipo) },
    }));
    mudar(l.a.id, { tag: `{{livre.${nome}}}`, aplicar: true });
  }
  function renomear(antigo: string, novo: string) {
    if (
      !/^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(novo) ||
      novo.endsWith("Extenso") ||
      (livres[novo] && novo !== antigo)
    )
      return;
    setLivres((ls) => {
      const { [antigo]: campoAntigo, ...resto } = ls;
      return { ...resto, [novo]: { ...campoAntigo, nome: novo, rotulo: novo.replace(/_/g, " ") } };
    });
    setLinhas((ls) =>
      ls.map((l) => {
        const m = nomeDoLivre(l.tag);
        return m && m[1] === antigo ? { ...l, tag: `{{livre.${novo}${m[2] ?? ""}}}` } : l;
      }),
    );
  }
  const grupos = ORDEM_DOS_GRUPOS.map((g) => ({ g, itens: linhas.filter((l) => l.a.assunto === g) })).filter(
    (x) => x.itens.length,
  );
  const rotuloDoGrupo = (g: string) =>
    (ASSUNTOS as readonly string[]).includes(g)
      ? t(`assuntos.${g}` as never)
      : t(`envio.grupos.${g}` as never);
  return (
    <div className="space-y-5">
      {grupos.map(({ g, itens }) => (
        <section key={g}>
          <h4 className="text-primary mb-2 text-xs font-semibold uppercase">
            {rotuloDoGrupo(g)} ({itens.length})
          </h4>
          <div className="overflow-x-auto">
            <table className={estiloTabela.tabela}>
              <thead className={estiloTabela.cabecalho}>
                <tr>
                  <th className={estiloTabela.th}>{t("envio.colTrecho")}</th>
                  <th className={estiloTabela.th}>{t("envio.colTag")}</th>
                  <th className={estiloTabela.th}>{t("envio.colAplicar")}</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((l) => {
                  const sensivel = l.a.sensivel;
                  const livre = nomeDoLivre(l.tag);
                  const iguais = linhas.filter(
                    (x) => x.a.valor === l.a.valor && !x.a.ignorado && x.a.sensivel === sensivel,
                  );
                  const foraDoCatalogo = l.tag && !livre && !opcoes.some((o) => o.codigo === l.tag);
                  const motivoSensivel =
                    sensivel === "rg"
                      ? "rg"
                      : (l.a.opcoes ?? []).some((o) => o !== APAGAR_TRECHO)
                        ? "cpf"
                        : "cpfSoApagar";
                  return (
                    <tr key={l.a.id} className={`${estiloTabela.linha} align-top`}>
                      <td className={`${estiloTabela.td} max-w-md text-xs`}>
                        <span className="text-muted">…{l.a.antes.slice(-50)}</span>
                        <mark className="bg-primary-soft text-primary rounded px-0.5 font-medium">
                          {l.a.valor}
                        </mark>
                        <span className="text-muted">{l.a.depois.slice(0, 50)}…</span>
                        <span className="text-muted mt-1 block">
                          {t(`envio.tiposDeAchado.${l.a.tipo}` as never)} · {t(`envio.origens.${l.a.origem}`)}
                          {l.a.ignorado && ` · ${t(`envio.ignorados.${l.a.ignorado}`)}`}
                          {sensivel && ` · ${t(`envio.ignorados.${motivoSensivel}`)}`}
                          {l.a.reconhecido && ` · ${t("envio.cpfReconhecido")}`}
                        </span>
                      </td>
                      <td className={`${estiloTabela.td} min-w-72`}>
                        {sensivel ? (
                          <select
                            aria-label={t("envio.colTag")}
                            value={l.tag}
                            onChange={(e) => mudar(l.a.id, { tag: e.target.value, aplicar: true })}
                            className={`${campo} font-mono text-xs`}
                          >
                            {!l.tag && <option value="">{t("envio.escolhaCpf")}</option>}
                            {(l.a.opcoes ?? []).map((o) => (
                              <option key={o} value={o}>
                                {o === APAGAR_TRECHO ? t("envio.apagar") : o}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            aria-label={t("envio.colTag")}
                            value={l.tag}
                            onChange={(e) =>
                              e.target.value === "__novo__"
                                ? novoLivre(l)
                                : mudar(l.a.id, { tag: e.target.value, aplicar: Boolean(e.target.value) })
                            }
                            className={`${campo} font-mono text-xs`}
                          >
                            <option value="">{t("envio.ignorar")}</option>
                            {foraDoCatalogo && <option value={l.tag}>{l.tag}</option>}
                            {ASSUNTOS.map((as) => {
                              const doAssunto = opcoes.filter((o) => o.assunto === as);
                              return doAssunto.length ? (
                                <optgroup key={as} label={t(`assuntos.${as}`)}>
                                  {doAssunto.map((x) => (
                                    <option key={x.codigo} value={x.codigo}>
                                      {x.codigo} – {t(`catalogo.${x.chave}.descricao` as never)}
                                    </option>
                                  ))}
                                </optgroup>
                              ) : null;
                            })}
                            <optgroup label={t("envio.grupos.livres")}>
                              {Object.values(livres).flatMap((c) => [
                                <option key={c.nome} value={`{{livre.${c.nome}}}`}>
                                  {`{{livre.${c.nome}}}`}
                                </option>,
                                ...(comExtenso(c.tipo)
                                  ? [
                                      <option key={`${c.nome}Extenso`} value={`{{livre.${c.nome}Extenso}}`}>
                                        {`{{livre.${c.nome}Extenso}}`}
                                      </option>,
                                    ]
                                  : []),
                              ])}
                              <option value="__novo__">{t("envio.novoLivre")}</option>
                            </optgroup>
                          </select>
                        )}
                        {livre && !livre[2] && livres[livre[1]] && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <label className="text-muted text-xs">
                              {t("envio.nomeDoCampo")}
                              <input
                                defaultValue={livre[1]}
                                onBlur={(e) => renomear(livre[1], e.target.value.trim())}
                                className={`${campo} mt-0.5 w-48 font-mono text-xs`}
                              />
                            </label>
                            <label className="text-muted text-xs">
                              {t("envio.tipoDoCampo")}
                              <select
                                value={livres[livre[1]].tipo}
                                onChange={(e) =>
                                  setLivres((ls) => ({
                                    ...ls,
                                    [livre[1]]: { ...ls[livre[1]], tipo: e.target.value as TipoDeCampoLivre },
                                  }))
                                }
                                className={`${campo} mt-0.5 w-36 text-xs`}
                              >
                                {TIPOS_DE_CAMPO_LIVRE.map((x) => (
                                  <option key={x} value={x}>
                                    {t(`envio.tiposLivres.${x}`)}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                        )}
                        {iguais.length > 1 && l.tag && (
                          <button
                            type="button"
                            onClick={() =>
                              setLinhas((ls) =>
                                ls.map((x) =>
                                  x.a.valor === l.a.valor && !x.a.ignorado && x.a.sensivel === sensivel
                                    ? { ...x, tag: l.tag, aplicar: true }
                                    : x,
                                ),
                              )
                            }
                            className="text-primary mt-1 block text-xs font-medium"
                          >
                            {t("envio.aplicarATodas", { n: iguais.length })}
                          </button>
                        )}
                      </td>
                      <td className={`${estiloTabela.td} text-center`}>
                        <input
                          type="checkbox"
                          aria-label={t("envio.colAplicar")}
                          checked={l.aplicar && Boolean(l.tag)}
                          disabled={!l.tag}
                          onChange={(e) => mudar(l.a.id, { aplicar: e.target.checked })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

/**
 * Envio do modelo em duas etapas: analisar (prévia com as tags propostas,
 * nada gravado) e salvar (só as trocas confirmadas).
 */
export function NovoTemplate({
  registros: opcoesDeRegistro = { negocios: [], contratos: [] },
  editorDocx,
  alvoInicial = "negocio",
  arquivoInicial = null,
  baseInicial = "",
  fechar,
  aoSalvar,
}: {
  /** Registros de base que a pessoa vê (negócios e contratos). */
  registros?: { negocios: { id: string; nome: string }[]; contratos: { id: string; nome: string }[] };
  editorDocx: boolean;
  /** Criado a partir de uma tela: destino, arquivo e registro de base já preenchidos (2026-11-30). */
  alvoInicial?: AlvoDoTemplate;
  arquivoInicial?: File | null;
  baseInicial?: string;
  fechar: () => void;
  aoSalvar: (mensagem: string) => void;
}) {
  const t = useTranslations("templates");
  const [nome, setNome] = useState(arquivoInicial ? arquivoInicial.name.replace(/\.(pdf|docx)$/i, "") : "");
  const [alvo, setAlvo] = useState<AlvoDoTemplate>(alvoInicial);
  const [modo, setModo] = useState<"registro" | "generico">(baseInicial ? "registro" : "generico");
  const [baseId, setBaseId] = useState(baseInicial);
  const [arquivo, setArquivo] = useState<File | null>(arquivoInicial);
  const [previa, setPrevia] = useState<PreviaDoTemplate | null>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [livres, setLivres] = useState<Record<string, CampoLivre>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const registros =
    alvo === "negocio" ? opcoesDeRegistro.negocios : alvo === "contrato" ? opcoesDeRegistro.contratos : [];
  const ehPdf = arquivo?.name.toLowerCase().endsWith(".pdf") ?? false;
  const recomecar = () => {
    setPrevia(null);
    setLinhas([]);
    setLivres({});
  };

  async function analisar() {
    if (!arquivo) return setErro(t("erros.arquivo"));
    setErro(null);
    recomecar();
    setTrabalhando(true);
    const f = new FormData();
    f.set("arquivo", arquivo);
    f.set("alvo", alvo);
    f.set("modo", modo);
    if (modo === "registro") f.set("baseId", baseId);
    const r = await previaDoTemplateAcao(f);
    setTrabalhando(false);
    if (r.erro || !r.previa) return setErro(r.erro ?? "");
    setPrevia(r.previa);
    setLinhas(
      // CPF e RG chegam marcados (mesmo sem tag escolhida: quem envia precisa escolher).
      r.previa.achados.map((a) => ({
        a,
        tag: a.sugestao,
        aplicar: Boolean(a.sensivel) || (Boolean(a.sugestao) && !a.ignorado),
      })),
    );
    const campos: Record<string, CampoLivre> = {};
    for (const a of r.previa.achados) if (a.livre && !campos[a.livre.nome]) campos[a.livre.nome] = a.livre;
    setLivres(campos);
  }

  async function salvar() {
    if (!previa || !arquivo) return;
    setErro(null);
    setTrabalhando(true);
    const f = new FormData();
    // PDF: volta o DOCX convertido na prévia (sem converter de novo).
    f.set(
      "arquivo",
      previa.convertido
        ? new File([Uint8Array.from(atob(previa.convertido), (c) => c.charCodeAt(0))], previa.nomeArquivo)
        : arquivo,
    );
    f.set("nome", nome);
    f.set("alvo", alvo);
    f.set("origem", previa.origem);
    const escolhidas = linhas.filter((l) => l.aplicar && l.tag);
    const usados = new Set(escolhidas.map((l) => nomeDoLivre(l.tag)?.[1]).filter(Boolean));
    f.set(
      "trocas",
      JSON.stringify(
        escolhidas.map((l) => ({
          paragrafo: l.a.paragrafo,
          inicio: l.a.inicio,
          fim: l.a.fim,
          valor: l.a.valor,
          tag: l.tag,
        })),
      ),
    );
    f.set("livres", JSON.stringify(Object.values(livres).filter((c) => usados.has(c.nome))));
    const r = await criarTemplateAcao(f);
    setTrabalhando(false);
    if (r.erro) return setErro(r.erro);
    aoSalvar(t("envio.feito", { n: r.trocadas ?? 0 }));
  }

  const aplicadas = linhas.filter((l) => l.aplicar && l.tag).length;
  // Nenhum CPF ou RG real pode ficar no modelo: salvar espera todos resolvidos (o servidor confere de novo).
  const pendentes = linhas.filter(pendenteSensivel);
  return (
    <Janela
      titulo={t("envio.titulo")}
      rotuloFechar={t("editar.fechar")}
      fechar={fechar}
      largura="max-w-6xl"
      protegida
    >
      <div className="space-y-4 text-sm">
        {erro && <Aviso>{erro}</Aviso>}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-text mb-1 block font-medium">{t("envio.nome")}</span>
            <input value={nome} maxLength={150} onChange={(e) => setNome(e.target.value)} className={campo} />
          </label>
          <label className="block">
            <span className="text-text mb-1 block font-medium">{t("envio.destino")}</span>
            <select
              value={alvo}
              onChange={(e) => {
                setAlvo(e.target.value as AlvoDoTemplate);
                setBaseId("");
                if (e.target.value === "oferta") setModo("generico");
                recomecar();
              }}
              className={campo}
            >
              {ALVOS_DE_TEMPLATE.map((a) => (
                <option key={a} value={a}>
                  {t(`alvos.${a}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-text mb-1 block font-medium">{t("envio.arquivo")}</span>
          {arquivoInicial && (
            <span className="text-text mb-1 block font-mono text-xs">{arquivoInicial.name}</span>
          )}
          <input
            type="file"
            hidden={Boolean(arquivoInicial)}
            accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              recomecar();
            }}
          />
        </label>
        {ehPdf && (
          <p className="bg-warning-soft text-warning border-warning-fill/40 rounded-md border px-3 py-2">
            {editorDocx ? t("envio.avisoPdf") : t("envio.pdfSemEditor")}
          </p>
        )}
        <fieldset className="space-y-2">
          <legend className="text-text mb-1 font-medium">{t("envio.comoPropor")}</legend>
          {(["generico", "registro"] as const).map((m) => (
            <label key={m} className="flex items-start gap-2">
              <input
                type="radio"
                name="modo"
                disabled={m === "registro" && alvo === "oferta"}
                checked={modo === m}
                onChange={() => {
                  setModo(m);
                  recomecar();
                }}
                className="mt-1"
              />
              <span>
                <span className="text-text block">
                  {t(m === "registro" ? "envio.modoRegistro" : "envio.modoGenerico")}
                </span>
                <span className="text-muted block text-xs">
                  {t(m === "registro" ? "envio.modoRegistroExplica" : "envio.modoGenericoExplica")}
                </span>
              </span>
            </label>
          ))}
          {alvo === "oferta" && <p className="text-muted pl-6 text-xs">{t("envio.registroIndisponivel")}</p>}
          {modo === "registro" && alvo !== "oferta" && (
            <label className="block pl-6">
              <span className="text-muted mb-1 block">
                {t(alvo === "negocio" ? "envio.registroNegocio" : "envio.registroContrato")}
              </span>
              <select
                value={baseId}
                onChange={(e) => {
                  setBaseId(e.target.value);
                  recomecar();
                }}
                className={campo}
              >
                <option value="">{t("envio.escolha")}</option>
                {registros.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                  </option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={analisar}
            disabled={trabalhando || !arquivo || (modo === "registro" && !baseId)}
            className={previa ? botaoSecundario : botaoPrimario}
          >
            {trabalhando && !previa ? t("envio.analisando") : t("envio.analisar")}
          </button>
          <button type="button" onClick={fechar} className={botaoSecundario}>
            {t("envio.cancelar")}
          </button>
        </div>

        {previa && (
          <section className="border-border space-y-3 border-t pt-4">
            <h3 className="text-text flex items-center gap-2 font-semibold">
              {t("envio.revisao")}
              <Ajuda texto={t("ajudaDaAnalise")} />
            </h3>
            <p className="text-muted">{t("envio.revisaoExplica")}</p>
            <p className="text-text">{t("envio.resumo", { n: linhas.length, m: aplicadas })}</p>
            {previa.origem === "pdf" && (
              <p className="bg-warning-soft text-warning border-warning-fill/40 rounded-md border px-3 py-2">
                {t("envio.avisoPdf")}
              </p>
            )}
            {previa.tagsExistentes.length > 0 && (
              <p className="text-muted font-mono text-xs">
                {t("envio.tagsExistentes", { tags: previa.tagsExistentes.join(" · ") })}
              </p>
            )}
            {previa.foraDoCatalogo.length > 0 && (
              <p className="bg-warning-soft text-warning border-warning-fill/40 rounded-md border px-3 py-2">
                {t("envio.foraDoCatalogo", { tags: previa.foraDoCatalogo.join(", ") })}
              </p>
            )}
            {linhas.length === 0 ? (
              <p className="text-muted">{t("envio.nenhumaOcorrencia")}</p>
            ) : (
              <RevisaoDasTags
                alvo={alvo}
                linhas={linhas}
                setLinhas={setLinhas}
                livres={livres}
                setLivres={setLivres}
              />
            )}
            {pendentes.length > 0 && (
              <Aviso>
                {t("envio.bloqueioSensivel", {
                  trechos: [...new Set(pendentes.map((l) => l.a.valor))].join(", "),
                })}
              </Aviso>
            )}
            <button
              type="button"
              onClick={salvar}
              disabled={trabalhando || nome.trim().length < 2 || pendentes.length > 0}
              className={botaoPrimario}
            >
              {trabalhando ? t("envio.salvando") : t("envio.salvar")}
            </button>
          </section>
        )}
      </div>
    </Janela>
  );
}

/** Diálogo de novo template já com o arquivo e o destino (criado a partir de uma tela). */
export function NovoTemplateDaTela({
  arquivo,
  alvo,
  fechar,
}: {
  arquivo: File;
  alvo: AlvoDoTemplate;
  fechar: (mensagem?: string) => void;
}) {
  const config = useConfiguracaoDeTemplates();
  return (
    <NovoTemplate
      editorDocx={Boolean(config?.editorDocx)}
      alvoInicial={alvo}
      arquivoInicial={arquivo}
      fechar={() => fechar()}
      aoSalvar={(m) => fechar(m)}
    />
  );
}

/** "Gravar também como template": caixa no envio (só para quem cadastra templates). */
export function CaixaGravarComoTemplate({
  marcado,
  mudar,
}: {
  marcado: boolean;
  mudar: (v: boolean) => void;
}) {
  const t = useTranslations("templates.daTela");
  const config = useConfiguracaoDeTemplates();
  if (!config?.podeCriar) return null;
  return (
    <label className="text-text flex items-center gap-2 text-sm">
      <input type="checkbox" checked={marcado} onChange={(e) => mudar(e.target.checked)} />
      {t("gravarComoTemplate")}
    </label>
  );
}

/** "Transformar em template" num documento já enviado (ícone com dica). */
export function TransformarEmTemplate({ origem }: { origem: OrigemDoTemplate }) {
  const t = useTranslations("templates.daTela");
  const config = useConfiguracaoDeTemplates();
  const [aberto, setAberto] = useState<{ arquivo: File; alvo: AlvoDoTemplate } | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  if (!config?.podeCriar) return null;
  return (
    <>
      <BotaoDeIcone
        tipo="template"
        rotulo={t("transformar")}
        onClick={async () => {
          setAviso(null);
          const r = await arquivoParaTemplateAcao(origem);
          if (r.erro || !r.conteudo || !r.nome || !r.alvo)
            return setAviso({ tipo: "erro", texto: r.erro ?? "" });
          const bytes = Uint8Array.from(atob(r.conteudo), (c) => c.charCodeAt(0));
          setAberto({ arquivo: new File([bytes], r.nome), alvo: r.alvo });
        }}
      />
      {aviso && (
        <Janela
          titulo={t("transformar")}
          rotuloFechar={t("fechar")}
          fechar={() => setAviso(null)}
          largura="max-w-md"
        >
          <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>
        </Janela>
      )}
      {aberto && (
        <NovoTemplateDaTela
          arquivo={aberto.arquivo}
          alvo={aberto.alvo}
          fechar={(m) => {
            setAberto(null);
            if (m) setAviso({ tipo: "ok", texto: m });
          }}
        />
      )}
    </>
  );
}

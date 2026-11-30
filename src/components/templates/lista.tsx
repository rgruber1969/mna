"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  criarTemplateAcao,
  editarTemplateAcao,
  excluirTemplateAcao,
  linkDoTemplateAcao,
  previaDoTemplateAcao,
} from "@/app/acoes/templates";
import { Ajuda, Aviso, estiloTabela } from "@/components/ui/basicos";
import { BotaoDeIcone, LinkDeIcone } from "@/components/ui/icone-de-acao";
import { Janela } from "@/components/ui/janela";
import {
  ALVOS_DE_TEMPLATE,
  ASSUNTOS,
  CATALOGO,
  chaveDaTag,
  codigoDaTag,
  TIPOS_DE_CAMPO_LIVRE,
  comExtenso,
  opcoesDeTag,
  type AlvoDoTemplate,
  type CampoLivre,
  type TipoDeCampoLivre,
} from "@/config/templates";
import type { PreviaDoTemplate, TelaDeTemplates } from "@/server/services/templates";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-1.5 text-sm outline-none";
const botaoPrimario =
  "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60";
const botaoSecundario =
  "border-border text-text hover:border-primary rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
const tamanho = (b: number) =>
  b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`;

/** Abas locais (dentro de uma janela): uma por destino. */
function AbasDeDestino({ ativa, mudar }: { ativa: AlvoDoTemplate; mudar: (a: AlvoDoTemplate) => void }) {
  const t = useTranslations("templates");
  return (
    <div role="tablist" className="border-border mb-4 flex gap-4 border-b">
      {ALVOS_DE_TEMPLATE.map((a) => (
        <button
          key={a}
          type="button"
          role="tab"
          aria-selected={ativa === a}
          onClick={() => mudar(a)}
          className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium ${
            ativa === a ? "border-primary text-primary" : "text-muted hover:text-text border-transparent"
          }`}
        >
          {t(`alvos.${a}`)}
        </button>
      ))}
    </div>
  );
}

/** Ajuda com todas as tags do catálogo, uma aba por destino (ADR-0027). */
export function AjudaDasTags({ fechar }: { fechar: () => void }) {
  const t = useTranslations("templates");
  const [alvo, setAlvo] = useState<AlvoDoTemplate>("negocio");
  const c = CATALOGO[alvo];
  const linha = (codigo: string, chave: string, extra?: string) => (
    <tr key={codigo} className={estiloTabela.linha}>
      <td className={`${estiloTabela.td} font-mono text-xs whitespace-nowrap`}>
        {codigo}
        {extra && <span className="text-muted block font-sans">{extra}</span>}
      </td>
      <td className={estiloTabela.td}>{t(`catalogo.${chave}.descricao` as never)}</td>
      <td className={`${estiloTabela.td} text-muted`}>{t(`catalogo.${chave}.exemplo` as never)}</td>
    </tr>
  );
  return (
    <Janela titulo={t("tags.titulo")} rotuloFechar={t("editar.fechar")} fechar={fechar} largura="max-w-4xl">
      <p className="text-muted mb-4 text-sm">
        {t("tags.explica", { abre: "{{#lista}}", fecha: "{{/lista}}" })}
      </p>
      <AbasDeDestino ativa={alvo} mudar={setAlvo} />
      <div role="tabpanel" className="overflow-x-auto">
        <table className={estiloTabela.tabela}>
          <thead className={estiloTabela.cabecalho}>
            <tr>
              <th className={estiloTabela.th}>{t("tags.colTag")}</th>
              <th className={estiloTabela.th}>{t("tags.colDescricao")}</th>
              <th className={estiloTabela.th}>{t("tags.colExemplo")}</th>
            </tr>
          </thead>
          <tbody>
            {/* Agrupadas por assunto; as listas vêm depois das tags simples do mesmo assunto. */}
            {ASSUNTOS.filter(
              (as) => c.tags.some((x) => x.assunto === as) || c.listas.some((l) => l.assunto === as),
            ).flatMap((as) => [
              <tr key={`assunto-${as}`}>
                <td colSpan={3} className="text-primary px-4 pt-5 pb-1 text-xs font-semibold uppercase">
                  {t(`assuntos.${as}`)}
                </td>
              </tr>,
              ...c.tags
                .filter((x) => x.assunto === as)
                .map((x) => linha(codigoDaTag(x.tag), chaveDaTag(x.tag))),
              ...c.listas
                .filter((l) => l.assunto === as)
                .flatMap((l) =>
                  l.campos.map((f) =>
                    linha(
                      `{{${f.tag}}}`,
                      chaveDaTag(f.tag, l.lista),
                      t("tags.campoDaLista", { inicio: `{{#${l.lista}}}`, fim: `{{/${l.lista}}}` }),
                    ),
                  ),
                ),
            ])}
          </tbody>
        </table>
        <p className="text-muted mt-3 font-mono text-xs">
          {t("tags.exemploDeLista", {
            exemplo:
              alvo === "negocio"
                ? "{{#parcelas}}{{numero}}ª parcela: {{valor}} ({{valorExtenso}}), {{prazo}}{{/parcelas}}"
                : `{{#${c.listas[0].lista}}}{{nome}} – CNPJ {{cnpj}}{{/${c.listas[0].lista}}}`,
          })}
        </p>
      </div>
    </Janela>
  );
}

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
const ORDEM_DOS_GRUPOS = [...ASSUNTOS, "livres", "outros", "ignorados"];

/**
 * Revisão das tags propostas (ADR-0027): trechos agrupados por assunto, com
 * o achado destacado no contexto, a tag sugerida editável (catálogo, campo
 * livre ou ignorar) e "aplicar a todas" as ocorrências do mesmo valor. CPF e
 * log da plataforma de assinatura chegam ignorados.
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
                  const cpf = l.a.ignorado === "cpf";
                  const livre = nomeDoLivre(l.tag);
                  const iguais = linhas.filter((x) => x.a.valor === l.a.valor && !x.a.ignorado);
                  const foraDoCatalogo = l.tag && !livre && !opcoes.some((o) => o.codigo === l.tag);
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
                        </span>
                      </td>
                      <td className={`${estiloTabela.td} min-w-72`}>
                        <select
                          aria-label={t("envio.colTag")}
                          value={l.tag}
                          disabled={cpf}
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
                        {iguais.length > 1 && l.tag && !cpf && (
                          <button
                            type="button"
                            onClick={() =>
                              setLinhas((ls) =>
                                ls.map((x) =>
                                  x.a.valor === l.a.valor && !x.a.ignorado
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
                          disabled={!l.tag || cpf}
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
function EnvioDeTemplate({
  tela,
  fechar,
  aoSalvar,
}: {
  tela: TelaDeTemplates;
  fechar: () => void;
  aoSalvar: (mensagem: string) => void;
}) {
  const t = useTranslations("templates");
  const [nome, setNome] = useState("");
  const [alvo, setAlvo] = useState<AlvoDoTemplate>("negocio");
  const [modo, setModo] = useState<"registro" | "generico">("generico");
  const [baseId, setBaseId] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<PreviaDoTemplate | null>(null);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [livres, setLivres] = useState<Record<string, CampoLivre>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const registros = alvo === "negocio" ? tela.negocios : alvo === "contrato" ? tela.contratos : [];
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
      r.previa.achados.map((a) => ({ a, tag: a.sugestao, aplicar: Boolean(a.sugestao) && !a.ignorado })),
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
  return (
    <Janela titulo={t("envio.titulo")} rotuloFechar={t("editar.fechar")} fechar={fechar} largura="max-w-6xl">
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
          <input
            type="file"
            accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              recomecar();
            }}
          />
        </label>
        {ehPdf && (
          <p className="bg-warning-soft text-warning border-warning-fill/40 rounded-md border px-3 py-2">
            {tela.editorDocx ? t("envio.avisoPdf") : t("envio.pdfSemEditor")}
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
            <button
              type="button"
              onClick={salvar}
              disabled={trabalhando || nome.trim().length < 2}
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

type Template = TelaDeTemplates["templates"][number];

function EdicaoDosDados({
  template,
  fechar,
  aoSalvar,
}: {
  template: Template;
  fechar: () => void;
  aoSalvar: () => void;
}) {
  const t = useTranslations("templates");
  const [nome, setNome] = useState(template.nome);
  const [alvo, setAlvo] = useState<AlvoDoTemplate>(template.alvo);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  return (
    <Janela titulo={t("editar.titulo")} rotuloFechar={t("editar.fechar")} fechar={fechar} largura="max-w-md">
      <form
        className="space-y-4 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setSalvando(true);
          const r = await editarTemplateAcao(template.id, nome, alvo);
          setSalvando(false);
          if (r.erro) return setErro(r.erro);
          aoSalvar();
        }}
      >
        {erro && <Aviso>{erro}</Aviso>}
        <label className="block">
          <span className="text-text mb-1 block font-medium">{t("editar.nome")}</span>
          <input value={nome} maxLength={150} onChange={(e) => setNome(e.target.value)} className={campo} />
        </label>
        <label className="block">
          <span className="text-text mb-1 block font-medium">{t("editar.destino")}</span>
          <select value={alvo} onChange={(e) => setAlvo(e.target.value as AlvoDoTemplate)} className={campo}>
            {ALVOS_DE_TEMPLATE.map((a) => (
              <option key={a} value={a}>
                {t(`alvos.${a}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <button type="submit" disabled={salvando} className={botaoPrimario}>
            {salvando ? t("editar.salvando") : t("editar.salvar")}
          </button>
          <button type="button" onClick={fechar} className={botaoSecundario}>
            {t("editar.cancelar")}
          </button>
        </div>
      </form>
    </Janela>
  );
}

/** Configurações → Documentos → Templates: lista, envio com revisão das tags e ajuda das tags. */
export function PainelDeTemplates({
  tela,
  podeCriar,
  podeEditar,
  podeExcluir,
}: {
  tela: TelaDeTemplates;
  podeCriar: boolean;
  podeEditar: boolean;
  podeExcluir: boolean;
}) {
  const t = useTranslations("templates");
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [vendoTags, setVendoTags] = useState(false);
  const [editando, setEditando] = useState<Template | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const depois = (mensagem: string) => {
    setOk(mensagem);
    setErro(null);
    setEnviando(false);
    setEditando(null);
    router.refresh();
  };
  return (
    <div>
      <p className="text-muted mb-4 text-sm">{t("ajuda", { exemplo: "{{negocio.codinome}}" })}</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {podeCriar && (
          <button
            type="button"
            onClick={() => {
              setOk(null);
              setEnviando(true);
            }}
            className={botaoPrimario}
          >
            {t("lista.novo")}
          </button>
        )}
        <button type="button" onClick={() => setVendoTags(true)} className={botaoSecundario}>
          {t("lista.verTags")}
        </button>
        <span className="text-muted flex items-center gap-2 text-sm">
          {t("lista.comoFunciona")}
          <Ajuda texto={t("ajudaDaAnalise")} />
        </span>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {tela.templates.length === 0 ? (
        <p className="text-muted text-sm">{t("lista.nenhum")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("lista.colNome")}</th>
                <th className={estiloTabela.th}>{t("lista.colDestino")}</th>
                <th className={estiloTabela.th}>{t("lista.colArquivo")}</th>
                <th className={estiloTabela.th}>{t("lista.colAtualizado")}</th>
                <th className={`${estiloTabela.th} text-right`}>{t("lista.colAcoes")}</th>
              </tr>
            </thead>
            <tbody>
              {tela.templates.map((x) => (
                <tr key={x.id} className={estiloTabela.linha}>
                  <td className={`${estiloTabela.td} text-text font-medium`}>{x.nome}</td>
                  <td className={estiloTabela.td}>{t(`alvos.${x.alvo}`)}</td>
                  <td className={`${estiloTabela.td} text-muted text-xs`}>
                    {x.nomeArquivo} · {tamanho(x.tamanho)} · {t(`origens.${x.origem}`)}
                  </td>
                  <td className={`${estiloTabela.td} text-muted text-xs`}>
                    {[x.criadoPor, quando(x.atualizadoEm)].filter(Boolean).join(" · ")}
                  </td>
                  <td className={`${estiloTabela.td} text-right whitespace-nowrap`}>
                    <BotaoDeIcone
                      tipo="baixar"
                      rotulo={t("lista.baixar")}
                      onClick={async () => {
                        const r = await linkDoTemplateAcao(x.id);
                        if (r.erro || !r.url) return setErro(r.erro ?? "");
                        window.location.assign(r.url);
                      }}
                    />
                    {tela.editorDocx && podeEditar && (
                      <LinkDeIcone
                        tipo="editarDocumento"
                        rotulo={t("lista.editarNoNavegador")}
                        href={`/configuracoes/templates/editar/${x.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    )}
                    {podeEditar && (
                      <BotaoDeIcone
                        tipo="editar"
                        rotulo={t("lista.editarDados")}
                        onClick={() => setEditando(x)}
                      />
                    )}
                    {podeExcluir && (
                      <BotaoDeIcone
                        tipo="excluir"
                        rotulo={t("lista.excluir")}
                        onClick={async () => {
                          if (!window.confirm(t("lista.confirmarExcluir", { nome: x.nome }))) return;
                          const r = await excluirTemplateAcao(x.id);
                          if (r.erro) return setErro(r.erro);
                          depois(t("lista.excluido"));
                        }}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {enviando && <EnvioDeTemplate tela={tela} fechar={() => setEnviando(false)} aoSalvar={depois} />}
      {editando && (
        <EdicaoDosDados
          template={editando}
          fechar={() => setEditando(null)}
          aoSalvar={() => depois(t("lista.salvo"))}
        />
      )}
      {vendoTags && <AjudaDasTags fechar={() => setVendoTags(false)} />}
    </div>
  );
}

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
import { Aviso, estiloTabela } from "@/components/ui/basicos";
import { BotaoDeIcone, LinkDeIcone } from "@/components/ui/icone-de-acao";
import { Janela } from "@/components/ui/janela";
import {
  ALVOS_DE_TEMPLATE,
  ASSUNTOS,
  CATALOGO,
  chaveDaTag,
  codigoDaTag,
  opcoesDeTag,
  type AlvoDoTemplate,
  type TipoDaTag,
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

type Ocorrencia = PreviaDoTemplate["ocorrencias"][number] & { aplicar: boolean };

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
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const opcoes = opcoesDeTag(alvo);
  const registros = alvo === "negocio" ? tela.negocios : tela.contratos;
  const ehPdf = arquivo?.name.toLowerCase().endsWith(".pdf") ?? false;
  const recomecar = () => {
    setPrevia(null);
    setOcorrencias([]);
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
    setOcorrencias(r.previa.ocorrencias.map((o) => ({ ...o, aplicar: Boolean(o.tag) })));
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
    f.set(
      "trocas",
      JSON.stringify(
        ocorrencias.filter((o) => o.aplicar && o.tag).map((o) => ({ valor: o.valor, tag: o.tag })),
      ),
    );
    const r = await criarTemplateAcao(f);
    setTrabalhando(false);
    if (r.erro) return setErro(r.erro);
    aoSalvar(t("envio.feito", { n: r.trocadas ?? 0 }));
  }

  const mudar = (i: number, x: Partial<Ocorrencia>) =>
    setOcorrencias((os) => os.map((o, j) => (j === i ? { ...o, ...x } : o)));
  /** Tags do mesmo tipo primeiro (ajuda no modo genérico). */
  /** Tags por assunto; as do mesmo tipo do valor (CNPJ, data, R$) primeiro em cada assunto. */
  const porAssunto = (tipo: TipoDaTag) =>
    ASSUNTOS.map((as) => ({
      assunto: as,
      itens: [
        ...opcoes.filter((o) => o.assunto === as && o.tipo === tipo),
        ...opcoes.filter((o) => o.assunto === as && o.tipo !== tipo),
      ],
    })).filter((g) => g.itens.length);

  return (
    <Janela titulo={t("envio.titulo")} rotuloFechar={t("editar.fechar")} fechar={fechar} largura="max-w-4xl">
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
          {modo === "registro" && (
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
            <h3 className="text-text font-semibold">{t("envio.revisao")}</h3>
            <p className="text-muted">{t("envio.revisaoExplica")}</p>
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
            {ocorrencias.length === 0 ? (
              <p className="text-muted">{t("envio.nenhumaOcorrencia")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className={estiloTabela.tabela}>
                  <thead className={estiloTabela.cabecalho}>
                    <tr>
                      <th className={estiloTabela.th}>{t("envio.colValor")}</th>
                      <th className={estiloTabela.th}>{t("envio.colVezes")}</th>
                      <th className={estiloTabela.th}>{t("envio.colTipo")}</th>
                      <th className={estiloTabela.th}>{t("envio.colTag")}</th>
                      <th className={estiloTabela.th}>{t("envio.colAplicar")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ocorrencias.map((o, i) => (
                      <tr key={o.valor} className={estiloTabela.linha}>
                        <td className={`${estiloTabela.td} text-text`}>{o.trecho}</td>
                        <td className={`${estiloTabela.td} text-muted`}>{o.vezes}</td>
                        <td className={`${estiloTabela.td} text-muted text-xs`}>{t(`tipos.${o.tipo}`)}</td>
                        <td className={estiloTabela.td}>
                          <select
                            aria-label={t("envio.colTag")}
                            value={o.tag}
                            onChange={(e) =>
                              mudar(i, { tag: e.target.value, aplicar: Boolean(e.target.value) })
                            }
                            className={`${campo} min-w-64 font-mono text-xs`}
                          >
                            <option value="">{t("envio.ignorar")}</option>
                            {porAssunto(o.tipo).map((g) => (
                              <optgroup key={g.assunto} label={t(`assuntos.${g.assunto}`)}>
                                {g.itens.map((x) => (
                                  <option key={x.codigo} value={x.codigo}>
                                    {x.codigo} – {t(`catalogo.${x.chave}.descricao` as never)}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </td>
                        <td className={`${estiloTabela.td} text-center`}>
                          <input
                            type="checkbox"
                            aria-label={t("envio.colAplicar")}
                            checked={o.aplicar && Boolean(o.tag)}
                            disabled={!o.tag}
                            onChange={(e) => mudar(i, { aplicar: e.target.checked })}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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

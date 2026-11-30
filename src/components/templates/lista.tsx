"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { editarTemplateAcao, excluirTemplateAcao, linkDoTemplateAcao } from "@/app/acoes/templates";
import { Ajuda, Aviso, estiloTabela } from "@/components/ui/basicos";
import { BotaoDeIcone, LinkDeIcone } from "@/components/ui/icone-de-acao";
import { Janela } from "@/components/ui/janela";
import {
  ALVOS_DE_TEMPLATE,
  ASSUNTOS,
  CATALOGO,
  chaveDaTag,
  codigoDaTag,
  type AlvoDoTemplate,
} from "@/config/templates";
import type { TelaDeTemplates } from "@/server/services/templates";
import { ItemDoBacklog } from "@/components/ui/item-do-backlog";
import { NovoTemplate } from "./novo-template";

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
          <ItemDoBacklog tela="templates" />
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
      {enviando && (
        <NovoTemplate
          registros={tela}
          editorDocx={tela.editorDocx}
          fechar={() => setEnviando(false)}
          aoSalvar={depois}
        />
      )}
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

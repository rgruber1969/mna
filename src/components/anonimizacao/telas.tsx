"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  criarAnonimizacaoAcao,
  definirAcessoAcao,
  definirNegociosAcao,
  excluirAnonimizacaoAcao,
  excluirClienteAcao,
  importarClientesAcao,
  modeloDaPlanilhaAcao,
  previaDaImportacaoAcao,
  renomearAnonimizacaoAcao,
  salvarClienteAcao,
} from "@/app/acoes/anonimizacoes";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import { Janela } from "@/components/ui/janela";
import { Aviso, Titulo, estiloTabela } from "@/components/ui/basicos";
import { BotaoDeIcone } from "@/components/ui/icone-de-acao";
import { usePaginacao } from "@/components/ui/paginacao-local";
import type { DetalheDaAnonimizacao as Detalhe, PreviaDaImportacao } from "@/server/services/anonimizacoes";

/**
 * Telas da anonimização de clientes (item 33): criar, clientes com códigos
 * (inclusão na última linha, como nos cadastros auxiliares), importação de
 * planilha com conferência das colunas, negócios e quem vê a tabela.
 */

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-2 py-1.5 text-sm outline-none";
const botaoPrimario =
  "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-semibold disabled:opacity-60";
const botaoSecundario = "border-border text-text rounded-md border px-3 py-1.5 text-sm font-medium";

export function NovaAnonimizacao() {
  const t = useTranslations("anonimizacao");
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  async function criar() {
    const r = await criarAnonimizacaoAcao(nome);
    if (r.erro) return setErro(r.erro);
    router.push(`/anonimizacoes/${r.id}`);
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className="bg-cta text-cta-foreground rounded-md px-3 py-1.5 text-sm font-semibold"
      >
        {t("nova")}
      </button>
      {aberta && (
        <Janela
          titulo={t("nova")}
          rotuloFechar={t("fechar")}
          fechar={() => setAberta(false)}
          largura="max-w-md"
        >
          <form action={criar} className="space-y-4">
            {erro && <Aviso>{erro}</Aviso>}
            <label className="block text-sm">
              <span className="text-muted mb-1 block">{t("nome")}</span>
              <input
                autoFocus
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className={campo}
                maxLength={120}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAberta(false)} className={botaoSecundario}>
                {t("cancelar")}
              </button>
              <button type="submit" className={botaoPrimario}>
                {t("criar")}
              </button>
            </div>
          </form>
        </Janela>
      )}
    </>
  );
}

export function DetalheDaAnonimizacao({ detalhe, aba }: { detalhe: Detalhe; aba?: string }) {
  const t = useTranslations("anonimizacao");
  const router = useRouter();
  const [renomeando, setRenomeando] = useState(false);
  const [nome, setNome] = useState(detalhe.nome);
  const [erro, setErro] = useState<string | null>(null);
  const abas = [
    { id: "clientes", rotulo: t("abas.clientes") },
    ...(detalhe.podeEditar ? [{ id: "importar", rotulo: t("abas.importar") }] : []),
    ...(detalhe.dono
      ? [
          { id: "negocios", rotulo: t("abas.negocios") },
          { id: "acesso", rotulo: t("abas.acesso") },
        ]
      : []),
  ];
  async function renomear() {
    const r = await renomearAnonimizacaoAcao(detalhe.id, nome);
    if (r.erro) return setErro(r.erro);
    setRenomeando(false);
    router.refresh();
  }
  async function excluir() {
    if (!window.confirm(t("confirmarExclusao", { nome: detalhe.nome }))) return;
    const r = await excluirAnonimizacaoAcao(detalhe.id);
    if (r.erro) return setErro(r.erro);
    router.push("/anonimizacoes");
  }
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        {renomeando ? (
          <form action={renomear} className="mb-4 flex items-center gap-2">
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className={`${campo} w-72`}
              autoFocus
            />
            <button type="submit" className={botaoPrimario}>
              {t("salvar")}
            </button>
            <button type="button" onClick={() => setRenomeando(false)} className={botaoSecundario}>
              {t("cancelar")}
            </button>
          </form>
        ) : (
          <Titulo sobre={t("titulo")} ajuda={t("ajuda")} backlog="anonimizacao">
            {detalhe.nome}
          </Titulo>
        )}
        {detalhe.dono && !renomeando && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setRenomeando(true)} className={botaoSecundario}>
              {t("renomear")}
            </button>
            <button
              type="button"
              onClick={excluir}
              className="border-danger text-danger rounded-md border px-3 py-1.5 text-sm font-medium"
            >
              {t("excluir")}
            </button>
          </div>
        )}
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {!detalhe.dono && <p className="text-muted mb-4 text-sm">{t("soLeitura")}</p>}
      <Abas abas={abas} inicial={aba}>
        <PainelDeAba id="clientes">
          <Clientes detalhe={detalhe} />
        </PainelDeAba>
        {detalhe.podeEditar && (
          <PainelDeAba id="importar">
            <Importar anonId={detalhe.id} />
          </PainelDeAba>
        )}
        {detalhe.dono && (
          <>
            <PainelDeAba id="negocios">
              <Marcacoes
                texto={t("negocios.texto")}
                vazio={t("negocios.nenhum")}
                rotuloSalvar={t("negocios.salvar")}
                mensagemSalvo={t("negocios.salvo")}
                itens={detalhe.negocios}
                salvar={(ids) => definirNegociosAcao(detalhe.id, ids)}
              />
            </PainelDeAba>
            <PainelDeAba id="acesso">
              <Marcacoes
                texto={t("acesso.texto")}
                vazio={t("acesso.nenhum")}
                rotuloSalvar={t("acesso.salvar")}
                mensagemSalvo={t("acesso.salvo")}
                itens={detalhe.pessoas}
                salvar={(ids) => definirAcessoAcao(detalhe.id, ids)}
              />
            </PainelDeAba>
          </>
        )}
      </Abas>
    </div>
  );
}

type Rascunho = { razaoSocial: string; cnpj: string; nomeFantasia: string; variacoes: string; grupo: string };
const VAZIO: Rascunho = { razaoSocial: "", cnpj: "", nomeFantasia: "", variacoes: "", grupo: "" };
const cnpjNaTela = (v: string) =>
  v.length === 14 ? v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : v;

type CampoDeOrdem = "codigo" | "razaoSocial" | "cnpj" | "nomeFantasia" | "variacoes" | "grupo";

function Clientes({ detalhe }: { detalhe: Detalhe }) {
  const t = useTranslations("anonimizacao.clientes");
  const router = useRouter();
  const [filtro, setFiltro] = useState("");
  const [grupo, setGrupo] = useState("");
  const grupos = useMemo(
    () =>
      [...new Set(detalhe.clientes.map((c) => c.grupo).filter(Boolean))].sort((x, y) =>
        x.localeCompare(y, "pt-BR"),
      ),
    [detalhe.clientes],
  );
  const [editando, setEditando] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho>(VAZIO);
  const [novo, setNovo] = useState<Rascunho>(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [ordem, setOrdem] = useState<{ campo: CampoDeOrdem; asc: boolean }>({ campo: "codigo", asc: true });
  const ordenar = (campo: CampoDeOrdem) =>
    setOrdem((o) => ({ campo, asc: o.campo === campo ? !o.asc : true }));
  const lista = useMemo(() => {
    const f = filtro.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const texto = (c: Detalhe["clientes"][number]) =>
      ordem.campo === "variacoes" ? c.variacoes.join("; ") : String(c[ordem.campo] ?? "");
    const ordenada = [...detalhe.clientes].sort(
      (x, y) =>
        (ordem.asc ? 1 : -1) *
        texto(x).localeCompare(texto(y), "pt-BR", { numeric: true, sensitivity: "base" }),
    );
    const doGrupo = grupo ? ordenada.filter((c) => c.grupo === grupo) : ordenada;
    if (!f) return doGrupo;
    return doGrupo.filter((c) =>
      [c.codigo, c.razaoSocial, c.cnpj, cnpjNaTela(c.cnpj), c.nomeFantasia, ...c.variacoes, c.grupo]
        .join(" ")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .includes(f),
    );
  }, [detalhe.clientes, filtro, grupo, ordem]);
  // Listas grandes (importadas de planilha): 25 por página, com o seletor "Por página".
  const { atual: daPagina, controles } = usePaginacao(lista);
  const cabecalho = (campo: CampoDeOrdem, rotulo: string, dica?: string) => (
    <th
      className={estiloTabela.th}
      title={dica}
      aria-sort={ordem.campo === campo ? (ordem.asc ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => ordenar(campo)}
        title={t("ordenarPor", { coluna: rotulo })}
        className="hover:text-primary inline-flex items-center gap-1"
      >
        {rotulo}
        <span aria-hidden="true" className={ordem.campo === campo ? "text-primary" : "opacity-30"}>
          {ordem.campo === campo && !ordem.asc ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
  const paraEnviar = (r: Rascunho) => ({
    razaoSocial: r.razaoSocial,
    cnpj: r.cnpj,
    nomeFantasia: r.nomeFantasia,
    variacoes: r.variacoes.split(";"),
    grupo: r.grupo,
  });
  async function salvar(id: string | null, r: Rascunho) {
    setGravando(true);
    setErro(null);
    const res = await salvarClienteAcao(detalhe.id, id, paraEnviar(r));
    setGravando(false);
    if (res.erro) return setErro(res.erro);
    if (id) setEditando(null);
    else setNovo(VAZIO);
    router.refresh();
  }
  async function excluir(id: string, codigo: string) {
    if (!window.confirm(t("confirmarExclusao", { codigo }))) return;
    const res = await excluirClienteAcao(detalhe.id, id);
    if (res.erro) return setErro(res.erro);
    router.refresh();
  }
  const entrada = (r: Rascunho, set: (r: Rascunho) => void, k: keyof Rascunho, rotulo: string) => (
    <input
      value={r[k]}
      onChange={(e) => set({ ...r, [k]: e.target.value })}
      className={campo}
      aria-label={rotulo}
    />
  );
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <input
          type="search"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          placeholder={t("filtrar")}
          aria-label={t("filtrar")}
          className={`${campo} w-72`}
        />
        {grupos.length > 0 && (
          <select
            value={grupo}
            onChange={(e) => setGrupo(e.target.value)}
            aria-label={t("filtrarGrupo")}
            className={`${campo} w-56`}
          >
            <option value="">{t("todosOsGrupos")}</option>
            {grupos.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        )}
        <span className="text-muted ml-auto text-xs">
          {lista.length === detalhe.clientes.length
            ? t("total", { n: detalhe.clientes.length })
            : t("mostrando", { n: lista.length, total: detalhe.clientes.length })}
        </span>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      <div className="overflow-x-auto">
        <table className={estiloTabela.tabela}>
          <thead className={estiloTabela.cabecalho}>
            <tr>
              {cabecalho("codigo", t("codigo"))}
              {cabecalho("razaoSocial", t("razaoSocial"))}
              {cabecalho("cnpj", t("cnpj"))}
              {cabecalho("nomeFantasia", t("nomeFantasia"))}
              {cabecalho("variacoes", t("variacoes"), t("variacoesDica"))}
              {cabecalho("grupo", t("grupo"), t("grupoDica"))}
              <th className={estiloTabela.th} />
            </tr>
          </thead>
          <tbody>
            {lista.length === 0 && (
              <tr>
                <td colSpan={7} className={`${estiloTabela.td} text-muted`}>
                  {t("nenhum")}
                </td>
              </tr>
            )}
            {daPagina.map((c) =>
              editando === c.id ? (
                <tr key={c.id} className={estiloTabela.linha}>
                  <td className={`${estiloTabela.td} font-mono text-xs`}>{c.codigo}</td>
                  <td className={estiloTabela.td}>
                    {entrada(rascunho, setRascunho, "razaoSocial", t("razaoSocial"))}
                  </td>
                  <td className={estiloTabela.td}>{entrada(rascunho, setRascunho, "cnpj", t("cnpj"))}</td>
                  <td className={estiloTabela.td}>
                    {entrada(rascunho, setRascunho, "nomeFantasia", t("nomeFantasia"))}
                  </td>
                  <td className={estiloTabela.td}>
                    {entrada(rascunho, setRascunho, "variacoes", t("variacoes"))}
                  </td>
                  <td className={`${estiloTabela.td} text-muted`}>{c.grupo || "—"}</td>
                  <td className={`${estiloTabela.td} whitespace-nowrap`}>
                    <span className="flex gap-2">
                      <button
                        type="button"
                        disabled={gravando}
                        onClick={() => salvar(c.id, rascunho)}
                        className={botaoPrimario}
                      >
                        {t("salvar")}
                      </button>
                      <button type="button" onClick={() => setEditando(null)} className={botaoSecundario}>
                        {t("cancelar")}
                      </button>
                    </span>
                  </td>
                </tr>
              ) : (
                <tr key={c.id} className={estiloTabela.linha}>
                  <td className={`${estiloTabela.td} font-mono text-xs`}>{c.codigo}</td>
                  <td className={`${estiloTabela.td} text-text`}>{c.razaoSocial}</td>
                  <td className={`${estiloTabela.td} text-muted font-mono text-xs whitespace-nowrap`}>
                    {cnpjNaTela(c.cnpj) || "—"}
                  </td>
                  <td className={`${estiloTabela.td} text-muted`}>{c.nomeFantasia || "—"}</td>
                  <td className={`${estiloTabela.td} text-muted text-xs`}>{c.variacoes.join("; ") || "—"}</td>
                  <td className={`${estiloTabela.td} text-muted`}>{c.grupo || "—"}</td>
                  <td className={`${estiloTabela.td} whitespace-nowrap`}>
                    {detalhe.podeEditar && (
                      <span className="flex gap-1">
                        <BotaoDeIcone
                          tipo="editar"
                          rotulo={t("editar")}
                          onClick={() => {
                            setEditando(c.id);
                            setRascunho({
                              razaoSocial: c.razaoSocial,
                              cnpj: cnpjNaTela(c.cnpj),
                              nomeFantasia: c.nomeFantasia,
                              variacoes: c.variacoes.join("; "),
                              grupo: c.grupo,
                            });
                          }}
                        />
                        <BotaoDeIcone
                          tipo="excluir"
                          rotulo={t("excluir")}
                          onClick={() => excluir(c.id, c.codigo)}
                        />
                      </span>
                    )}
                  </td>
                </tr>
              ),
            )}
            {detalhe.podeEditar && erro && !editando && (
              <tr>
                <td colSpan={7} className={estiloTabela.td}>
                  <Aviso>{erro}</Aviso>
                </td>
              </tr>
            )}
            {detalhe.podeEditar && (
              <tr className={estiloTabela.linha}>
                <td className={`${estiloTabela.td} text-muted text-xs`}>—</td>
                <td className={estiloTabela.td}>{entrada(novo, setNovo, "razaoSocial", t("razaoSocial"))}</td>
                <td className={estiloTabela.td}>{entrada(novo, setNovo, "cnpj", t("cnpj"))}</td>
                <td className={estiloTabela.td}>
                  {entrada(novo, setNovo, "nomeFantasia", t("nomeFantasia"))}
                </td>
                <td className={estiloTabela.td}>{entrada(novo, setNovo, "variacoes", t("variacoes"))}</td>
                <td className={estiloTabela.td}>{entrada(novo, setNovo, "grupo", t("grupo"))}</td>
                <td className={estiloTabela.td}>
                  <button
                    type="button"
                    disabled={gravando}
                    onClick={() => salvar(null, novo)}
                    className={botaoPrimario}
                  >
                    {t("adicionar")}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {controles}
      <p className="text-muted mt-2 text-xs">
        {t("variacoesDica")} {t("grupoDica")}
      </p>
    </div>
  );
}

function Importar({ anonId }: { anonId: string }) {
  const t = useTranslations("anonimizacao.importar");
  const router = useRouter();
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<PreviaDaImportacao | null>(null);
  const [mapa, setMapa] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  const [abas, setAbas] = useState<string[]>([]);
  const [aba, setAba] = useState<string | null>(null);
  const formulario = (aba?: string | null) => {
    const f = new FormData();
    if (arquivo) f.set("arquivo", arquivo);
    if (aba) f.set("aba", aba);
    return f;
  };
  async function ler(escolhida?: string) {
    setErro(null);
    setOk(null);
    // O conteúdo antigo some na hora; "Carregando" até chegar a prévia nova.
    setPrevia(null);
    if (escolhida) setAba(escolhida);
    setTrabalhando(true);
    const r = await previaDaImportacaoAcao(anonId, formulario(escolhida));
    setTrabalhando(false);
    if (r.erro || !r.previa) return setErro(r.erro ?? "");
    setPrevia(r.previa);
    setAbas(r.previa.abas);
    setAba(r.previa.aba);
    setMapa(r.previa.mapeamento);
  }
  async function importar() {
    if (!previa) return;
    setTrabalhando(true);
    const f = formulario(previa.aba);
    f.set("mapeamento", mapa.join(","));
    f.set("cabecalho", String(previa.cabecalho));
    const r = await importarClientesAcao(anonId, f);
    setTrabalhando(false);
    if (r.erro) return setErro(r.erro);
    setOk(t("feito", { criados: r.criados ?? 0, repetidos: r.repetidos ?? 0, invalidos: r.invalidos ?? 0 }));
    setPrevia(null);
    router.refresh();
  }
  async function baixarModelo() {
    const base64 = await modeloDaPlanilhaAcao();
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-anonimizacao.xlsx";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted">{t("texto")}</p>
      <button type="button" onClick={baixarModelo} className="text-primary font-medium">
        {t("modelo")}
      </button>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <div className="flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="text-muted mb-1 block">{t("arquivo")}</span>
          <input
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              setPrevia(null);
              setAbas([]);
              setAba(null);
            }}
          />
        </label>
        <button
          type="button"
          disabled={!arquivo || trabalhando}
          onClick={() => ler()}
          className={
            arquivo && !previa && !trabalhando && abas.length === 0
              ? `${botaoPrimario} ring-primary/30 ring-4`
              : botaoSecundario
          }
        >
          {trabalhando && !previa ? t("lendo") : t("ler")}
        </button>
        {arquivo && !previa && !trabalhando && abas.length === 0 && (
          <span className="text-primary text-xs font-medium">{t("cliqueParaLer")}</span>
        )}
      </div>
      {abas.length > 1 && (
        <label className="block max-w-sm">
          <span className="text-muted mb-1 block">{t("qualAba")}</span>
          <select
            value={aba ?? ""}
            disabled={trabalhando}
            onChange={(e) => ler(e.target.value)}
            className={campo}
          >
            {abas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      )}
      {trabalhando && !previa && abas.length > 0 && (
        <p className="text-muted inline-flex items-center gap-2" role="status">
          <span
            aria-hidden="true"
            className="border-primary h-3.5 w-3.5 animate-spin rounded-full border-2 border-t-transparent motion-reduce:animate-none"
          />
          {t("carregando")}
        </p>
      )}
      {previa && (
        <div>
          <p className="text-text mb-2 font-medium">{t("previa", { n: previa.total })}</p>
          {previa.cabecalho < 0 && <p className="text-muted mb-2 text-xs">{t("semCabecalho")}</p>}
          <div className="overflow-x-auto">
            <table className={estiloTabela.tabela}>
              <thead className={estiloTabela.cabecalho}>
                <tr>
                  {mapa.map((m, i) => (
                    <th key={i} className={`${estiloTabela.th} min-w-36 align-bottom`}>
                      <span
                        className="block truncate text-xs font-normal whitespace-nowrap"
                        title={previa.colunas[i] || t("coluna", { n: i + 1 })}
                      >
                        {previa.colunas[i] || t("coluna", { n: i + 1 })}
                      </span>
                      <select
                        value={m}
                        onChange={(e) => setMapa((x) => x.map((y, j) => (j === i ? e.target.value : y)))}
                        className={`${campo} mt-1 w-full`}
                        aria-label={t("coluna", { n: i + 1 })}
                      >
                        {(
                          ["razaoSocial", "cnpj", "nomeFantasia", "variacoes", "grupo", "ignorar"] as const
                        ).map((c) => (
                          <option key={c} value={c}>
                            {t(`colunas.${c}`)}
                          </option>
                        ))}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previa.exemplos.map((l, i) => (
                  <tr key={i} className={estiloTabela.linha}>
                    {l.map((c, j) => (
                      <td
                        key={j}
                        className={`${estiloTabela.td} ${mapa[j] === "ignorar" ? "text-muted" : "text-text"}`}
                      >
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" disabled={trabalhando} onClick={importar} className={`${botaoPrimario} mt-4`}>
            {trabalhando ? t("importando") : t("importar")}
          </button>
        </div>
      )}
    </div>
  );
}

function Marcacoes({
  texto,
  vazio,
  rotuloSalvar,
  mensagemSalvo,
  itens,
  salvar,
}: {
  texto: string;
  vazio: string;
  rotuloSalvar: string;
  mensagemSalvo: string;
  itens: { id: string; nome: string; marcado: boolean }[];
  salvar: (ids: string[]) => Promise<{ erro?: string }>;
}) {
  const router = useRouter();
  const [marcados, setMarcados] = useState(new Set(itens.filter((i) => i.marcado).map((i) => i.id)));
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  async function gravar() {
    setErro(null);
    const r = await salvar([...marcados]);
    if (r.erro) return setErro(r.erro);
    setOk(mensagemSalvo);
    router.refresh();
  }
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted">{texto}</p>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {itens.length === 0 ? (
        <p className="text-muted">{vazio}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {itens.map((i) => (
            <li key={i.id}>
              <label className="border-border has-[:checked]:border-primary flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2">
                <input
                  type="checkbox"
                  checked={marcados.has(i.id)}
                  onChange={() =>
                    setMarcados((x) => {
                      const n = new Set(x);
                      if (n.has(i.id)) n.delete(i.id);
                      else n.add(i.id);
                      return n;
                    })
                  }
                />
                <span className="text-text">{i.nome}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={gravar} className={botaoPrimario}>
        {rotuloSalvar}
      </button>
    </div>
  );
}

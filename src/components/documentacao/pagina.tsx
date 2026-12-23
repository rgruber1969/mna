"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { lerAdrAcao, situacaoDasRotinasAcao } from "@/app/acoes/documentacao";
import type { Documentacao, ItemDoBacklog } from "@/server/services/documentacao/fontes";
import type { Bloco } from "@/server/services/documentacao/markdown";
import type { SituacaoDaRotina } from "@/server/services/documentacao";
import { estiloTabela } from "@/components/ui/basicos";
import { EmLinha, ListaMd, Markdown, TabelaMd } from "./markdown";

const ABAS = [
  "decisoes",
  "arquitetura",
  "versoes",
  "historico",
  "backlog",
  "roteiro",
  "pendencias",
  "procedimentos",
  "contas",
] as const;
type Aba = (typeof ABAS)[number];

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const simples = (s: string) =>
  s
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]*)\*\*/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-xs transition-colors ${
        ativo
          ? "border-primary bg-primary-soft text-primary font-semibold"
          : "border-border bg-background text-muted hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

function Filtros({ children }: { children: ReactNode }) {
  return <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">{children}</div>;
}

function Rotulo({ children }: { children: ReactNode }) {
  return <span className="text-muted ml-2 font-semibold first:ml-0">{children}</span>;
}

function Situacao({ tom, children }: { tom: "ok" | "atencao" | "falha" | "neutra"; children: ReactNode }) {
  const cores = {
    ok: "bg-success-soft text-success",
    atencao: "bg-warning-soft text-warning",
    falha: "bg-danger-soft text-danger",
    neutra: "bg-surface text-muted",
  }[tom];
  return (
    <span
      className={`${cores} inline-block rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap`}
    >
      {children}
    </span>
  );
}

function Painel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`bg-background border-border rounded-[10px] border p-4 ${className}`}>
      {children}
    </section>
  );
}

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

type Resultado = { aba: Aba; titulo: string; texto: string; adr?: string };

export function PaginaDaDocumentacao({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  const [aba, setAba] = useState<Aba>("decisoes");
  const [busca, setBusca] = useState("");
  const campo = useRef<HTMLInputElement>(null);

  // Gaveta do ADR (aba Decisões).
  const [adrAberto, setAdrAberto] = useState<string | null>(null);
  const [adr, setAdr] = useState<{ titulo: string; blocos: Bloco[] } | null | "erro">(null);
  const [carregandoAdr, iniciarAdr] = useTransition();
  const abrirAdr = (numero: string) => {
    setAba("decisoes");
    setAdrAberto(numero);
    setAdr(null);
    iniciarAdr(async () => setAdr((await lerAdrAcao(numero)) ?? "erro"));
  };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        campo.current?.focus();
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  const indice = useMemo<Resultado[]>(() => {
    const r: Resultado[] = [];
    for (const a of dados.adrs)
      r.push({
        aba: "decisoes",
        titulo: `ADR-${a.numero} · ${a.tema}`,
        texto: simples(a.decisao),
        adr: a.numero,
      });
    for (const l of dados.ambientes?.linhas ?? [])
      r.push({ aba: "arquitetura", titulo: simples(l[0] ?? ""), texto: l.slice(1).map(simples).join(" · ") });
    for (const d of dados.historico)
      for (const i of d.itens)
        r.push({ aba: "historico", titulo: `${dataBr(d.data)} · ${i.area}`, texto: i.texto });
    for (const i of [...dados.backlog.v1, ...dados.backlog.futura])
      r.push({ aba: "backlog", titulo: `${i.area} · ${i.titulo}`, texto: simples(i.resto) });
    for (const b of dados.roteiro?.blocos ?? [])
      for (const i of b.itens) r.push({ aba: "roteiro", titulo: b.titulo, texto: simples(i.texto) });
    for (const s of dados.pendencias)
      for (const i of s.abertas)
        r.push({ aba: "pendencias", titulo: `${s.titulo} · ${i.titulo}`, texto: simples(i.resto) });
    for (const p of dados.procedimentos)
      r.push({
        aba: "procedimentos",
        titulo: p.titulo,
        texto: p.blocos
          .map((b) =>
            "texto" in b ? b.texto : b.tipo === "lista" ? b.itens.map((i) => i.texto).join(" ") : "",
          )
          .join(" "),
      });
    for (const p of dados.contas)
      r.push({
        aba: "contas",
        titulo: p.titulo,
        texto: p.blocos
          .map((b) =>
            "texto" in b ? b.texto : b.tipo === "lista" ? b.itens.map((i) => i.texto).join(" ") : "",
          )
          .join(" "),
      });
    return r;
  }, [dados]);

  const termo = normalizar(busca.trim());
  const resultados = termo
    ? indice.filter((r) => normalizar(`${r.titulo} ${r.texto}`).includes(termo)).slice(0, 60)
    : [];

  return (
    <div className="w-full max-w-6xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t("titulo")}
          className="bg-background border-border flex max-w-full gap-1 overflow-x-auto rounded-full border p-1"
        >
          {ABAS.map((a) => (
            <button
              key={a}
              type="button"
              role="tab"
              aria-selected={aba === a && !termo}
              onClick={() => {
                setBusca("");
                setAba(a);
              }}
              className={`rounded-full px-3.5 py-1.5 text-sm whitespace-nowrap transition-colors ${
                aba === a && !termo
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted hover:text-text"
              }`}
            >
              {t(`abas.${a}`)}
            </button>
          ))}
        </div>
        <label className="bg-background border-border flex w-full items-center gap-2 rounded-lg border px-3 py-1.5 sm:w-80">
          <span className="sr-only">{t("buscar")}</span>
          <input
            ref={campo}
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={t("buscar")}
            className="text-text placeholder:text-muted min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          <kbd className="border-border text-muted rounded border px-1.5 text-[11px]">{t("atalho")}</kbd>
        </label>
      </div>

      {termo ? (
        <Painel>
          <p className="text-muted mb-3 text-xs">{t("resultados", { quantidade: resultados.length })}</p>
          <ul className="divide-border divide-y">
            {resultados.map((r, n) => (
              <li key={n}>
                <button
                  type="button"
                  className="hover:bg-surface w-full rounded px-2 py-2 text-left"
                  onClick={() => {
                    setBusca("");
                    if (r.adr) abrirAdr(r.adr);
                    else setAba(r.aba);
                  }}
                >
                  <span className="text-primary text-xs font-semibold">{t(`abas.${r.aba}`)}</span>
                  <span className="text-text block text-sm font-medium">{r.titulo}</span>
                  {r.texto && <span className="text-muted line-clamp-2 block text-xs">{r.texto}</span>}
                </button>
              </li>
            ))}
          </ul>
        </Painel>
      ) : (
        <>
          {aba === "decisoes" && (
            <Decisoes
              dados={dados}
              adrAberto={adrAberto}
              adr={adr}
              carregando={carregandoAdr}
              abrir={abrirAdr}
              fechar={() => setAdrAberto(null)}
            />
          )}
          {aba === "arquitetura" && <Arquitetura dados={dados} />}
          {aba === "versoes" && <Versoes dados={dados} />}
          {aba === "historico" && <Historico dados={dados} />}
          {aba === "backlog" && <Backlog dados={dados} />}
          {aba === "roteiro" && <Roteiro dados={dados} />}
          {aba === "pendencias" && <Pendencias dados={dados} />}
          {aba === "procedimentos" && <Procedimentos dados={dados} />}
          {aba === "contas" && <Contas dados={dados} />}
        </>
      )}
    </div>
  );
}

/** Índice da coluna de cada ambiente na tabela de ambientes (pula a primeira, dos nomes). */
function colunasDosAmbientes(dados: Documentacao) {
  return (dados.ambientes?.cabecalho ?? []).map((c, i) => ({ i, nome: simples(c) })).filter((c) => c.i > 0);
}

function Decisoes({
  dados,
  adrAberto,
  adr,
  carregando,
  abrir,
  fechar,
}: {
  dados: Documentacao;
  adrAberto: string | null;
  adr: { titulo: string; blocos: Bloco[] } | null | "erro";
  carregando: boolean;
  abrir: (numero: string) => void;
  fechar: () => void;
}) {
  const t = useTranslations("documentacao");
  const [filtro, setFiltro] = useState("");
  const colunas = colunasDosAmbientes(dados);
  const [coluna, setColuna] = useState<number | undefined>(undefined);
  const f = normalizar(filtro.trim());
  const adrs = f
    ? dados.adrs.filter((a) => normalizar(`${a.numero} ${a.tema} ${a.decisao}`).includes(f))
    : dados.adrs;

  return (
    <div className={`grid gap-4 ${adrAberto ? "lg:grid-cols-[1fr_380px]" : ""}`}>
      <div className="min-w-0 space-y-4">
        <Painel>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted text-xs">{t("decisoes.abrir")}</p>
            <input
              type="search"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              placeholder={t("decisoes.filtrar")}
              aria-label={t("decisoes.filtrar")}
              className="border-border bg-background text-text rounded-md border px-2 py-1 text-xs"
            />
          </div>
          <div className="-mx-1 overflow-x-auto">
            <table className={estiloTabela.tabela}>
              <thead className={estiloTabela.cabecalho}>
                <tr>
                  <th className={estiloTabela.th}>{t("decisoes.colunaNumero")}</th>
                  <th className={estiloTabela.th}>{t("decisoes.colunaTema")}</th>
                  <th className={estiloTabela.th}>{t("decisoes.colunaDecisao")}</th>
                </tr>
              </thead>
              <tbody>
                {adrs.map((a) => (
                  <tr
                    key={a.numero}
                    className={`${estiloTabela.linha} ${estiloTabela.linhaClicavel} ${adrAberto === a.numero ? "bg-primary-soft" : ""}`}
                  >
                    <td className={`${estiloTabela.td} text-muted align-top tabular-nums`}>
                      <button
                        type="button"
                        onClick={() => abrir(a.numero)}
                        className={estiloTabela.linkDaLinha}
                      >
                        {a.numero}
                      </button>
                    </td>
                    <td className={`${estiloTabela.td} text-text align-top font-semibold whitespace-nowrap`}>
                      {a.tema}
                    </td>
                    <td className={`${estiloTabela.td} text-text align-top text-xs`}>
                      <EmLinha texto={a.decisao} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Painel>
        {dados.ambientes && (
          <Painel>
            <h2 className="text-text text-base font-bold">{t("decisoes.porAmbiente")}</h2>
            <p className="text-muted mb-3 text-xs">{t("decisoes.porAmbienteTexto")}</p>
            <Filtros>
              <Rotulo>{t("decisoes.ambiente")}</Rotulo>
              <Chip ativo={coluna === undefined} onClick={() => setColuna(undefined)}>
                {t("todos")}
              </Chip>
              {colunas.map((c) => (
                <Chip key={c.i} ativo={coluna === c.i} onClick={() => setColuna(c.i)}>
                  {c.nome}
                </Chip>
              ))}
            </Filtros>
            <TabelaMd
              cabecalho={dados.ambientes.cabecalho}
              linhas={dados.ambientes.linhas}
              destaque={coluna}
            />
          </Painel>
        )}
      </div>
      {adrAberto && (
        <aside className="bg-background border-border shadow-cartao self-start rounded-[10px] border p-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          <div className="mb-2 flex items-start justify-between gap-2">
            <h2 className="text-text text-base font-bold">
              {adr && adr !== "erro" ? adr.titulo : `ADR-${adrAberto}`}
            </h2>
            <button type="button" onClick={fechar} className="text-primary text-xs font-semibold">
              {t("fechar")}
            </button>
          </div>
          {carregando || adr === null ? (
            <p className="text-muted text-sm">{t("carregando")}</p>
          ) : adr === "erro" ? (
            <p className="text-muted text-sm">{t("decisoes.naoEncontrado")}</p>
          ) : (
            <Markdown blocos={adr.blocos} />
          )}
        </aside>
      )}
    </div>
  );
}

function valorDaLinha(dados: Documentacao, rotulo: RegExp, coluna: number) {
  const linha = dados.ambientes?.linhas.find((l) => rotulo.test(simples(l[0] ?? "")));
  return linha?.[coluna] ?? "";
}

function Caixa({ titulo, valor, destaque = false }: { titulo: string; valor: string; destaque?: boolean }) {
  return (
    <div
      className={`rounded-lg border p-3 ${destaque ? "border-primary bg-primary-soft" : "border-border bg-background"}`}
    >
      <p className="text-muted text-[11px] font-semibold tracking-wider uppercase">{titulo}</p>
      <p className="text-text mt-0.5 text-sm">
        <EmLinha texto={valor || "—"} />
      </p>
    </div>
  );
}

function Arquitetura({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  const colunas = colunasDosAmbientes(dados);
  const padrao = colunas.find((c) => /v0/i.test(c.nome))?.i ?? colunas[0]?.i ?? 1;
  const [coluna, setColuna] = useState(padrao);
  if (!dados.ambientes) return <Painel>{t("vazio")}</Painel>;
  const v = (r: RegExp) => valorDaLinha(dados, r, coluna);
  const linhaDe = (r: RegExp) =>
    simples(dados.ambientes!.linhas.find((l) => r.test(simples(l[0] ?? "")))?.[0] ?? "");
  const pecas = [/^Banco/, /^Arquivos/, /^Chaves/, /^E-mail/];
  return (
    <Painel>
      <Filtros>
        <Rotulo>{t("arquitetura.ambiente")}</Rotulo>
        {colunas.map((c) => (
          <Chip key={c.i} ativo={coluna === c.i} onClick={() => setColuna(c.i)}>
            {c.nome}
          </Chip>
        ))}
      </Filtros>
      <div className="grid gap-4 lg:grid-cols-[180px_1fr_240px]">
        <div className="space-y-2">
          <Caixa titulo={`${t("arquitetura.navegador")} · ${linhaDe(/^Dados/)}`} valor={v(/^Dados/)} />
          <Caixa titulo={linhaDe(/^Console/)} valor={v(/^Console/)} />
          <Caixa titulo={linhaDe(/^Tenant/)} valor={v(/^Tenant/)} />
        </div>
        <div className="border-border space-y-3 rounded-xl border border-dashed p-3">
          <p className="text-muted text-xs font-semibold">{t("arquitetura.brasil")}</p>
          <Caixa titulo={linhaDe(/^Funções/)} valor={v(/^Funções/)} destaque />
          <div className="grid gap-2 sm:grid-cols-2">
            <Caixa titulo={linhaDe(/^Antivírus/)} valor={v(/^Antivírus/)} />
            <Caixa titulo={linhaDe(/^Resumos/)} valor={v(/^Resumos/)} />
            {pecas.map((p) => (
              <Caixa key={p.source} titulo={linhaDe(p)} valor={v(p)} />
            ))}
          </div>
        </div>
        <div className="border-warning space-y-3 rounded-xl border border-dashed p-3">
          <p className="text-muted text-xs font-semibold">{t("arquitetura.fora")}</p>
          <Caixa titulo={linhaDe(/^Tarefas/)} valor={v(/^Tarefas/)} />
          <p className="text-muted text-xs">{t("arquitetura.foraTexto")}</p>
        </div>
      </div>
      <p className="text-muted mt-3 text-xs">{t("arquitetura.legenda")}</p>
    </Painel>
  );
}

function Versoes({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  const v0 = colunasDosAmbientes(dados).find((c) => /v0/i.test(c.nome))?.i;
  const gruposV1 = Object.entries(
    dados.backlog.v1.reduce<Record<string, ItemDoBacklog[]>>((g, i) => ((g[i.grupo] ??= []).push(i), g), {}),
  );
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Painel>
        <h2 className="text-text text-base font-bold">{t("versoes.v0")}</h2>
        <p className="text-muted mb-2 text-xs">{t("versoes.v0Texto")}</p>
        <ul className="divide-border divide-y text-sm">
          {v0 !== undefined &&
            dados.ambientes?.linhas.map((l, n) => (
              <li key={n} className="flex justify-between gap-3 py-1.5">
                <span className="text-muted">{simples(l[0] ?? "")}</span>
                <span className="text-text text-right">
                  <EmLinha texto={l[v0] ?? ""} />
                </span>
              </li>
            ))}
        </ul>
      </Painel>
      <Painel>
        <h2 className="text-text text-base font-bold">{t("versoes.v1")}</h2>
        <p className="text-muted mb-2 text-xs">
          {t("versoes.v1Texto", { quantidade: dados.backlog.v1.length })}
        </p>
        {gruposV1.map(([grupo, itens]) => (
          <div key={grupo} className="mb-2">
            <p className="text-primary mt-2 text-xs font-semibold">{grupo}</p>
            <ul className="divide-border divide-y text-sm">
              {itens.map((i, n) => (
                <li key={n} className="flex justify-between gap-3 py-1.5">
                  <span className="text-text">{i.titulo}</span>
                  <span className="text-muted shrink-0 text-xs">{i.area}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Painel>
      <Painel>
        <h2 className="text-text text-base font-bold">{t("versoes.futura")}</h2>
        <p className="text-muted mb-2 text-xs">
          {t("versoes.futuraTexto", { quantidade: dados.backlog.futura.length })}
        </p>
        <ul className="divide-border divide-y text-sm">
          {dados.backlog.futura.map((i, n) => (
            <li key={n} className="flex justify-between gap-3 py-1.5">
              <span className="text-text">{i.titulo}</span>
              <span className="text-muted shrink-0 text-xs">{i.area}</span>
            </li>
          ))}
        </ul>
      </Painel>
    </div>
  );
}

function Historico({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  const [area, setArea] = useState<string | null>(null);
  const [tudo, setTudo] = useState(false);
  const areas = [...new Set(dados.historico.flatMap((d) => d.itens.map((i) => i.area)))].sort();
  const mais = dados.historico[0]?.data;
  const limite = mais
    ? new Date(new Date(`${mais}T12:00:00`).getTime() - 30 * 86_400_000).toISOString().slice(0, 10)
    : "";
  const dias = dados.historico
    .filter((d) => tudo || d.data >= limite)
    .map((d) => ({ ...d, itens: d.itens.filter((i) => !area || i.area === area) }))
    .filter((d) => d.itens.length);
  const total = dias.reduce((s, d) => s + d.itens.length, 0);
  if (!dados.historico.length) return <Painel>{t("historico.semArquivo")}</Painel>;
  return (
    <Painel>
      <Filtros>
        <Rotulo>{t("historico.area")}</Rotulo>
        <Chip ativo={area === null} onClick={() => setArea(null)}>
          {t("todas")}
        </Chip>
        {areas.map((a) => (
          <Chip key={a} ativo={area === a} onClick={() => setArea(a)}>
            {a}
          </Chip>
        ))}
        <Rotulo>{t("historico.periodo")}</Rotulo>
        <Chip ativo={!tudo} onClick={() => setTudo(false)}>
          {t("historico.ultimos30")}
        </Chip>
        <Chip ativo={tudo} onClick={() => setTudo(true)}>
          {t("historico.tudo")}
        </Chip>
        <span className="text-muted ml-auto">{t("historico.contagem", { quantidade: total })}</span>
      </Filtros>
      <div className="-mx-1 overflow-x-auto">
        <table className={estiloTabela.tabela}>
          <thead className={estiloTabela.cabecalho}>
            <tr>
              <th className={estiloTabela.th}>{t("historico.colunaData")}</th>
              <th className={estiloTabela.th}>{t("historico.colunaArea")}</th>
              <th className={estiloTabela.th}>{t("historico.colunaFuncionalidade")}</th>
            </tr>
          </thead>
          <tbody>
            {dias.flatMap((d) =>
              d.itens.map((i, n) => (
                <tr key={`${d.data}-${n}`} className={estiloTabela.linha}>
                  <td className={`${estiloTabela.td} text-muted align-top whitespace-nowrap tabular-nums`}>
                    {n === 0 ? dataBr(d.data) : ""}
                  </td>
                  <td className={`${estiloTabela.td} text-text align-top font-semibold whitespace-nowrap`}>
                    {i.area}
                  </td>
                  <td className={`${estiloTabela.td} text-text align-top`}>{i.texto}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </Painel>
  );
}

function Backlog({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  const [lista, setLista] = useState<"v1" | "futura">("v1");
  const [esforco, setEsforco] = useState<ItemDoBacklog["esforco"] | "todos">("todos");
  const [area, setArea] = useState("");
  const base = dados.backlog[lista];
  const areas = [...new Set(base.map((i) => i.area.split(",")[0]!.trim()).filter(Boolean))].sort();
  const itens = base.filter(
    (i) => (esforco === "todos" || i.esforco === esforco) && (!area || i.area.split(",")[0]!.trim() === area),
  );
  const rotuloEsforco = (e: ItemDoBacklog["esforco"]) =>
    e === "configuracao" ? t("backlog.configuracao") : (e ?? "—");
  return (
    <Painel>
      <Filtros>
        <Rotulo>{t("backlog.lista")}</Rotulo>
        <Chip ativo={lista === "v1"} onClick={() => (setLista("v1"), setArea(""))}>
          {t("backlog.v1", { quantidade: dados.backlog.v1.length })}
        </Chip>
        <Chip ativo={lista === "futura"} onClick={() => (setLista("futura"), setArea(""))}>
          {t("backlog.futura", { quantidade: dados.backlog.futura.length })}
        </Chip>
        <Rotulo>{t("backlog.esforco")}</Rotulo>
        {(["todos", "configuracao", "P", "M", "G"] as const).map((e) => (
          <Chip key={e} ativo={esforco === e} onClick={() => setEsforco(e)}>
            {e === "todos" ? t("todos") : rotuloEsforco(e)}
          </Chip>
        ))}
        <Rotulo>{t("backlog.area")}</Rotulo>
        <select
          value={area}
          onChange={(e) => setArea(e.target.value)}
          aria-label={t("backlog.area")}
          className="border-border bg-background text-text rounded-md border px-2 py-1 text-xs"
        >
          <option value="">{t("todas")}</option>
          {areas.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <span className="text-muted ml-auto">{t("backlog.contagem", { quantidade: itens.length })}</span>
      </Filtros>
      <div className="-mx-1 overflow-x-auto">
        <table className={estiloTabela.tabela}>
          <thead className={estiloTabela.cabecalho}>
            <tr>
              <th className={estiloTabela.th}>{t("backlog.colunaArea")}</th>
              <th className={estiloTabela.th}>{t("backlog.colunaItem")}</th>
              <th className={estiloTabela.th}>{t("backlog.colunaEsforco")}</th>
            </tr>
          </thead>
          <tbody>
            {itens.map((i, n) => (
              <tr key={n} className={estiloTabela.linha}>
                <td className={`${estiloTabela.td} text-text align-top font-semibold`}>
                  {i.area}
                  {i.referencia && (
                    <span className="text-muted block text-xs font-normal">{i.referencia}</span>
                  )}
                </td>
                <td className={`${estiloTabela.td} align-top`}>
                  <span className="text-text block font-medium">{i.titulo}</span>
                  {i.resto && (
                    <span className="text-muted block text-xs">
                      <EmLinha texto={i.resto} />
                    </span>
                  )}
                </td>
                <td className={`${estiloTabela.td} text-muted align-top whitespace-nowrap`}>
                  {rotuloEsforco(i.esforco)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Painel>
  );
}

function Roteiro({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  const r = dados.roteiro;
  if (!r) return <Painel>{t("roteiro.semArquivo")}</Painel>;
  const feitos = r.blocos.reduce((s, b) => s + b.feitos, 0);
  const total = r.blocos.reduce((s, b) => s + b.total, 0);
  return (
    <Painel>
      {r.aviso && (
        <p className="bg-warning-soft text-warning mb-3 rounded-md px-3 py-2 text-sm">
          <EmLinha texto={r.aviso} />
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-text text-base font-bold">{r.titulo}</h2>
        {total > 0 && <span className="text-muted text-xs">{t("roteiro.progresso", { feitos, total })}</span>}
      </div>
      {r.blocos.length === 0 && <p className="text-muted text-sm">{t("roteiro.semPendencias")}</p>}
      <div className="divide-border border-border divide-y rounded-md border empty:hidden">
        {r.blocos.map((b, n) => (
          <details key={n} className="group px-3 py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
              <span className="text-text text-sm font-semibold">
                <span className="text-muted mr-2 inline-block transition-transform group-open:rotate-90">
                  ▸
                </span>
                {b.titulo}
              </span>
              <Situacao tom={b.total && b.feitos === b.total ? "ok" : "neutra"}>
                {b.total ? t("roteiro.progresso", { feitos: b.feitos, total: b.total }) : "—"}
              </Situacao>
            </summary>
            <div className="text-text pt-2 pb-1 text-sm">
              <ListaMd itens={b.itens} />
            </div>
          </details>
        ))}
      </div>
      <p className="text-muted mt-3 text-xs">{t("roteiro.somenteLeitura", { arquivo: r.arquivo })}</p>
    </Painel>
  );
}

function Pendencias({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao");
  return (
    <div className="space-y-4">
      {dados.pendencias.length === 0 && <Painel>{t("pendencias.nenhuma")}</Painel>}
      {dados.pendencias.map((s) => (
        <Painel key={s.titulo}>
          <h2 className="text-text mb-2 text-base font-bold">{s.titulo}</h2>
          <ul className="divide-border divide-y text-sm">
            {s.abertas.map((i, n) => (
              <li key={n} className="py-2">
                <span className="text-text block font-medium">{i.titulo}</span>
                {i.resto && (
                  <span className="text-muted block text-xs">
                    <EmLinha texto={i.resto} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Painel>
      ))}
      <Painel>
        <h2 className="text-text mb-2 text-base font-bold">{t("pendencias.duvidas")}</h2>
        {dados.backlog.duvidas.length ? (
          <ul className="divide-border divide-y text-sm">
            {dados.backlog.duvidas.map((i, n) => (
              <li key={n} className="text-text py-2">
                {i.titulo}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted text-sm">{t("vazio")}</p>
        )}
      </Painel>
      <Painel>
        <details>
          <summary className="text-text cursor-pointer text-sm font-semibold">
            {t("pendencias.resolvidas", { quantidade: dados.resolvidas.length })}
          </summary>
          <ul className="divide-border mt-2 divide-y text-sm">
            {dados.resolvidas.map((i, n) => (
              <li key={n} className="py-1.5">
                <span className="text-text">{i.titulo}</span>
                {i.resto && (
                  <span className="text-muted block text-xs">
                    <EmLinha texto={i.resto} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      </Painel>
    </div>
  );
}

function Rotinas() {
  const t = useTranslations("documentacao.rotinas");
  const formatar = useFormatter();
  const [rotinas, setRotinas] = useState<SituacaoDaRotina[] | null>(null);
  const [lidaEm, setLidaEm] = useState<Date | null>(null);
  const [lendo, iniciar] = useTransition();
  const ler = () =>
    iniciar(async () => {
      setRotinas(await situacaoDasRotinasAcao());
      setLidaEm(new Date());
    });
  useEffect(ler, []);

  const tom = (s: SituacaoDaRotina["situacao"]) =>
    s === "ok" ? "ok" : s === "atencao" ? "atencao" : s === "falha" ? "falha" : "neutra";
  const detalhe = (r: SituacaoDaRotina): string => {
    if (r.chave === "copia")
      return r.situacao === "naoSeAplica" ? t("detalhes.copiaFora") : (r.detalhe ?? t("detalhes.copiaFalha"));
    if (r.chave === "restauracao") return r.detalhe ?? t("detalhes.restauracaoNunca");
    if (r.chave === "antivirus")
      return r.situacao === "naoSeAplica"
        ? t("detalhes.antivirusSimulado")
        : r.situacao === "falha"
          ? t("detalhes.antivirusFalha")
          : (r.detalhe ?? "");
    if (r.chave === "atualizacoes") return t("detalhes.atualizacoes");
    if (r.chave === "certificados")
      return r.situacao === "naoSeAplica"
        ? t("detalhes.certificadosLocal")
        : r.detalhe
          ? t("detalhes.certificados", { dias: r.detalhe })
          : t("detalhes.certificadosFalha");
    if (r.chave === "backupLocal")
      return r.situacao === "naoSeAplica"
        ? t("detalhes.backupLocalFora")
        : r.detalhe
          ? r.detalhe
          : t("detalhes.backupLocalFalha");
    return t("detalhes.disponibilidade");
  };

  return (
    <Painel>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-text text-base font-bold">
          {t("titulo")}
          {lidaEm && (
            <span className="text-muted ml-2 text-xs font-normal">
              {t("atualizado", { hora: formatar.dateTime(lidaEm, { timeStyle: "short" }) })}
            </span>
          )}
        </h2>
        <button type="button" onClick={ler} disabled={lendo} className="text-primary text-xs font-semibold">
          {lendo ? "…" : t("atualizar")}
        </button>
      </div>
      <div className="-mx-1 overflow-x-auto">
        <table className={estiloTabela.tabela}>
          <thead className={estiloTabela.cabecalho}>
            <tr>
              <th className={estiloTabela.th}>{t("colunaRotina")}</th>
              <th className={estiloTabela.th}>{t("colunaUltima")}</th>
              <th className={estiloTabela.th}>{t("colunaSituacao")}</th>
              <th className={estiloTabela.th}>{t("colunaFrequencia")}</th>
            </tr>
          </thead>
          <tbody>
            {(rotinas ?? []).map((r) => (
              <tr key={r.chave} className={estiloTabela.linha}>
                <td className={`${estiloTabela.td} text-text font-semibold`}>{t(`nomes.${r.chave}`)}</td>
                <td className={`${estiloTabela.td} text-muted text-xs`}>
                  {r.ultima && (
                    <span className="text-text block tabular-nums">
                      {formatar.dateTime(new Date(r.ultima), { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  )}
                  {detalhe(r)}
                </td>
                <td className={estiloTabela.td}>
                  <Situacao tom={tom(r.situacao)}>{t(`situacoes.${r.situacao}`)}</Situacao>
                </td>
                <td className={`${estiloTabela.td} text-muted text-xs`}>{t(`frequencias.${r.chave}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rotinas && <p className="text-muted px-1 py-3 text-sm">…</p>}
      </div>
    </Painel>
  );
}

function Procedimentos({ dados }: { dados: Documentacao }) {
  return (
    <div className="space-y-4">
      <Rotinas />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {dados.procedimentos.map((p) => (
          <Painel key={p.titulo}>
            <h2 className="text-text mb-1 text-base font-bold">{p.titulo}</h2>
            <Markdown blocos={p.blocos} />
          </Painel>
        ))}
      </div>
    </div>
  );
}

function Contas({ dados }: { dados: Documentacao }) {
  const t = useTranslations("documentacao.contas");
  if (dados.contas.length === 0) return <p className="text-text-muted text-sm">{t("vazio")}</p>;
  return (
    <div className="space-y-4">
      <p className="text-text-muted max-w-3xl text-sm">{t("intro")}</p>
      <div className="grid gap-4 xl:grid-cols-2">
        {dados.contas.map((p) => (
          <Painel key={p.titulo}>
            <h2 className="text-text mb-1 text-base font-bold">{p.titulo}</h2>
            <Markdown blocos={p.blocos} />
          </Painel>
        ))}
      </div>
    </div>
  );
}

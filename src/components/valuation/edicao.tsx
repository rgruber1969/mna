"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  aprovarValuationAcao,
  criarValuationAcao,
  definirAcessoDoValuationAcao,
  excluirValuationAcao,
  gravarVersaoDoValuationAcao,
  salvarPesosDoValuationAcao,
  salvarValuationAcao,
  taxaLivreDeRiscoAcao,
  importarPlanilhaDoValuationAcao,
  planilhaDoValuationAcao,
} from "@/app/acoes/valuations";
import { comConfirmacao } from "@/components/acesso/confirmacao-recente";
import { Janela } from "@/components/ui/janela";
import { Aviso } from "@/components/ui/basicos";
import { BotaoDeIcone } from "@/components/ui/icone-de-acao";
import { CampoDeValor } from "@/components/ui/campo-de-valor";
import { lerNumero } from "@/config/ofertas";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import {
  TIPOS_DE_PREMIO,
  sugestaoParaOWacc,
  type ReferenciaDeMercado,
  type SugestoesDoWacc,
  type TipoDeReferencia,
} from "@/config/referencias-de-mercado";
import {
  ABAS_DE_PREENCHIMENTO,
  METODOS,
  type AbaDePreenchimento,
  type DadosDoValuation,
  type Metodo,
} from "@/config/valuation";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";
const botao =
  "bg-primary text-primary-foreground rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60";
const botaoSec =
  "border-border text-text hover:border-primary rounded-full border px-4 py-2 text-sm font-medium";

function Rotulo({ texto, children, largo = false }: { texto: string; children: ReactNode; largo?: boolean }) {
  return (
    <label className={`block ${largo ? "sm:col-span-2" : ""}`}>
      <span className="text-muted mb-1 block text-xs font-medium">{texto}</span>
      {children}
    </label>
  );
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="border-border mb-6 rounded-xl border p-4">
      <legend className="text-text px-2 text-sm font-semibold">{titulo}</legend>
      {children}
    </fieldset>
  );
}

/** Número digitado (aceita vírgula); vazio vira 0. */
const lerN = (v: string) => Number(lerNumero(v) ?? 0) || 0;

/** Campo de número simples (taxas, múltiplos, anos). */
function Numero({ valor, mudar, rotulo }: { valor: number; mudar: (n: number) => void; rotulo: string }) {
  const [texto, setTexto] = useState(String(valor).replace(".", ","));
  return (
    <input
      inputMode="decimal"
      aria-label={rotulo}
      value={texto}
      onChange={(e) => {
        setTexto(e.target.value);
        mudar(lerN(e.target.value));
      }}
      className={`${campo} text-right tabular-nums`}
    />
  );
}

/** Campo em reais com máscara (guarda número). */
function Reais({ valor, mudar, rotulo }: { valor: number; mudar: (n: number) => void; rotulo: string }) {
  const [texto, setTexto] = useState(valor ? valor.toFixed(2) : "");
  return (
    <CampoDeValor
      aria-label={rotulo}
      valor={texto}
      mudar={(v) => {
        setTexto(v);
        mudar(lerN(v));
      }}
    />
  );
}

/**
 * Sugestões da tabela de referência da RGRUBER para o WACC (beta do setor e
 * prêmios), cada uma com fonte e data; "Usar" copia o número para o campo e
 * quem monta pode mudar depois.
 */
function ReferenciasDoWacc({
  referencias,
  setor,
  mudarSetor,
  usar,
}: {
  referencias: SugestoesDoWacc;
  setor: string | null;
  mudarSetor: (id: string) => void;
  usar: (parcial: Partial<NonNullable<DadosDoValuation["waccComponentes"]>>) => void;
}) {
  const t = useTranslations("valuation.edicao.referencias");
  const tc = useTranslations("valuation.edicao.componentes");
  const beta = referencias.betas.find((b) => b.id === setor) ?? null;
  const linhas: [TipoDeReferencia, ReferenciaDeMercado | null | undefined][] = [
    ["beta", beta],
    ...TIPOS_DE_PREMIO.map(
      (p) => [p, referencias.premios[p]] as [TipoDeReferencia, ReferenciaDeMercado | undefined],
    ),
  ];
  if (!referencias.betas.length && !TIPOS_DE_PREMIO.some((p) => referencias.premios[p])) return null;
  return (
    <div className="border-border mb-4 rounded-lg border border-dashed p-3 text-xs">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-text text-sm font-medium">{t("titulo")}</span>
        {referencias.betas.length > 0 && (
          <label className="text-muted flex items-center gap-2">
            {t("setor")}
            <select
              value={setor ?? ""}
              onChange={(e) => mudarSetor(e.target.value)}
              className="border-border bg-background text-text rounded-md border px-2 py-1 text-xs"
            >
              {referencias.betas.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.setor}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => usar(sugestaoParaOWacc(referencias, setor))}
          className="border-primary text-primary hover:bg-primary-soft ml-auto rounded-full border px-3 py-1 font-semibold"
        >
          {t("usarTodas")}
        </button>
      </div>
      <ul className="divide-border divide-y">
        {linhas.map(([campo, r]) =>
          r ? (
            <li key={campo} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <span>
                <span className="text-text font-medium">
                  {tc(campo)}: {r.valor.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}
                </span>{" "}
                <span className="text-muted">
                  {t("fonteEData", { fonte: r.fonte, data: r.data.split("-").reverse().join("/") })}
                </span>
                {r.exemplo && <span className="text-warning ml-2 font-semibold">{t("exemplo")}</span>}
              </span>
              <button
                type="button"
                onClick={() => usar({ [campo]: r.valor })}
                className="text-primary font-medium"
              >
                {t("usar")}
              </button>
            </li>
          ) : null,
        )}
      </ul>
      <p className="text-muted mt-2">{t("ajuda")}</p>
    </div>
  );
}

/** Editor dos números do valuation (todos os métodos e as partes da V2). */
export function EditorDoValuation({
  id,
  inicial,
  referencias,
}: {
  id: string;
  inicial: DadosDoValuation;
  /** Tabela de referência da RGRUBER (beta por setor e prêmios), sugerida no WACC. */
  referencias?: SugestoesDoWacc;
}) {
  const t = useTranslations("valuation.edicao");
  const tm = useTranslations("valuation.metodos");
  const ta = useTranslations("valuation.edicao.abas");
  const router = useRouter();
  const [d, setD] = useState<DadosDoValuation>(inicial);
  const [pendente, iniciar] = useTransition();
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const muda = (parcial: Partial<DadosDoValuation>) => setD((x) => ({ ...x, ...parcial }));
  const wc = d.waccComponentes!;
  // Taxa livre de risco sugerida pelo Banco Central (Selic meta); quem monta pode mudar.
  const [buscandoRf, iniciarRf] = useTransition();
  const [rf, setRf] = useState<{ texto?: string; erro?: string } | null>(null);
  // Valor trazido de fora (Banco Central ou tabela de referência) remonta os campos do WACC.
  const [versaoDoWacc, setVersaoDoWacc] = useState(0);
  const [setorDoBeta, setSetorDoBeta] = useState<string | null>(referencias?.betas[0]?.id ?? null);
  const usarReferencias = (parcial: Partial<typeof wc>) => {
    muda({ waccComponentes: { ...wc, ...parcial } });
    setVersaoDoWacc((n) => n + 1);
  };
  const co = d.comprador!;
  const somaPesos = METODOS.reduce((s, m) => s + d.pesos[m], 0);
  // Importar a planilha troca os números de uma vez: a "versão" remonta os campos.
  const [versaoDosCampos, setVersaoDosCampos] = useState(0);
  async function baixarModelo() {
    const base64 = await planilhaDoValuationAcao(id);
    if (!base64) return;
    const url = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "valuation-modelo.xlsx";
    a.click();
    URL.revokeObjectURL(url);
  }

  // Uma aba por parte do preenchimento; os métodos na ordem de METODOS (começa pelo fluxo de caixa).
  const paineis: Record<AbaDePreenchimento, ReactNode> = {
    dados: (
      <>
        <Secao titulo={t("gerais")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Rotulo texto={t("titulo")}>
              <input value={d.titulo} onChange={(e) => muda({ titulo: e.target.value })} className={campo} />
            </Rotulo>
            <Rotulo texto={t("empresa")}>
              <input
                value={d.empresa}
                onChange={(e) => muda({ empresa: e.target.value })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("dataBase")}>
              <input
                type="date"
                value={d.dataBase}
                onChange={(e) => muda({ dataBase: e.target.value })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("regime")}>
              <input
                value={d.regimeTributario}
                onChange={(e) => muda({ regimeTributario: e.target.value })}
                className={campo}
              />
            </Rotulo>
          </div>
        </Secao>
        <Secao titulo={t("dre")}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-muted text-xs">
                <tr>
                  <th className="py-2 text-left">{t("ano")}</th>
                  <th className="py-2">{t("receita")}</th>
                  <th className="py-2">{t("ebitda")}</th>
                  <th className="py-2">{t("lucro")}</th>
                </tr>
              </thead>
              <tbody>
                {d.dre.map((linha, i) => {
                  const mudaLinha = (p: Partial<typeof linha>) =>
                    muda({ dre: d.dre.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                  return (
                    <tr key={i}>
                      <td className="w-24 py-1 pr-2">
                        <Numero valor={linha.ano} mudar={(ano) => mudaLinha({ ano })} rotulo={t("ano")} />
                      </td>
                      <td className="py-1 pr-2">
                        <Reais
                          valor={linha.receita}
                          mudar={(receita) => mudaLinha({ receita })}
                          rotulo={`${t("receita")} ${linha.ano}`}
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <Reais
                          valor={linha.ebitda}
                          mudar={(ebitda) => mudaLinha({ ebitda })}
                          rotulo={`${t("ebitda")} ${linha.ano}`}
                        />
                      </td>
                      <td className="py-1">
                        <Reais
                          valor={linha.lucroLiquido}
                          mudar={(lucroLiquido) => mudaLinha({ lucroLiquido })}
                          rotulo={`${t("lucro")} ${linha.ano}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Secao>
      </>
    ),
    dcf: (
      <>
        <Secao titulo={t("projecao")}>
          <div className="grid gap-4 sm:grid-cols-5">
            {d.projecao.map((p, i) => (
              <div key={i} className="space-y-2">
                <p className="text-text text-sm font-semibold">{p.ano}</p>
                <Rotulo texto={t("crescimento")}>
                  <Numero
                    valor={p.crescimento}
                    mudar={(crescimento) =>
                      muda({ projecao: d.projecao.map((x, j) => (j === i ? { ...x, crescimento } : x)) })
                    }
                    rotulo={`${t("crescimento")} ${p.ano}`}
                  />
                </Rotulo>
                <Rotulo texto={t("margem")}>
                  <Numero
                    valor={p.margemEbitda}
                    mudar={(margemEbitda) =>
                      muda({ projecao: d.projecao.map((x, j) => (j === i ? { ...x, margemEbitda } : x)) })
                    }
                    rotulo={`${t("margem")} ${p.ano}`}
                  />
                </Rotulo>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Rotulo texto={t("conversao")}>
              <Numero
                valor={d.conversaoDeCaixa}
                mudar={(conversaoDeCaixa) => muda({ conversaoDeCaixa })}
                rotulo={t("conversao")}
              />
            </Rotulo>
            <Rotulo texto={t("perpetuidade")}>
              <Numero
                valor={d.crescimentoPerpetuo}
                mudar={(crescimentoPerpetuo) => muda({ crescimentoPerpetuo })}
                rotulo={t("perpetuidade")}
              />
            </Rotulo>
            <Rotulo texto={t("waccDigitado")}>
              <Numero valor={d.wacc} mudar={(wacc) => muda({ wacc })} rotulo={t("waccDigitado")} />
            </Rotulo>
          </div>
        </Secao>
        <Secao titulo={t("wacc")}>
          <label className="text-text mb-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={wc.usar}
              onChange={(e) => muda({ waccComponentes: { ...wc, usar: e.target.checked } })}
            />
            {t("usarComponentes")}
          </label>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={buscandoRf}
              onClick={() =>
                iniciarRf(async () => {
                  const r = await taxaLivreDeRiscoAcao();
                  if (r.erro || !r.taxa) return setRf({ erro: r.erro ?? "" });
                  usarReferencias({ taxaLivreDeRisco: r.taxa.valor });
                  setRf({
                    texto: t("rfBuscada", {
                      valor: String(r.taxa.valor).replace(".", ","),
                      data: r.taxa.data.split("-").reverse().join("/"),
                    }),
                  });
                })
              }
              className="border-primary text-primary hover:bg-primary-soft rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-60"
            >
              {buscandoRf ? t("buscandoRf") : t("buscarRf")}
            </button>
            {rf?.texto && <span className="text-muted text-xs">{rf.texto}</span>}
            {rf?.erro && <span className="text-danger text-xs">{rf.erro}</span>}
          </div>
          {referencias && (
            <ReferenciasDoWacc
              referencias={referencias}
              setor={setorDoBeta}
              mudarSetor={setSetorDoBeta}
              usar={usarReferencias}
            />
          )}
          <div className="grid gap-4 sm:grid-cols-4">
            {(
              [
                "taxaLivreDeRisco",
                "beta",
                "premioDeMercado",
                "riscoPais",
                "premioEspecifico",
                "custoDaDivida",
                "aliquota",
                "pesoDaDivida",
              ] as const
            ).map((k) => (
              <Rotulo key={k} texto={t(`componentes.${k}`)}>
                <Numero
                  key={`${k}-${versaoDoWacc}`}
                  valor={wc[k]}
                  mudar={(n) => muda({ waccComponentes: { ...wc, [k]: n } })}
                  rotulo={t(`componentes.${k}`)}
                />
              </Rotulo>
            ))}
          </div>
          <p className="text-muted mt-3 text-xs">{t("waccAjuda")}</p>
        </Secao>
      </>
    ),
    multiplos: (
      <>
        <Secao titulo={t("metodoMultiplos")}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Rotulo texto={t("evEbitda")}>
              <Numero
                valor={d.multiplos.evEbitda}
                mudar={(evEbitda) => muda({ multiplos: { ...d.multiplos, evEbitda } })}
                rotulo={t("evEbitda")}
              />
            </Rotulo>
            <Rotulo texto={t("evReceita")}>
              <Numero
                valor={d.multiplos.evReceita}
                mudar={(evReceita) => muda({ multiplos: { ...d.multiplos, evReceita } })}
                rotulo={t("evReceita")}
              />
            </Rotulo>
            <Rotulo texto={t("evArr")}>
              <Numero
                valor={d.multiplos.evArr}
                mudar={(evArr) => muda({ multiplos: { ...d.multiplos, evArr } })}
                rotulo={t("evArr")}
              />
            </Rotulo>
            <Rotulo texto={t("arr")}>
              <Reais
                valor={d.receitaRecorrenteAnual}
                mudar={(receitaRecorrenteAnual) => muda({ receitaRecorrenteAnual })}
                rotulo={t("arr")}
              />
            </Rotulo>
          </div>
        </Secao>
      </>
    ),
    transacoes: (
      <>
        <Secao titulo={t("metodoTransacoes")}>
          {d.transacoes.map((x, i) => (
            <div key={i} className="mb-2 grid grid-cols-[1fr_96px_96px_auto] items-center gap-2">
              <input
                aria-label={t("alvo")}
                placeholder={t("alvo")}
                value={x.alvo}
                onChange={(e) =>
                  muda({
                    transacoes: d.transacoes.map((y, j) => (j === i ? { ...y, alvo: e.target.value } : y)),
                  })
                }
                className={campo}
              />
              <Numero
                valor={x.ano}
                mudar={(ano) =>
                  muda({ transacoes: d.transacoes.map((y, j) => (j === i ? { ...y, ano } : y)) })
                }
                rotulo={t("ano")}
              />
              <Numero
                valor={x.evEbitda}
                mudar={(evEbitda) =>
                  muda({ transacoes: d.transacoes.map((y, j) => (j === i ? { ...y, evEbitda } : y)) })
                }
                rotulo={t("evEbitda")}
              />
              <button
                type="button"
                onClick={() => muda({ transacoes: d.transacoes.filter((_, j) => j !== i) })}
                className="text-danger text-xs"
              >
                {t("remover")}
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              muda({
                transacoes: [...d.transacoes, { alvo: "", ano: new Date().getFullYear(), evEbitda: 0 }],
              })
            }
            className="text-primary text-sm font-medium"
          >
            + {t("adicionarTransacao")}
          </button>
          <p className="text-muted mt-3 text-xs">{t("transacoesAjuda")}</p>
        </Secao>
      </>
    ),
    patrimonial: (
      <>
        <Secao titulo={t("metodoPatrimonial")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Rotulo texto={t("patrimonial")}>
              <Reais
                valor={d.patrimonioLiquidoAjustado}
                mudar={(patrimonioLiquidoAjustado) => muda({ patrimonioLiquidoAjustado })}
                rotulo={t("patrimonial")}
              />
            </Rotulo>
          </div>
          <p className="text-muted mt-3 text-xs">{t("patrimonialAjuda")}</p>
        </Secao>
      </>
    ),
    regraDeBolso: (
      <>
        <Secao titulo={t("metodoRegraDeBolso")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Rotulo texto={t("regraDeBolso")}>
              <Numero
                valor={d.regraDeBolso}
                mudar={(regraDeBolso) => muda({ regraDeBolso })}
                rotulo={t("regraDeBolso")}
              />
            </Rotulo>
          </div>
          <p className="text-muted mt-3 text-xs">{t("regraDeBolsoAjuda")}</p>
        </Secao>
      </>
    ),
    ajustes: (
      <>
        <Secao titulo={t("ponte")}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Rotulo texto={t("dividaLiquida")}>
              <Reais
                valor={d.dividaLiquida}
                mudar={(dividaLiquida) => muda({ dividaLiquida })}
                rotulo={t("dividaLiquida")}
              />
            </Rotulo>
            <Rotulo texto={t("contingencias")}>
              <Reais
                valor={d.contingencias}
                mudar={(contingencias) => muda({ contingencias })}
                rotulo={t("contingencias")}
              />
            </Rotulo>
            <Rotulo texto={t("capitalDeGiro")}>
              <Numero
                valor={d.ajusteCapitalDeGiro ?? 0}
                mudar={(ajusteCapitalDeGiro) => muda({ ajusteCapitalDeGiro })}
                rotulo={t("capitalDeGiro")}
              />
            </Rotulo>
          </div>
          <p className="text-muted mt-3 text-xs">{t("ponteAjuda")}</p>
        </Secao>
      </>
    ),
    pesos: (
      <>
        <Secao titulo={t("pesosECenarios")}>
          <div className="grid gap-4 sm:grid-cols-5">
            {METODOS.map((m) => (
              <Rotulo key={m} texto={tm(m)}>
                <Numero
                  valor={d.pesos[m]}
                  mudar={(n) => muda({ pesos: { ...d.pesos, [m]: n } })}
                  rotulo={tm(m)}
                />
              </Rotulo>
            ))}
          </div>
          <p
            className={`mt-2 text-xs ${Math.abs(somaPesos - 100) > 0.01 ? "text-danger font-medium" : "text-muted"}`}
          >
            {t("somaPesos", { soma: somaPesos })}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {(["pessimista", "otimista"] as const).map((c) => (
              <div key={c} className="grid grid-cols-2 gap-2">
                <Rotulo texto={t(`cenario.${c}Crescimento`)}>
                  <Numero
                    valor={d.cenarios[c].crescimento}
                    mudar={(crescimento) =>
                      muda({ cenarios: { ...d.cenarios, [c]: { ...d.cenarios[c], crescimento } } })
                    }
                    rotulo={t(`cenario.${c}Crescimento`)}
                  />
                </Rotulo>
                <Rotulo texto={t(`cenario.${c}Margem`)}>
                  <Numero
                    valor={d.cenarios[c].margem}
                    mudar={(margem) =>
                      muda({ cenarios: { ...d.cenarios, [c]: { ...d.cenarios[c], margem } } })
                    }
                    rotulo={t(`cenario.${c}Margem`)}
                  />
                </Rotulo>
              </div>
            ))}
          </div>
        </Secao>
      </>
    ),
    faixa: (
      <>
        <Secao titulo={t("faixaETese")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Rotulo texto={t("minimo")}>
              <Reais
                valor={d.faixa.minimo}
                mudar={(minimo) => muda({ faixa: { ...d.faixa, minimo } })}
                rotulo={t("minimo")}
              />
            </Rotulo>
            <Rotulo texto={t("maximo")}>
              <Reais
                valor={d.faixa.maximo}
                mudar={(maximo) => muda({ faixa: { ...d.faixa, maximo } })}
                rotulo={t("maximo")}
              />
            </Rotulo>
            <Rotulo texto={t("setor")}>
              <input
                value={d.tese.setor}
                onChange={(e) => muda({ tese: { ...d.tese, setor: e.target.value } })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("teseEbitda")}>
              <input
                value={d.tese.ebitda}
                onChange={(e) => muda({ tese: { ...d.tese, ebitda: e.target.value } })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("teseFaturamento")}>
              <input
                value={d.tese.faturamento}
                onChange={(e) => muda({ tese: { ...d.tese, faturamento: e.target.value } })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("fontes")}>
              <textarea
                rows={2}
                value={d.tese.fontes.join("\n")}
                onChange={(e) =>
                  muda({
                    tese: {
                      ...d.tese,
                      fontes: e.target.value
                        .split("\n")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    },
                  })
                }
                className={campo}
              />
            </Rotulo>
          </div>
        </Secao>
      </>
    ),
    vendedoras: (
      <>
        <Secao titulo={t("rateio")}>
          {d.vendedoras.map((x, i) => (
            <div key={i} className="mb-2 grid grid-cols-[1fr_96px_auto] items-center gap-2">
              <input
                aria-label={t("vendedora")}
                placeholder={t("vendedora")}
                value={x.nome}
                onChange={(e) =>
                  muda({
                    vendedoras: d.vendedoras.map((y, j) => (j === i ? { ...y, nome: e.target.value } : y)),
                  })
                }
                className={campo}
              />
              <Numero
                valor={x.percentual}
                mudar={(percentual) =>
                  muda({ vendedoras: d.vendedoras.map((y, j) => (j === i ? { ...y, percentual } : y)) })
                }
                rotulo={t("percentual")}
              />
              <button
                type="button"
                onClick={() => muda({ vendedoras: d.vendedoras.filter((_, j) => j !== i) })}
                className="text-danger text-xs"
              >
                {t("remover")}
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => muda({ vendedoras: [...d.vendedoras, { nome: "", percentual: 0 }] })}
            className="text-primary text-sm font-medium"
          >
            + {t("adicionarVendedora")}
          </button>
          <Rotulo texto={t("criterio")}>
            <input
              value={d.criterioRateio}
              onChange={(e) => muda({ criterioRateio: e.target.value })}
              className={`${campo} mt-2`}
            />
          </Rotulo>
        </Secao>
      </>
    ),
    visaoDoComprador: (
      <>
        <Secao titulo={t("comprador")}>
          <label className="text-text mb-3 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={co.ativo}
              onChange={(e) => muda({ comprador: { ...co, ativo: e.target.checked } })}
            />
            {t("usarComprador")}
          </label>
          <div className="grid gap-4 sm:grid-cols-4">
            <Rotulo texto={t("compradorCampos.sinergiasAnuais")}>
              <Reais
                valor={co.sinergiasAnuais}
                mudar={(sinergiasAnuais) => muda({ comprador: { ...co, sinergiasAnuais } })}
                rotulo={t("compradorCampos.sinergiasAnuais")}
              />
            </Rotulo>
            <Rotulo texto={t("compradorCampos.custosDeIntegracao")}>
              <Reais
                valor={co.custosDeIntegracao}
                mudar={(custosDeIntegracao) => muda({ comprador: { ...co, custosDeIntegracao } })}
                rotulo={t("compradorCampos.custosDeIntegracao")}
              />
            </Rotulo>
            {(
              [
                "anosDeSinergia",
                "tirAlvo",
                "prazoDeRetorno",
                "capitalProprio",
                "custoDoFinanciamento",
              ] as const
            ).map((k) => (
              <Rotulo key={k} texto={t(`compradorCampos.${k}`)}>
                <Numero
                  valor={co[k]}
                  mudar={(n) => muda({ comprador: { ...co, [k]: n } })}
                  rotulo={t(`compradorCampos.${k}`)}
                />
              </Rotulo>
            ))}
          </div>
        </Secao>
      </>
    ),
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        iniciar(async () => {
          const r = await salvarValuationAcao(id, d);
          if (r.erro) return setMsg({ tipo: "erro", texto: r.erro });
          setMsg({ tipo: "ok", texto: t("salvo") });
          router.refresh();
        });
      }}
    >
      {msg && <Aviso tipo={msg.tipo === "ok" ? "ok" : undefined}>{msg.texto}</Aviso>}
      <div className="border-border mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 text-sm">
        <span className="text-text font-medium">{t("planilha")}</span>
        <button type="button" onClick={baixarModelo} className="text-primary font-medium">
          {t("baixarModelo")}
        </button>
        <label className="text-primary cursor-pointer font-medium">
          {t("importarPlanilha")}
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            onChange={(e) => {
              const arquivo = e.target.files?.[0];
              e.target.value = "";
              if (!arquivo) return;
              const fd = new FormData();
              fd.set("arquivo", arquivo);
              iniciar(async () => {
                const r = await importarPlanilhaDoValuationAcao(id, fd);
                if (r.erro || !r.dados) return setMsg({ tipo: "erro", texto: r.erro ?? "" });
                setD(r.dados);
                setVersaoDosCampos((n) => n + 1);
                setMsg({ tipo: "ok", texto: t("planilhaImportada") });
              });
            }}
          />
        </label>
        <span className="text-muted text-xs">{t("planilhaAjuda")}</span>
      </div>
      <div key={versaoDosCampos}>
        <Abas
          parametro="secao"
          vertical
          abas={ABAS_DE_PREENCHIMENTO.map((id) => ({
            id,
            rotulo: (METODOS as readonly string[]).includes(id)
              ? `${tm(id as Metodo)} (${d.pesos[id as Metodo]}%)`
              : ta(id as Exclude<AbaDePreenchimento, Metodo>),
            grupo: (METODOS as readonly string[]).includes(id)
              ? ta("grupoMetodos")
              : id === "dados"
                ? ta("grupoBase")
                : ta("grupoResultado"),
          }))}
        >
          {ABAS_DE_PREENCHIMENTO.map((id) => (
            <PainelDeAba key={id} id={id}>
              {paineis[id]}
            </PainelDeAba>
          ))}
        </Abas>
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={pendente} className={botao}>
          {pendente ? t("salvando") : t("salvar")}
        </button>
      </div>
    </form>
  );
}

/** Botão "Novo valuation" (título, empresa e negócio opcional). */
export function NovoValuation({ negocios }: { negocios: { id: string; nome: string }[] }) {
  const t = useTranslations("valuation.edicao");
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [v, setV] = useState({ titulo: "", empresa: "", dealId: "" });
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="bg-cta text-cta-foreground rounded-md px-3 py-1.5 text-sm font-semibold"
      >
        {t("novo")}
      </button>
      {aberto && (
        <Janela
          titulo={t("novo")}
          rotuloFechar={t("fechar")}
          fechar={() => setAberto(false)}
          largura="max-w-lg"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              iniciar(async () => {
                const r = await criarValuationAcao(v);
                if (r.erro) return setErro(r.erro);
                router.push(`/valuations/${r.id}?aba=editar`);
              });
            }}
            className="space-y-3"
          >
            {erro && <Aviso>{erro}</Aviso>}
            <Rotulo texto={t("titulo")}>
              <input
                required
                value={v.titulo}
                onChange={(e) => setV({ ...v, titulo: e.target.value })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("empresa")}>
              <input
                required
                value={v.empresa}
                onChange={(e) => setV({ ...v, empresa: e.target.value })}
                className={campo}
              />
            </Rotulo>
            <Rotulo texto={t("negocioOpcional")}>
              <select
                value={v.dealId}
                onChange={(e) => setV({ ...v, dealId: e.target.value })}
                className={campo}
              >
                <option value="">{t("avulso")}</option>
                {negocios.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.nome}
                  </option>
                ))}
              </select>
            </Rotulo>
            <p className="text-muted text-xs">{t("novoAjuda")}</p>
            <div className="flex justify-end">
              <button type="submit" disabled={pendente} className={botao}>
                {pendente ? t("criando") : t("criar")}
              </button>
            </div>
          </form>
        </Janela>
      )}
    </>
  );
}

/** Versões (gravar e aprovar) e quem vê (só quem criou define). Remover fica no cabeçalho (RemoverValuation). */
export function VersoesEAcesso({
  id,
  podeEditar,
  podeDefinirAcesso,
  acesso,
  opcoes,
}: {
  id: string;
  podeEditar: boolean;
  podeDefinirAcesso: boolean;
  acesso: { usuarios: string[]; perfis: string[] };
  opcoes: { usuarios: { id: string; nome: string }[]; perfis: { id: string; nome: string }[] };
}) {
  const t = useTranslations("valuation.edicao");
  const router = useRouter();
  const [comentario, setComentario] = useState("");
  const [lista, setLista] = useState(acesso);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  const executar = (fn: () => Promise<{ erro?: string }>, ok: string, depois?: () => void) =>
    iniciar(async () => {
      const r = await fn();
      if (r.erro) return setMsg({ tipo: "erro", texto: r.erro });
      setMsg({ tipo: "ok", texto: ok });
      depois?.();
      router.refresh();
    });
  const alternar = (k: "usuarios" | "perfis", valor: string) =>
    setLista((l) => ({
      ...l,
      [k]: l[k].includes(valor) ? l[k].filter((x) => x !== valor) : [...l[k], valor],
    }));
  return (
    <div className="space-y-6">
      {msg && <Aviso tipo={msg.tipo === "ok" ? "ok" : undefined}>{msg.texto}</Aviso>}
      {podeEditar && (
        <Secao titulo={t("versoes")}>
          <p className="text-muted mb-2 text-xs">{t("versoesAjuda")}</p>
          <textarea
            rows={2}
            placeholder={t("comentarioDaVersao")}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            className={campo}
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pendente}
              onClick={() =>
                executar(
                  () => gravarVersaoDoValuationAcao(id, comentario),
                  t("versaoGravada"),
                  () => setComentario(""),
                )
              }
              className={botao}
            >
              {t("gravarVersao")}
            </button>
            <button
              type="button"
              disabled={pendente}
              onClick={() => executar(() => aprovarValuationAcao(id), t("aprovado"))}
              className={botaoSec}
            >
              {t("aprovar")}
            </button>
          </div>
        </Secao>
      )}
      {podeDefinirAcesso && (
        <Secao titulo={t("quemVe")}>
          <p className="text-muted mb-3 text-xs">{t("quemVeAjuda")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-text mb-1 text-sm font-medium">{t("pessoas")}</p>
              {opcoes.usuarios.map((u) => (
                <label key={u.id} className="text-text flex items-center gap-2 py-0.5 text-sm">
                  <input
                    type="checkbox"
                    checked={lista.usuarios.includes(u.id)}
                    onChange={() => alternar("usuarios", u.id)}
                  />
                  {u.nome}
                </label>
              ))}
            </div>
            <div>
              <p className="text-text mb-1 text-sm font-medium">{t("perfis")}</p>
              {opcoes.perfis.map((p) => (
                <label key={p.id} className="text-text flex items-center gap-2 py-0.5 text-sm">
                  <input
                    type="checkbox"
                    checked={lista.perfis.includes(p.id)}
                    onChange={() => alternar("perfis", p.id)}
                  />
                  {p.nome}
                </label>
              ))}
            </div>
          </div>
          <button
            type="button"
            disabled={pendente}
            onClick={() => executar(() => definirAcessoDoValuationAcao(id, lista), t("acessoSalvo"))}
            className={`${botao} mt-3`}
          >
            {t("salvarAcesso")}
          </button>
        </Secao>
      )}
    </div>
  );
}

/**
 * Pesos dos métodos direto na aba Métodos e ponderação (quem pode editar o
 * valuation). A soma precisa ser 100% (conferida aqui e no serviço); método
 * com peso 0% fica fora do comparativo.
 */
export function EditorDePesos({ id, inicial }: { id: string; inicial: Record<Metodo, number> }) {
  const t = useTranslations("valuation.edicao");
  const tm = useTranslations("valuation.metodos");
  const router = useRouter();
  const [pesos, setPesos] = useState(inicial);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  const soma = Math.round(METODOS.reduce((s, m) => s + pesos[m], 0) * 100) / 100;
  const fecha = Math.abs(soma - 100) <= 0.01;
  return (
    <Secao titulo={t("pesosTitulo")}>
      <p className="text-muted mb-3 text-xs">{t("pesosAjuda")}</p>
      <div className="grid gap-4 sm:grid-cols-5">
        {METODOS.map((m) => (
          <Rotulo key={m} texto={`${tm(m)} (%)`}>
            <Numero
              valor={pesos[m]}
              mudar={(n) => {
                setMsg(null);
                setPesos((p) => ({ ...p, [m]: n }));
              }}
              rotulo={tm(m)}
            />
          </Rotulo>
        ))}
      </div>
      <p
        className={`mt-2 text-xs ${fecha ? "text-muted" : "text-danger font-medium"}`}
        role={fecha ? undefined : "alert"}
      >
        {fecha
          ? t("pesosSomaOk")
          : t("pesosSomaErrada", { soma, falta: Math.round((100 - soma) * 100) / 100 })}
      </p>
      {msg && (
        <div className="mt-3">
          <Aviso tipo={msg.tipo === "ok" ? "ok" : undefined}>{msg.texto}</Aviso>
        </div>
      )}
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={pendente || !fecha}
          onClick={() =>
            iniciar(async () => {
              const r = await salvarPesosDoValuationAcao(id, pesos);
              if (r.erro) return setMsg({ tipo: "erro", texto: r.erro });
              setMsg({ tipo: "ok", texto: t("pesosSalvos") });
              router.refresh();
            })
          }
          className={botao}
        >
          {pendente ? t("salvando") : t("salvarPesos")}
        </button>
      </div>
    </Secao>
  );
}

/**
 * Remover o valuation (lista e detalhe): janela de confirmação dizendo o que
 * será excluído e que não dá para desfazer. Só aparece para quem tem
 * "Valuations × excluir" e criou o valuation (ou é administrador); o serviço
 * confere de novo e audita.
 */
export function RemoverValuation({
  id,
  titulo,
  empresa,
  versoes,
  negocio,
  icone = false,
}: {
  id: string;
  titulo: string;
  empresa: string;
  versoes: number;
  negocio: string | null;
  /** Na lista: só o ícone da lixeira. */
  icone?: boolean;
}) {
  const t = useTranslations("valuation.remover");
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <>
      {icone ? (
        <BotaoDeIcone tipo="excluir" rotulo={t("rotulo", { titulo })} onClick={() => setAberta(true)} />
      ) : (
        <button
          type="button"
          onClick={() => setAberta(true)}
          className="border-border text-danger hover:border-danger rounded-full border px-3 py-1.5 text-xs font-medium"
        >
          {t("botao")}
        </button>
      )}
      {aberta && (
        <Janela
          titulo={t("titulo")}
          rotuloFechar={t("cancelar")}
          fechar={() => setAberta(false)}
          largura="max-w-lg"
        >
          <div className="space-y-3 text-sm">
            <p className="text-text">{t("oQue", { titulo, empresa })}</p>
            <ul className="text-muted list-disc space-y-1 pl-5">
              <li>{t("versoes", { n: versoes })}</li>
              <li>{t("acesso")}</li>
              {negocio && <li>{t("negocio", { negocio })}</li>}
            </ul>
            <p className="text-danger font-medium">{t("semVolta")}</p>
            {erro && <Aviso>{erro}</Aviso>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setAberta(false)} className={botaoSec}>
                {t("cancelar")}
              </button>
              <button
                type="button"
                disabled={pendente}
                onClick={() =>
                  iniciar(async () => {
                    const r = await comConfirmacao(() => excluirValuationAcao(id));
                    if (r.erro) return setErro(r.erro);
                    setAberta(false);
                    router.push("/valuations");
                    router.refresh();
                  })
                }
                className="bg-danger text-primary-foreground rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60"
              >
                {pendente ? t("removendo") : t("confirmar")}
              </button>
            </div>
          </div>
        </Janela>
      )}
    </>
  );
}

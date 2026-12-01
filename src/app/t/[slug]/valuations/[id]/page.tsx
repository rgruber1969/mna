import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { AcessoNegado, obterAcesso } from "@/server/services/acesso";
import { obterValuation } from "@/server/services/valuations";
import { referenciasParaOWacc } from "@/server/services/dados-de-mercado";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import { Ajuda, Cartao, Titulo, estiloTabela } from "@/components/ui/basicos";
import {
  CenariosDoValuation,
  MetodosDoValuation,
  PainelDoValuation,
  PremissasDoValuation,
  RateioDoValuation,
  TeseDoValuation,
} from "@/components/valuation/detalhe";
import {
  EditorDePesos,
  EditorDoValuation,
  RemoverValuation,
  VersoesEAcesso,
} from "@/components/valuation/edicao";
import { br, pct, reais } from "@/components/valuation/formato";
import { custoDoCapitalProprio } from "@/config/valuation";

function Linha({ rotulo, valor, forte = false }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <div
      className={`border-border flex justify-between gap-4 border-b py-2 text-sm ${forte ? "font-semibold" : ""}`}
    >
      <span className={forte ? "text-text" : "text-muted"}>{rotulo}</span>
      <span className="text-text tabular-nums">{valor}</span>
    </div>
  );
}

function Bloco({ titulo, ajuda, children }: { titulo: string; ajuda?: string; children: ReactNode }) {
  return (
    <section className="mb-6 max-w-2xl">
      <h3 className="text-text mb-2 flex items-center gap-2 text-base font-semibold">
        {titulo}
        {ajuda && <Ajuda texto={ajuda} />}
      </h3>
      {children}
    </section>
  );
}

/** Valuation real (V2): consulta, edição, WACC e ponte, comprador, ofertas, versões e acesso. */
async function Painel({ id, aba }: { id: Promise<string>; aba: Promise<string | undefined> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const tela = await obterValuation(acesso, await id).catch((e) => {
    if (e instanceof AcessoNegado) notFound();
    throw e;
  });
  if (!tela) notFound();
  const [t, tp] = await Promise.all([getTranslations("valuation"), getTranslations("valuation.ponteReal")]);
  const tc = await getTranslations("valuation.compradorReal");
  const to = await getTranslations("valuation.ofertasReal");
  const { dados, resultado, ponte, comprador, wacc } = tela;
  // Tabela de referência da RGRUBER (beta e prêmios), sugerida no WACC de quem edita.
  const referencias = tela.podeEditar ? await referenciasParaOWacc(acesso) : undefined;
  const wc = dados.waccComponentes;
  const comparacao = tela.dealId
    ? {
        dealId: tela.dealId,
        negocio: tela.negocio ?? "",
        ofertas: tela.ofertas.map((o) => ({
          id: o.id,
          compradora: o.compradora,
          rodada: o.rodada,
          data: o.data,
          total: o.total,
        })),
      }
    : null;
  const abas = [
    "painel",
    "premissas",
    "metodos",
    "cenarios",
    "ponte",
    ...(dados.comprador?.ativo ? ["comprador"] : []),
    "ofertas",
    "rateio",
    "tese",
    ...(tela.podeEditar ? ["editar"] : []),
    "versoes",
  ];
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-6xl">
          <Link href="/valuations" className="text-primary text-sm">
            {t("voltar")}
          </Link>
          <Titulo sobre={t("sobre")} ajuda={t("ajuda")} backlog="valuation">
            {dados.titulo}
          </Titulo>
          <div className="-mt-2 mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-muted text-sm">
              {t("versaoSituacaoReal", {
                versao: tela.versaoAtual,
                situacao: t(`situacoes.${tela.situacao}`),
                data: br(dados.dataBase),
                empresa: dados.empresa,
              })}
              {tela.aprovadoPor && ` · ${t("aprovadoPor", { nome: tela.aprovadoPor })}`}
              {tela.negocio && ` · ${t("ligadoA", { negocio: tela.negocio })}`}
            </p>
            <span className="flex flex-wrap gap-2">
              {tela.podeExcluir && (
                <RemoverValuation
                  id={tela.id}
                  titulo={dados.titulo}
                  empresa={dados.empresa}
                  versoes={tela.versaoAtual}
                  negocio={tela.negocio}
                />
              )}
              {tela.podeBaixar && (
                <>
                  <a
                    href={`/api/valuations/${tela.id}/exportar?formato=pdf`}
                    className="border-border text-text hover:border-primary rounded-full border px-3 py-1.5 text-xs font-medium"
                  >
                    {t("exportarPdf")}
                  </a>
                  <a
                    href={`/api/valuations/${tela.id}/exportar?formato=xlsx`}
                    className="border-border text-text hover:border-primary rounded-full border px-3 py-1.5 text-xs font-medium"
                  >
                    {t("exportarExcel")}
                  </a>
                </>
              )}
            </span>
          </div>
          <Abas inicial={await aba} abas={abas.map((x) => ({ id: x, rotulo: t(`abas.${x}` as never) }))}>
            <PainelDeAba id="painel">
              <PainelDoValuation dados={dados} resultado={resultado} comparacao={comparacao} />
            </PainelDeAba>
            <PainelDeAba id="premissas">
              <PremissasDoValuation dados={{ ...dados, wacc }} />
            </PainelDeAba>
            <PainelDeAba id="metodos">
              <MetodosDoValuation dados={dados} resultado={resultado} />
              {tela.podeEditar && (
                <div className="mt-6">
                  {/* A chave remonta o editor quando os pesos mudam (aqui ou em Editar números). */}
                  <EditorDePesos key={JSON.stringify(dados.pesos)} id={tela.id} inicial={dados.pesos} />
                </div>
              )}
            </PainelDeAba>
            <PainelDeAba id="cenarios">
              <CenariosDoValuation dados={{ ...dados, wacc }} resultado={resultado} />
            </PainelDeAba>
            <PainelDeAba id="ponte">
              <Bloco titulo={tp("wacc")} ajuda={tp("betaEPremiosAjuda")}>
                <Linha
                  rotulo={`${tp("wacc")} (${wc?.usar ? tp("waccOrigemComponentes") : tp("waccOrigemDigitado")})`}
                  valor={pct(wacc, 2)}
                  forte
                />
                {!wc?.usar && <p className="text-muted mt-2 text-xs">{tp("semComponentes")}</p>}
                {wc?.usar && (
                  <>
                    <Linha rotulo={tp("taxaLivreDeRisco")} valor={pct(wc.taxaLivreDeRisco, 2)} />
                    <Linha
                      rotulo={tp("beta")}
                      valor={wc.beta.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}
                    />
                    <Linha rotulo={tp("premioDeMercado")} valor={pct(wc.premioDeMercado, 2)} />
                    <Linha rotulo={tp("riscoPais")} valor={pct(wc.riscoPais, 2)} />
                    <Linha rotulo={tp("premioEspecifico")} valor={pct(wc.premioEspecifico, 2)} />
                    <Linha rotulo={tp("ke")} valor={pct(custoDoCapitalProprio(wc), 2)} />
                    <Linha rotulo={tp("kd")} valor={pct(wc.custoDaDivida * (1 - wc.aliquota / 100), 2)} />
                    <p className="text-muted mt-2 text-xs">
                      {tp("pesos", { proprio: 100 - wc.pesoDaDivida, divida: wc.pesoDaDivida })}
                    </p>
                  </>
                )}
              </Bloco>
              <Bloco titulo={tp("titulo")}>
                <Linha rotulo={tp("ev")} valor={reais(ponte.ev)} />
                <Linha rotulo={tp("dividaLiquida")} valor={reais(ponte.dividaLiquida)} />
                <Linha rotulo={tp("contingencias")} valor={reais(ponte.contingencias)} />
                <Linha rotulo={tp("capitalDeGiro")} valor={reais(ponte.capitalDeGiro)} />
                <Linha rotulo={tp("equity")} valor={reais(ponte.equity)} forte />
              </Bloco>
            </PainelDeAba>
            {dados.comprador?.ativo && (
              <PainelDeAba id="comprador">
                {comprador ? (
                  <Bloco titulo={t("abas.comprador")}>
                    <Linha rotulo={tc("vpSinergias")} valor={reais(comprador.vpSinergias)} />
                    <Linha rotulo={tc("custosDeIntegracao")} valor={reais(-comprador.custosDeIntegracao)} />
                    <Linha
                      rotulo={tc("valorParaOComprador")}
                      valor={reais(comprador.valorParaOComprador)}
                      forte
                    />
                    <Linha rotulo={tc("capitalProprio")} valor={reais(comprador.capitalProprio)} />
                    <Linha rotulo={tc("divida")} valor={reais(comprador.divida)} />
                    <Linha rotulo={tc("juros")} valor={reais(comprador.jurosAnuais)} />
                    <Linha
                      rotulo={tc("payback")}
                      valor={
                        comprador.paybackAnos === null
                          ? tc("semPayback")
                          : `${comprador.paybackAnos.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} · ${comprador.atendePrazo ? tc("atende") : tc("naoAtende")}`
                      }
                    />
                  </Bloco>
                ) : (
                  <p className="text-muted text-sm">{tc("inativo")}</p>
                )}
              </PainelDeAba>
            )}
            <PainelDeAba id="ofertas">
              {!tela.dealId ? (
                <p className="text-muted text-sm">{to("semNegocio")}</p>
              ) : tela.ofertas.length === 0 ? (
                <p className="text-muted text-sm">{to("semOfertas")}</p>
              ) : (
                <>
                  <p className="text-muted mb-3 text-xs">{to("ajuda")}</p>
                  <div className="overflow-x-auto">
                    <table className={estiloTabela.tabela}>
                      <thead className={estiloTabela.cabecalho}>
                        <tr>
                          <th className={estiloTabela.th}>{to("compradora")}</th>
                          <th className={estiloTabela.th}>{to("rodada")}</th>
                          <th className={estiloTabela.th}>{to("data")}</th>
                          <th className={`${estiloTabela.th} text-right`}>{to("nominal")}</th>
                          <th className={`${estiloTabela.th} text-right`}>{to("presente")}</th>
                          <th className={`${estiloTabela.th} text-right`}>{to("sobrePonderado")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tela.ofertas.map((o) => (
                          <tr key={o.id} className={estiloTabela.linha}>
                            <td className={estiloTabela.td}>{o.compradora}</td>
                            <td className={`${estiloTabela.td} text-xs`}>{o.rodada}</td>
                            <td className={`${estiloTabela.td} text-xs`}>{br(o.data)}</td>
                            <td className={`${estiloTabela.td} text-right tabular-nums`}>{reais(o.total)}</td>
                            <td className={`${estiloTabela.td} text-right tabular-nums`}>
                              {reais(o.presente)}
                            </td>
                            <td className={`${estiloTabela.td} text-right tabular-nums`}>
                              {resultado.ponderado ? pct((o.presente / resultado.ponderado) * 100) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </PainelDeAba>
            <PainelDeAba id="rateio">
              <RateioDoValuation dados={dados} resultado={resultado} />
            </PainelDeAba>
            <PainelDeAba id="tese">
              <TeseDoValuation dados={dados} />
            </PainelDeAba>
            {tela.podeEditar && (
              <PainelDeAba id="editar">
                <EditorDoValuation
                  key={JSON.stringify(dados.pesos)}
                  id={tela.id}
                  inicial={dados}
                  referencias={referencias}
                />
              </PainelDeAba>
            )}
            <PainelDeAba id="versoes">
              {tela.versoes.length > 0 && (
                <ul className="divide-border mb-6 max-w-2xl divide-y text-sm">
                  {tela.versoes.map((v) => (
                    <li key={v.numero} className="py-2">
                      <span className="text-text font-medium">
                        {t("edicao.versaoLista", { numero: v.numero })}
                      </span>
                      <span className="text-muted">
                        {" "}
                        · {v.criadoPor ?? "—"} · {v.criadoEm.toLocaleDateString("pt-BR")}
                      </span>
                      {v.comentario && <p className="text-muted text-xs">{v.comentario}</p>}
                    </li>
                  ))}
                </ul>
              )}
              <VersoesEAcesso
                id={tela.id}
                podeEditar={tela.podeEditar}
                podeDefinirAcesso={tela.podeDefinirAcesso}
                acesso={tela.acesso}
                opcoes={tela.opcoesDeAcesso}
              />
            </PainelDeAba>
          </Abas>
        </Cartao>
      </main>
    </EstruturaDoTenant>
  );
}

export default function Page({ params, searchParams }: PageProps<"/t/[slug]/valuations/[id]">) {
  return (
    <Suspense fallback={<EsqueletoDeTela />}>
      <Painel
        id={params.then((p) => p.id)}
        aba={searchParams.then((q) => (typeof q.aba === "string" ? q.aba : undefined))}
      />
    </Suspense>
  );
}

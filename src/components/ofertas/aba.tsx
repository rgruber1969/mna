"use client";

import { BotaoDeIcone } from "@/components/ui/icone-de-acao";
import { hojeNoBrasil } from "@/config/prazos";
import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  concluirArquivoDaOfertaAcao,
  excluirOfertaAcao,
  iniciarArquivoDaOfertaAcao,
  linkDoArquivoDaOfertaAcao,
  salvarOfertaAcao,
  aceitarOfertaAcao,
  importarOfertaAcao,
  previaDeOfertaAcao,
} from "@/app/acoes/ofertas";
import { detalheDoValorPresente, lerNumero, ratear, totalNominal, valorPresente } from "@/config/ofertas";
import { Abas, PainelDeAba, useAbas } from "@/components/ui/abas";
import { CampoDeValor } from "@/components/ui/campo-de-valor";
import {
  EditorDeParcelas,
  EditorDeRateio,
  parcelaParaEnvio,
  parcelaParaFormulario,
  rateioInicial,
  type ParcelaNoFormulario,
} from "./campos";
import { Ajuda, Aviso, estiloTabela } from "@/components/ui/basicos";
import { GerarDoTemplate } from "@/components/templates/gerar";
import {
  JanelaNovaEmpresa,
  NOVA_EMPRESA,
  OpcaoNovaEmpresa,
  usePodeCriarEmpresa,
} from "@/components/cadastros/nova-empresa-rapida";
import {
  CaixaGravarComoTemplate,
  NovoTemplateDaTela,
  TransformarEmTemplate,
} from "@/components/templates/novo-template";
import {
  EditorDeTermos,
  linhasDosTermos,
  termosParaEnvio,
  termosParaFormulario,
  type TermosNoFormulario,
} from "./termos";
import type { OfertaNaTela, OfertasDoNegocio, OpcoesDaOferta } from "@/server/services/ofertas";
import { usuarioCabeNaOferta } from "@/config/ofertas";
import { ItemDoBacklog } from "@/components/ui/item-do-backlog";
import { Janela } from "@/components/ui/janela";
import type { PreviaDaOfertaImportada } from "@/server/services/ofertas-importacao";

const campo = "border-border bg-background text-text w-full rounded-md border px-3 py-2 text-sm";
const rotulo = "text-text mb-1 block text-sm font-medium";
const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");
const paraCampo = (v: string | null) => (v === null ? "" : String(Number(v)).replace(".", ","));

type Valores = {
  compradoraId: string;
  anteriorId: string;
  data: string;
  instrumento: OfertaNaTela["instrumento"];
  enterpriseValue: string;
  equityValue: string;
  parcelaVista: string;
  parcelas: ParcelaNoFormulario[];
  earnout: string;
  earnoutValor: string;
  retencao: string;
  retencaoValor: string;
  condicoesPrecedentes: string;
  validade: string;
  garantiasCompradora: string;
  garantiasVendedora: string;
  correcaoParcelas: string;
  condicoesTransicao: string;
  exclusividade: string;
  naoConcorrencia: string;
  observacoes: string;
  rateio: { empresaId: string; percentual: string }[];
  criterioRateio: string;
  termos: TermosNoFormulario;
  perfis: string[];
  usuarios: string[];
};

function valoresDe(o: OfertaNaTela | null, opcoes: OpcoesDaOferta): Valores {
  const hoje = hojeNoBrasil();
  if (!o)
    return {
      compradoraId: opcoes.compradoras.length === 1 ? opcoes.compradoras[0].id : "",
      anteriorId: "",
      data: hoje,
      instrumento: "informal",
      enterpriseValue: "",
      equityValue: "",
      parcelaVista: "",
      parcelas: [],
      earnout: "",
      earnoutValor: "",
      retencao: "",
      retencaoValor: "",
      condicoesPrecedentes: "",
      validade: "",
      garantiasCompradora: "",
      garantiasVendedora: "",
      correcaoParcelas: "",
      condicoesTransicao: "",
      exclusividade: "",
      naoConcorrencia: "",
      observacoes: "",
      rateio: rateioInicial(opcoes.vendedoras, []),
      criterioRateio: "",
      termos: termosParaFormulario({}),
      perfis: [],
      usuarios: opcoes.meuLado,
    };
  return {
    compradoraId: o.compradoraId,
    anteriorId: o.anteriorId ?? "",
    data: o.data,
    instrumento: o.instrumento,
    enterpriseValue: paraCampo(o.enterpriseValue),
    equityValue: paraCampo(o.equityValue),
    parcelaVista: paraCampo(o.parcelaVista),
    parcelas: o.parcelas.map(parcelaParaFormulario),
    earnout: o.earnout ?? "",
    earnoutValor: paraCampo(o.earnoutValor),
    retencao: o.retencao ?? "",
    retencaoValor: paraCampo(o.retencaoValor),
    condicoesPrecedentes: o.condicoesPrecedentes ?? "",
    validade: o.validade ?? "",
    garantiasCompradora: o.garantiasCompradora ?? "",
    garantiasVendedora: o.garantiasVendedora ?? "",
    correcaoParcelas: o.correcaoParcelas ?? "",
    condicoesTransicao: o.condicoesTransicao ?? "",
    exclusividade: o.exclusividade ?? "",
    naoConcorrencia: o.naoConcorrencia ?? "",
    observacoes: o.observacoes ?? "",
    rateio: rateioInicial(opcoes.vendedoras, o.rateio),
    criterioRateio: o.criterioRateio ?? "",
    termos: termosParaFormulario(o.termos),
    perfis: o.acessoIds.perfis,
    usuarios: o.acessoIds.usuarios,
  };
}

function Marcas({
  titulo,
  opcoes,
  escolhidas,
  mudar,
}: {
  titulo: string;
  opcoes: { id: string; nome: string }[];
  escolhidas: string[];
  mudar: (ids: string[]) => void;
}) {
  if (opcoes.length === 0) return null;
  return (
    <div>
      <span className="text-muted mb-1 block text-xs font-medium uppercase">{titulo}</span>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {opcoes.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={escolhidas.includes(o.id)}
              onChange={(e) =>
                mudar(e.target.checked ? [...escolhidas, o.id] : escolhidas.filter((x) => x !== o.id))
              }
            />
            {o.nome}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Cadastro e edição da oferta (O1, O2, O4), em abas. */
function FormOferta({
  dealId,
  oferta,
  opcoes,
  ofertas,
  previsao,
  fechar,
  importacao,
}: {
  dealId: string;
  oferta: OfertaNaTela | null;
  opcoes: OpcoesDaOferta;
  ofertas: OfertaNaTela[];
  previsao: string | null;
  fechar: (salvou: boolean, aviso?: string) => void;
  /** Importação da carta (2026-11-30): a oferta proposta e o arquivo, que vai ao data room ao salvar. */
  importacao?: { arquivo: File; previa: PreviaDaOfertaImportada };
}) {
  const t = useTranslations("ofertas");
  const [v, setV] = useState<Valores>(() => {
    const base = valoresDe(oferta, opcoes);
    if (!importacao) return base;
    const p = importacao.previa.oferta;
    const { testemunhas, ...outros } = p.termos;
    return {
      ...base,
      compradoraId: p.compradoraId,
      data: p.data,
      instrumento: p.instrumento,
      enterpriseValue: p.enterpriseValue,
      equityValue: p.equityValue,
      parcelaVista: p.parcelaVista,
      parcelas: p.parcelas,
      earnout: p.earnout,
      earnoutValor: p.earnoutValor,
      retencao: p.retencao,
      retencaoValor: p.retencaoValor,
      correcaoParcelas: p.correcaoParcelas,
      termos: { ...base.termos, ...(outros as Record<string, string>), testemunhas },
    };
  });
  const [erro, setErro] = useState<{ texto: string; campo?: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  /** Importação: "Gravar também como template" (destino Oferta, 2026-11-30). */
  const [comoTemplate, setComoTemplate] = useState(false);
  const [templateDe, setTemplateDe] = useState<File | null>(null);
  const mudar = <K extends keyof Valores>(k: K, valor: Valores[K]) => setV((x) => ({ ...x, [k]: valor }));
  // "+ Nova empresa": cadastrada na janela, entra no negócio como compradora e já fica escolhida.
  const podeCriarEmpresa = usePodeCriarEmpresa({ compradoraDoNegocio: dealId });
  const [criandoEmpresa, setCriandoEmpresa] = useState(false);
  const [novasCompradoras, setNovasCompradoras] = useState<{ id: string; nome: string }[]>([]);
  const compradoras = [
    ...novasCompradoras.filter((n) => !opcoes.compradoras.some((c) => c.id === n.id)),
    ...opcoes.compradoras,
  ];
  const anteriores = ofertas.filter((o) => o.compradoraId === v.compradoraId && o.id !== oferta?.id);
  const texto = (k: keyof Valores, longo = false) => (
    <label key={k} className={longo ? "sm:col-span-2" : ""}>
      <span className={rotulo}>{t(k as never)}</span>
      {longo ? (
        <textarea
          value={v[k] as string}
          onChange={(e) => mudar(k, e.target.value as never)}
          rows={2}
          maxLength={3000}
          className={campo}
        />
      ) : (
        <input value={v[k] as string} onChange={(e) => mudar(k, e.target.value as never)} className={campo} />
      )}
    </label>
  );
  const valor = (k: keyof Valores) => (
    <label key={k}>
      <span className={rotulo}>{t(k as never)}</span>
      <CampoDeValor valor={v[k] as string} mudar={(x) => mudar(k, x as never)} />
    </label>
  );
  // Oferta do lado vendedor vista pelo lado comprador: observações, rateio e acesso ficam de fora.
  const oculto = Boolean(oferta?.internoOculto);
  const comRateio = !oculto && opcoes.vendedoras.length > 1;
  const comAcesso = !oculto && (opcoes.perfis.length > 0 || opcoes.usuarios.length > 0);
  const abas = [
    { id: "valores", rotulo: t("abas.valores") },
    { id: "condicoes", rotulo: t("abas.condicoes") },
    { id: "garantias", rotulo: t("abas.garantias") },
    { id: "termos", rotulo: t("abas.termos") },
    ...(comRateio ? [{ id: "rateio", rotulo: t("abas.rateio") }] : []),
    ...(comAcesso ? [{ id: "acesso", rotulo: t("abas.acesso") }] : []),
  ];

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    const dados = {
      ...v,
      parcelas: v.parcelas.map(parcelaParaEnvio),
      rateio: comRateio ? v.rateio : [],
      criterioRateio: comRateio ? v.criterioRateio : "",
      termos: termosParaEnvio(v.termos),
    };
    if (importacao) {
      const f = new FormData();
      f.set("arquivo", importacao.arquivo);
      f.set("dados", JSON.stringify(dados));
      const r = await importarOfertaAcao(dealId, f);
      setSalvando(false);
      if (r.erro) return setErro({ texto: r.erro, campo: r.campo });
      if (comoTemplate) return setTemplateDe(importacao.arquivo);
      return fechar(true, r.aviso);
    }
    const r = await salvarOfertaAcao(dealId, oferta?.id ?? null, dados);
    setSalvando(false);
    if (r.erro) return setErro({ texto: r.erro, campo: r.campo });
    fechar(true);
  }

  return (
    <form onSubmit={salvar} className="border-border bg-background mb-4 space-y-4 rounded-md border p-4">
      {importacao && <CaixaGravarComoTemplate marcado={comoTemplate} mudar={setComoTemplate} />}
      {templateDe && <NovoTemplateDaTela arquivo={templateDe} alvo="oferta" fechar={() => fechar(true)} />}
      {importacao && (
        <p className="bg-warning-soft text-warning border-warning-fill/40 rounded-md border px-3 py-2 text-sm">
          {t("importar.confira", { n: importacao.previa.usados, arquivo: importacao.arquivo.name })}
          {!importacao.previa.compradoraReconhecida &&
            ` ${t("importar.escolhaCompradora", { nome: importacao.previa.compradoraNoDocumento || "—" })}`}
        </p>
      )}
      {erro && <Aviso>{erro.texto}</Aviso>}
      <div className="grid gap-4 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className={rotulo}>{t("compradora")}</span>
          <select
            value={v.compradoraId}
            onChange={(e) =>
              e.target.value === NOVA_EMPRESA
                ? setCriandoEmpresa(true)
                : setV((x) => ({ ...x, compradoraId: e.target.value, anteriorId: "" }))
            }
            required
            className={campo}
          >
            <option value="">{t("escolha")}</option>
            {podeCriarEmpresa && !oferta && <OpcaoNovaEmpresa />}
            {compradoras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </label>
        {criandoEmpresa && (
          <JanelaNovaEmpresa
            contexto={{ compradoraDoNegocio: dealId }}
            fechar={() => setCriandoEmpresa(false)}
            aoCriar={(e) => {
              setNovasCompradoras((n) => [e, ...n.filter((x) => x.id !== e.id)]);
              setV((x) => ({ ...x, compradoraId: e.id, anteriorId: "" }));
            }}
          />
        )}
        <label className="sm:col-span-2">
          <span className={rotulo}>{t("anterior")}</span>
          <select
            value={v.anteriorId}
            onChange={(e) => mudar("anteriorId", e.target.value)}
            className={campo}
          >
            <option value="">{t("nenhumaAnterior")}</option>
            {anteriores.map((o) => (
              <option key={o.id} value={o.id}>
                {t("rodada", { n: o.rodada })} · {br(o.data)} · {moeda(totalNominal(o))}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={rotulo}>{t("data")}</span>
          <input
            type="date"
            required
            value={v.data}
            onChange={(e) => mudar("data", e.target.value)}
            className={campo}
          />
        </label>
        <label>
          <span className={rotulo}>{t("instrumento")}</span>
          <select
            value={v.instrumento}
            onChange={(e) => mudar("instrumento", e.target.value as Valores["instrumento"])}
            className={campo}
          >
            {(["informal", "term_sheet", "loi", "mou"] as const).map((x) => (
              <option key={x} value={x}>
                {t(`instrumentos.${x}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={rotulo}>{t("validade")}</span>
          <input
            type="date"
            value={v.validade}
            onChange={(e) => mudar("validade", e.target.value)}
            className={campo}
          />
        </label>
      </div>
      <Abas parametro="secao" abas={abas}>
        <AbrirAbaDaOferta campo={erro?.campo} />
        <PainelDeAba id="valores">
          <div className="grid gap-4 sm:grid-cols-3">
            {valor("enterpriseValue")}
            {valor("equityValue")}
            {valor("parcelaVista")}
            <div className="sm:col-span-3">
              <EditorDeParcelas
                parcelas={v.parcelas}
                mudar={(p) => mudar("parcelas", p)}
                previsao={previsao}
              />
            </div>
            {texto("earnout")}
            {valor("earnoutValor")}
            <span className="hidden sm:block" />
            {texto("retencao")}
            {valor("retencaoValor")}
          </div>
        </PainelDeAba>
        <PainelDeAba id="condicoes">
          <div className="grid gap-4 sm:grid-cols-2">
            {texto("condicoesPrecedentes", true)}
            {texto("correcaoParcelas", true)}
            {texto("condicoesTransicao", true)}
            {!oculto && texto("observacoes", true)}
          </div>
        </PainelDeAba>
        <PainelDeAba id="garantias">
          <div className="grid gap-4 sm:grid-cols-2">
            {texto("garantiasCompradora", true)}
            {texto("garantiasVendedora", true)}
            {texto("exclusividade")}
            {texto("naoConcorrencia")}
          </div>
        </PainelDeAba>
        <PainelDeAba id="termos">
          <EditorDeTermos termos={v.termos} mudar={(x) => mudar("termos", x)} />
        </PainelDeAba>
        {comRateio && (
          <PainelDeAba id="rateio">
            <EditorDeRateio
              vendedoras={opcoes.vendedoras}
              rateio={v.rateio}
              criterio={v.criterioRateio}
              mudarRateio={(r) => mudar("rateio", r)}
              mudarCriterio={(c) => mudar("criterioRateio", c)}
            />
          </PainelDeAba>
        )}
        {comAcesso && (
          <PainelDeAba id="acesso">
            <div className="space-y-4">
              <p className="text-muted text-xs">{t("quemVe")}</p>
              <Marcas
                titulo={t("perfis")}
                opcoes={opcoes.perfis}
                escolhidas={v.perfis}
                mudar={(x) => mudar("perfis", x)}
              />
              <Marcas
                titulo={t("usuarios")}
                opcoes={opcoes.usuarios.filter(
                  (u) => !v.compradoraId || usuarioCabeNaOferta(u, v.compradoraId),
                )}
                escolhidas={v.usuarios}
                mudar={(x) => mudar("usuarios", x)}
              />
            </div>
          </PainelDeAba>
        )}
      </Abas>
      <div className="flex gap-4">
        <button
          type="submit"
          disabled={salvando}
          className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium"
        >
          {t("salvar")}
        </button>
        <button type="button" onClick={() => fechar(false)} className="text-muted px-2 text-sm">
          {t("cancelar")}
        </button>
      </div>
    </form>
  );
}

/** Erro num campo de outra aba: abre a aba dele. */
const ABA_DO_CAMPO: Record<string, string> = {
  enterpriseValue: "valores",
  equityValue: "valores",
  parcelaVista: "valores",
  parcelas: "valores",
  earnoutValor: "valores",
  retencaoValor: "valores",
  termos: "termos",
  rateio: "rateio",
};
function AbrirAbaDaOferta({ campo }: { campo?: string }) {
  const abas = useAbas();
  useEffect(() => {
    if (campo && ABA_DO_CAMPO[campo]) abas?.ativar(ABA_DO_CAMPO[campo]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando o erro muda
  }, [campo]);
  return null;
}

/** Janela "Ver cálculo": o valor presente linha a linha (teste de 2026-12-19). */
function CalculoDoValorPresente({
  oferta,
  taxa,
  mudarTaxa,
  previsao,
  fechar,
}: {
  oferta: OfertaNaTela;
  /** A taxa como digitada; mudar aqui muda também a tabela de ofertas. */
  taxa: string;
  mudarTaxa: (v: string) => void;
  previsao: string | null;
  fechar: () => void;
}) {
  const t = useTranslations("ofertas");
  const taxaNum = Number(lerNumero(taxa) ?? "0") || 0;
  const d = detalheDoValorPresente(oferta, taxaNum, previsao);
  const anos = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const td = `${estiloTabela.td} text-right whitespace-nowrap`;
  return (
    <Janela
      titulo={t("calculo.titulo", { compradora: oferta.compradora, n: oferta.rodada })}
      rotuloFechar={t("calculo.fechar")}
      fechar={fechar}
      largura="max-w-2xl"
    >
      <label className="mb-2 flex items-center gap-2 text-sm">
        <span className="text-muted whitespace-nowrap">{t("taxa")}</span>
        <Ajuda texto={t("taxaAjuda")} />
        <input
          inputMode="decimal"
          value={taxa}
          onChange={(e) => mudarTaxa(e.target.value)}
          className={`${campo} w-20`}
        />
      </label>
      <p className="text-muted mb-3 text-sm">
        {t(d.doClosing ? "calculo.baseClosing" : "calculo.baseOferta", { data: br(d.dataBase) })}
      </p>
      {d.linhas.length === 0 ? (
        <p className="text-text text-sm">{t("calculo.semEstrutura", { valor: moeda(d.valorPresente) })}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("calculo.pagamento")}</th>
                <th className={estiloTabela.th}>{t("calculo.vencimento")}</th>
                <th className={`${estiloTabela.th} text-right`}>{t("calculo.valor")}</th>
                <th className={`${estiloTabela.th} text-right`}>{t("calculo.anos")}</th>
                <th className={`${estiloTabela.th} text-right`}>{t("valorPresente")}</th>
              </tr>
            </thead>
            <tbody>
              {d.linhas.map((l, i) => (
                <tr key={i} className={estiloTabela.linha}>
                  <td className={estiloTabela.td}>
                    {l.tipo === "parcela"
                      ? t("calculo.parcela", { n: l.numero ?? 0 })
                      : t(`calculo.${l.tipo}`)}
                  </td>
                  <td className={`${estiloTabela.td} whitespace-nowrap`}>
                    {l.tipo === "parcela"
                      ? br(l.vencimento ?? null)
                      : t(l.tipo === "vista" ? "calculo.noClosing" : "calculo.valorCheio")}
                  </td>
                  <td className={td}>{moeda(l.valor)}</td>
                  <td className={td}>{anos(l.anos)}</td>
                  <td className={td}>{moeda(l.valorPresente)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className={estiloTabela.td}>{t("calculo.total")}</td>
                <td className={estiloTabela.td} />
                <td className={td}>{moeda(d.total)}</td>
                <td className={td} />
                <td className={td}>{moeda(d.valorPresente)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-muted mt-3 text-xs">{t("calculo.formula")}</p>
    </Janela>
  );
}

function Detalhe({ rotuloTexto, valor }: { rotuloTexto: string; valor: string | null }) {
  if (!valor) return null;
  return (
    <div className="grid gap-1 py-1 sm:grid-cols-[16rem_1fr]">
      <dt className="text-muted text-xs">{rotuloTexto}</dt>
      <dd className="text-text text-sm whitespace-pre-line">{valor}</dd>
    </div>
  );
}

/** Arquivos da oferta: envio conferido e download auditado. */
function ArquivosDaOferta({ oferta, aoMudar }: { oferta: OfertaNaTela; aoMudar: () => void }) {
  const t = useTranslations("ofertas");
  const td = useTranslations("documentos");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  async function enviar(arquivo: File | undefined) {
    if (!arquivo) return;
    setEnviando(true);
    setErro(null);
    const i = await iniciarArquivoDaOfertaAcao(oferta.id, {
      nomeArquivo: arquivo.name,
      tamanho: arquivo.size,
    });
    if (i.erro || !i.url || !i.arquivoId) {
      setEnviando(false);
      return setErro(i.erro ?? td("erros.envioIncompleto"));
    }
    const envio = await fetch(i.url, {
      method: "PUT",
      body: arquivo,
      headers: { "content-type": "application/octet-stream" },
    }).catch(() => null);
    const fim = envio?.ok
      ? await concluirArquivoDaOfertaAcao(i.arquivoId)
      : { erro: td("erros.envioIncompleto") };
    setEnviando(false);
    if (fim.erro) return setErro(fim.erro);
    aoMudar();
  }
  return (
    <div className="mt-2">
      {erro && <Aviso>{erro}</Aviso>}
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="text-muted text-xs font-medium uppercase">{t("arquivos")}</span>
        {oferta.arquivos.map((x) => (
          <button
            key={x.id}
            type="button"
            disabled={x.situacao !== "disponivel"}
            className="text-primary underline disabled:no-underline disabled:opacity-60"
            onClick={async () => {
              const r = await linkDoArquivoDaOfertaAcao(x.id);
              if (r.erro || !r.url) return setErro(r.erro ?? td("erros.download"));
              window.location.assign(r.url);
            }}
          >
            📎 {x.nomeArquivo}
          </button>
        ))}
        {oferta.arquivos
          .filter((x) => x.situacao === "disponivel" && /\.(docx|pdf)$/i.test(x.nomeArquivo))
          .map((x) => (
            <TransformarEmTemplate key={`t-${x.id}`} origem={{ tipo: "oferta", id: x.id }} />
          ))}
        {oferta.podeEditar && (
          <label className="border-primary text-primary cursor-pointer rounded-md border px-2 py-1 text-xs font-medium">
            {enviando ? t("enviando") : t("enviarArquivo")}
            <input
              type="file"
              className="sr-only"
              disabled={enviando}
              onChange={(e) => {
                void enviar(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}

/** Aba Ofertas do negócio (item 32). */
export function AbaDeOfertas({
  dealId,
  dados,
  opcoes,
  novaAoAbrir = false,
  compradoraId,
}: {
  dealId: string;
  dados: OfertasDoNegocio;
  opcoes: OpcoesDaOferta | null;
  /** Já abre o formulário de nova oferta (atalho "Registrar oferta" do funil). */
  novaAoAbrir?: boolean;
  /** Só as ofertas desta compradora (detalhe da compradora no funil). */
  compradoraId?: string;
}) {
  const t = useTranslations("ofertas");
  const router = useRouter();
  const [editando, setEditando] = useState<OfertaNaTela | "nova" | null>(
    novaAoAbrir && dados.podeCriar ? "nova" : null,
  );
  const [aberta, setAberta] = useState<string | null>(null);
  const [importando, setImportando] = useState<
    { arquivo: File; previa: PreviaDaOfertaImportada } | "escolher" | null
  >(null);
  const [lendo, setLendo] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhendo, setEscolhendo] = useState<OfertaNaTela | null>(null);
  const [calculo, setCalculo] = useState<OfertaNaTela | null>(null);
  const [taxa, setTaxa] = useState("12");
  const atualizar = () => router.refresh();
  // Tabela única (teste de 2026-12-19): a comparação (valor presente pela taxa e
  // parte de cada vendedora) entra na própria lista, ordenada pelo valor presente.
  const comValorPresente = dados.completa;
  const taxaNum = Number(lerNumero(taxa) ?? "0") || 0;
  const vpDe = (o: OfertaNaTela) => valorPresente(o, taxaNum, dados.previsaoFechamento);
  const filtradas = compradoraId
    ? dados.ofertas.filter((o) => o.compradoraId === compradoraId)
    : dados.ofertas;
  const lista = comValorPresente ? [...filtradas].sort((a, b) => vpDe(b) - vpDe(a)) : filtradas;
  const colunas = comValorPresente ? 5 : 4;
  async function escolher(o: OfertaNaTela) {
    const r = await aceitarOfertaAcao(o.id);
    setEscolhendo(null);
    if (r.erro) return setErro(r.erro);
    setOk(t(r.funil ? "escolhidaComFunil" : "escolhidaSemFunil"));
    atualizar();
  }
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <span className="flex items-center gap-2">
          <Ajuda texto={t("ajuda")} />
          <ItemDoBacklog tela="ofertas" />
        </span>
        {dados.podeCriar && opcoes && !editando && !importando && (
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setOk(null);
                setErro(null);
                setImportando("escolher");
              }}
              className="border-primary text-primary rounded-md border px-3 py-1.5 text-sm font-medium"
            >
              {t("importar.botao")}
            </button>
            <button
              type="button"
              onClick={() => {
                setOk(null);
                setEditando("nova");
              }}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium"
            >
              {t("nova")}
            </button>
          </span>
        )}
      </div>
      {importando === "escolher" && (
        <div className="border-border mb-4 space-y-3 rounded-md border p-4 text-sm">
          <p className="text-muted">{t("importar.explica")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="border-primary text-primary cursor-pointer rounded-md border px-3 py-1.5 font-medium">
              {lendo ? t("importar.lendo") : t("importar.escolherArquivo")}
              <input
                type="file"
                accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only"
                disabled={lendo}
                onChange={async (e) => {
                  const arquivo = e.target.files?.[0];
                  e.target.value = "";
                  if (!arquivo) return;
                  setLendo(true);
                  setErro(null);
                  const f = new FormData();
                  f.set("arquivo", arquivo);
                  const r = await previaDeOfertaAcao(dealId, f);
                  setLendo(false);
                  if (r.erro || !r.previa) return setErro(r.erro ?? "");
                  setImportando({ arquivo, previa: r.previa });
                }}
              />
            </label>
            <button type="button" onClick={() => setImportando(null)} className="text-muted">
              {t("cancelar")}
            </button>
          </div>
        </div>
      )}
      {importando && importando !== "escolher" && opcoes && (
        <FormOferta
          dealId={dealId}
          oferta={null}
          opcoes={opcoes}
          ofertas={dados.ofertas}
          previsao={dados.previsaoFechamento}
          importacao={importando}
          fechar={(salvou, aviso) => {
            setImportando(null);
            if (salvou) {
              setOk(aviso ? `${t("importar.feito")} ${aviso}` : t("importar.feito"));
              atualizar();
            }
          }}
        />
      )}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {erro && <Aviso>{erro}</Aviso>}
      {editando && opcoes && (
        <FormOferta
          dealId={dealId}
          oferta={editando === "nova" ? null : editando}
          opcoes={opcoes}
          ofertas={dados.ofertas}
          previsao={dados.previsaoFechamento}
          fechar={(salvou) => {
            setEditando(null);
            if (salvou) {
              setOk(t("salva"));
              atualizar();
            }
          }}
        />
      )}
      {lista.length === 0 ? (
        <p className="text-muted text-sm">{t("nenhuma")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("compradora")}</th>
                <th className={estiloTabela.th}>{t("instrumento")}</th>
                <th className={`${estiloTabela.th} text-right`}>{t("total")}</th>
                {comValorPresente && (
                  <th className={`${estiloTabela.th} text-right`}>{t("valorPresente")}</th>
                )}
                <th className={`${estiloTabela.th} text-right`}>{t("acoes")}</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((o) => (
                <Fragment key={o.id}>
                  <tr className={estiloTabela.linha}>
                    <td className={estiloTabela.td}>
                      <button
                        type="button"
                        aria-expanded={aberta === o.id}
                        onClick={() => setAberta((x) => (x === o.id ? null : o.id))}
                        className="text-text text-left font-medium"
                      >
                        {aberta === o.id ? "▾" : "▸"} {o.compradora}
                      </button>
                      <span className="text-muted block text-xs">
                        {t("rodada", { n: o.rodada })} · {br(o.data)}
                      </span>
                      {comValorPresente && o.rateio.length > 1 && (
                        <span className="text-muted block text-xs">
                          {ratear(vpDe(o), o.rateio)
                            .map(
                              (r) =>
                                `${o.rateio.find((x) => x.empresaId === r.empresaId)?.nome}: ${moeda(r.valor)}`,
                            )
                            .join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className={`${estiloTabela.td} text-xs`}>{t(`instrumentos.${o.instrumento}`)}</td>
                    <td className={`${estiloTabela.td} text-right whitespace-nowrap`}>
                      {moeda(totalNominal(o))}
                    </td>
                    {comValorPresente && (
                      <td className={`${estiloTabela.td} text-right font-medium whitespace-nowrap`}>
                        {moeda(vpDe(o))}
                        <span className="text-muted block text-xs font-normal">
                          {t(dados.previsaoFechamento ? "vpBaseClosing" : "vpBaseOferta", {
                            data: br(dados.previsaoFechamento ?? o.data),
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCalculo(o)}
                          className="text-primary text-xs font-normal underline"
                        >
                          {t("verCalculo")}
                        </button>
                      </td>
                    )}
                    <td className={`${estiloTabela.td} whitespace-nowrap`}>
                      <span className="flex items-center justify-end gap-4 text-xs">
                        {o.aceita && (
                          <span className="bg-success-surface text-success rounded-md px-2 py-0.5 font-semibold">
                            {t("escolhida")}
                          </span>
                        )}
                        {dados.podeAceitar && !o.aceita && (
                          <button
                            type="button"
                            onClick={() => setEscolhendo(o)}
                            className="border-primary text-primary rounded-md border px-2 py-1 font-medium"
                          >
                            {t("escolherCurto")}
                          </button>
                        )}
                        {o.podeEditar && !editando && (
                          <BotaoDeIcone tipo="editar" rotulo={t("editar")} onClick={() => setEditando(o)} />
                        )}
                        {o.podeExcluir && (
                          <BotaoDeIcone
                            tipo="excluir"
                            rotulo={t("excluir")}
                            onClick={async () => {
                              if (!confirm(t("confirmarExcluir"))) return;
                              const r = await excluirOfertaAcao(o.id);
                              if (r.erro) return setErro(r.erro);
                              atualizar();
                            }}
                          />
                        )}
                      </span>
                    </td>
                  </tr>
                  {aberta === o.id && (
                    <tr>
                      <td colSpan={colunas} className="bg-background px-4 py-4">
                        <dl>
                          <Detalhe
                            rotuloTexto={t("enterpriseValue")}
                            valor={o.enterpriseValue && moeda(Number(o.enterpriseValue))}
                          />
                          <Detalhe
                            rotuloTexto={t("equityValue")}
                            valor={o.equityValue && moeda(Number(o.equityValue))}
                          />
                          <Detalhe
                            rotuloTexto={t("parcelaVista")}
                            valor={o.parcelaVista && moeda(Number(o.parcelaVista))}
                          />
                          <Detalhe
                            rotuloTexto={t("parcelas")}
                            valor={
                              o.parcelas.length
                                ? o.parcelas
                                    .map(
                                      (p) =>
                                        `${p.meses ? t("mesesAposClosingCurto", { n: p.meses }) : br(p.data)}: ${moeda(Number(p.valor))}`,
                                    )
                                    .join("\n")
                                : null
                            }
                          />
                          <Detalhe rotuloTexto={t("correcaoParcelas")} valor={o.correcaoParcelas} />
                          <Detalhe
                            rotuloTexto={t("earnout")}
                            valor={
                              [o.earnout, o.earnoutValor && moeda(Number(o.earnoutValor))]
                                .filter(Boolean)
                                .join("\n") || null
                            }
                          />
                          <Detalhe
                            rotuloTexto={t("retencao")}
                            valor={
                              [o.retencao, o.retencaoValor && moeda(Number(o.retencaoValor))]
                                .filter(Boolean)
                                .join("\n") || null
                            }
                          />
                          <Detalhe rotuloTexto={t("validade")} valor={br(o.validade) || null} />
                          <Detalhe rotuloTexto={t("condicoesPrecedentes")} valor={o.condicoesPrecedentes} />
                          <Detalhe rotuloTexto={t("garantiasCompradora")} valor={o.garantiasCompradora} />
                          <Detalhe rotuloTexto={t("garantiasVendedora")} valor={o.garantiasVendedora} />
                          <Detalhe rotuloTexto={t("condicoesTransicao")} valor={o.condicoesTransicao} />
                          <Detalhe rotuloTexto={t("exclusividade")} valor={o.exclusividade} />
                          <Detalhe rotuloTexto={t("naoConcorrencia")} valor={o.naoConcorrencia} />
                          <Detalhe rotuloTexto={t("observacoes")} valor={o.observacoes} />
                          {linhasDosTermos(o.termos, (k, p) => t(`termos.${k}` as never, p as never)).map(
                            ([r, valor]) => (
                              <Detalhe key={r} rotuloTexto={r} valor={valor} />
                            ),
                          )}
                          <Detalhe
                            rotuloTexto={t("rateio")}
                            valor={
                              o.rateio.length > 1
                                ? ratear(totalNominal(o), o.rateio)
                                    .map(
                                      (r) =>
                                        `${o.rateio.find((x) => x.empresaId === r.empresaId)?.nome}: ${r.percentual.toLocaleString("pt-BR")}% · ${moeda(r.valor)}`,
                                    )
                                    .join("\n") +
                                  (o.criterioRateio ? `\n${t("criterio")}: ${o.criterioRateio}` : "")
                                : null
                            }
                          />
                          <Detalhe
                            rotuloTexto={t("quemVe")}
                            valor={o.acesso.length ? o.acesso.join(", ") : null}
                          />
                        </dl>
                        <p className="text-muted mt-1 text-xs">
                          {t("registradaPor", {
                            nome: o.criadoPor ?? "—",
                            data: new Date(o.criadoEm).toLocaleString("pt-BR", {
                              timeZone: "America/Sao_Paulo",
                              dateStyle: "short",
                              timeStyle: "short",
                            }),
                          })}
                        </p>
                        <ArquivosDaOferta oferta={o} aoMudar={atualizar} />
                        {/* Gerar documento a partir da oferta (destino "oferta" dos templates, 2026-11-30). */}
                        {o.podeEditar && (
                          <div className="mt-2">
                            <GerarDoTemplate alvo="oferta" alvoId={o.id} aoGerar={atualizar} />
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {calculo && (
        <CalculoDoValorPresente
          oferta={calculo}
          taxa={taxa}
          mudarTaxa={setTaxa}
          previsao={dados.previsaoFechamento}
          fechar={() => setCalculo(null)}
        />
      )}
      {escolhendo && (
        <Janela
          titulo={t("escolher")}
          rotuloFechar={t("cancelar")}
          fechar={() => setEscolhendo(null)}
          largura="max-w-md"
        >
          <p className="text-text text-sm">
            {t(dados.ofertas.some((x) => x.aceita) ? "confirmarTrocarEscolha" : "confirmarEscolher", {
              compradora: escolhendo.compradora,
            })}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEscolhendo(null)}
              className="text-muted px-3 py-1.5 text-sm"
            >
              {t("cancelar")}
            </button>
            <button
              type="button"
              onClick={() => escolher(escolhendo)}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-semibold"
            >
              {t("escolher")}
            </button>
          </div>
        </Janela>
      )}
    </div>
  );
}

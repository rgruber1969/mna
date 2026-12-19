"use client";

import { GerarDoTemplate } from "@/components/templates/gerar";
import { CaixaGravarComoTemplate, NovoTemplateDaTela } from "@/components/templates/novo-template";

import { BotaoDeIcone, EspacoDeIcone } from "@/components/ui/icone-de-acao";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  aprovarVersaoDoEbookAcao,
  comentarVersaoDoEbookAcao,
  concluirVersaoDoEbookAcao,
  criarVersaoDoEbookAcao,
  excluirVersaoDoEbookAcao,
  pdfDaVersaoDoEbookAcao,
  pptxDaVersaoAcao,
  propostaDoOnePagerAcao,
  propostaDoOnePagerComIaAcao,
  criarLinkPrivadoAcao,
  revogarLinkPrivadoAcao,
} from "@/app/acoes/ebook";
import { AvisoDeSimulacao } from "@/components/ui/aviso-de-simulacao";
import { Ajuda, Aviso } from "@/components/ui/basicos";
import { ConsumoDaIa } from "@/components/ui/consumo-da-ia";
import { Janela } from "@/components/ui/janela";
import { MontadorDoMaterial, type ConteudoMontado } from "@/components/ebook/montador";
import { Visualizar } from "@/components/cadastros/previa-do-anexo";
import { enderecoDaPrevia } from "@/components/ebook/previa";
import { Atualizando } from "@/components/ui/atualizando";
import { baixarBase64 } from "@/components/ui/baixar";
import type { EbookDoNegocio, VersaoDoEbook } from "@/server/services/ebook";
import { LiberadaPara, LiberarParaCompradoras, PedidoDeLiberacao } from "@/components/ebook/liberar";

/** Aba "E-book" do negócio (item 19): versões dos quatro materiais, revisão e liberação. */

export const MATERIAIS = ["ebook_teaser", "ebook_completo", "onepager_teaser", "onepager_completo"] as const;
export const TEASERS = ["ebook_teaser", "onepager_teaser"] as const;
export const COMPLETOS = ["ebook_completo", "onepager_completo"] as const;
const IDENTIDADES = ["tenant", "vendedora", "advisor", "combinada"] as const;
const estiloCampo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-2 py-1.5 text-sm outline-none";
const botao =
  "border-border text-text hover:border-primary rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-60";
const corDaSituacao = {
  em_revisao: "border-warning text-warning",
  aprovada: "border-primary text-primary",
  disponivel: "border-success text-success",
} as const;
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });

export function NovaVersao({
  dealId,
  aoCriar,
  materiais = MATERIAIS,
  partirDe,
  aoFechar,
  ia = false,
}: {
  dealId: string;
  aoCriar: () => void;
  /** Materiais que podem ser escolhidos (ex.: só os teasers, na gaveta de Teasers). */
  materiais?: readonly (typeof MATERIAIS)[number][];
  /** "Editar como nova versão": já abre, montando a partir destas seções. */
  partirDe?: ConteudoMontado | null;
  aoFechar?: () => void;
  /** IA ligada para este negócio: mostra "Gerar com IA" no OnePager teaser (etapa 1,5). */
  ia?: boolean;
}) {
  const t = useTranslations("ebook");
  const [aberto, setAberto] = useState(Boolean(partirDe));
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const [gravado, setGravado] = useState(false);
  const [atualizando, iniciarAtualizacao] = useTransition();
  // Origem do conteúdo: PDF pronto, montado no sistema (item 7 da V2) ou PDF de exemplo.
  const [origem, setOrigem] = useState<"montar" | "arquivo" | "exemplo" | "template">("montar");
  const [material, setMaterial] = useState<string>(materiais[0]);
  const [incluiValuation, setIncluiValuation] = useState(false);
  const [lugarDoValuation, setLugarDoValuation] = useState<HTMLDivElement | null>(null);
  const [conteudo, setConteudo] = useState<ConteudoMontado | null>(null);
  const [comoTemplate, setComoTemplate] = useState(false);
  const [templateDe, setTemplateDe] = useState<File | null>(null);
  // "Gerar a partir do e-book" (OnePager): proposta pelo resumo local, revisada no montador.
  const [proposta, setProposta] = useState<{
    conteudo: ConteudoMontado;
    versao: number;
    material: string;
    /** "ia": proposta da IA; "local": resumo sem IA (com o motivo, se a IA foi pedida e não respondeu). */
    motor: "ia" | "local";
    semIa?: string;
  } | null>(null);
  const [gerando, iniciarGeracao] = useTransition();
  const propostaAtual = proposta?.material === material ? proposta : null;
  if (gravado && atualizando) return <Atualizando />;
  const botaoNova = (
    <button
      type="button"
      onClick={() => {
        setGravado(false);
        setAberto(true);
      }}
      className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium"
    >
      {t("novaVersao")}
    </button>
  );
  if (!aberto || gravado) return partirDe ? null : botaoNova;
  // Janela central larga (o montador tem muitas seções; na gaveta ficava espremido).
  return (
    <>
      {!partirDe && botaoNova}
      <Janela
        titulo={partirDe ? t("editarComoNova") : t("novaVersao")}
        rotuloFechar={t("fechar")}
        fechar={() => {
          setAberto(false);
          aoFechar?.();
        }}
        largura="max-w-5xl"
      >
        <form
          className="w-full space-y-4"
          action={(f) =>
            iniciar(async () => {
              setErro(null);
              const arquivo = origem === "arquivo" ? f.get("arquivo") : null;
              const comArquivo = arquivo instanceof File && arquivo.size > 0 ? arquivo : null;
              if (origem === "arquivo" && !comArquivo) return setErro(t("escolhaArquivo"));
              const r = await criarVersaoDoEbookAcao(dealId, {
                material: material as (typeof MATERIAIS)[number],
                identidade: String(f.get("identidade")) as (typeof IDENTIDADES)[number],
                incluiValuation,
                conteudo: origem === "montar" && conteudo ? conteudo : undefined,
                observacoes: String(f.get("observacoes") ?? ""),
                arquivo: comArquivo ? { nomeArquivo: comArquivo.name, tamanho: comArquivo.size } : undefined,
              });
              if (r.erro) return setErro(r.erro);
              // Com arquivo: o navegador envia direto ao armazenamento e o servidor confere (antivírus).
              if (comArquivo && r.url && r.id) {
                const envio = await fetch(r.url, { method: "PUT", body: comArquivo });
                if (!envio.ok) return setErro(t("erroEnvio"));
                const c = await concluirVersaoDoEbookAcao(r.id);
                if (c.erro) return setErro(c.erro);
                if (comoTemplate) return setTemplateDe(comArquivo);
              }
              setGravado(true);
              iniciarAtualizacao(() => aoCriar());
            })
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-text mb-1 block font-medium">{t("material")}</span>
              <select
                name="material"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                className={estiloCampo}
              >
                {materiais.map((m) => (
                  <option key={m} value={m}>
                    {t(`materiais.${m}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-text mb-1 block font-medium">{t("identidade")}</span>
              <select name="identidade" className={estiloCampo}>
                {IDENTIDADES.map((i) => (
                  <option key={i} value={i}>
                    {t(`identidades.${i}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="text-text flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="incluiValuation"
              checked={incluiValuation}
              onChange={(e) => setIncluiValuation(e.target.checked)}
              className="mt-1"
            />
            <span>{t("incluiValuation")}</span>
          </label>
          <div ref={setLugarDoValuation} className="pl-6 empty:hidden" />
          <fieldset className="text-sm">
            <legend className="text-text mb-1 font-medium">{t("origem")}</legend>
            <div className="flex flex-wrap gap-4">
              {(["montar", "arquivo", "template", "exemplo"] as const).map((o) => (
                <label key={o} className="text-text flex items-center gap-2">
                  <input type="radio" name="origem" checked={origem === o} onChange={() => setOrigem(o)} />
                  {t(`origens.${o}`)}
                </label>
              ))}
            </div>
          </fieldset>
          {origem === "montar" && material.startsWith("onepager") && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button
                type="button"
                disabled={gerando}
                onClick={() =>
                  iniciarGeracao(async () => {
                    setErro(null);
                    const r = await propostaDoOnePagerAcao(dealId, material);
                    if (r.erro || !r.proposta) return setErro(r.erro ?? null);
                    setProposta({
                      conteudo: { secoes: r.proposta.secoes, valuationId: r.proposta.valuationId },
                      versao: r.proposta.versaoDoEbook,
                      material,
                      motor: "local",
                    });
                  })
                }
                className={botao}
              >
                {gerando ? t("montar.gerandoDoEbook") : t("montar.gerarDoEbook")}
              </button>
              <Ajuda texto={t("montar.gerarDoEbookAjuda")} />
              {ia && material === "onepager_teaser" && (
                // Etapa 1,5 (adendo de 2026-12-01 ao ADR-0023): só o teaser, com confirmação do envio.
                <>
                  <button
                    type="button"
                    disabled={gerando}
                    onClick={() => {
                      if (!window.confirm(t("montar.confirmarIa"))) return;
                      iniciarGeracao(async () => {
                        setErro(null);
                        const r = await propostaDoOnePagerComIaAcao(dealId, material, true);
                        if (r.erro || !r.proposta) return setErro(r.erro ?? null);
                        setProposta({
                          conteudo: { secoes: r.proposta.secoes, valuationId: r.proposta.valuationId },
                          versao: r.proposta.versaoDoEbook,
                          material,
                          motor: r.proposta.motor,
                          semIa: r.proposta.semIa,
                        });
                      });
                    }}
                    className={botao}
                  >
                    {gerando ? t("montar.gerandoComIa") : t("montar.gerarComIa")}
                  </button>
                  <Ajuda texto={t("montar.gerarComIaAjuda")} />
                  <ConsumoDaIa />
                </>
              )}
              {propostaAtual && (
                <span className="text-muted basis-full text-xs">
                  {propostaAtual.motor === "ia"
                    ? t("montar.propostaDaIa", { numero: propostaAtual.versao })
                    : propostaAtual.semIa
                      ? t(`montar.semIa.${propostaAtual.semIa}`)
                      : t("montar.propostaDoEbook", { numero: propostaAtual.versao })}
                </span>
              )}
            </div>
          )}
          {origem === "montar" && (
            <MontadorDoMaterial
              // Nova proposta do e-book: o montador recomeça dela.
              key={
                propostaAtual
                  ? `proposta-${propostaAtual.versao}-${material}-${propostaAtual.motor}-${propostaAtual.semIa ?? ""}`
                  : "modelo"
              }
              dealId={dealId}
              material={material}
              incluiValuation={incluiValuation}
              mudar={setConteudo}
              lugarDoValuation={lugarDoValuation}
              inicial={propostaAtual?.conteudo ?? partirDe}
            />
          )}
          {origem === "template" && (
            // A partir de template do tipo do material (2026-11-30): gera o Word, converte em PDF e grava a versão.
            <div className="space-y-2 text-sm">
              <p className="text-muted">{t("origemTemplateExplica")}</p>
              <GerarDoTemplate
                alvo={material as (typeof MATERIAIS)[number]}
                alvoId={dealId}
                aoGerar={() => {
                  setGravado(true);
                  iniciarAtualizacao(() => aoCriar());
                }}
              />
            </div>
          )}
          {origem === "arquivo" && (
            <label className="block text-sm">
              <span className="text-text mb-1 block font-medium">{t("arquivo")}</span>
              <input type="file" name="arquivo" accept="application/pdf,.pdf" className="text-sm" />
              <span className="text-muted mt-1 block text-xs">{t("arquivoAjuda")}</span>
              <span className="mt-2 block">
                <CaixaGravarComoTemplate marcado={comoTemplate} mudar={setComoTemplate} />
              </span>
            </label>
          )}
          {templateDe && (
            <NovoTemplateDaTela
              arquivo={templateDe}
              alvo={material as (typeof MATERIAIS)[number]}
              fechar={() => {
                setTemplateDe(null);
                setGravado(true);
                iniciarAtualizacao(() => aoCriar());
              }}
            />
          )}
          <label className="block text-sm">
            <span className="text-text mb-1 block font-medium">{t("observacoes")}</span>
            <textarea name="observacoes" rows={2} maxLength={2000} className={estiloCampo} />
          </label>
          {erro && <Aviso>{erro}</Aviso>}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={pendente || origem === "template"}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60"
            >
              {pendente ? t("criando") : t("criarVersao")}
            </button>
            <button type="button" onClick={() => setAberto(false)} className={botao}>
              {t("cancelar")}
            </button>
          </div>
        </form>
      </Janela>
    </>
  );
}

export function Versao({
  v,
  vendedor,
  aoMudar,
}: {
  v: VersaoDoEbook;
  vendedor: boolean;
  aoMudar: () => void;
}) {
  const t = useTranslations("ebook");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [comentario, setComentario] = useState("");
  const [pendente, iniciar] = useTransition();
  const material = t(`materiais.${v.material}`);
  const previa = enderecoDaPrevia(v, vendedor);
  const executar = (
    fn: () => Promise<{ erro?: string; avisados?: number; pendente?: boolean }>,
    confirmar?: string,
  ) => {
    if (confirmar && !window.confirm(confirmar)) return;
    iniciar(async () => {
      setErro(null);
      const r = await fn();
      if (r.erro) return setErro(r.erro);
      if (r.avisados !== undefined) setAviso(t("liberada", { n: r.avisados }));
      if (r.pendente) setAviso(t("liberacao.pedida"));
      aoMudar();
    });
  };
  const [link, setLink] = useState<string | null>(null);
  const baixarPptx = () =>
    iniciar(async () => {
      setErro(null);
      const r = await pptxDaVersaoAcao(v.id);
      if ("erro" in r && r.erro) return setErro(r.erro);
      if ("base64" in r)
        baixarBase64(
          r.base64,
          r.nome,
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        );
    });
  const gerarLink = () =>
    iniciar(async () => {
      setErro(null);
      const r = await criarLinkPrivadoAcao(v.id);
      if ("erro" in r && r.erro) return setErro(r.erro);
      if ("url" in r) {
        setLink(r.url);
        await navigator.clipboard?.writeText(r.url).catch(() => undefined);
        setAviso(t("linkCopiado"));
      }
    });
  const abrir = () =>
    iniciar(async () => {
      setErro(null);
      const r = await pdfDaVersaoDoEbookAcao(v.id);
      if (r.erro) return setErro(r.erro);
      // Link temporário do data room: baixa o arquivo.
      if (r.url) return void window.location.assign(r.url);
      if (!r.conteudo || !r.nome) return setErro("");
      baixarBase64(r.conteudo, r.nome, "application/pdf");
    });
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-text text-sm font-medium">{t("versao", { numero: v.numero })}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${corDaSituacao[v.situacao]}`}>
          {t(`situacoes.${v.situacao}`)}
        </span>
        <span className="text-muted text-xs">
          {t(`identidades.${v.identidade}`)}
          {v.incluiValuation && ` · ${t("comValuation")}`}
        </span>
      </div>
      <p className="text-muted mt-1 text-xs">
        {[
          v.criadoPor && t("criadaPor", { nome: v.criadoPor, data: quando(v.criadoEm) }),
          v.aprovadoPor &&
            v.aprovadoEm &&
            t("aprovadaPor", { nome: v.aprovadoPor, data: quando(v.aprovadoEm) }),
          v.liberadoPor &&
            v.liberadoEm &&
            t("liberadaPor", { nome: v.liberadoPor, data: quando(v.liberadoEm) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {vendedor && <LiberadaPara versao={v} />}
      {v.observacoes && <p className="text-text mt-1 text-xs whitespace-pre-line">{v.observacoes}</p>}
      {vendedor && v.arquivo === "anonimizacao" && (
        <p className="bg-warning-soft text-warning mt-2 rounded-md px-3 py-2 text-xs font-medium">
          {t("arquivoAnonimizacao")}{" "}
          <a href={`/negocios/${v.dealId}?aba=documentos`} className="underline">
            {t("revisarNoDataRoom")}
          </a>
        </p>
      )}
      {v.arquivo === "verificando" && <p className="text-muted mt-1 text-xs">{t("arquivoVerificando")}</p>}
      {v.linkAtivoAte && !link && (
        <p className="text-muted mt-1 text-xs">{t("linkAtivo", { data: quando(v.linkAtivoAte) })}</p>
      )}
      {link && (
        <p className="mt-1 text-xs">
          <span className="text-muted">{t("linkNovo")} </span>
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary break-all hover:underline"
          >
            {link}
          </a>
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {previa ? (
          <Visualizar id={v.id} tipo="application/pdf" nome={`${material} v${v.numero}`} endereco={previa} />
        ) : (
          <EspacoDeIcone />
        )}
        <BotaoDeIcone
          tipo="baixar"
          rotulo={pendente ? t("abrindo") : t("baixar")}
          disabled={pendente}
          onClick={abrir}
        />
        {v.temConteudo && (
          <button type="button" disabled={pendente} className={botao} onClick={baixarPptx}>
            {t("baixarPptx")}
          </button>
        )}
        {v.podeCriarLink && (
          <button type="button" disabled={pendente} className={botao} onClick={gerarLink}>
            {v.linkAtivoAte ? t("renovarLink") : t("criarLink")}
          </button>
        )}
        {v.podeCriarLink && v.linkAtivoAte && (
          <button
            type="button"
            disabled={pendente}
            className={botao}
            onClick={() => executar(() => revogarLinkPrivadoAcao(v.id), t("confirmarRevogarLink"))}
          >
            {t("revogarLink")}
          </button>
        )}
        {v.podeAprovar && (
          <button
            type="button"
            disabled={pendente}
            className={botao}
            onClick={() =>
              executar(
                () => aprovarVersaoDoEbookAcao(v.id),
                t("confirmarAprovar", { numero: v.numero, material }),
              )
            }
          >
            {t("aprovar")}
          </button>
        )}
        <PedidoDeLiberacao versao={v} pendente={pendente} executar={executar} />
        {v.podeLiberar && (
          <LiberarParaCompradoras
            versao={v}
            material={material}
            pendente={pendente}
            className="bg-primary text-primary-foreground rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-60"
            executar={(fn) => executar(fn)}
          />
        )}
        {v.podeExcluir && (
          <BotaoDeIcone
            tipo="excluir"
            rotulo={t("excluir")}
            disabled={pendente}
            onClick={() =>
              executar(
                () => excluirVersaoDoEbookAcao(v.id),
                t("confirmarExcluir", { numero: v.numero, material }),
              )
            }
          />
        )}
      </div>
      {erro && (
        <div className="mt-2">
          <Aviso>{erro}</Aviso>
        </div>
      )}
      {aviso && (
        <div className="mt-2">
          <Aviso tipo="ok">{aviso}</Aviso>
        </div>
      )}
      {vendedor && (v.comentarios.length > 0 || v.podeComentar) && (
        <div className="border-border mt-2 border-l-2 pl-4">
          <p className="text-muted text-xs font-semibold">{t("comentarios")}</p>
          {v.comentarios.length === 0 && <p className="text-muted text-xs">{t("semComentarios")}</p>}
          <ul className="space-y-1">
            {v.comentarios.map((c) => (
              <li key={c.id} className="text-xs">
                <span className="text-text font-medium">{c.autor ?? "—"}</span>
                <span className="text-muted"> · {quando(c.criadoEm)}</span>
                <span className="text-text block whitespace-pre-line">{c.texto}</span>
              </li>
            ))}
          </ul>
          {v.podeComentar && (
            <form
              className="mt-2 flex gap-2"
              action={() =>
                executar(async () => {
                  const r = await comentarVersaoDoEbookAcao(v.id, comentario);
                  if (!r.erro) setComentario("");
                  return r;
                })
              }
            >
              <label className="sr-only" htmlFor={`comentario-${v.id}`}>
                {t("comentario")}
              </label>
              <input
                id={`comentario-${v.id}`}
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                maxLength={4000}
                className={estiloCampo}
              />
              <button type="submit" disabled={pendente || comentario.trim().length < 2} className={botao}>
                {t("comentar")}
              </button>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

export function AbaDoEbook({
  dealId,
  dados,
  simulado,
}: {
  dealId: string;
  dados: EbookDoNegocio;
  simulado: boolean;
}) {
  const t = useTranslations("ebook");
  const router = useRouter();
  const atualizar = () => router.refresh();
  return (
    <div>
      {simulado && <AvisoDeSimulacao texto={t("aviso")} />}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <p className="text-muted max-w-2xl text-sm">
          {dados.vendedor ? t("explicacaoVendedor") : t("explicacaoComprador")}
        </p>
        {dados.podeCriar && <NovaVersao dealId={dealId} aoCriar={atualizar} ia={dados.iaNoOnePager} />}
      </div>
      {dados.materiais.length === 0 && <p className="text-muted text-sm">{t("nadaLiberado")}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {dados.materiais.map((m) => (
          <section key={m.material} className="border-border rounded-lg border p-4">
            <h3 className="text-text font-semibold">{t(`materiais.${m.material}`)}</h3>
            {/* A descrição é orientação interna do vendedor: o comprador não a vê (teste de 2026-12-19). */}
            {dados.vendedor && <p className="text-muted text-xs">{t(`descricoes.${m.material}`)}</p>}
            {m.versoes.length === 0 ? (
              <p className="text-muted mt-4 text-sm">{t("nenhumaVersao")}</p>
            ) : (
              <ul className="divide-border divide-y">
                {m.versoes.map((v) => (
                  <Versao key={v.id} v={v} vendedor={dados.vendedor} aoMudar={atualizar} />
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

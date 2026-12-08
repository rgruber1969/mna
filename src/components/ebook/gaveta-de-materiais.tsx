"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  aprovarVersaoDoEbookAcao,
  comentarVersaoDoEbookAcao,
  criarLinkPrivadoAcao,
  editarVersaoDoEbookAcao,
  excluirVersaoDoEbookAcao,
  pdfDaVersaoDoEbookAcao,
  pptxDaVersaoAcao,
  revogarLinkPrivadoAcao,
} from "@/app/acoes/ebook";
import { NovaVersao } from "@/components/ebook/aba";
import { MontadorDoMaterial, type ConteudoMontado } from "@/components/ebook/montador";
import { Visualizar } from "@/components/cadastros/previa-do-anexo";
import { enderecoDaPrevia } from "@/components/ebook/previa";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import { Ajuda, Aviso, estiloTabela } from "@/components/ui/basicos";
import { baixarBase64 } from "@/components/ui/baixar";
import { BotaoDeIcone, EspacoDeIcone, LinkDeIcone } from "@/components/ui/icone-de-acao";
import { useConfiguracaoDeTemplates } from "@/components/templates/gerar";
import { TransformarEmTemplate } from "@/components/templates/novo-template";
import { Janela } from "@/components/ui/janela";
import { usePaginacao } from "@/components/ui/paginacao-local";
import type { EbookDoNegocio, VersaoDoEbook } from "@/server/services/ebook";
import { LiberadaPara, LiberarParaCompradoras, PedidoDeLiberacao } from "@/components/ebook/liberar";

/**
 * Gaveta de materiais (proposta aprovada em 2026-11-29, modelo 1): uma aba
 * por material, versões em tabela (5 por página), situação com texto, um
 * botão de próximo passo, ícones com dica para as ações mais usadas e um menu
 * "Mais" para as outras. A linha aberta mostra comentários e detalhes.
 * "Editar" muda a própria versão enquanto está em revisão; depois de aprovada
 * ou liberada, "Editar como nova versão".
 */

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const quandoCompleto = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
const corDaSituacao = {
  em_revisao: "border-warning text-warning",
  aprovada: "border-primary text-primary",
  disponivel: "border-success text-success",
} as const;
const th = `${estiloTabela.th} whitespace-nowrap`;
const passo =
  "border-primary text-primary rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap disabled:opacity-60";

export function GavetaDeMateriais({
  dealId,
  ebook,
  materiais,
  aoMudar,
}: {
  dealId: string;
  ebook: EbookDoNegocio;
  materiais: readonly ("ebook_teaser" | "ebook_completo" | "onepager_teaser" | "onepager_completo")[];
  aoMudar: () => void;
}) {
  const t = useTranslations("ebook");
  const abas = materiais.map((m) => {
    const n = ebook.materiais.find((x) => x.material === m)?.versoes.length ?? 0;
    return { id: m, rotulo: `${t(`materiais.${m}`)} (${n})` };
  });
  const tg = useTranslations("ebook.gaveta");
  return (
    <>
      <p className="text-muted mb-1 flex items-center gap-1.5 text-xs">
        <Ajuda texto={tg("ajuda")} />
        {tg("comoEditar")}
      </p>
      <Abas abas={abas} parametro="material">
        {materiais.map((m) => (
          <PainelDeAba key={m} id={m}>
            <TabelaDoMaterial
              dealId={dealId}
              material={m}
              versoes={ebook.materiais.find((x) => x.material === m)?.versoes ?? []}
              vendedor={ebook.vendedor}
              podeCriar={ebook.podeCriar}
              ia={ebook.iaNoOnePager}
              aoMudar={aoMudar}
            />
          </PainelDeAba>
        ))}
      </Abas>
    </>
  );
}

function TabelaDoMaterial({
  dealId,
  material,
  versoes,
  vendedor,
  podeCriar,
  ia,
  aoMudar,
}: {
  dealId: string;
  material: "ebook_teaser" | "ebook_completo" | "onepager_teaser" | "onepager_completo";
  versoes: VersaoDoEbook[];
  vendedor: boolean;
  podeCriar: boolean;
  ia: boolean;
  aoMudar: () => void;
}) {
  const t = useTranslations("ebook");
  const tg = useTranslations("ebook.gaveta");
  const { atual, controles } = usePaginacao(versoes, 5);
  const [aberta, setAberta] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {podeCriar && (
        <div className="flex justify-end">
          <NovaVersao dealId={dealId} aoCriar={aoMudar} materiais={[material]} ia={ia} />
        </div>
      )}
      {versoes.length === 0 ? (
        <div className="text-muted py-8 text-center text-sm">
          <p className="text-text font-medium">
            {tg("vazioTitulo", { material: t(`materiais.${material}`) })}
          </p>
          <p>{tg("vazioTexto")}</p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className={estiloTabela.tabela}>
              <thead className={estiloTabela.cabecalho}>
                <tr>
                  <th className={th}>{tg("versao")}</th>
                  <th className={th}>{tg("situacao")}</th>
                  <th className={th}>{tg("criada")}</th>
                  <th className={th}>{tg("proximoPasso")}</th>
                  <th className={`${th} text-right`}>{tg("acoes")}</th>
                </tr>
              </thead>
              <tbody>
                {atual.map((v) => (
                  <LinhaDaVersao
                    key={v.id}
                    dealId={dealId}
                    v={v}
                    vendedor={vendedor}
                    aberta={aberta === v.id}
                    alternar={() => setAberta((x) => (x === v.id ? null : v.id))}
                    aoMudar={aoMudar}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {controles}
        </>
      )}
    </div>
  );
}

function LinhaDaVersao({
  dealId,
  v,
  vendedor,
  aberta,
  alternar,
  aoMudar,
}: {
  dealId: string;
  v: VersaoDoEbook;
  vendedor: boolean;
  aberta: boolean;
  alternar: () => void;
  aoMudar: () => void;
}) {
  const t = useTranslations("ebook");
  const tg = useTranslations("ebook.gaveta");
  const editorDocx = Boolean(useConfiguracaoDeTemplates()?.editorDocx);
  const router = useRouter();
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const [menu, setMenu] = useState(false);
  const [editando, setEditando] = useState<"aqui" | "nova" | null>(null);
  const caixaDoMenu = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return;
    const fora = (e: MouseEvent) => !caixaDoMenu.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);
  const material = t(`materiais.${v.material}`);
  const executar = (
    fn: () => Promise<{ erro?: string; avisados?: number; pendente?: boolean }>,
    confirmar?: string,
  ) => {
    if (confirmar && !window.confirm(confirmar)) return;
    setMenu(false);
    iniciar(async () => {
      setErro(null);
      setAviso(null);
      const r = await fn();
      if (r.erro) return setErro(r.erro);
      if (r.avisados !== undefined) setAviso(t("liberada", { n: r.avisados }));
      if (r.pendente) setAviso(t("liberacao.pedida"));
      aoMudar();
    });
  };
  const baixar = () =>
    iniciar(async () => {
      setErro(null);
      const r = await pdfDaVersaoDoEbookAcao(v.id);
      if (r.erro) return setErro(r.erro);
      if (r.url) return void window.location.assign(r.url);
      if (r.conteudo && r.nome) baixarBase64(r.conteudo, r.nome, "application/pdf");
    });
  const pptx = () => {
    setMenu(false);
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
  };
  const link = () => {
    setMenu(false);
    iniciar(async () => {
      setErro(null);
      const r = await criarLinkPrivadoAcao(v.id);
      if ("erro" in r && r.erro) return setErro(r.erro);
      if ("url" in r) {
        await navigator.clipboard?.writeText(r.url).catch(() => undefined);
        setAviso(`${t("linkCopiado")} ${r.url}`);
      }
    });
  };
  const podeEditarComoNova = Boolean(v.conteudo) && !v.podeEditar;
  const temMenu = v.temConteudo || v.podeCriarLink || v.podeEnviarFora || v.podeExcluir || podeEditarComoNova;
  const alerta = vendedor && v.arquivo === "anonimizacao";
  const previa = enderecoDaPrevia(v, vendedor);
  return (
    <Fragment>
      <tr className={`${estiloTabela.linha} ${aberta ? "bg-primary-soft" : ""}`}>
        <td className={`${estiloTabela.td} whitespace-nowrap`}>
          <button
            type="button"
            onClick={alternar}
            aria-expanded={aberta}
            title={aberta ? tg("recolher") : tg("expandir")}
            className="group inline-flex items-center gap-1.5 text-left"
          >
            <span
              aria-hidden="true"
              className={`text-muted group-hover:bg-primary-soft group-hover:text-primary inline-grid h-5 w-5 place-items-center rounded transition-transform duration-150 ${aberta ? "rotate-90" : ""}`}
            >
              ▸
            </span>
            <span className="text-text font-semibold">v{v.numero}</span>
            <span className="text-muted text-xs"> · {v.temConteudo ? tg("montada") : tg("pdf")}</span>
          </button>
        </td>
        <td className={estiloTabela.td}>
          <span
            className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${corDaSituacao[v.situacao]}`}
          >
            {t(`situacoes.${v.situacao}`)}
          </span>
          {alerta && (
            <span className="text-warning mt-0.5 block text-[11px]">⚠ {tg("revisarAnonimizacao")}</span>
          )}
        </td>
        <td className={`${estiloTabela.td} text-muted text-xs whitespace-nowrap`}>
          {quando(v.criadoEm)}
          {v.criadoPor && ` · ${v.criadoPor}`}
        </td>
        <td className={estiloTabela.td}>
          {v.podeAprovar ? (
            <button
              type="button"
              disabled={pendente}
              className={passo}
              onClick={() =>
                executar(
                  () => aprovarVersaoDoEbookAcao(v.id),
                  t("confirmarAprovar", { numero: v.numero, material }),
                )
              }
            >
              {t("aprovar")}
            </button>
          ) : v.liberacao ? (
            <>
              <PedidoDeLiberacao versao={v} pendente={pendente} executar={executar} />
              {v.podeLiberar && (
                <LiberarParaCompradoras
                  versao={v}
                  material={material}
                  pendente={pendente}
                  className={passo}
                  executar={(fn) => executar(fn)}
                />
              )}
            </>
          ) : v.podeLiberar ? (
            <LiberarParaCompradoras
              versao={v}
              material={material}
              pendente={pendente}
              className={passo}
              executar={(fn) => executar(fn)}
            />
          ) : v.situacao === "disponivel" ? (
            <LiberadaPara versao={v} />
          ) : (
            <span className="text-muted">—</span>
          )}
        </td>
        <td className={`${estiloTabela.td} whitespace-nowrap`}>
          <span className="flex items-center justify-end gap-0.5">
            {previa ? (
              <Visualizar
                id={v.id}
                tipo="application/pdf"
                nome={`${material} v${v.numero}`}
                endereco={previa}
              />
            ) : (
              <EspacoDeIcone />
            )}
            <BotaoDeIcone tipo="baixar" rotulo={t("baixar")} disabled={pendente} onClick={baixar} />
            {vendedor && v.arquivo === "disponivel" && (
              <TransformarEmTemplate origem={{ tipo: "material", id: v.id }} />
            )}
            {v.podeEditar ? (
              <BotaoDeIcone tipo="editar" rotulo={tg("editar")} onClick={() => setEditando("aqui")} />
            ) : (
              <BotaoDeIcone
                tipo="editar"
                rotulo={v.conteudo ? tg("editarComoNova") : tg("editarPdf")}
                disabled={!v.conteudo}
                onClick={() => setEditando("nova")}
              />
            )}
            {/* Gerada de template em Word: editar no navegador gera o PDF de novo (2026-11-30). */}
            {v.temWord && editorDocx && (
              <LinkDeIcone
                tipo="editarDocumento"
                rotulo={tg("editarWordNoNavegador")}
                href={`/negocios/materiais/editar/${v.id}`}
                target="_blank"
                rel="noopener noreferrer"
              />
            )}
            {vendedor && (
              <BotaoDeIcone
                tipo="comentar"
                rotulo={tg("comentarios", { n: v.comentarios.length })}
                className={aberta ? "bg-primary-soft text-primary" : ""}
                onClick={alternar}
              />
            )}
            {temMenu ? (
              <span ref={caixaDoMenu} className="relative">
                <button
                  type="button"
                  title={tg("mais")}
                  aria-label={tg("mais")}
                  aria-haspopup="menu"
                  aria-expanded={menu}
                  onClick={() => setMenu((x) => !x)}
                  className="text-muted hover:bg-primary-soft hover:text-primary inline-grid h-7 w-7 place-items-center rounded-md"
                >
                  ⋯
                </button>
                {menu && (
                  <span
                    role="menu"
                    className="bg-background border-border shadow-cartao absolute top-8 right-0 z-30 flex w-60 flex-col rounded-lg border p-1 text-left text-xs"
                  >
                    {podeEditarComoNova && (
                      <ItemDoMenu onClick={() => (setMenu(false), setEditando("nova"))}>
                        {tg("editarComoNova")}
                      </ItemDoMenu>
                    )}
                    {v.temConteudo && <ItemDoMenu onClick={pptx}>{t("baixarPptx")}</ItemDoMenu>}
                    {v.podeEnviarFora && v.documentoVersaoId && (
                      <ItemDoMenu
                        onClick={() =>
                          router.push(`/negocios/${dealId}?aba=envios&incluir=${v.documentoVersaoId}`)
                        }
                      >
                        {tg("enviarParaFora")}
                      </ItemDoMenu>
                    )}
                    {v.podeCriarLink && (
                      <ItemDoMenu onClick={link}>
                        {v.linkAtivoAte ? t("renovarLink") : t("criarLink")}
                      </ItemDoMenu>
                    )}
                    {v.podeCriarLink && v.linkAtivoAte && (
                      <ItemDoMenu
                        onClick={() =>
                          executar(() => revogarLinkPrivadoAcao(v.id), t("confirmarRevogarLink"))
                        }
                      >
                        {t("revogarLink")}
                      </ItemDoMenu>
                    )}
                    {v.podeExcluir && (
                      <>
                        {(podeEditarComoNova || v.temConteudo || v.podeCriarLink) && (
                          <hr className="border-border my-1" />
                        )}
                        <ItemDoMenu
                          perigo
                          onClick={() =>
                            executar(
                              () => excluirVersaoDoEbookAcao(v.id),
                              t("confirmarExcluir", { numero: v.numero, material }),
                            )
                          }
                        >
                          {tg("excluir")}
                        </ItemDoMenu>
                      </>
                    )}
                  </span>
                )}
              </span>
            ) : (
              <EspacoDeIcone />
            )}
          </span>
        </td>
      </tr>
      {(erro || aviso) && (
        <tr>
          <td colSpan={5} className="px-3 py-1">
            {erro && <Aviso>{erro}</Aviso>}
            {aviso && <Aviso tipo="ok">{aviso}</Aviso>}
          </td>
        </tr>
      )}
      {aberta && <DetalheDaVersao dealId={dealId} v={v} vendedor={vendedor} aoMudar={aoMudar} />}
      {editando === "aqui" && v.conteudo && (
        <EditarAqui v={v} fechar={() => setEditando(null)} aoSalvar={() => (setEditando(null), aoMudar())} />
      )}
      {editando === "nova" && v.conteudo && (
        <tr className="hidden">
          <td>
            <NovaVersao
              dealId={dealId}
              materiais={[v.material]}
              partirDe={v.conteudo as ConteudoMontado}
              aoCriar={() => (setEditando(null), aoMudar())}
              aoFechar={() => setEditando(null)}
            />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function ItemDoMenu({
  children,
  onClick,
  perigo = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  perigo?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`hover:bg-primary-soft rounded-md px-2.5 py-1.5 text-left ${perigo ? "text-danger" : "text-text"}`}
    >
      {children}
    </button>
  );
}

function DetalheDaVersao({
  dealId,
  v,
  vendedor,
  aoMudar,
}: {
  dealId: string;
  v: VersaoDoEbook;
  vendedor: boolean;
  aoMudar: () => void;
}) {
  const t = useTranslations("ebook");
  const tg = useTranslations("ebook.gaveta");
  const [comentario, setComentario] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <tr>
      <td colSpan={5} className="bg-background border-border border-b px-4 py-3">
        <div className="grid gap-4 text-xs sm:grid-cols-2">
          <div>
            <p className="text-text mb-1 font-semibold">{tg("comentarios", { n: v.comentarios.length })}</p>
            {v.comentarios.length === 0 && <p className="text-muted">{t("semComentarios")}</p>}
            <ul className="space-y-1">
              {v.comentarios.map((c) => (
                <li key={c.id}>
                  <span className="text-text font-medium">{c.autor ?? "—"}</span>
                  <span className="text-muted"> · {quandoCompleto(c.criadoEm)}</span>
                  <span className="text-text block whitespace-pre-line">{c.texto}</span>
                </li>
              ))}
            </ul>
            {vendedor && v.podeComentar && (
              <form
                className="mt-2 flex gap-2"
                action={() =>
                  iniciar(async () => {
                    setErro(null);
                    const r = await comentarVersaoDoEbookAcao(v.id, comentario);
                    if (r.erro) return setErro(r.erro);
                    setComentario("");
                    aoMudar();
                  })
                }
              >
                <input
                  value={comentario}
                  onChange={(e) => setComentario(e.target.value)}
                  maxLength={4000}
                  placeholder={tg("escreverComentario")}
                  aria-label={t("comentario")}
                  className="border-border bg-background text-text focus:border-primary min-w-0 flex-1 rounded-md border px-2 py-1 outline-none"
                />
                <button type="submit" disabled={pendente || !comentario.trim()} className={passo}>
                  {t("comentar")}
                </button>
              </form>
            )}
            {erro && <p className="text-danger mt-1">{erro}</p>}
          </div>
          <div className="space-y-1">
            <p className="text-text mb-1 font-semibold">{tg("detalhes")}</p>
            <p className="text-muted">
              {t(`identidades.${v.identidade}`)}
              {v.incluiValuation && ` · ${t("comValuation")}`}
            </p>
            <p className="text-muted">
              {[
                v.criadoPor && t("criadaPor", { nome: v.criadoPor, data: quandoCompleto(v.criadoEm) }),
                v.aprovadoPor &&
                  v.aprovadoEm &&
                  t("aprovadaPor", { nome: v.aprovadoPor, data: quandoCompleto(v.aprovadoEm) }),
                v.liberadoPor &&
                  v.liberadoEm &&
                  t("liberadaPor", { nome: v.liberadoPor, data: quandoCompleto(v.liberadoEm) }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {v.observacoes && <p className="text-text whitespace-pre-line">{v.observacoes}</p>}
            {vendedor && v.arquivo === "anonimizacao" && (
              <p className="bg-warning-soft text-warning rounded-md px-2 py-1 font-medium">
                {t("arquivoAnonimizacao")}{" "}
                <a href={`/negocios/${dealId}?aba=documentos`} className="underline">
                  {t("revisarNoDataRoom")}
                </a>
              </p>
            )}
            {v.arquivo === "verificando" && <p className="text-muted">{t("arquivoVerificando")}</p>}
            {v.linkAtivoAte && (
              <p className="text-muted">{t("linkAtivo", { data: quandoCompleto(v.linkAtivoAte) })}</p>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
}

/** "Editar" a própria versão (em revisão): o montador com as seções dela; salvar gera o PDF de novo. */
function EditarAqui({ v, fechar, aoSalvar }: { v: VersaoDoEbook; fechar: () => void; aoSalvar: () => void }) {
  const t = useTranslations("ebook");
  const tg = useTranslations("ebook.gaveta");
  const [conteudo, setConteudo] = useState<ConteudoMontado | null>(v.conteudo as ConteudoMontado);
  const [observacoes, setObservacoes] = useState(v.observacoes ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();
  const [lugar, setLugar] = useState<HTMLDivElement | null>(null);
  return (
    <tr className="hidden">
      <td>
        <Janela
          titulo={tg("editarTitulo", { numero: v.numero, material: t(`materiais.${v.material}`) })}
          rotuloFechar={t("fechar")}
          fechar={fechar}
          largura="max-w-5xl"
        >
          <div className="space-y-4">
            <p className="text-muted text-xs">{tg("editarExplica")}</p>
            {erro && <Aviso>{erro}</Aviso>}
            <div ref={setLugar} className="empty:hidden" />
            <MontadorDoMaterial
              dealId={v.dealId}
              material={v.material}
              incluiValuation={v.incluiValuation}
              mudar={setConteudo}
              lugarDoValuation={lugar}
              inicial={v.conteudo as ConteudoMontado}
            />
            <label className="block text-sm">
              <span className="text-text mb-1 block font-medium">{t("observacoes")}</span>
              <textarea
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                maxLength={2000}
                rows={2}
                className="border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pendente || !conteudo}
                onClick={() =>
                  iniciar(async () => {
                    setErro(null);
                    const r = await editarVersaoDoEbookAcao(v.id, {
                      conteudo: conteudo as {
                        secoes: { titulo: string; texto: string }[];
                        valuationId: string | null;
                      },
                      observacoes,
                    });
                    if (r.erro) return setErro(r.erro);
                    aoSalvar();
                  })
                }
                className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                {pendente ? tg("salvando") : tg("salvar")}
              </button>
              <button
                type="button"
                onClick={fechar}
                className="border-border text-text rounded-md border px-4 py-2 text-sm"
              >
                {t("cancelar")}
              </button>
            </div>
          </div>
        </Janela>
      </td>
    </tr>
  );
}

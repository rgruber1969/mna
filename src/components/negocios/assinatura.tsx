"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  atualizarEmailDaPessoaAcao,
  candidatosASignatarioAcao,
  assinaturasDaVersaoAcao,
  atualizarAssinaturaAcao,
  cancelarAssinaturaAcao,
  enviarParaAssinaturaAcao,
  linkDoArquivoAssinadoAcao,
} from "@/app/acoes/assinaturas";
import { Aviso, Etiqueta } from "@/components/ui/basicos";
import { BotaoDeIcone } from "@/components/ui/icone-de-acao";
import { Janela } from "@/components/ui/janela";
import type { AssinaturasDaVersao, CandidatoASignatario } from "@/server/services/assinaturas";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-1.5 text-sm outline-none";
const quando = (d: string) =>
  new Date(d).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
const TOM = {
  pendente: "primaria",
  assinado: "sucesso",
  recusado: "perigo",
  cancelado: "neutra",
  expirado: "neutra",
} as const;

/** Ícone da versão que abre a janela de assinatura eletrônica (ADR-0024). */
export function BotaoDeAssinatura({ versaoId, documento }: { versaoId: string; documento: string }) {
  const t = useTranslations("assinatura");
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <BotaoDeIcone tipo="assinar" rotulo={t("botao")} onClick={() => setAberta(true)} />
      {aberta && (
        <Janela
          titulo={t("titulo", { documento })}
          rotuloFechar={t("fechar")}
          fechar={() => setAberta(false)}
        >
          <AssinaturasDaVersaoNaTela versaoId={versaoId} />
        </Janela>
      )}
    </>
  );
}

function AssinaturasDaVersaoNaTela({ versaoId }: { versaoId: string }) {
  const t = useTranslations("assinatura");
  const [dados, setDados] = useState<AssinaturasDaVersao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pessoas, setPessoas] = useState([{ nome: "", email: "" }]);
  const [trabalhando, iniciar] = useTransition();
  const carregar = useCallback(async () => {
    const r = await assinaturasDaVersaoAcao(versaoId);
    if (r.erro) setErro(r.erro);
    else if (r.dados) setDados(r.dados);
  }, [versaoId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void carregar();
  }, [carregar]);
  const executar = (f: () => Promise<{ erro?: string }>, mensagem?: string) =>
    iniciar(async () => {
      setErro(null);
      setOk(null);
      const r = await f();
      if (r.erro) return setErro(r.erro);
      if (mensagem) setOk(mensagem);
      await carregar();
    });
  const enviar = () =>
    executar(async () => {
      const r = await enviarParaAssinaturaAcao(
        versaoId,
        pessoas.filter((p) => p.nome.trim() || p.email.trim()),
      );
      if (!r.erro) setPessoas([{ nome: "", email: "" }]);
      return r;
    }, t("enviada"));
  const baixar = (id: string) =>
    iniciar(async () => {
      setErro(null);
      const r = await linkDoArquivoAssinadoAcao(id);
      if (r.erro) return setErro(r.erro);
      if (r.url) window.open(r.url, "_blank", "noopener,noreferrer");
    });

  if (!dados) return <p className="text-muted text-sm">{erro ?? "…"}</p>;
  return (
    <div className="space-y-4 text-sm">
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {!dados.configurada ? (
        <p className="text-muted">{t("naoConfigurada")}</p>
      ) : (
        dados.ambiente === "teste" && (
          <p className="bg-warning-soft text-warning rounded-md px-3 py-2 text-xs font-medium">
            {t("avisoTeste")}
          </p>
        )
      )}
      {dados.configurada && !dados.podeEnviar && <p className="text-muted text-xs">{t("soPdf")}</p>}
      {dados.configurada && dados.podeEnviar && (
        <div className="border-border rounded-lg border p-3">
          <p className="text-text font-medium">{t("signatarios")}</p>
          <p className="text-muted mb-2 text-xs">{t("signatariosDica")}</p>
          <PessoasDoNegocio
            versaoId={versaoId}
            escolhidos={pessoas.map((p) => p.email.trim().toLowerCase()).filter(Boolean)}
            escolher={(p) =>
              setPessoas((x) => {
                const preenchidos = x.filter((y) => y.nome.trim() || y.email.trim());
                return [...preenchidos, p];
              })
            }
          />
          <ul className="space-y-2">
            {pessoas.map((p, i) => (
              <li key={i} className="flex gap-2">
                <input
                  value={p.nome}
                  onChange={(e) =>
                    setPessoas((x) => x.map((y, j) => (j === i ? { ...y, nome: e.target.value } : y)))
                  }
                  placeholder={t("nome")}
                  aria-label={t("nome")}
                  className={campo}
                />
                <input
                  type="email"
                  value={p.email}
                  onChange={(e) =>
                    setPessoas((x) => x.map((y, j) => (j === i ? { ...y, email: e.target.value } : y)))
                  }
                  placeholder={t("email")}
                  aria-label={t("email")}
                  className={campo}
                />
                {pessoas.length > 1 && (
                  <BotaoDeIcone
                    tipo="excluir"
                    rotulo={t("remover")}
                    onClick={() => setPessoas((x) => x.filter((_, j) => j !== i))}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPessoas((x) => [...x, { nome: "", email: "" }])}
              className="text-primary text-xs font-medium"
            >
              {t("adicionarSignatario")}
            </button>
            <button
              type="button"
              disabled={trabalhando}
              onClick={enviar}
              className="bg-primary text-primary-foreground ml-auto rounded-md px-4 py-1.5 text-sm font-medium disabled:opacity-60"
            >
              {trabalhando ? t("enviando") : t("enviar")}
            </button>
          </div>
        </div>
      )}
      <div>
        <p className="text-text mb-2 font-medium">{t("historico")}</p>
        {dados.assinaturas.length === 0 ? (
          <p className="text-muted text-xs">{t("nenhuma")}</p>
        ) : (
          <ul className="divide-border divide-y">
            {dados.assinaturas.map((s) => (
              <li key={s.id} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Etiqueta tom={TOM[s.situacao]}>{t(`situacoes.${s.situacao}`)}</Etiqueta>
                  <span className="text-muted text-xs">
                    {t("enviadaEm", { data: quando(s.criadoEm), atualizado: quando(s.atualizadoEm) })}
                  </span>
                  <span className="ml-auto flex gap-2 text-xs">
                    <button
                      type="button"
                      disabled={trabalhando}
                      onClick={() => executar(() => atualizarAssinaturaAcao(s.id))}
                      className="text-primary font-medium"
                    >
                      {t("atualizar")}
                    </button>
                    {s.situacao === "assinado" && (
                      <BotaoDeIcone tipo="baixar" rotulo={t("baixarAssinado")} onClick={() => baixar(s.id)} />
                    )}
                    {s.podeCancelar && (
                      <BotaoDeIcone
                        tipo="excluir"
                        rotulo={t("cancelar")}
                        onClick={() =>
                          window.confirm(t("confirmarCancelar")) &&
                          executar(() => cancelarAssinaturaAcao(s.id))
                        }
                      />
                    )}
                  </span>
                </div>
                <table className="mt-1 w-full table-fixed text-xs">
                  <thead className="sr-only">
                    <tr>
                      <th>{t("nome")}</th>
                      <th>{t("email")}</th>
                      <th>{t("situacaoDoSignatario")}</th>
                      <th>{t("acoes")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.signatarios.map((p, i) => (
                      <tr key={i} className="border-border border-t first:border-t-0">
                        <td className="text-text w-[26%] truncate py-1 pr-2">{p.nome}</td>
                        <td className="text-muted w-[34%] truncate py-1 pr-2">{p.email}</td>
                        <td className="text-muted w-[22%] py-1 pr-2">
                          {p.assinadoEm
                            ? t("assinouEm", { data: quando(p.assinadoEm) })
                            : situacaoDoSignatario(p.situacao, t)}
                        </td>
                        <td className="py-1 text-right">
                          {p.link && !p.assinadoEm && s.situacao === "pendente" && (
                            <button
                              type="button"
                              onClick={() =>
                                navigator.clipboard?.writeText(p.link!).then(() => setOk(t("linkCopiado")))
                              }
                              className="text-primary"
                            >
                              {t("copiarLink")}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Situação do signatário em texto (a plataforma usa valores em inglês e em português). */
function situacaoDoSignatario(situacao: string, t: (k: string) => string) {
  const v = situacao.toLowerCase();
  if (["signed", "assinou"].includes(v)) return t("signatario.assinou");
  if (["link-opened", "abriu-link", "abriu"].includes(v)) return t("signatario.abriu");
  if (["refused", "recusou"].includes(v)) return t("signatario.recusou");
  if (["expired", "expirou"].includes(v)) return t("signatario.expirou");
  if (["canceled", "cancelado"].includes(v)) return t("signatario.cancelado");
  return t("signatario.naoAbriu");
}

/**
 * Pessoas ligadas ao negócio para escolher como signatários (2026-11-29): quem
 * vê o documento primeiro, depois os outros usuários, depois as outras
 * pessoas; colunas "vê o documento" e "e-mail", com o e-mail cadastrável ali.
 */
function PessoasDoNegocio({
  versaoId,
  escolhidos,
  escolher,
}: {
  versaoId: string;
  escolhidos: string[];
  escolher: (p: { nome: string; email: string }) => void;
}) {
  const t = useTranslations("assinatura.pessoas");
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState<{ candidatos: CandidatoASignatario[]; podeEditarEmail: boolean } | null>(
    null,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [salvando, iniciar] = useTransition();
  const carregar = useCallback(async () => {
    const r = await candidatosASignatarioAcao(versaoId);
    if (r.erro) setErro(r.erro);
    else if (r.dados) setDados(r.dados);
  }, [versaoId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (aberto && !dados) void carregar();
  }, [aberto, dados, carregar]);
  if (!aberto)
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="border-primary text-primary mb-3 rounded-md border px-3 py-1 text-xs font-medium"
      >
        {t("abrir")}
      </button>
    );
  return (
    <div className="border-border mb-3 rounded-md border">
      <div className="flex items-center justify-between px-3 py-2">
        <p className="text-text text-xs font-semibold">{t("titulo")}</p>
        <button type="button" onClick={() => setAberto(false)} className="text-muted text-xs">
          {t("fechar")}
        </button>
      </div>
      {erro && <p className="text-danger px-3 pb-2 text-xs">{erro}</p>}
      {!dados ? (
        <p className="text-muted px-3 pb-2 text-xs">{t("carregando")}</p>
      ) : dados.candidatos.length === 0 ? (
        <p className="text-muted px-3 pb-2 text-xs">{t("nenhuma")}</p>
      ) : (
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="bg-surface text-muted sticky top-0">
              <tr>
                <th className="px-3 py-1.5 text-left font-semibold">{t("nome")}</th>
                <th className="px-2 py-1.5 text-left font-semibold">{t("veDocumento")}</th>
                <th className="px-2 py-1.5 text-left font-semibold">{t("email")}</th>
                <th className="px-3 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {dados.candidatos.map((c) => {
                const ja = Boolean(c.email && escolhidos.includes(c.email.toLowerCase()));
                return (
                  <tr key={c.pessoaId} className="border-border border-t">
                    <td className="text-text px-3 py-1.5">
                      {c.nome}
                      <span className="text-muted block text-[11px]">
                        {c.usuario ? t("usuario") : t("semConta")}
                        {!c.participante && ` · ${t("daEmpresa")}`}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">{c.veDocumento ? t("sim") : t("nao")}</td>
                    <td className="px-2 py-1.5">
                      {c.email ? (
                        <span className="text-muted">{c.email}</span>
                      ) : dados.podeEditarEmail ? (
                        <span className="flex gap-1">
                          <input
                            type="email"
                            value={emails[c.pessoaId] ?? ""}
                            onChange={(e) => setEmails((x) => ({ ...x, [c.pessoaId]: e.target.value }))}
                            placeholder={t("semEmail")}
                            aria-label={t("cadastrarEmailDe", { nome: c.nome })}
                            className="border-border bg-background text-text w-40 rounded border px-1.5 py-0.5"
                          />
                          <button
                            type="button"
                            disabled={salvando || !emails[c.pessoaId]?.trim()}
                            onClick={() =>
                              iniciar(async () => {
                                setErro(null);
                                const r = await atualizarEmailDaPessoaAcao(
                                  c.pessoaId,
                                  emails[c.pessoaId] ?? "",
                                );
                                if (r.erro) return setErro(r.erro);
                                await carregar();
                              })
                            }
                            className="text-primary font-medium disabled:opacity-50"
                          >
                            {t("salvarEmail")}
                          </button>
                        </span>
                      ) : (
                        <span className="text-warning">{t("semEmail")}</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <button
                        type="button"
                        disabled={!c.email || ja}
                        onClick={() => c.email && escolher({ nome: c.nome, email: c.email })}
                        className="text-primary font-medium disabled:opacity-40"
                      >
                        {ja ? t("escolhido") : t("escolher")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

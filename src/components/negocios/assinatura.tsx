"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  assinaturasDaVersaoAcao,
  atualizarAssinaturaAcao,
  cancelarAssinaturaAcao,
  enviarParaAssinaturaAcao,
  linkDoArquivoAssinadoAcao,
} from "@/app/acoes/assinaturas";
import { Aviso, Etiqueta } from "@/components/ui/basicos";
import { BotaoDeIcone } from "@/components/ui/icone-de-acao";
import { Janela } from "@/components/ui/janela";
import type { AssinaturasDaVersao } from "@/server/services/assinaturas";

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
                <ul className="mt-1 space-y-0.5 text-xs">
                  {s.signatarios.map((p, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2">
                      <span className="text-text">{p.nome}</span>
                      <span className="text-muted">{p.email}</span>
                      <span className="text-muted">
                        {p.assinadoEm ? t("assinouEm", { data: quando(p.assinadoEm) }) : p.situacao}
                      </span>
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
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

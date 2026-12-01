"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { consumoDaIaAcao, melhorarRespostaComIaAcao, perguntarAoSistemaAcao } from "@/app/acoes/assistente";
import { ConsumoDaIa } from "@/components/ui/consumo-da-ia";
import type { RespostaDoAssistente } from "@/server/services/assistente";
import type { SemIa } from "@/server/services/assistente-ia";

type Conversa = {
  id: number;
  pergunta: string;
  resposta?: RespostaDoAssistente;
  erro?: string;
  /** "Melhorar resposta com IA" em andamento. */
  melhorando?: boolean;
  /** Por que a IA não melhorou a resposta (a resposta local continua). */
  semIa?: SemIa["semIa"];
};

/** Texto aparecendo aos poucos (efeito de assistente); sem animação para quem pediu menos movimento. */
function Digitando({ texto }: { texto: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    // Recomeça do zero porque quem usa troca a "key" a cada resposta.
    const passo = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? texto.length : 3;
    const id = setInterval(() => setN((x) => (x >= texto.length ? (clearInterval(id), x) : x + passo)), 16);
    return () => clearInterval(id);
  }, [texto]);
  return <>{texto.slice(0, n)}</>;
}

/**
 * Bloco "Pergunte ao sistema" da tela principal: campo para a pergunta,
 * sugestões em botões e as respostas com links, a mais recente em cima.
 * Responde com os dados que a pessoa já vê nas telas, sempre primeiro pelo
 * motor local (sem IA, sem custo). Com a IA ligada no tenant e a chave
 * configurada (ADR-0023), cada resposta local ganha "Melhorar resposta com
 * IA", com os usos que restam hoje; só o clique chama a IA (decisão menor
 * "IA sob demanda", 2026-12-01). A paleta (Ctrl K) abre a tela principal
 * com "?pergunta=…", e a pergunta é feita sozinha.
 */
export function PergunteAoSistema({ ia }: { ia: boolean }) {
  const t = useTranslations("assistente");
  const [texto, setTexto] = useState("");
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [pensando, iniciar] = useTransition();
  const campo = useRef<HTMLInputElement>(null);
  const proximoId = useRef(0);
  // Usos da IA que restam hoje no escritório (para o botão "Melhorar resposta com IA").
  const [restam, setRestam] = useState<number | null>(null);
  const atualizarRestam = () => {
    if (!ia) return;
    consumoDaIaAcao()
      .then((c) => setRestam(c.restamHoje))
      .catch(() => undefined);
  };
  useEffect(atualizarRestam, [ia]);
  const sugestoes = [
    t("sugestoes.atrasados"),
    t("sugestoes.tarefas"),
    t("sugestoes.pedidos"),
    t("sugestoes.carteira"),
    t("sugestoes.documentos"),
  ];

  const secao = useRef<HTMLElement>(null);
  // Pergunta vinda da paleta de comandos (Ctrl K): faz uma vez e limpa o endereço.
  const vinda = useSearchParams().get("pergunta");
  const router = useRouter();
  const feita = useRef<string | null>(null);
  useEffect(() => {
    if (!vinda || feita.current === vinda) return;
    feita.current = vinda;
    router.replace("/", { scroll: false });
    secao.current?.scrollIntoView({ block: "start" });
    perguntar(vinda);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vinda]);

  function perguntar(pergunta: string) {
    const p = pergunta.trim().slice(0, 300);
    if (p.length < 3 || pensando) return;
    setTexto("");
    const id = ++proximoId.current;
    setConversas((c) => [{ id, pergunta: p }, ...c].slice(0, 5));
    iniciar(async () => {
      const r = await perguntarAoSistemaAcao(p);
      setConversas((c) => c.map((x) => (x.id === id ? { ...x, ...r } : x)));
    });
  }

  /** Refaz a mesma pergunta pela IA; se falhar, a resposta local fica, com aviso. */
  async function melhorar(id: number, pergunta: string) {
    const muda = (m: Partial<Conversa>) =>
      setConversas((c) => c.map((x) => (x.id === id ? { ...x, ...m } : x)));
    muda({ melhorando: true, semIa: undefined });
    try {
      const r = await melhorarRespostaComIaAcao(pergunta);
      if (r.resposta) muda({ melhorando: false, resposta: r.resposta });
      else muda({ melhorando: false, semIa: r.semIa ?? "falha" });
    } catch {
      muda({ melhorando: false, semIa: "falha" });
    }
    atualizarRestam();
  }

  return (
    <section
      ref={secao}
      id="pergunte-ao-sistema"
      aria-labelledby="pergunte-titulo"
      className="bg-background border-border shadow-cartao rounded-2xl border p-4 sm:p-5"
    >
      <div className="mb-1 flex items-center gap-2">
        <h2 id="pergunte-titulo" className="text-text text-base font-semibold">
          {t("titulo")}
        </h2>
        {/* Consumo da IA paga (decisão menor de 2026-12-01); a paleta (Ctrl K) pergunta por aqui. */}
        {ia && <ConsumoDaIa />}
      </div>
      <p className="text-muted mb-3 text-sm">{t("subtitulo")}</p>
      <p className="text-muted text-xs">{ia ? t("avisoIa") : t("avisoLocal")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          perguntar(texto);
        }}
        className="mt-3 flex gap-2"
      >
        <input
          ref={campo}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={300}
          placeholder={t("exemplo")}
          aria-label={t("titulo")}
          className="border-border bg-background text-text focus:border-primary min-w-0 flex-1 rounded-full border px-4 py-2 text-sm outline-none"
        />
        <button
          type="submit"
          disabled={pensando || texto.trim().length < 3}
          className="bg-primary text-primary-foreground rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {t("perguntar")}
        </button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5" aria-label={t("sugestoesRotulo")}>
        {sugestoes.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => perguntar(s)}
            className="border-border text-text hover:border-primary hover:text-primary rounded-full border px-3 py-1 text-xs"
          >
            {s}
          </button>
        ))}
      </div>
      {conversas.length > 0 && (
        <ol className="mt-4 space-y-4" aria-live="polite">
          {conversas.map((c, i) => (
            <li key={c.id} className="space-y-2">
              <p className="bg-primary-soft text-text ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 text-sm">
                {c.pergunta}
              </p>
              <div className="bg-surface text-text w-fit max-w-[95%] rounded-2xl rounded-bl-sm px-3 py-2 text-sm">
                {c.erro ? (
                  <span className="text-danger">{c.erro}</span>
                ) : !c.resposta ? (
                  <span className="text-muted inline-flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="border-primary h-3.5 w-3.5 animate-spin rounded-full border-2 border-t-transparent motion-reduce:animate-none"
                    />
                    {t("pensando")}
                  </span>
                ) : (
                  <>
                    <p className="whitespace-pre-line">
                      {i === 0 ? (
                        <Digitando key={c.resposta.texto} texto={c.resposta.texto} />
                      ) : (
                        c.resposta.texto
                      )}
                    </p>
                    {c.resposta.motor === "ia" && (
                      <p className="text-muted mt-2 text-[11px]">{t("geradaPorIa")}</p>
                    )}
                    {c.semIa && <p className="text-muted mt-2 text-[11px]">{t(`semIa.${c.semIa}`)}</p>}
                    {c.resposta.itens.length > 0 && (
                      <ul className="divide-border mt-2 divide-y">
                        {c.resposta.itens.map((it, j) => (
                          <li key={j} className="py-1.5">
                            {it.href ? (
                              <Link href={it.href} className="text-primary font-medium hover:underline">
                                {it.rotulo}
                              </Link>
                            ) : (
                              <span className="font-medium">{it.rotulo}</span>
                            )}
                            {it.detalhe && <span className="text-muted block text-xs">{it.detalhe}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {c.resposta.motor === "local" && c.resposta.podeMelhorar && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => melhorar(c.id, c.pergunta)}
                          disabled={c.melhorando || restam === 0}
                          className="border-primary text-primary hover:bg-primary-soft inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold disabled:opacity-50"
                        >
                          {c.melhorando && (
                            <span
                              aria-hidden="true"
                              className="border-primary h-3 w-3 animate-spin rounded-full border-2 border-t-transparent motion-reduce:animate-none"
                            />
                          )}
                          {c.melhorando ? t("melhorando") : t("melhorar")}
                        </button>
                        {restam !== null && (
                          <span className="text-muted text-[11px]">{t("restamHoje", { n: restam })}</span>
                        )}
                      </div>
                    )}
                    {c.resposta.tipo === "ajuda" && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {sugestoes.map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => perguntar(s)}
                            className="border-border bg-background text-text hover:border-primary rounded-full border px-3 py-1 text-xs"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

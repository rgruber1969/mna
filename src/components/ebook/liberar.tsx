"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { decidirLiberacaoDoEbookAcao, liberarVersaoDoEbookAcao } from "@/app/acoes/ebook";
import { Ajuda } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import type { VersaoDoEbook } from "@/server/services/ebook";

/**
 * "Liberar ao comprador" escolhendo as compradoras (decisão de 2026-12-01): cada compradora só vê
 * a versão liberada para ela; "Todas as compradoras" é o atalho. Abre uma janela com a lista.
 */
export function LiberarParaCompradoras({
  versao,
  material,
  pendente,
  className,
  executar,
}: {
  versao: VersaoDoEbook;
  material: string;
  pendente: boolean;
  className: string;
  executar: (fn: () => Promise<{ erro?: string; avisados?: number; pendente?: boolean }>) => void;
}) {
  const t = useTranslations("ebook");
  const [aberta, setAberta] = useState(false);
  const pendentes = versao.compradoras.filter((c) => !c.liberada);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  // Abre sem nenhuma marcada (teste de 2026-12-21): com todas pré-marcadas, um clique para
  // "escolher" uma compradora a desmarcava e o material ia às demais.
  const abrir = () => {
    setMarcadas([]);
    setAberta(true);
  };
  const todas = pendentes.length > 0 && pendentes.every((c) => marcadas.includes(c.id));
  const alternar = (id: string) =>
    setMarcadas((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  return (
    <>
      <button type="button" disabled={pendente} className={className} onClick={abrir}>
        {t("liberar")}
      </button>
      {aberta && (
        <Janela
          titulo={t("liberarPara", { numero: versao.numero, material })}
          rotuloFechar={t("fechar")}
          fechar={() => setAberta(false)}
          largura="max-w-md"
        >
          <p className="text-muted mb-3 text-sm">
            {t("liberarExplicacao")} <Ajuda texto={t("liberacao.ajuda")} />
          </p>
          <label className="text-text mb-2 flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={todas}
              onChange={() => setMarcadas(todas ? [] : pendentes.map((c) => c.id))}
            />
            {t("todasAsCompradoras")}
          </label>
          <ul className="mb-4 space-y-1 pl-5">
            {versao.compradoras.map((c) => (
              <li key={c.id}>
                <label className="text-text flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={c.liberada}
                    checked={c.liberada || marcadas.includes(c.id)}
                    onChange={() => alternar(c.id)}
                  />
                  {c.nome}
                  {c.liberada && <span className="text-muted text-xs">({t("jaLiberada")})</span>}
                </label>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="border-border text-text rounded-md border px-3 py-1.5 text-sm"
              onClick={() => setAberta(false)}
            >
              {t("cancelar")}
            </button>
            <button
              type="button"
              disabled={pendente || marcadas.length === 0}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60"
              onClick={() => {
                setAberta(false);
                executar(() => liberarVersaoDoEbookAcao(versao.id, marcadas));
              }}
            >
              {t("liberar")}
            </button>
          </div>
        </Janela>
      )}
    </>
  );
}

/** "Liberada para: A, B" (lado vendedor). */
export function LiberadaPara({ versao }: { versao: VersaoDoEbook }) {
  const t = useTranslations("ebook");
  const nomes = versao.compradoras.filter((c) => c.liberada).map((c) => c.nome);
  if (!nomes.length) return null;
  return <span className="text-muted text-xs">{t("liberadaPara", { nomes: nomes.join(", ") })}</span>;
}

/**
 * Pedido de liberação com alçada (2026-12-08): "Aguardando aprovação para o lado comprador"
 * (ou "recusada") com o "?" das regras e, para quem tem alçada, Aprovar e Recusar.
 */
export function PedidoDeLiberacao({
  versao,
  pendente,
  executar,
}: {
  versao: VersaoDoEbook;
  pendente: boolean;
  executar: (fn: () => Promise<{ erro?: string; avisados?: number }>, confirmar?: string) => void;
}) {
  const t = useTranslations("ebook.liberacao");
  const l = versao.liberacao;
  if (!l) return null;
  return (
    <span className="block text-xs whitespace-normal">
      <span
        className={
          l.situacao === "recusada"
            ? "text-danger flex items-center gap-1"
            : "text-warning flex items-center gap-1"
        }
      >
        {t(l.situacao, { compradoras: l.compradoras.join(", "), nome: l.pedidaPor ?? "—" })}
        <Ajuda texto={t("ajuda")} />
      </span>
      {versao.podeDecidirLiberacao && (
        <span className="flex items-center gap-3">
          <button
            type="button"
            disabled={pendente}
            onClick={() => executar(() => decidirLiberacaoDoEbookAcao(versao.id, true))}
            className="text-primary font-medium"
          >
            {t("aprovar")}
          </button>
          <button
            type="button"
            disabled={pendente}
            onClick={() =>
              executar(() => decidirLiberacaoDoEbookAcao(versao.id, false), t("confirmarRecusa"))
            }
            className="text-danger font-medium"
          >
            {t("recusar")}
          </button>
          <Ajuda texto={t("ajudaRecusar")} />
        </span>
      )}
    </span>
  );
}

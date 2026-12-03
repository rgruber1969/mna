"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { salvarIaExternaAcao, salvarLeituraPorIaAcao } from "@/app/acoes/assistente";
import { Ajuda, Aviso } from "@/components/ui/basicos";
import { ConsumoDaIa } from "@/components/ui/consumo-da-ia";
import type { ConfiguracaoDaIa } from "@/server/services/assistente-ia";

/**
 * Configurações → Inteligência artificial (ADR-0023, etapa 1): liga ou
 * desliga a IA externa no "Pergunte ao sistema" e explica o que sai do
 * servidor. A chave do provedor fica só no servidor (nunca aparece aqui).
 */
export function PainelDeIa({ config }: { config: ConfiguracaoDaIa }) {
  const t = useTranslations("configuracoes.ia");
  const router = useRouter();
  const [ligada, setLigada] = useState(config.ligada);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();
  const trocar = () =>
    iniciar(async () => {
      if (!ligada && !window.confirm(t("confirmarLigar"))) return;
      const r = await salvarIaExternaAcao(!ligada);
      if (r.erro) return setErro(r.erro);
      setErro(null);
      setLigada(!ligada);
      router.refresh();
    });
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <p className="text-text flex items-center gap-2 text-sm font-medium">
          {t("titulo")}
          <ConsumoDaIa />
        </p>
        <p className="text-muted text-xs">{t("explicacao")}</p>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {!config.chaveConfigurada && <Aviso>{t("semChave")}</Aviso>}
      <label className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={ligada}
          disabled={salvando}
          onClick={trocar}
          className={`${ligada ? "bg-primary" : "bg-border"} relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-60`}
        >
          <span
            className={`${ligada ? "translate-x-6" : "translate-x-1"} bg-background inline-block h-4 w-4 rounded-full transition-transform duration-150`}
          />
        </button>
        <span className="text-text text-sm">{ligada ? t("ligada") : t("desligada")}</span>
      </label>
      <div className="border-border rounded-lg border p-4 text-xs">
        <p className="text-text mb-2 font-semibold">{t("oQueSai")}</p>
        <ul className="text-muted list-disc space-y-1 pl-4">
          <li>{t("sai1")}</li>
          <li>{t("sai2")}</li>
          <li>{t("sai3")}</li>
          <li>{t("sai4")}</li>
        </ul>
        <p className="text-text mt-3 mb-2 font-semibold">{t("oQueNaoSai")}</p>
        <ul className="text-muted list-disc space-y-1 pl-4">
          <li>{t("naoSai1")}</li>
          <li>{t("naoSai2")}</li>
          <li>{t("naoSai3")}</li>
        </ul>
      </div>
      <dl className="text-muted grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        <dt>{t("provedor")}</dt>
        <dd className="text-text">{t("provedorNome", { modelo: config.modelo })}</dd>
        <dt>{t("limite")}</dt>
        <dd className="text-text">
          {t("limiteValor", { usadas: config.usadasHoje, limite: config.limiteDiario })}
        </dd>
      </dl>
      <p className="text-muted text-xs">{t("contrato")}</p>
      <LeituraPorIa config={config} />
    </div>
  );
}

/**
 * Leitura por IA no cadastro por documento (ADR-0030): segunda chave. Só liga
 * depois que o console marcar o contrato com o provedor como assinado.
 */
function LeituraPorIa({ config }: { config: ConfiguracaoDaIa }) {
  const t = useTranslations("leituraPorIa");
  const router = useRouter();
  const [ligada, setLigada] = useState(config.leituraNoCadastro && config.contratoAssinado);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();
  const bloqueada = !config.contratoAssinado;
  const trocar = () =>
    iniciar(async () => {
      if (!ligada && !window.confirm(t("confirmarLigar"))) return;
      const r = await salvarLeituraPorIaAcao(!ligada);
      if (r.erro) return setErro(r.erro);
      setErro(null);
      setLigada(!ligada);
      router.refresh();
    });
  return (
    <div className="border-border space-y-3 border-t pt-4">
      <p className="text-text flex items-center gap-2 text-sm font-medium">
        {t("titulo")}
        <Ajuda texto={t("ajuda")} />
      </p>
      <p className="text-muted text-xs">{t("explicacao")}</p>
      {erro && <Aviso>{erro}</Aviso>}
      {bloqueada && <Aviso>{t("bloqueadaPeloConsole")}</Aviso>}
      {!config.chaveConfigurada && <Aviso>{t("semChave")}</Aviso>}
      <label className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={ligada}
          aria-label={t("titulo")}
          disabled={salvando || bloqueada}
          onClick={trocar}
          className={`${ligada ? "bg-primary" : "bg-border"} relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-60`}
        >
          <span
            className={`${ligada ? "translate-x-6" : "translate-x-1"} bg-background inline-block h-4 w-4 rounded-full transition-transform duration-150`}
          />
        </button>
        <span className="text-text text-sm">{ligada ? t("ligada") : t("desligada")}</span>
      </label>
    </div>
  );
}

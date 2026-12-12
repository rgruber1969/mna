"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  consumoDaIaPorUsuarioAcao,
  salvarIaExternaAcao,
  salvarLeituraDeImagemPorIaAcao,
  salvarLeituraPorIaAcao,
} from "@/app/acoes/assistente";
import { Ajuda, Aviso } from "@/components/ui/basicos";
import { ConsumoDaIa } from "@/components/ui/consumo-da-ia";
import { Janela } from "@/components/ui/janela";
import type { ConfiguracaoDaIa } from "@/server/services/assistente-ia";
import type { ConsumoDoUsuario } from "@/server/services/uso-da-ia";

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
          {t("limiteValor", { usadas: config.usadasHoje, limite: config.limiteDiario })} <DetalharConsumo />
        </dd>
      </dl>
      <p className="text-muted text-xs">{t("contrato")}</p>
      <LeituraPorIa config={config} />
      <LeituraDeImagemPorIa config={config} />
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

/**
 * Leitura da imagem do documento de identidade por IA (adendo de 2026-12-12 ao ADR-0030): chave
 * própria, separada da leitura de texto. A imagem vai inteira, sem máscara; só liga depois que o
 * console marcar o contrato com o provedor como assinado, com confirmação explícita.
 */
function LeituraDeImagemPorIa({ config }: { config: ConfiguracaoDaIa }) {
  const t = useTranslations("leituraPorIa.imagem");
  const tLeitura = useTranslations("leituraPorIa");
  const router = useRouter();
  const [ligada, setLigada] = useState(config.leituraDeImagem && config.contratoAssinado);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();
  const bloqueada = !config.contratoAssinado;
  const trocar = () =>
    iniciar(async () => {
      if (!ligada && !window.confirm(t("confirmarLigar"))) return;
      const r = await salvarLeituraDeImagemPorIaAcao(!ligada);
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
      {!config.chaveConfigurada && <Aviso>{tLeitura("semChave")}</Aviso>}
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

/** "Detalhar": janela com os usos da IA por pessoa, hoje e no mês (só administrador). */
function DetalharConsumo() {
  const t = useTranslations("configuracoes.ia.detalhar");
  const [linhas, setLinhas] = useState<ConsumoDoUsuario[] | null>(null);
  const [aberta, setAberta] = useState(false);
  const [erro, setErro] = useState(false);
  const abrir = async () => {
    setAberta(true);
    setErro(false);
    setLinhas(null);
    try {
      setLinhas(await consumoDaIaPorUsuarioAcao());
    } catch {
      setErro(true);
    }
  };
  return (
    <>
      <button type="button" onClick={abrir} className="text-primary ml-1 font-medium underline">
        {t("botao")}
      </button>
      {aberta && (
        <Janela titulo={t("titulo")} rotuloFechar={t("fechar")} fechar={() => setAberta(false)}>
          <p className="text-muted mb-3 text-xs">{t("sobre")}</p>
          {erro ? (
            <Aviso>{t("erro")}</Aviso>
          ) : linhas === null ? (
            <p className="text-muted text-sm">{t("carregando")}</p>
          ) : linhas.length === 0 ? (
            <p className="text-muted text-sm">{t("vazio")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted text-left text-xs">
                    <th className="py-2 pr-3 font-medium">{t("pessoa")}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t("hoje")}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t("mes")}</th>
                    <th className="py-2 pr-3 font-medium">{t("porFuncionalidade")}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t("tokens")}</th>
                    <th className="py-2 text-right font-medium">{t("custo")}</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {linhas.map((l) => (
                    <tr key={l.usuarioId || "removido"} className="text-text">
                      <td className="py-2 pr-3">{l.nome || t("removido")}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{l.hoje}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{l.mes}</td>
                      <td className="text-muted py-2 pr-3 text-xs">
                        {t("funcionalidades", {
                          perguntas: l.porFuncionalidade.assistente,
                          onepager: l.porFuncionalidade.onepager,
                          cadastro: l.porFuncionalidade.leitura_cadastro,
                          imagem: l.porFuncionalidade.leitura_imagem,
                        })}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {l.tokensMes.toLocaleString("pt-BR")}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {l.custoMes === null ? "—" : `US$ ${l.custoMes.toFixed(2)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Janela>
      )}
    </>
  );
}

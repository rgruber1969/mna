"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  definirRedeDoPerfilAcao,
  limparRedeDoEscritorioAcao,
  salvarRedeDoEscritorioAcao,
} from "@/app/acoes/rede-do-escritorio";
import { comConfirmacao } from "@/components/acesso/confirmacao-recente";
import { Ajuda, Aviso } from "@/components/ui/basicos";
import type { ItemDaRede, RedeDoEscritorio } from "@/server/services/rede-do-escritorio";

const campo = "border-border bg-background text-text rounded-md border px-2 py-1.5 text-sm";
const botao = "border-border text-text rounded-md border px-3 py-1.5 text-sm font-medium disabled:opacity-60";
const principal =
  "bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60";

/** Configurações → Rede do escritório (ADR-0033): lista de IPs e faixas. */
export function FormRedeDoEscritorio({ dados }: { dados: RedeDoEscritorio }) {
  const t = useTranslations("configuracoes.rede");
  const router = useRouter();
  const [itens, setItens] = useState<ItemDaRede[]>(
    dados.itens.length ? dados.itens : [{ endereco: "", descricao: "" }],
  );
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const mudar = (i: number, x: Partial<ItemDaRede>) =>
    setItens((l) => l.map((item, k) => (k === i ? { ...item, ...x } : item)));
  const salvar = async () => {
    setOcupado(true);
    setErro(null);
    setOk(false);
    const r = await comConfirmacao(() => salvarRedeDoEscritorioAcao(itens));
    setOcupado(false);
    if (r.erro) return setErro(r.erro);
    setOk(true);
    router.refresh();
  };
  const usarMeuIp = () =>
    dados.seuIp &&
    setItens((l) => [
      ...l.filter((x) => x.endereco || x.descricao),
      { endereco: dados.seuIp!, descricao: "" },
    ]);

  return (
    <div className="max-w-3xl">
      <h2 className="text-text mb-1 flex items-center gap-1 text-base font-semibold">
        {t("titulo")} <Ajuda texto={t("ajuda")} />
      </h2>
      <p className="text-muted mb-3 text-sm">{t("explicacao")}</p>
      <p className="text-text mb-1 text-sm">
        {t("seuIp")} <strong>{dados.seuIp ?? t("desconhecido")}</strong>
      </p>
      <p className="text-muted mb-4 text-sm">
        {dados.perfisMarcados.length
          ? t("perfisMarcados", { nomes: dados.perfisMarcados.map((p) => p.nome).join(", ") })
          : t("nenhumPerfil")}
      </p>
      {dados.voceRestrito && <Aviso>{t("voceRestrito")}</Aviso>}
      <table className="mb-3 w-full text-sm">
        <thead>
          <tr className="text-muted text-left text-xs">
            <th className="py-1 pr-2 font-medium">{t("endereco")}</th>
            <th className="py-1 pr-2 font-medium">{t("descricao")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {itens.map((item, i) => (
            <tr key={i}>
              <td className="py-1 pr-2">
                <input
                  value={item.endereco}
                  onChange={(e) => mudar(i, { endereco: e.target.value })}
                  placeholder="203.0.113.10 ou 203.0.113.0/24"
                  aria-label={t("endereco")}
                  className={`${campo} w-full`}
                />
              </td>
              <td className="py-1 pr-2">
                <input
                  value={item.descricao}
                  onChange={(e) => mudar(i, { descricao: e.target.value })}
                  placeholder={t("descricaoExemplo")}
                  aria-label={t("descricao")}
                  maxLength={80}
                  className={`${campo} w-full`}
                />
              </td>
              <td className="py-1">
                <button
                  type="button"
                  onClick={() => setItens((l) => l.filter((_, k) => k !== i))}
                  className="text-danger text-xs"
                >
                  {t("remover")}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={botao}
          onClick={() => setItens((l) => [...l, { endereco: "", descricao: "" }])}
        >
          {t("incluir")}
        </button>
        {dados.seuIp && (
          <button type="button" className={botao} onClick={usarMeuIp}>
            {t("incluirMeuIp")}
          </button>
        )}
        <button type="button" className={principal} disabled={ocupado} onClick={salvar}>
          {ocupado ? t("salvando") : t("salvar")}
        </button>
      </div>
      {erro && (
        <div className="mt-3">
          <Aviso>{erro}</Aviso>
        </div>
      )}
      {ok && (
        <div className="mt-3">
          <Aviso tipo="ok">{t("salva")}</Aviso>
        </div>
      )}
    </div>
  );
}

/** Perfil → "Só entra pela rede do escritório" (ADR-0033). */
export function BotaoRedeDoPerfil({ perfilId, soRede }: { perfilId: string; soRede: boolean }) {
  const t = useTranslations("configuracoes.rede.perfil");
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const alternar = async () => {
    setOcupado(true);
    setErro(null);
    const r = await comConfirmacao(() => definirRedeDoPerfilAcao(perfilId, !soRede));
    setOcupado(false);
    if (r.erro) return setErro(r.erro);
    router.refresh();
  };
  return (
    <>
      <p className="text-muted mb-4 text-sm">
        {soRede ? t("marcado") : t("naoMarcado")} <Ajuda texto={t("ajuda")} />
      </p>
      <button type="button" className={botao} disabled={ocupado} onClick={alternar}>
        {soRede ? t("desmarcar") : t("marcar")}
      </button>
      {erro && (
        <div className="mt-3">
          <Aviso>{erro}</Aviso>
        </div>
      )}
    </>
  );
}

/** Console → limpar a lista de IPs do tenant (socorro, ADR-0033). */
export function BotaoLimparRede({ tenantId, itens }: { tenantId: string; itens: number }) {
  const t = useTranslations("configuracoes.rede.console");
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const limpar = async () => {
    if (!window.confirm(t("confirmar"))) return;
    setOcupado(true);
    const r = await limparRedeDoEscritorioAcao(tenantId);
    setOcupado(false);
    if (r.erro) return setErro(r.erro);
    router.refresh();
  };
  return (
    <>
      <p className="text-muted mb-4 text-sm">{itens ? t("comLista", { n: itens }) : t("semLista")}</p>
      {itens > 0 && (
        <button type="button" className={botao} disabled={ocupado} onClick={limpar}>
          {t("limpar")}
        </button>
      )}
      {erro && <p className="text-danger mt-2 text-sm">{erro}</p>}
    </>
  );
}

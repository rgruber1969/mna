"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { salvarConfiguracaoDaAssinaturaAcao, testarConexaoDaAssinaturaAcao } from "@/app/acoes/assinaturas";
import { Aviso } from "@/components/ui/basicos";
import { ItemDoBacklog } from "@/components/ui/item-do-backlog";
import type { ConfiguracaoDaAssinatura } from "@/server/services/assinaturas";

const campo =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none";

/** Configurações → Assinatura eletrônica (ADR-0024): plataforma, ambiente e token (nunca mostrado). */
export function PainelDeAssinatura({ config }: { config: ConfiguracaoDaAssinatura }) {
  const t = useTranslations("assinatura.configuracao");
  const router = useRouter();
  const [plataforma, setPlataforma] = useState<"zapsign" | "">(config.plataforma ?? "");
  const [ambiente, setAmbiente] = useState(config.ambiente);
  const [token, setToken] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, iniciar] = useTransition();
  const [testando, iniciarTeste] = useTransition();
  const salvar = () =>
    iniciar(async () => {
      setErro(null);
      setOk(null);
      const r = await salvarConfiguracaoDaAssinaturaAcao({ plataforma, ambiente, token });
      if (r.erro) return setErro(r.erro);
      setToken("");
      setOk(t("salvo"));
      router.refresh();
    });
  const testar = () =>
    iniciarTeste(async () => {
      setErro(null);
      setOk(null);
      const r = await testarConexaoDaAssinaturaAcao();
      if (r.erro) setErro(r.erro);
      else setOk(t("conexaoOk"));
    });
  return (
    <div className="max-w-2xl space-y-4 text-sm">
      <div>
        <p className="text-text flex items-center gap-2 font-medium">
          {t("titulo")}
          <ItemDoBacklog tela="assinatura" />
        </p>
        <p className="text-muted text-xs">{t("explicacao")}</p>
      </div>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <label className="block">
        <span className="text-muted mb-1 block">{t("plataforma")}</span>
        <select
          value={plataforma}
          onChange={(e) => setPlataforma(e.target.value as "zapsign" | "")}
          className={campo}
        >
          <option value="">{t("nenhuma")}</option>
          <option value="zapsign">ZapSign</option>
        </select>
      </label>
      {plataforma && (
        <>
          <label className="block">
            <span className="text-muted mb-1 block">{t("ambiente")}</span>
            <select
              value={ambiente}
              onChange={(e) => setAmbiente(e.target.value as "teste" | "producao")}
              className={campo}
            >
              <option value="teste">{t("teste")}</option>
              <option value="producao">{t("producao")}</option>
            </select>
          </label>
          <label className="block">
            <span className="text-muted mb-1 block">{t("token")}</span>
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={config.tokenConfigurado ? "••••••••••••" : ""}
              className={campo}
            />
            <span className="text-muted mt-1 block text-xs">
              {config.tokenConfigurado ? t("tokenConfigurado") : t("tokenDica")}
            </span>
          </label>
          {ambiente === "teste" && <p className="text-muted text-xs">{t("contaTeste")}</p>}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={salvando}
          onClick={salvar}
          className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          {salvando ? t("salvando") : t("salvar")}
        </button>
        {config.plataforma && config.tokenConfigurado && (
          <button
            type="button"
            disabled={testando}
            onClick={testar}
            className="border-border text-text rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
          >
            {testando ? t("testando") : t("testar")}
          </button>
        )}
      </div>
      {config.plataforma && (
        <div className="border-border rounded-lg border p-4 text-xs">
          <p className="text-text mb-1 font-semibold">{t("aviso")}</p>
          <code className="bg-surface text-text block rounded px-2 py-1 break-all">
            {config.enderecoDoAviso}
          </code>
          <p className="text-muted mt-2">{t("avisoDica")}</p>
        </div>
      )}
    </div>
  );
}

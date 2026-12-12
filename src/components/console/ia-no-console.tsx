"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { salvarIaDoTenantAcao, salvarPadraoDaIaAcao } from "@/app/acoes/ia-no-console";
import { useAcaoComAtualizacao } from "@/components/usuarios/formularios";
import { Ajuda, Aviso, Botao } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import type { IaNoConsole, TenantNaIa } from "@/server/services/ia-no-console";

const entrada =
  "border-border bg-background text-text focus:border-primary w-full rounded-md border px-2 py-1 text-sm outline-none";

function Modelos({
  modelos,
  atual,
  vazio,
  rotulo,
}: {
  modelos: string[];
  atual: string | null;
  vazio: string;
  rotulo: string;
}) {
  return (
    <select name="modelo" defaultValue={atual ?? ""} aria-label={rotulo} className={entrada}>
      <option value="">{vazio}</option>
      {modelos.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );
}

/** Modelo e limite diário padrão de todos os tenants. */
export function FormPadraoDaIa({ dados }: { dados: IaNoConsole }) {
  const t = useTranslations("consoleIa");
  const [estado, acao, enviando] = useAcaoComAtualizacao(salvarPadraoDaIaAcao);
  return (
    <form action={acao} className="space-y-3">
      {estado?.erro && <Aviso>{estado.erro}</Aviso>}
      {estado?.ok && <Aviso tipo="ok">{estado.ok}</Aviso>}
      <label className="block text-sm">
        <span className="text-text mb-1 block font-medium">{t("padrao.modelo")}</span>
        <Modelos
          modelos={dados.modelos}
          atual={dados.padrao.modelo}
          vazio={t("padrao.usarReserva", { modelo: dados.reserva.modelo })}
          rotulo={t("padrao.modelo")}
        />
      </label>
      <label className="block text-sm">
        <span className="text-text mb-1 block font-medium">{t("padrao.limite")}</span>
        <input
          name="limiteDiario"
          type="number"
          min={1}
          inputMode="numeric"
          defaultValue={dados.padrao.limiteDiario ?? ""}
          placeholder={t("padrao.limiteReserva", { limite: dados.reserva.limiteDiario })}
          className={entrada}
        />
      </label>
      <Botao disabled={enviando}>{enviando ? t("salvando") : t("salvar")}</Botao>
    </form>
  );
}

/** Uma linha por escritório: exceção de modelo e de limite e o contrato com o provedor. */
export function LinhaDeTenantNaIa({ tenant, dados }: { tenant: TenantNaIa; dados: IaNoConsole }) {
  const t = useTranslations("consoleIa");
  const [estado, acao, enviando] = useAcaoComAtualizacao(salvarIaDoTenantAcao);
  return (
    <li className="py-3">
      <form action={acao} className="space-y-2">
        <input type="hidden" name="tenantId" value={tenant.id} />
        <p className="text-text text-sm font-medium">
          {tenant.nome} <span className="text-muted text-xs font-normal">({tenant.slug})</span>
        </p>
        {estado?.erro && <Aviso>{estado.erro}</Aviso>}
        {estado?.ok && <Aviso tipo="ok">{estado.ok}</Aviso>}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="text-muted mb-1 block">{t("tenant.modelo")}</span>
            <Modelos
              modelos={dados.modelos}
              atual={tenant.modelo}
              vazio={t("tenant.usarPadrao")}
              rotulo={t("tenant.modeloDe", { nome: tenant.nome })}
            />
          </label>
          <label className="block text-xs">
            <span className="text-muted mb-1 block">{t("tenant.limite")}</span>
            <input
              name="limiteDiario"
              type="number"
              min={1}
              inputMode="numeric"
              defaultValue={tenant.limiteDiario ?? ""}
              placeholder={t("tenant.usarPadrao")}
              aria-label={t("tenant.limiteDe", { nome: tenant.nome })}
              className={entrada}
            />
          </label>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-text flex items-center gap-2 text-sm">
            <input type="checkbox" name="contratoAssinado" defaultChecked={tenant.contratoAssinado} />
            {t("tenant.contrato")}
          </label>
          <Ajuda texto={t("tenant.contratoAjuda")} />
        </div>
        <p className="text-muted text-xs">
          {tenant.leituraLigada ? t("tenant.leituraLigada") : t("tenant.leituraDesligada")}
        </p>
        <p className="text-muted text-xs">
          {tenant.leituraDeImagemLigada ? t("tenant.imagemLigada") : t("tenant.imagemDesligada")}
        </p>
        <Botao disabled={enviando}>{enviando ? t("salvando") : t("salvar")}</Botao>
      </form>
    </li>
  );
}

/** Botão "Por escritório": abre a janela central com a exceção de cada escritório. */
export function PorEscritorioNaIa({ dados }: { dados: IaNoConsole }) {
  const t = useTranslations("consoleIa");
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className="border-border text-text hover:bg-surface rounded-md border px-3 py-1.5 text-sm font-medium"
      >
        {t("tenant.titulo")}
      </button>
      {aberta && (
        <Janela titulo={t("tenant.titulo")} rotuloFechar={t("fechar")} fechar={() => setAberta(false)}>
          <p className="text-muted text-xs">{t("tenant.sobre")}</p>
          {dados.tenants.length === 0 ? (
            <p className="text-muted py-2 text-sm">{t("nenhumTenant")}</p>
          ) : (
            <ul className="divide-border divide-y">
              {dados.tenants.map((x) => (
                <LinhaDeTenantNaIa key={x.id} tenant={x} dados={dados} />
              ))}
            </ul>
          )}
        </Janela>
      )}
    </>
  );
}

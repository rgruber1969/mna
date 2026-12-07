"use client";

import { useTranslations } from "next-intl";
import { previaDoModeloAcao } from "@/app/acoes/emails";
import { BotaoDePreviaDeEmail } from "@/components/ui/previa-de-email";
import type { ModeloDeEmailNaLista } from "@/server/services/emails";

/** Configurações → E-mails: todos os e-mails do sistema, com quem recebe, quando saem e a prévia. */
export function ModelosDeEmail({ modelos }: { modelos: ModeloDeEmailNaLista[] }) {
  const t = useTranslations("configuracoes.emails");
  return (
    <section>
      <h2 className="text-text mb-1 text-base font-semibold">{t("titulo")}</h2>
      <p className="text-muted mb-4 max-w-3xl text-sm">{t("explicacao")}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-border text-muted border-b text-left">
              <th className="py-2 pr-3 font-medium">{t("colEmail")}</th>
              <th className="py-2 pr-3 font-medium">{t("colQuem")}</th>
              <th className="py-2 pr-3 font-medium">{t("colQuando")}</th>
              <th className="py-2 pr-3 font-medium">{t("colOrigem")}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {modelos.map((m) => (
              <tr key={m.tipo} className="align-top">
                <td className="text-text py-2 pr-3 font-medium">{t(`tipos.${m.tipo}.nome`)}</td>
                <td className="text-text py-2 pr-3">{t(`tipos.${m.tipo}.quem`)}</td>
                <td className="text-muted py-2 pr-3">{t(`tipos.${m.tipo}.quando`)}</td>
                <td className="text-text py-2 pr-3 whitespace-nowrap">{t(`origem.${m.origem}`)}</td>
                <td className="py-2 whitespace-nowrap">
                  <BotaoDePreviaDeEmail rotulo={t("ver")} carregar={() => previaDoModeloAcao(m.tipo)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

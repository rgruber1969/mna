import { getFormatter, getTranslations } from "next-intl/server";
import type { VencimentoDoSegredo } from "@/server/services/login-social";

const CHAVE = {
  "sem-data": "semData",
  "data-invalida": "dataInvalida",
  "em-dia": "emDia",
  perto: "perto",
  vencido: "vencido",
} as const;

/** Texto do vencimento do segredo da Microsoft (início do console e página do login social). */
export async function TextoDoVencimento({ vencimento }: { vencimento: VencimentoDoSegredo }) {
  const t = await getTranslations("console.loginSocial.vencimento");
  const formatar = await getFormatter();
  if (!("data" in vencimento)) return <>{t(CHAVE[vencimento.situacao])}</>;
  const data = formatar.dateTime(new Date(`${vencimento.data}T12:00:00Z`), {
    dateStyle: "short",
    timeZone: "UTC",
  });
  return <>{t(CHAVE[vencimento.situacao], { data, dias: Math.abs(vencimento.dias) })}</>;
}

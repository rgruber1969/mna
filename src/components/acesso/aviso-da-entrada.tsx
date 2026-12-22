"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Aviso } from "@/components/ui/basicos";

/**
 * Recusa vinda da Microsoft: conta pessoal (Outlook, Hotmail ou com e-mail de
 * outro provedor) não tem o e-mail confirmado pela Microsoft, e sem essa
 * confirmação a conta não é ligada (regra contra o ataque "nOAuth"). A dica
 * aparece em toda recusa da Microsoft, exista a conta ou não, e por isso não
 * revela nada. Vai dentro do próprio aviso, num parágrafo à parte, para ser
 * lida junto com a mensagem.
 */
function AvisoComDica({ texto, dica }: { texto: string; dica: string | null }) {
  const conteudo: ReactNode = dica ? (
    <>
      {texto}
      <span className="mt-2 block">{dica}</span>
    </>
  ) : (
    texto
  );
  return <Aviso>{conteudo}</Aviso>;
}

/** Mensagens da tela de entrada vindas de outras telas (ex.: passkey recém-cadastrada). */
export function AvisoDaEntrada() {
  const t = useTranslations("acesso.entrada");
  const params = useSearchParams();
  if (params.get("passkey") === "cadastrada") return <Aviso tipo="ok">{t("passkeyCadastrada")}</Aviso>;
  // Login pedido por um assistente de IA (OAuth do MCP, ADR-0028).
  if (params.get("oauth") === "2fa") return <Aviso tipo="ok">{t("oauth2fa")}</Aviso>;
  if (params.get("oauth")) return <Aviso tipo="ok">{t("oauth")}</Aviso>;
  // Retorno do Google ou da Microsoft sem sessão: mesma mensagem para e-mail sem
  // convite, sem acesso a este endereço ou sem conta (não revela se a conta existe).
  if (params.get("erro") === "social") {
    if (params.get("error") === "access_denied") return <Aviso>{t("social.cancelado")}</Aviso>;
    const dica = params.get("provedor") === "microsoft" ? t("social.microsoftPessoal") : null;
    return <AvisoComDica texto={t("social.semConvite")} dica={dica} />;
  }
  return null;
}

/**
 * Volta do Google ou da Microsoft sem aceitar o convite: diz o motivo sem
 * mostrar dados (nem o e-mail usado no provedor).
 */
export function AvisoDoConvite() {
  const t = useTranslations("acesso.convite.social");
  const params = useSearchParams();
  if (params.get("erro") !== "social") return null;
  const motivo = params.get("error");
  if (motivo === "access_denied") return <Aviso>{t("cancelado")}</Aviso>;
  const dica = params.get("provedor") === "microsoft" ? t("microsoftPessoal") : null;
  const texto = motivo === "email_diferente_do_convite" ? t("emailDiferente") : t("naoAceito");
  return <AvisoComDica texto={texto} dica={dica} />;
}

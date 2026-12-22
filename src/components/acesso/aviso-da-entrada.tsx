"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Aviso } from "@/components/ui/basicos";

/**
 * Recusa vinda da Microsoft: conta pessoal (Outlook, Hotmail ou com e-mail de
 * outro provedor) não tem o e-mail confirmado pela Microsoft, e sem essa
 * confirmação a conta não é ligada (regra contra o ataque "nOAuth"). A dica
 * aparece em toda recusa da Microsoft, exista a conta ou não, e por isso não
 * revela nada.
 */
function DicaDaMicrosoft({ chave }: { chave: "acesso.entrada.social" | "acesso.convite.social" }) {
  const t = useTranslations(chave);
  return <p className="text-muted mb-4 text-sm leading-relaxed">{t("microsoftPessoal")}</p>;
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
    const tl = (k: "cancelado" | "semConvite") => t(`social.${k}`);
    if (params.get("error") === "access_denied") return <Aviso>{tl("cancelado")}</Aviso>;
    return (
      <>
        <Aviso>{tl("semConvite")}</Aviso>
        {params.get("provedor") === "microsoft" && <DicaDaMicrosoft chave="acesso.entrada.social" />}
      </>
    );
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
  const dica = params.get("provedor") === "microsoft" && <DicaDaMicrosoft chave="acesso.convite.social" />;
  if (motivo === "email_diferente_do_convite")
    return (
      <>
        <Aviso>{t("emailDiferente")}</Aviso>
        {dica}
      </>
    );
  return (
    <>
      <Aviso>{t("naoAceito")}</Aviso>
      {dica}
    </>
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Aviso } from "@/components/ui/basicos";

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
    return <Aviso>{params.get("error") === "access_denied" ? tl("cancelado") : tl("semConvite")}</Aviso>;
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
  if (motivo === "email_diferente_do_convite") return <Aviso>{t("emailDiferente")}</Aviso>;
  return <Aviso>{t("naoAceito")}</Aviso>;
}

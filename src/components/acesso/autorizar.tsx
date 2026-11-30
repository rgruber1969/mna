"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { responderAutorizacaoAcao } from "@/app/acoes/conexoes-mcp";
import type { Estado } from "@/app/acoes/acesso";
import { Aviso, Botao } from "@/components/ui/basicos";

/**
 * Botões da tela de consentimento do OAuth do MCP (ADR-0028). A ação devolve
 * o endereço de volta ao aplicativo (com o código, se autorizado), e o
 * navegador segue para lá.
 */
export function FormAutorizacao({ consulta }: { consulta: string }) {
  const t = useTranslations("acesso.autorizar");
  const [estado, acao, enviando] = useActionState(async (anterior: Estado, dados: FormData) => {
    const r = await responderAutorizacaoAcao(anterior, dados);
    if (r?.destino) window.location.assign(r.destino);
    return r;
  }, undefined);
  return (
    <form action={acao}>
      {estado?.erro && <Aviso>{estado.erro}</Aviso>}
      <input type="hidden" name="consulta" value={consulta} />
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="submit"
          name="decisao"
          value="recusar"
          disabled={enviando}
          className="border-border text-text hover:border-primary rounded-md border px-4 py-2.5 text-sm font-medium disabled:opacity-60"
        >
          {t("recusar")}
        </button>
        <Botao type="submit" name="decisao" value="autorizar" disabled={enviando}>
          {enviando ? t("aguarde") : t("autorizar")}
        </Botao>
      </div>
    </form>
  );
}

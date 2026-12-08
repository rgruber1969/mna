"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { aceitarTermosAcao } from "@/app/acoes/termos";
import type { Estado } from "@/app/acoes/acesso";
import { Aviso, Botao } from "@/components/ui/basicos";

/** Caixa "Li e aceito" e o botão; aceito, recarrega a página pedida. */
export function FormAceitarTermos() {
  const t = useTranslations("termos.tela");
  const [marcado, setMarcado] = useState(false);
  const [estado, acao, enviando] = useActionState(async (anterior: Estado, dados: FormData) => {
    const r = await aceitarTermosAcao(anterior, dados);
    if (r?.ok) window.location.reload();
    return r;
  }, undefined);
  return (
    <form action={acao} className="flex flex-col gap-4">
      {estado?.erro && <Aviso>{estado.erro}</Aviso>}
      <label className="text-text flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="concordo"
          checked={marcado}
          onChange={(e) => setMarcado(e.target.checked)}
          className="accent-primary mt-0.5 h-4 w-4"
        />
        {t("concordo")}
      </label>
      <Botao disabled={!marcado || enviando}>{enviando ? t("aceitando") : t("aceitar")}</Botao>
      <p className="text-muted text-xs">{t("registro")}</p>
    </form>
  );
}

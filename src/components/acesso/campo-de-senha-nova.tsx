"use client";

import { useState, type ComponentProps } from "react";
import { useTranslations } from "next-intl";
import { Campo } from "@/components/ui/basicos";
import { nivelDaSenha, TAMANHO_MINIMO_DA_SENHA } from "@/config/forca-da-senha";

/** Cor de cada barrinha acesa, por nível (cores de situação, fixas: ADR-0010). */
const COR = ["", "bg-danger", "bg-warning", "bg-success", "bg-success"] as const;
const NOMES = ["curta", "fraca", "razoavel", "boa", "forte"] as const;

/**
 * Campo de senha nova com medidor de força e dicas. Só orienta: a regra que
 * vale é a do servidor (12 caracteres, qualquer composição).
 */
export function CampoDeSenhaNova({ rotulo, ...props }: { rotulo: string } & ComponentProps<"input">) {
  const t = useTranslations("acesso.forcaDaSenha");
  const [senha, setSenha] = useState("");
  const nivel = nivelDaSenha(senha);
  return (
    <div className="mb-4">
      <div className="[&>label]:mb-2">
        <Campo
          rotulo={rotulo}
          {...props}
          type="password"
          autoComplete="new-password"
          minLength={TAMANHO_MINIMO_DA_SENHA}
          aria-describedby="forca-da-senha dicas-da-senha"
          onChange={(e) => setSenha(e.target.value)}
        />
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <span
            key={n}
            className={`h-1.5 flex-1 rounded-sm transition-colors ${senha && nivel >= n ? COR[nivel] : "bg-border"}`}
          />
        ))}
      </div>
      <p id="forca-da-senha" aria-live="polite" className="text-muted mt-1 text-xs">
        {senha ? t(`niveis.${NOMES[nivel]}`, { minimo: TAMANHO_MINIMO_DA_SENHA }) : t("vazia")}
      </p>
      <ul id="dicas-da-senha" className="text-muted mt-2 list-disc space-y-0.5 pl-4 text-xs">
        <li>{t("dicaTamanho", { minimo: TAMANHO_MINIMO_DA_SENHA })}</li>
        <li>{t("dicaFrase")}</li>
        <li>{t("dicaEvitar")}</li>
      </ul>
    </div>
  );
}

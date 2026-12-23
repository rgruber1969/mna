"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { excluirNegocioAcao } from "@/app/acoes/negocios";
import { useAcaoComAtualizacao } from "@/components/usuarios/formularios";
import { Janela } from "@/components/ui/janela";

/** Compara o que foi digitado com o codinome: sem espaços nas pontas e sem diferença de maiúsculas. */
export function codinomeConfere(digitado: string, codinome: string): boolean {
  return digitado.trim().toLocaleLowerCase("pt-BR") === codinome.trim().toLocaleLowerCase("pt-BR");
}

/**
 * Excluir negócio não pode ser desfeito: em vez da caixinha do navegador
 * (fácil de confirmar no reflexo), abre uma janela do sistema e só libera o
 * botão depois que a pessoa digita o codinome do negócio. A regra de quem
 * pode excluir, a confirmação recente e a recusa com conteúdo continuam no
 * serviço.
 */
export function ExcluirNegocio({ id, nome, codinome }: { id: string; nome: string; codinome: string }) {
  const t = useTranslations("negocios.tela.exclusao");
  const [aberta, setAberta] = useState(false);
  const [digitado, setDigitado] = useState("");
  const [estado, executar, enviando] = useAcaoComAtualizacao(excluirNegocioAcao);
  const confere = codinomeConfere(digitado, codinome);
  const fechar = () => {
    if (enviando) return;
    setAberta(false);
    setDigitado("");
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className="border-danger text-danger rounded-md border px-3 py-1 text-xs font-medium"
      >
        {t("botao")}
      </button>
      {aberta && (
        <Janela titulo={t("titulo")} rotuloFechar={t("cancelar")} fechar={fechar} largura="max-w-md">
          <form action={executar}>
            <input type="hidden" name="id" value={id} />
            <p className="text-text mb-3 text-sm">{t("texto", { nome })}</p>
            <label className="mb-4 block">
              <span className="text-text mb-1 block text-sm font-medium">{t("digite", { codinome })}</span>
              <input
                value={digitado}
                onChange={(e) => setDigitado(e.target.value)}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className="border-border bg-background text-text focus:border-danger w-full rounded-md border px-3 py-2 text-sm outline-none"
              />
            </label>
            {estado?.erro && (
              <p
                role="alert"
                className="text-danger border-danger bg-danger-soft mb-4 rounded-md border px-3 py-2 text-sm"
              >
                {estado.erro}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={fechar}
                disabled={enviando}
                className="border-border text-text rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-60"
              >
                {t("cancelar")}
              </button>
              <button
                type="submit"
                disabled={!confere || enviando}
                className="bg-danger text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {enviando ? t("excluindo") : t("confirmar")}
              </button>
            </div>
          </form>
        </Janela>
      )}
    </>
  );
}

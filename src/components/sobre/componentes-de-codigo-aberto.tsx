"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { estiloTabela } from "@/components/ui/basicos";
import { usePaginacao } from "@/components/ui/paginacao-local";

export type ComponenteDeCodigoAberto = { nome: string; versao: string; licenca: string; link: string };

/**
 * Aba "Componentes de código aberto" da tela Sobre: a lista vem de
 * `src/config/componentes-de-codigo-aberto.json`, gerada no build
 * (`pnpm licencas:gerar`), com busca por nome ou licença.
 */
export function ComponentesDeCodigoAberto({ itens }: { itens: ComponenteDeCodigoAberto[] }) {
  const t = useTranslations("sobre.componentes");
  const [busca, setBusca] = useState("");
  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return itens;
    return itens.filter((i) => i.nome.toLowerCase().includes(q) || i.licenca.toLowerCase().includes(q));
  }, [busca, itens]);
  const { atual, controles } = usePaginacao(filtrados);
  return (
    <div>
      <p className="text-muted mb-4 text-sm leading-relaxed">{t("intro", { total: itens.length })}</p>
      <label className="mb-4 block max-w-sm">
        <span className="sr-only">{t("buscar")}</span>
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t("buscar")}
          className="border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none"
        />
      </label>
      {filtrados.length === 0 ? (
        <p className="text-muted text-sm">{t("nenhum")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("colunaNome")}</th>
                <th className={estiloTabela.th}>{t("colunaVersao")}</th>
                <th className={estiloTabela.th}>{t("colunaLicenca")}</th>
                <th className={estiloTabela.th}>{t("colunaLink")}</th>
              </tr>
            </thead>
            <tbody>
              {atual.map((i) => (
                <tr key={`${i.nome}@${i.versao}`} className={estiloTabela.linha}>
                  <td className={`${estiloTabela.td} text-text font-medium`}>{i.nome}</td>
                  <td className={`${estiloTabela.td} text-muted`}>{i.versao}</td>
                  <td className={`${estiloTabela.td} text-muted`}>{i.licenca}</td>
                  <td className={estiloTabela.td}>
                    <a
                      href={i.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary break-all"
                    >
                      {t("abrir")}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {controles}
    </div>
  );
}

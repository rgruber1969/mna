import { getTranslations } from "next-intl/server";
import { produto } from "@/config/produto";

const SECOES_DOS_TERMOS = [
  "objeto",
  "conta",
  "uso",
  "conteudo",
  "disponibilidade",
  "responsabilidade",
  "alteracoes",
] as const;
const SECOES_DA_PRIVACIDADE = [
  "papeis",
  "dados",
  "finalidades",
  "compartilhamento",
  "retencao",
  "direitos",
  "seguranca",
  "contato",
] as const;

/**
 * Aba "Termos de uso e privacidade" da tela Sobre. O texto é um MODELO
 * GENÉRICO, marcado como rascunho: precisa ser revisado pelo jurídico antes
 * de valer (mensagens: sobre.termos). Os termos levam à política de
 * privacidade, na mesma aba (âncora #politica-de-privacidade).
 */
export async function TermosEPrivacidade() {
  const t = await getTranslations("sobre.termos");
  const v = { produto: produto.nome };
  const p = "text-muted text-sm leading-relaxed";
  return (
    <div>
      <div
        role="note"
        className="border-warning bg-warning/10 text-warning mb-6 rounded-md border px-4 py-3 text-sm"
      >
        <strong className="font-semibold">{t("rascunhoTitulo")}</strong> {t("rascunho")}
      </div>
      <nav aria-label={t("indice")} className="mb-6 flex flex-wrap gap-4 text-sm">
        <a href="#termos-de-uso" className="text-primary font-medium">
          {t("termosTitulo")}
        </a>
        <a href="#politica-de-privacidade" className="text-primary font-medium">
          {t("privacidadeTitulo")}
        </a>
      </nav>
      <section id="termos-de-uso" className="mb-8 scroll-mt-6">
        <h3 className="text-text mb-1 text-base font-semibold">{t("termosTitulo")}</h3>
        <p className={`${p} mb-4`}>{t("termosIntro", v)}</p>
        {SECOES_DOS_TERMOS.map((s, i) => (
          <div key={s} className="mb-4">
            <h4 className="text-text mb-1 text-sm font-semibold">
              {i + 1}. {t(`termos.${s}.titulo`)}
            </h4>
            <p className={p}>{t(`termos.${s}.texto`, v)}</p>
          </div>
        ))}
        <p className={p}>
          {t("termosPrivacidade", v)}{" "}
          <a href="#politica-de-privacidade" className="text-primary font-medium">
            {t("privacidadeTitulo")}
          </a>
          .
        </p>
      </section>
      <section id="politica-de-privacidade" className="scroll-mt-6">
        <h3 className="text-text mb-1 text-base font-semibold">{t("privacidadeTitulo")}</h3>
        <p className={`${p} mb-4`}>{t("privacidadeIntro", v)}</p>
        {SECOES_DA_PRIVACIDADE.map((s, i) => (
          <div key={s} className="mb-4">
            <h4 className="text-text mb-1 text-sm font-semibold">
              {i + 1}. {t(`privacidade.${s}.titulo`)}
            </h4>
            <p className={p}>{t(`privacidade.${s}.texto`, v)}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

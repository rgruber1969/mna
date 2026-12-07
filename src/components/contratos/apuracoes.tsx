"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { lancarApuracaoAcao } from "@/app/acoes/contratos";
import { previaDaApuracaoAcao } from "@/app/acoes/emails";
import { BotaoDePreviaDeEmail } from "@/components/ui/previa-de-email";
import { valorDaApuracao, type RegraVariavel } from "@/config/apuracao-variavel";
import { lerNumero } from "@/config/ofertas";
import { Aviso, Botao, estiloTabela } from "@/components/ui/basicos";
import { CampoDeValor, formatarValor } from "@/components/ui/campo-de-valor";

type Apuracao = {
  id: string;
  competencia: string;
  horas: string | null;
  base: string | null;
  valorCalculado: string;
  valorFinal: string;
  tetoAplicado: boolean;
  observacao: string | null;
  lancadoPor: string | null;
  financeiroAvisadoEm: string | null;
  atualizadoEm: string;
};

const campo = "border-border bg-background text-text rounded-md border px-3 py-1.5 text-sm";
const moeda = (v: number | string) =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const mesAno = (c: string) => `${c.slice(5)}/${c.slice(0, 4)}`;
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
const numeroOuNulo = (v: string) => {
  const n = lerNumero(v);
  return n !== null && !Number.isNaN(Number(n)) ? Number(n) : null;
};

/** Aba "Apurações" do contrato: lançamento mensal dos honorários variáveis e histórico. */
export function ApuracoesDoContrato({
  contratoId,
  regra,
  criterio,
  podeLancar,
  total,
  itens,
  mesAtual,
}: {
  contratoId: string;
  regra: RegraVariavel;
  criterio: "horas" | "percentual" | "outro";
  podeLancar: boolean;
  total: string;
  itens: Apuracao[];
  /** AAAA-MM de hoje (limite do campo de competência). */
  mesAtual: string;
}) {
  const t = useTranslations("contratos.apuracoes");
  const router = useRouter();
  const [competencia, setCompetencia] = useState(mesAtual);
  const [horas, setHoras] = useState("");
  const [base, setBase] = useState("");
  const [observacao, setObservacao] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);

  const previa = valorDaApuracao(regra, {
    horas: criterio === "horas" ? numeroOuNulo(horas) : null,
    base: criterio === "horas" ? null : numeroOuNulo(base),
  });

  async function lancar() {
    const existe = itens.some((i) => i.competencia === competencia);
    if (existe && !confirm(t("confirmarSubstituir", { mes: mesAno(competencia) }))) return;
    setErro(null);
    setOk(null);
    setPendente(true);
    const r = await lancarApuracaoAcao(contratoId, { competencia, horas, base, observacao });
    setPendente(false);
    if (r.erro) return setErro(r.erro);
    setOk(
      [
        t(r.substituiu ? "substituida" : "lancada", { valor: moeda(r.valorFinal ?? 0) }),
        t(r.aviso === "email" ? "avisoEmail" : "avisoInterno"),
      ].join(" "),
    );
    router.refresh();
  }

  function editar(i: Apuracao) {
    setCompetencia(i.competencia);
    setHoras(i.horas === null ? "" : String(Number(i.horas)).replace(".", ","));
    setBase(i.base === null ? "" : formatarValor(i.base));
    setObservacao(i.observacao ?? "");
    setOk(null);
  }

  return (
    <div className="space-y-4">
      <p className="text-muted text-sm">{t("ajuda")}</p>
      {erro && <Aviso>{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      {podeLancar && (
        <form
          className="border-border grid gap-4 rounded-md border p-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void lancar();
          }}
        >
          <label>
            <span className="text-muted mb-1 block text-xs">{t("competencia")}</span>
            <input
              type="month"
              required
              max={mesAtual}
              value={competencia}
              onChange={(e) => setCompetencia(e.target.value)}
              className={`${campo} w-full`}
            />
          </label>
          {criterio === "horas" ? (
            <label>
              <span className="text-muted mb-1 block text-xs">{t("horas")}</span>
              <input
                inputMode="decimal"
                required
                value={horas}
                onChange={(e) => setHoras(e.target.value)}
                className={`${campo} w-full`}
              />
            </label>
          ) : (
            <label>
              <span className="text-muted mb-1 block text-xs">
                {criterio === "percentual" ? t("base") : t("valorApurado")}
              </span>
              <CampoDeValor valor={base} mudar={setBase} required />
            </label>
          )}
          <label className="sm:col-span-2">
            <span className="text-muted mb-1 block text-xs">{t("observacao")}</span>
            <input
              value={observacao}
              maxLength={2000}
              onChange={(e) => setObservacao(e.target.value)}
              className={`${campo} w-full`}
            />
          </label>
          <p className="text-text text-sm font-medium sm:col-span-2" aria-live="polite">
            {previa &&
              (previa.tetoAplicado
                ? t("previaTeto", { valor: moeda(previa.final), calculado: moeda(previa.calculado) })
                : t("previa", { valor: moeda(previa.final) }))}
          </p>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Botao type="submit" disabled={pendente || !previa}>
              {pendente ? t("lancando") : t("lancar")}
            </Botao>
            <BotaoDePreviaDeEmail
              desabilitado={!previa}
              carregar={() => previaDaApuracaoAcao(contratoId, { competencia, horas, base, observacao })}
            />
          </div>
        </form>
      )}

      {itens.length === 0 ? (
        <p className="text-muted text-sm">{t("nenhuma")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("colCompetencia")}</th>
                <th className={estiloTabela.th}>{t("colLancado")}</th>
                <th className={estiloTabela.th}>{t("colValor")}</th>
                <th className={estiloTabela.th}>{t("colQuem")}</th>
                <th className={estiloTabela.th}>{t("colAviso")}</th>
                {podeLancar && <th className={estiloTabela.th} />}
              </tr>
            </thead>
            <tbody>
              {itens.map((i) => (
                <tr key={i.id} className={estiloTabela.linha}>
                  <td className={estiloTabela.td}>{mesAno(i.competencia)}</td>
                  <td className={`${estiloTabela.td} text-xs`}>
                    {i.horas !== null ? `${Number(i.horas).toLocaleString("pt-BR")} h` : moeda(i.base ?? 0)}
                    {i.observacao && <span className="text-muted block">{i.observacao}</span>}
                  </td>
                  <td className={estiloTabela.td}>
                    {moeda(i.valorFinal)}
                    {i.tetoAplicado && (
                      <span className="text-muted block text-xs">{t("limiteAplicado")}</span>
                    )}
                  </td>
                  <td className={`${estiloTabela.td} text-xs`}>{i.lancadoPor ?? "—"}</td>
                  <td className={`${estiloTabela.td} text-xs`}>
                    {i.financeiroAvisadoEm
                      ? t("avisadoEm", { data: quando(i.financeiroAvisadoEm) })
                      : t("semAviso")}
                  </td>
                  {podeLancar && (
                    <td className={estiloTabela.td}>
                      <button type="button" className="text-primary text-sm" onClick={() => editar(i)}>
                        {t("editar")}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {itens.length > 0 && (
        <p className="text-text text-sm font-medium">{t("total", { valor: moeda(total) })}</p>
      )}
    </div>
  );
}

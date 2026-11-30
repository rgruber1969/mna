"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  excluirReferenciaDeMercadoAcao,
  salvarReferenciaDeMercadoAcao,
} from "@/app/acoes/referencias-de-mercado";
import { BotaoDeAcao, useAcaoComAtualizacao } from "@/components/usuarios/formularios";
import { Aviso, Botao, Campo } from "@/components/ui/basicos";

export type ReferenciaNaTela = {
  id: string;
  tipo: "beta" | "premioDeMercado" | "riscoPais" | "premioEspecifico";
  setor: string | null;
  valor: number;
  data: string;
  fonte: string;
  exemplo: boolean;
};

const TIPOS = ["beta", "premioDeMercado", "riscoPais", "premioEspecifico"] as const;

/**
 * Formulário de um número de referência (beta por setor ou prêmio), com data
 * e fonte. Sem `inicial`, cadastra; com `inicial`, altera.
 */
export function FormReferenciaDeMercado({ inicial }: { inicial?: ReferenciaNaTela }) {
  const t = useTranslations("referenciasDeMercado");
  const [estado, acao, enviando] = useAcaoComAtualizacao(salvarReferenciaDeMercadoAcao);
  const [tipo, setTipo] = useState<ReferenciaNaTela["tipo"]>(inicial?.tipo ?? "beta");
  return (
    <form action={acao}>
      {estado?.erro && <Aviso>{estado.erro}</Aviso>}
      {estado?.ok && <Aviso tipo="ok">{estado.ok}</Aviso>}
      {inicial && <input type="hidden" name="id" value={inicial.id} />}
      <label className="mb-4 block">
        <span className="text-text mb-1 block text-sm font-medium">{t("campos.tipo")}</span>
        <select
          name="tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as ReferenciaNaTela["tipo"])}
          className="border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none"
        >
          {TIPOS.map((x) => (
            <option key={x} value={x}>
              {t(`tipos.${x}`)}
            </option>
          ))}
        </select>
      </label>
      {tipo === "beta" && (
        <Campo rotulo={t("campos.setor")} name="setor" defaultValue={inicial?.setor ?? ""} required />
      )}
      <Campo
        rotulo={tipo === "beta" ? t("campos.valorBeta") : t("campos.valorPremio")}
        name="valor"
        inputMode="decimal"
        defaultValue={inicial ? String(inicial.valor).replace(".", ",") : ""}
        required
      />
      <Campo rotulo={t("campos.data")} name="data" type="date" defaultValue={inicial?.data ?? ""} required />
      <Campo rotulo={t("campos.fonte")} name="fonte" defaultValue={inicial?.fonte ?? ""} required />
      <label className="text-text mb-4 flex items-center gap-2 text-sm">
        <input type="checkbox" name="exemplo" defaultChecked={inicial?.exemplo ?? false} />
        {t("campos.exemplo")}
      </label>
      <Botao disabled={enviando}>{enviando ? t("salvando") : inicial ? t("salvar") : t("cadastrar")}</Botao>
    </form>
  );
}

/** Linha da tabela: número, data, fonte, aviso de exemplo, alterar e excluir. */
export function LinhaDeReferencia({ r }: { r: ReferenciaNaTela }) {
  const t = useTranslations("referenciasDeMercado");
  const [editando, setEditando] = useState(false);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-sm">
          <p className="text-text font-medium">
            {r.tipo === "beta" ? r.setor : t(`tipos.${r.tipo}`)}:{" "}
            <span className="tabular-nums">
              {r.valor.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}
              {r.tipo === "beta" ? "" : "%"}
            </span>
            {r.exemplo && <span className="text-warning ml-2 text-xs font-semibold">{t("exemplo")}</span>}
          </p>
          <p className="text-muted text-xs">
            {t("fonteEData", { fonte: r.fonte, data: r.data.split("-").reverse().join("/") })}
          </p>
        </div>
        <span className="flex gap-2">
          <button
            type="button"
            onClick={() => setEditando((x) => !x)}
            className="border-primary text-primary rounded-md border px-3 py-1 text-xs font-medium"
          >
            {editando ? t("fechar") : t("alterar")}
          </button>
          <BotaoDeAcao
            acao={excluirReferenciaDeMercadoAcao}
            campos={{ id: r.id }}
            rotulo={t("excluir")}
            confirmar={t("confirmarExcluir")}
            perigo
          />
        </span>
      </div>
      {editando && (
        <div className="border-border mt-3 rounded-lg border p-3">
          <FormReferenciaDeMercado inicial={r} />
        </div>
      )}
    </li>
  );
}

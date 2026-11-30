"use client";

import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  consultarCnpjAcao,
  criarEmpresaRapidaAcao,
  podeCriarEmpresaRapidaAcao,
  type ResultadoEmpresaRapida,
} from "@/app/acoes/cadastros";
import { Aviso, Botao, Campo } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import { cnpjValido, digitandoCnpj, formatarCnpj } from "@/config/documentos";

/**
 * "+ Nova empresa" nos seletores de empresa (oferta, negócio e contrato): um
 * único componente. Abre uma janela com CNPJ (consulta à base pública),
 * razão social e nome fantasia; cria pelo serviço de empresas e devolve a
 * empresa para o formulário de origem já selecionar. Só aparece para quem
 * pode criar empresas (na oferta, também editar o negócio).
 */

/** Valor da opção "+ Nova empresa" dentro de um <select>. */
export const NOVA_EMPRESA = "__nova-empresa";

export type EmpresaCriada = { id: string; nome: string };

/** Contexto: na oferta, a nova empresa entra no negócio como compradora. */
export type ContextoNovaEmpresa = { compradoraDoNegocio?: string };

/** Pergunta uma vez ao servidor se a pessoa pode criar empresas neste contexto. */
export function usePodeCriarEmpresa(contexto: ContextoNovaEmpresa = {}): boolean {
  const [pode, setPode] = useState(false);
  const chave = contexto.compradoraDoNegocio ?? "";
  useEffect(() => {
    let ativo = true;
    podeCriarEmpresaRapidaAcao(chave ? { compradoraDoNegocio: chave } : {})
      .then((r) => ativo && setPode(r))
      .catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [chave]);
  return pode;
}

/** A opção do <select>; trate NOVA_EMPRESA no onChange para abrir a janela. */
export function OpcaoNovaEmpresa() {
  const t = useTranslations("cadastros.novaEmpresaRapida");
  return <option value={NOVA_EMPRESA}>{t("opcao")}</option>;
}

/** Botão "+ Nova empresa" com a janela (para listas de marcar, sem <select>). */
export function BotaoNovaEmpresa({
  contexto,
  aoCriar,
}: {
  contexto?: ContextoNovaEmpresa;
  aoCriar: (e: EmpresaCriada) => void;
}) {
  const t = useTranslations("cadastros.novaEmpresaRapida");
  const pode = usePodeCriarEmpresa(contexto);
  const [aberta, setAberta] = useState(false);
  if (!pode) return null;
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} className="text-primary mt-2 text-sm font-medium">
        {t("opcao")}
      </button>
      {aberta && <JanelaNovaEmpresa contexto={contexto} fechar={() => setAberta(false)} aoCriar={aoCriar} />}
    </>
  );
}

export function JanelaNovaEmpresa({
  contexto = {},
  fechar,
  aoCriar,
}: {
  contexto?: ContextoNovaEmpresa;
  fechar: () => void;
  aoCriar: (e: EmpresaCriada) => void;
}) {
  const t = useTranslations("cadastros.novaEmpresaRapida");
  const tf = useTranslations("cadastros.formularios");
  const [v, setV] = useState({ cnpj: "", razaoSocial: "", nomeFantasia: "" });
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<Extract<ResultadoEmpresaRapida, { erro: string }> | null>(null);
  const [buscando, iniciarBusca] = useTransition();
  const [salvando, iniciarSalvar] = useTransition();
  const mudar = (campo: keyof typeof v, valor: string) => {
    setV((x) => ({ ...x, [campo]: valor }));
    setErro(null); // dados novos: a decisão anterior (usar existente) deixa de valer
    if (campo === "cnpj") setAviso(null);
  };

  function buscarCnpj() {
    if (!cnpjValido(v.cnpj)) return setAviso(tf("cnpjInvalido"));
    iniciarBusca(async () => {
      const d = await consultarCnpjAcao(v.cnpj);
      if (!d) return setAviso(tf("cnpjIndisponivel"));
      setAviso(tf("receitaPreenchida", { n: 0 }));
      setV((x) => ({
        cnpj: formatarCnpj(x.cnpj),
        razaoSocial: d.razaoSocial || x.razaoSocial,
        nomeFantasia: d.nomeFantasia || x.nomeFantasia,
      }));
    });
  }

  function salvar(opcoes: { ignorarParecida?: boolean; existenteId?: string } = {}) {
    iniciarSalvar(async () => {
      const r = await criarEmpresaRapidaAcao(v, { ...contexto, ...opcoes });
      if ("erro" in r) return setErro(r);
      aoCriar(r);
      fechar();
    });
  }

  const existente = erro?.parecida?.id ?? erro?.existenteId;
  return (
    <Janela titulo={t("titulo")} rotuloFechar={t("fechar")} fechar={fechar} largura="max-w-md">
      <form
        onSubmit={(e) => {
          // A janela é um portal: sem isto, o envio subiria ao formulário de origem (React).
          e.preventDefault();
          e.stopPropagation();
          salvar();
        }}
      >
        <p className="text-muted mb-4 text-sm">{t("explicacao")}</p>
        <div className="mb-4 flex items-end gap-2">
          <label className="block flex-1">
            <span className="text-text mb-1 block text-sm font-medium">{tf("cnpj")}</span>
            <input
              name="cnpj"
              inputMode="numeric"
              value={v.cnpj}
              onChange={(e) => mudar("cnpj", digitandoCnpj(e.target.value))}
              className="border-border bg-background text-text focus:border-primary w-full rounded-md border px-3 py-2 text-sm outline-none"
            />
          </label>
          <button
            type="button"
            onClick={buscarCnpj}
            disabled={buscando}
            className="border-primary text-primary rounded-md border px-3 py-2 text-sm font-medium disabled:opacity-60"
          >
            {buscando ? tf("buscando") : t("buscar")}
          </button>
        </div>
        {aviso && <p className="text-muted -mt-2 mb-4 text-xs">{aviso}</p>}
        <Campo
          rotulo={tf("razaoSocial")}
          name="razaoSocial"
          required
          maxLength={200}
          value={v.razaoSocial}
          onChange={(e) => mudar("razaoSocial", e.target.value)}
        />
        <Campo
          rotulo={tf("nomeFantasia")}
          name="nomeFantasia"
          maxLength={200}
          value={v.nomeFantasia}
          onChange={(e) => mudar("nomeFantasia", e.target.value)}
        />
        {erro && <Aviso>{erro.erro}</Aviso>}
        {existente ? (
          <div className="flex flex-col gap-2">
            <Botao type="button" disabled={salvando} onClick={() => salvar({ existenteId: existente })}>
              {salvando ? t("salvando") : t("usarExistente")}
            </Botao>
            {erro?.parecida && (
              <button
                type="button"
                disabled={salvando}
                onClick={() => salvar({ ignorarParecida: true })}
                className="border-border text-text rounded-md border px-3 py-2 text-sm font-medium"
              >
                {t("criarOutra")}
              </button>
            )}
          </div>
        ) : (
          <Botao type="submit" disabled={salvando}>
            {salvando ? t("salvando") : t("cadastrar")}
          </Botao>
        )}
      </form>
    </Janela>
  );
}

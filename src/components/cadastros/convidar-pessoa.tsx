"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Aviso, Botao } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";
import { FormConvidarUsuario } from "@/components/usuarios/formularios";

/**
 * "Convidar" no cadastro de uma pessoa (tela e tabela de Pessoas): abre o
 * convite numa janela, já com nome e e-mail, e mostra ali o resultado. Antes
 * era um link para Usuários (com o e-mail no endereço), onde o formulário
 * ficava no fim da página e a confirmação fora da tela.
 */
export function ConvidarPessoa({
  nome,
  email,
  perfis,
  className = "",
}: {
  nome: string;
  email: string;
  perfis: { id: string; nome: string; descricao: string }[];
  className?: string;
}) {
  const t = useTranslations("cadastros.acessoDaPessoa");
  const router = useRouter();
  const [aberta, setAberta] = useState(false);
  const [enviado, setEnviado] = useState<string | null>(null);
  const fechar = () => {
    setAberta(false);
    // Só agora recarrega a página (a situação passa a "convite enviado").
    if (enviado) router.refresh();
    setEnviado(null);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => setAberta(true)}
        className={`text-primary shrink-0 text-xs font-medium ${className}`}
      >
        {t("convidar")}
      </button>
      {aberta && (
        <Janela
          titulo={t("tituloJanela", { nome })}
          rotuloFechar={t("fechar")}
          fechar={fechar}
          largura="max-w-md"
        >
          {enviado ? (
            <>
              <Aviso tipo="ok">{enviado}</Aviso>
              <Botao type="button" onClick={fechar}>
                {t("fechar")}
              </Botao>
            </>
          ) : (
            <FormConvidarUsuario perfis={perfis} inicial={{ nome, email }} aoEnviar={setEnviado} />
          )}
        </Janela>
      )}
    </>
  );
}

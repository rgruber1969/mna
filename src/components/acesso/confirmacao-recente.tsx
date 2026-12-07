"use client";

import { startAuthentication } from "@simplewebauthn/browser";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { confirmarOperacaoSensivelAcao, iniciarConfirmacaoAcao } from "@/app/acoes/confirmacao";
import { JANELA_DA_CONFIRMACAO_S, precisaDeConfirmacao } from "@/config/confirmacao";
import { Aviso, Botao, Campo } from "@/components/ui/basicos";
import { Janela } from "@/components/ui/janela";

/**
 * "Confirme que é você" (autenticacao-e-sessao.md): diálogo único, montado uma vez no layout do tenant.
 * Quando o serviço responde que precisa de confirmação recente, `comConfirmacao` abre o diálogo, espera
 * a pessoa confirmar (passkey, código do autenticador ou senha, conforme o que ela tem) e repete a ação.
 * Quem decide se precisa confirmar é sempre o serviço; aqui só se pergunta e se repete.
 */

type Resolvedor = (confirmou: boolean) => void;
let abrir: ((resolver: Resolvedor) => void) | null = null;

/** Abre o diálogo e devolve true se a pessoa confirmou, false se cancelou. */
export function pedirConfirmacao(): Promise<boolean> {
  return new Promise((resolver) => (abrir ? abrir(resolver) : resolver(false)));
}

/**
 * Executa a ação; se o serviço pedir a confirmação recente, abre o diálogo e, confirmado, repete a ação
 * uma vez. Cancelado, devolve o resultado original (a mensagem "Confirme que é você para continuar").
 */
export async function comConfirmacao<T>(executar: () => Promise<T>): Promise<T> {
  const primeira = await executar();
  if (!precisaDeConfirmacao(primeira)) return primeira;
  return (await pedirConfirmacao()) ? executar() : primeira;
}

type Pedido = Awaited<ReturnType<typeof iniciarConfirmacaoAcao>>;

export function DialogoDeConfirmacao() {
  const t = useTranslations("confirmacao");
  const [esperando, setEsperando] = useState<Resolvedor[]>([]);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const aberto = esperando.length > 0;

  useEffect(() => {
    abrir = (resolver) => setEsperando((atuais) => [...atuais, resolver]);
    return () => {
      abrir = null;
    };
  }, []);

  // Ao abrir, pergunta ao servidor como confirmar (e, na passkey, prepara o desafio).
  useEffect(() => {
    if (!aberto) return;
    let ativo = true;
    iniciarConfirmacaoAcao().then((r) => ativo && setPedido(r));
    return () => {
      ativo = false;
    };
  }, [aberto]);

  const encerrar = useCallback(
    (confirmou: boolean) => {
      esperando.forEach((resolver) => resolver(confirmou));
      setEsperando([]);
      setPedido(null);
      setValor("");
      setErro(null);
    },
    [esperando],
  );

  async function enviar(dados: { codigo?: string; senha?: string; resposta?: unknown }) {
    setOcupado(true);
    setErro(null);
    try {
      const r = await confirmarOperacaoSensivelAcao(dados);
      if (r.erro) setErro(r.erro);
      else encerrar(true);
    } finally {
      setOcupado(false);
    }
  }

  async function comPasskey() {
    if (!pedido || !("opcoes" in pedido)) return;
    setOcupado(true);
    setErro(null);
    try {
      const resposta = await startAuthentication({ optionsJSON: pedido.opcoes as never });
      await enviar({ resposta });
    } catch {
      setErro(t("passkeyCancelada"));
      // O desafio é de uso único: pede outro para a próxima tentativa.
      iniciarConfirmacaoAcao().then(setPedido);
      setOcupado(false);
    }
  }

  function aoEnviar(e: FormEvent) {
    e.preventDefault();
    if (!pedido || !("metodo" in pedido)) return;
    void enviar(pedido.metodo === "totp" ? { codigo: valor } : { senha: valor });
  }

  if (!aberto) return null;
  const metodo = pedido && "metodo" in pedido ? pedido.metodo : null;
  return (
    <Janela titulo={t("titulo")} rotuloFechar={t("fechar")} fechar={() => encerrar(false)} largura="max-w-md">
      {!pedido && <p className="text-muted text-sm">{t("preparando")}</p>}
      {pedido && "erro" in pedido && <Aviso>{pedido.erro}</Aviso>}
      {metodo === "passkey" && (
        <div>
          <p className="text-text mb-4 text-sm">{t("introPasskey")}</p>
          {erro && <Aviso>{erro}</Aviso>}
          <Botao type="button" onClick={comPasskey} disabled={ocupado}>
            {ocupado ? t("aguardandoPasskey") : t("usarPasskey")}
          </Botao>
        </div>
      )}
      {(metodo === "totp" || metodo === "senha") && (
        <form onSubmit={aoEnviar}>
          <p className="text-text mb-4 text-sm">{metodo === "totp" ? t("introTotp") : t("introSenha")}</p>
          {erro && <Aviso>{erro}</Aviso>}
          <Campo
            rotulo={metodo === "totp" ? t("rotuloCodigo") : t("rotuloSenha")}
            type={metodo === "totp" ? "text" : "password"}
            inputMode={metodo === "totp" ? "numeric" : undefined}
            autoComplete={metodo === "totp" ? "one-time-code" : "current-password"}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            autoFocus
            required
          />
          <Botao type="submit" disabled={ocupado || !valor.trim()}>
            {ocupado ? t("conferindo") : t("confirmar")}
          </Botao>
        </form>
      )}
      {metodo && (
        <p className="text-muted mt-4 text-xs">
          {t("validade", {
            minutos: pedido && "minutos" in pedido ? pedido.minutos : JANELA_DA_CONFIRMACAO_S / 60,
          })}
        </p>
      )}
    </Janela>
  );
}

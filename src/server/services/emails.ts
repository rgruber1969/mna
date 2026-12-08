import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import {
  CATALOGO_DE_EMAILS,
  TIPOS_DE_EMAIL,
  type ConteudoMontado,
  type TipoDeEmail,
} from "@/server/email/catalogo";
import type { Tradutor } from "@/i18n/servidor";
import { previaDoEmail, type PreviaDoEmail } from "@/server/email/previa";
import { exigirAdministrador, type Acesso } from "./acesso";
import { marcaParaEmail } from "./marca";
import { LIMITES_DO_TEXTO, limparTexto } from "./emails-personalizados";

/**
 * Modelos de e-mail (Configurações → E-mails): a lista de todos os e-mails
 * que o sistema envia, com quem dispara (uma pessoa ou o próprio sistema), e
 * a prévia de cada um com a marca do escritório e dados fictícios. Só
 * administradores; nada é enviado.
 */
export type ModeloDeEmailNaLista = { tipo: TipoDeEmail; origem: "pessoa" | "sistema" };

export function modelosDeEmail(acesso: Acesso | null): ModeloDeEmailNaLista[] {
  exigirAdministrador(acesso);
  return TIPOS_DE_EMAIL.map((tipo) => ({ tipo, origem: CATALOGO_DE_EMAILS[tipo].origem }));
}

export async function previaDoModeloDeEmail(
  acesso: Acesso | null,
  tipo: string,
  /** Textos ainda não gravados (editor da aba E-mails), para conferir antes de salvar. */
  rascunho?: { introducao: string; assinatura: string },
): Promise<PreviaDoEmail | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  if (!(TIPOS_DE_EMAIL as string[]).includes(tipo))
    return { erro: "configuracoes.emails.erros.naoEncontrado" };
  const d = CATALOGO_DE_EMAILS[tipo as TipoDeEmail] as unknown as {
    montar: (t: Tradutor, p: unknown) => ConteudoMontado;
    exemplo: (t: Tradutor) => unknown;
  };
  const [t, marcaGravada] = await Promise.all([tradutor(), marcaParaEmail(a.tenant.id)]);
  const marca =
    rascunho && marcaGravada
      ? {
          ...marcaGravada,
          textos: {
            ...marcaGravada.textos,
            [tipo]: {
              introducao: limparTexto(rascunho.introducao.slice(0, LIMITES_DO_TEXTO.introducao)),
              assinatura: limparTexto(rascunho.assinatura.slice(0, LIMITES_DO_TEXTO.assinatura)),
            },
          },
        }
      : marcaGravada;
  return previaDoEmail({ para: ["maria.exemplo@exemplo.test"], conteudo: d.montar(t, d.exemplo(t)), marca });
}

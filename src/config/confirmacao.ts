/**
 * Confirmação recente de operações sensíveis (autenticacao-e-sessao.md, "Confirmar que é você").
 * Arquivo compartilhado entre servidor e navegador: só constantes e funções puras.
 */

/** Por quanto tempo a confirmação vale dentro da sessão, se o tenant não mudou (minutos). */
export const MINUTOS_DA_CONFIRMACAO_PADRAO = 5;
/** Faixa que o administrador do tenant pode escolher em Configurações → Prazos. */
export const MINUTOS_DA_CONFIRMACAO_MIN = 1;
export const MINUTOS_DA_CONFIRMACAO_MAX = 15;
/** Janela padrão, em segundos. */
export const JANELA_DA_CONFIRMACAO_S = MINUTOS_DA_CONFIRMACAO_PADRAO * 60;

/**
 * Prefixo invisível (espaço de largura zero) da mensagem "precisa confirmar". Todas as ações devolvem o
 * erro do serviço como texto; com este prefixo a tela reconhece o pedido e abre o diálogo, sem que cada
 * ação precise de um campo novo. Se o diálogo não abrir, a pessoa vê só a frase.
 */
export const MARCA_DE_CONFIRMACAO = "​";

/** O resultado de uma ação (qualquer formato com `erro` em texto) pede a confirmação recente? */
export function precisaDeConfirmacao(resultado: unknown): boolean {
  if (!resultado || typeof resultado !== "object") return false;
  const erro = (resultado as { erro?: unknown }).erro;
  return typeof erro === "string" && erro.startsWith(MARCA_DE_CONFIRMACAO);
}

/** Chave de mensagem do erro devolvido pelos serviços quando falta a confirmação recente. */
export const CONFIRMACAO_NECESSARIA = "confirmacao.erros.necessaria";

/**
 * Pedido do titular de dados (LGPD; dados-pessoais.md, "Pedido do titular").
 * Prazo legal e rótulo gravado no cadastro quando o pedido é atendido (anonimização no lugar).
 */
export const PRAZO_LEGAL_DO_TITULAR_DIAS = 15;
/** A partir de quantos dias para o fim do prazo a tela passa a alertar. */
export const DIAS_DE_ALERTA_DO_TITULAR = 5;

export const CANAIS_DO_TITULAR = ["email", "telefone", "carta", "presencial", "formulario", "outro"] as const;

/** Nome que fica no cadastro depois de anonimizado (sequencial por tenant). */
export const nomeDeTitularAnonimizado = (numero: number) => `Titular anonimizado nº ${numero}`;

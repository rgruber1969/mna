/**
 * Porta única de entrada (ADR-0023, regra 11): a paleta de comandos (Ctrl K)
 * oferece "Perguntar ao sistema" quando o texto digitado parece uma pergunta.
 * Regra simples e previsível: termina com "?", começa com palavra de
 * pergunta ou pedido ("quais", "quanto", "mostre"…) ou tem 5 palavras ou mais.
 */

const INICIOS =
  /^(qua(l|is)|quant[oa]s?|quando|como|onde|quem|por ?que|porque|o que|que|ha|existe[m]?|tem|temos|liste|listar|mostre|mostrar|compare|comparar|resuma|resumir|me (diga|mostre|fale)|preciso|existe)\b/;

export function parecePergunta(texto: string): boolean {
  const t = texto.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (t.length < 6) return false;
  if (t.endsWith("?")) return true;
  if (INICIOS.test(t)) return true;
  return t.split(/\s+/).length >= 5;
}

/**
 * Força estimada de uma senha nova, só para orientar quem digita (medidor nas
 * telas). A regra que vale continua a do servidor: mínimo de 12 caracteres,
 * qualquer composição (NIST 800-63B e ASVS V6.2.5; autenticacao-e-sessao.md,
 * "Senha"). Nada aqui recusa senha.
 *
 * Estimativa: tamanho × variedade de caracteres (bits), com desconto para
 * repetições, sequências (123, abc, qwerty) e palavras muito usadas.
 */

export type NivelDaSenha = 0 | 1 | 2 | 3 | 4; // 0 curta, 1 fraca, 2 razoável, 3 boa, 4 forte

export const TAMANHO_MINIMO_DA_SENHA = 12;

const MUITO_USADAS = [
  "senha",
  "password",
  "123456",
  "qwerty",
  "asdf",
  "admin",
  "brasil",
  "mudar",
  "teste",
  "abc123",
  "iloveyou",
  "letmein",
];

const SEQUENCIAS = ["0123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** Quantos caracteres fazem parte de sequências de 3 ou mais (para frente ou para trás). */
function emSequencia(s: string): number {
  const b = s.toLowerCase();
  const marcados = new Set<number>();
  for (const seq of SEQUENCIAS)
    for (const fonte of [seq, [...seq].reverse().join("")])
      for (let i = 0; i + 3 <= b.length; i++)
        if (fonte.includes(b.slice(i, i + 3))) [i, i + 1, i + 2].forEach((n) => marcados.add(n));
  return marcados.size;
}

/** Caracteres repetidos em seguida (aaa) ou blocos repetidos (abcabc). */
function repetidos(s: string): number {
  let n = 0;
  for (let i = 2; i < s.length; i++) if (s[i] === s[i - 1] && s[i] === s[i - 2]) n++;
  const metade = s.length / 2;
  if (s.length >= 6 && Number.isInteger(metade) && s.slice(0, metade) === s.slice(metade)) n += metade;
  return n;
}

export function bitsDaSenha(senha: string): number {
  let conjunto = 0;
  if (/[a-z]/.test(senha)) conjunto += 26;
  if (/[A-Z]/.test(senha)) conjunto += 26;
  if (/\d/.test(senha)) conjunto += 10;
  if (/[^a-zA-Z\d]/.test(senha)) conjunto += 33;
  if (!conjunto) return 0;
  const b = senha.toLowerCase();
  const usadas = MUITO_USADAS.filter((p) => b.includes(p)).reduce((t, p) => t + p.length, 0);
  // Cada caractere previsível vale bem pouco (cerca de 1 bit).
  const previsiveis = Math.min(senha.length, emSequencia(senha) + repetidos(senha) + usadas);
  const livres = senha.length - previsiveis;
  return livres * Math.log2(conjunto) + previsiveis;
}

export function nivelDaSenha(senha: string): NivelDaSenha {
  if ([...senha].length < TAMANHO_MINIMO_DA_SENHA) return 0;
  const bits = bitsDaSenha(senha);
  if (bits < 50) return 1;
  if (bits < 65) return 2;
  if (bits < 80) return 3;
  return 4;
}

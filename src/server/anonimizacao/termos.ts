/**
 * Motor da anonimização de clientes (dominio.md, "Anonimização de clientes"):
 * acha os nomes dos clientes (razão social, nome fantasia e variações de
 * grafia) num texto, sem diferenciar maiúsculas, minúsculas e acentos, e
 * troca cada ocorrência pelo código do cliente (C00001, C00087.001...).
 * Também sugere trechos parecidos com os nomes (erros de grafia não
 * cadastrados), para o usuário revisar antes de substituir (V2).
 *
 * Funções puras: nada aqui lê banco, arquivo ou registra texto em log.
 */

export type Termo = { termo: string; codigo: string; clienteId?: string };
export type Ocorrencia = { inicio: number; fim: number; codigo: string; termo: string };

/** Termos com menos letras que isso não são procurados (risco de trocar palavras comuns). */
export const MINIMO_DE_LETRAS = 2;
/**
 * Siglas curtas (2 letras, como "KS" ou "FS") só são trocadas quando aparecem
 * exatamente assim, em maiúsculas e como palavra inteira: "ks" ou "Fs" no meio
 * do texto não são nomes de cliente (decisão de 2026-12-07). Em outra caixa
 * ("ks", "Ks") a sigla vira sugestão em "Nomes parecidos", para a pessoa
 * marcar; aprovada e guardada como variação, passa a ser trocada exatamente
 * como foi escrita. A sigla vale sempre como está escrita (decisão de 2026-12-19).
 */
const SIGLA_CURTA = 3;

const letras = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
/** Sigla curta é trocada exatamente como está escrita no cadastro ou na variação: "KS", "ks" ou "Ks". */
const formaDaSigla = (termo: string) => termo;
const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");
/** Forma de comparar: sem acento, minúscula, espaços simples. */
export const normalizar = (s: string) =>
  semAcento(s)
    .toLowerCase()
    .replace(/[\s ]+/g, " ")
    .trim();

/** Variantes de cada letra base (com e sem acento, maiúscula e minúscula). */
const VARIANTES = (() => {
  const mapa = new Map<string, Set<string>>();
  const incluir = (c: string) => {
    const base = semAcento(c).toLowerCase();
    if (base.length !== 1 || !/[a-z]/.test(base)) return;
    if (!mapa.has(base)) mapa.set(base, new Set([base, base.toUpperCase()]));
    mapa.get(base)!.add(c);
  };
  for (let cp = 0xc0; cp <= 0x17f; cp++) incluir(String.fromCodePoint(cp));
  return mapa;
})();

// Só os caracteres especiais da expressão regular: "/" e "-" fora de colchetes
// não precisam de escape, e escapá-los é inválido com a opção "u" (nomes com
// hífen ou barra, como "Ltda - ME" e CNPJ formatado, quebravam o buscador).
const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Expressão de um termo: letras com qualquer acento ou caixa, espaços flexíveis. */
function fonteDoTermo(termo: string): string {
  if (letras(termo) < SIGLA_CURTA) return escaparRegex(formaDaSigla(termo));
  let fonte = "";
  for (const c of termo
    .normalize("NFC")
    .replace(/[\s ]+/g, " ")
    .trim()) {
    if (c === " ") {
      fonte += "[\\s\\u00a0]+";
      continue;
    }
    const base = semAcento(c).toLowerCase();
    const variantes =
      base.length === 1 && /[a-z]/.test(base)
        ? (VARIANTES.get(base) ?? new Set([base, base.toUpperCase()]))
        : undefined;
    fonte += variantes ? `[${[...variantes].join("")}]` : escaparRegex(c);
  }
  return fonte;
}

/** Termos válidos, sem repetição (o mesmo texto normalizado fica com o primeiro código). */
export function prepararTermos(termos: Termo[]): Termo[] {
  const vistos = new Map<string, Termo>();
  for (const t of termos) {
    const termo = t.termo.replace(/[\s ]+/g, " ").trim();
    if (letras(termo) < MINIMO_DE_LETRAS) continue;
    // Sigla curta: "KS" e a variação "ks" são termos diferentes (cada um troca só a sua forma).
    const chave = letras(termo) < SIGLA_CURTA ? `sigla:${formaDaSigla(termo)}` : normalizar(termo);
    if (!vistos.has(chave)) vistos.set(chave, { ...t, termo });
  }
  // Mais longos primeiro: "ABC Comércio Ltda" vence "ABC" na mesma posição.
  return [...vistos.values()].sort((a, b) => b.termo.length - a.termo.length);
}

export type Buscador = {
  termos: Termo[];
  ocorrencias: (texto: string) => Ocorrencia[];
  substituir: (texto: string) => { texto: string; ocorrencias: Ocorrencia[] };
  contem: (texto: string) => boolean;
};

/** Monta o buscador; sem termos válidos, não acha nada. */
export function criarBuscador(entrada: Termo[]): Buscador {
  const termos = prepararTermos(entrada);
  const porChave = new Map(termos.map((t) => [normalizar(t.termo), t]));
  const regex = termos.length
    ? new RegExp(
        `(?<![\\p{L}\\p{N}])(?:${termos.map((t) => fonteDoTermo(t.termo)).join("|")})(?![\\p{L}\\p{N}])`,
        "gu",
      )
    : null;
  const ocorrencias = (texto: string): Ocorrencia[] => {
    if (!regex) return [];
    const achadas: Ocorrencia[] = [];
    for (const m of texto.matchAll(regex)) {
      const t = porChave.get(normalizar(m[0]));
      if (t) achadas.push({ inicio: m.index, fim: m.index + m[0].length, codigo: t.codigo, termo: t.termo });
    }
    return achadas;
  };
  const substituir = (texto: string) => {
    const achadas = ocorrencias(texto);
    if (!achadas.length) return { texto, ocorrencias: achadas };
    let saida = "";
    let pos = 0;
    for (const o of achadas) {
      saida += texto.slice(pos, o.inicio) + o.codigo;
      pos = o.fim;
    }
    return { texto: saida + texto.slice(pos), ocorrencias: achadas };
  };
  return { termos, ocorrencias, substituir, contem: (texto) => ocorrencias(texto).length > 0 };
}

// --- Nomes parecidos (V2) ------------------------------------------------------------------

export type Parecido = {
  /** Trecho como aparece no documento (a primeira forma encontrada). */
  trecho: string;
  codigo: string;
  clienteId?: string;
  /** Termo cadastrado a que o trecho se parece. */
  termo: string;
  /** 0 a 1. */
  semelhanca: number;
  ocorrencias: number;
};

/** Distância de edição com transposição (Damerau–Levenshtein restrita), com corte. */
export function distancia(a: string, b: string, limite = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limite) return limite + 1;
  const n = b.length;
  let anterior2 = new Array<number>(n + 1).fill(0);
  let anterior = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const atual = new Array<number>(n + 1);
    atual[0] = i;
    let menor = i;
    for (let j = 1; j <= n; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        v = Math.min(v, anterior2[j - 2] + 1);
      atual[j] = v;
      if (v < menor) menor = v;
    }
    if (menor > limite) return limite + 1;
    anterior2 = anterior;
    anterior = atual;
  }
  return anterior[n];
}

const SEMELHANCA_MINIMA = 0.8;
const LETRAS_MINIMAS_PARECIDO = 5;
const MAXIMO_DE_PALAVRAS = 8;

/**
 * Trechos do texto parecidos com algum termo, mas que não são iguais a
 * nenhum (esses já são trocados). Compara janelas com o mesmo número de
 * palavras do termo; aceita até 20% de letras diferentes.
 */
export function acharParecidos(texto: string, entrada: Termo[], limite = 200): Parecido[] {
  const termos = prepararTermos(entrada)
    .map((t) => ({ ...t, norm: normalizar(t.termo) }))
    .filter((t) => t.norm.replace(/[^a-z0-9]/g, "").length >= LETRAS_MINIMAS_PARECIDO)
    .map((t) => ({ ...t, palavras: t.norm.split(" ").length }))
    .filter((t) => t.palavras <= MAXIMO_DE_PALAVRAS);
  const exatos = new Set(prepararTermos(entrada).map((t) => normalizar(t.termo)));
  const palavras = [...texto.matchAll(/[\p{L}\p{N}][\p{L}\p{N}&.'-]*/gu)].map((m) => ({
    inicio: m.index,
    fim: m.index + m[0].length,
    norm: normalizar(m[0]).replace(/[.'-]+$/, ""),
  }));
  const porTamanho = new Map<number, typeof termos>();
  for (const t of termos) {
    if (!porTamanho.has(t.palavras)) porTamanho.set(t.palavras, []);
    porTamanho.get(t.palavras)!.push(t);
  }
  const achados = new Map<string, Parecido>();
  for (const [k, lista] of porTamanho) {
    for (let i = 0; i + k <= palavras.length; i++) {
      const janela = palavras
        .slice(i, i + k)
        .map((p) => p.norm)
        .join(" ");
      if (exatos.has(janela)) continue;
      // Não junta palavras de linhas diferentes.
      const original = texto.slice(palavras[i].inicio, palavras[i + k - 1].fim);
      if (k > 1 && /\n/.test(original)) continue;
      for (const t of lista) {
        const maximo = Math.floor(t.norm.length * (1 - SEMELHANCA_MINIMA));
        if (maximo < 1 || Math.abs(t.norm.length - janela.length) > maximo) continue;
        if (t.norm[0] !== janela[0] && t.norm[1] !== janela[1]) continue;
        const d = distancia(t.norm, janela, maximo);
        if (d === 0 || d > maximo) continue;
        const chave = `${janela}|${t.codigo}`;
        const atual = achados.get(chave);
        if (atual) atual.ocorrencias++;
        else
          achados.set(chave, {
            trecho: original.replace(/[.'-]+$/, ""),
            codigo: t.codigo,
            clienteId: t.clienteId,
            termo: t.termo,
            semelhanca: Math.round((1 - d / Math.max(t.norm.length, janela.length)) * 100) / 100,
            ocorrencias: 1,
          });
        break;
      }
      if (achados.size >= limite) break;
    }
  }
  // Siglas curtas em outra caixa ("ks" para "KS"): sugestão, nunca troca automática.
  const siglas = prepararTermos(entrada).filter((t) => letras(t.termo) < SIGLA_CURTA);
  const formasExatas = new Set(siglas.map((t) => formaDaSigla(t.termo)));
  for (const t of siglas) {
    const exata = formaDaSigla(t.termo);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaparRegex(exata)}(?![\\p{L}\\p{N}])`, "giu");
    for (const m of texto.matchAll(re)) {
      if (formasExatas.has(m[0])) continue;
      const chave = `sigla|${m[0]}|${t.codigo}`;
      const atual = achados.get(chave);
      if (atual) atual.ocorrencias++;
      else
        achados.set(chave, {
          trecho: m[0],
          codigo: t.codigo,
          clienteId: t.clienteId,
          termo: t.termo,
          semelhanca: 1,
          ocorrencias: 1,
        });
    }
  }
  // Um trecho fica só com o termo mais parecido.
  const melhores = new Map<string, Parecido>();
  for (const p of achados.values()) {
    // Siglas curtas: cada forma ("ks", "Ks") é uma sugestão própria.
    const chave = letras(p.trecho) < SIGLA_CURTA ? `sigla:${p.trecho}` : normalizar(p.trecho);
    const atual = melhores.get(chave);
    if (!atual || p.semelhanca > atual.semelhanca) melhores.set(chave, p);
  }
  return [...melhores.values()].sort((a, b) => b.semelhanca - a.semelhanca || b.ocorrencias - a.ocorrencias);
}

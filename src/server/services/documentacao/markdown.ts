/**
 * Leitura simples de markdown para a página Documentação do console.
 * Só o que os documentos do projeto usam: títulos, parágrafos, listas (com
 * caixas de marcar e níveis), tabelas, blocos de código e citações. Devolve
 * dados puros (sem HTML): quem desenha é o componente, sem
 * dangerouslySetInnerHTML.
 */

export type Bloco =
  | { tipo: "titulo"; nivel: number; texto: string }
  | { tipo: "paragrafo"; texto: string }
  | { tipo: "lista"; ordenada: boolean; itens: ItemDeLista[] }
  | { tipo: "tabela"; cabecalho: string[]; linhas: string[][] }
  | { tipo: "codigo"; texto: string }
  | { tipo: "citacao"; texto: string };

export type ItemDeLista = {
  texto: string;
  marcado: boolean | null;
  filhos: ItemDeLista[];
  /** Blocos de código recuados dentro do item. */
  codigos?: string[];
};

export type Secao = { nivel: number; titulo: string; linhas: string[] };

const ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;
const CAIXA = /^\[( |x|X)\]\s+(.*)$/;

/** Divide o texto em seções pelos títulos (o texto antes do primeiro título fica com nível 0). */
export function secoes(md: string): Secao[] {
  const saida: Secao[] = [{ nivel: 0, titulo: "", linhas: [] }];
  let emCodigo = false;
  for (const linha of md.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*```/.test(linha)) emCodigo = !emCodigo;
    const m = !emCodigo && /^(#{1,6})\s+(.*)$/.exec(linha);
    if (m) saida.push({ nivel: m[1]!.length, titulo: m[2]!.trim(), linhas: [] });
    else saida.at(-1)!.linhas.push(linha);
  }
  return saida;
}

/** Itens de lista com caixas de marcar e níveis; linhas de continuação entram no texto do item. */
export function itensDeLista(linhas: string[]): ItemDeLista[] {
  const raiz: ItemDeLista[] = [];
  const pilha: { recuo: number; item: ItemDeLista }[] = [];
  let codigo: { item: ItemDeLista; recuo: number; linhas: string[] } | null = null;
  for (const linha of linhas) {
    // Bloco de código recuado dentro de um item (ex.: comando de um passo).
    if (codigo) {
      if (/^\s*```/.test(linha)) {
        (codigo.item.codigos ??= []).push(codigo.linhas.map((l) => l.slice(codigo!.recuo)).join("\n"));
        codigo = null;
      } else codigo.linhas.push(linha);
      continue;
    }
    if (/^\s+```/.test(linha) && pilha.length) {
      codigo = { item: pilha.at(-1)!.item, recuo: /^\s*/.exec(linha)![0].length, linhas: [] };
      continue;
    }
    if (!linha.trim()) continue;
    const m = ITEM.exec(linha);
    if (m) {
      const recuo = m[1]!.length;
      const caixa = CAIXA.exec(m[2]!);
      const item: ItemDeLista = {
        texto: (caixa ? caixa[2]! : m[2]!).trim(),
        marcado: caixa ? caixa[1] !== " " : null,
        filhos: [],
      };
      while (pilha.length && pilha.at(-1)!.recuo >= recuo) pilha.pop();
      (pilha.length ? pilha.at(-1)!.item.filhos : raiz).push(item);
      pilha.push({ recuo, item });
    } else if (pilha.length && /^\s+/.test(linha)) {
      const atual = pilha.at(-1)!.item;
      atual.texto = `${atual.texto} ${linha.trim()}`;
    }
  }
  return raiz;
}

function celulas(linha: string): string[] {
  return linha
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());
}

/** Primeira tabela das linhas (cabeçalho e linhas), ou null. */
export function tabela(linhas: string[]): { cabecalho: string[]; linhas: string[][] } | null {
  const i = linhas.findIndex(
    (l, n) => l.trim().startsWith("|") && /^\s*\|?\s*:?-{3,}/.test(linhas[n + 1] ?? ""),
  );
  if (i < 0) return null;
  const corpo: string[][] = [];
  for (let n = i + 2; n < linhas.length && linhas[n]!.trim().startsWith("|"); n++)
    corpo.push(celulas(linhas[n]!));
  return { cabecalho: celulas(linhas[i]!), linhas: corpo };
}

/** Converte o markdown em blocos para desenhar. */
export function blocos(md: string): Bloco[] {
  const linhas = md.replace(/\r\n/g, "\n").split("\n");
  const saida: Bloco[] = [];
  let n = 0;
  while (n < linhas.length) {
    const linha = linhas[n]!;
    if (!linha.trim()) {
      n++;
      continue;
    }
    if (/^\s*```/.test(linha)) {
      const codigo: string[] = [];
      for (n++; n < linhas.length && !/^\s*```/.test(linhas[n]!); n++) codigo.push(linhas[n]!);
      const recuo = Math.min(...codigo.filter((c) => c.trim()).map((c) => /^\s*/.exec(c)![0].length), 99);
      saida.push({ tipo: "codigo", texto: codigo.map((c) => c.slice(recuo === 99 ? 0 : recuo)).join("\n") });
      n++;
      continue;
    }
    const t = /^(#{1,6})\s+(.*)$/.exec(linha);
    if (t) {
      saida.push({ tipo: "titulo", nivel: t[1]!.length, texto: t[2]!.trim() });
      n++;
      continue;
    }
    if (linha.trim().startsWith("|")) {
      const grupo: string[] = [];
      for (; n < linhas.length && linhas[n]!.trim().startsWith("|"); n++) grupo.push(linhas[n]!);
      const tb = tabela(grupo);
      if (tb) saida.push({ tipo: "tabela", ...tb });
      else saida.push({ tipo: "paragrafo", texto: grupo.join(" ") });
      continue;
    }
    if (linha.startsWith(">")) {
      const grupo: string[] = [];
      for (; n < linhas.length && linhas[n]!.startsWith(">"); n++)
        grupo.push(linhas[n]!.replace(/^>\s?/, ""));
      saida.push({ tipo: "citacao", texto: grupo.join(" ").trim() });
      continue;
    }
    if (ITEM.test(linha)) {
      const ordenada = /^\s*\d+[.)]/.test(linha);
      const grupo: string[] = [];
      for (; n < linhas.length; n++) {
        const l = linhas[n]!;
        if (/^```/.test(l)) break;
        if (/^\s+```/.test(l)) {
          // Código recuado: pertence ao item; vai inteiro, até fechar.
          grupo.push(l);
          for (n++; n < linhas.length; n++) {
            grupo.push(linhas[n]!);
            if (/^\s*```/.test(linhas[n]!)) break;
          }
          continue;
        }
        if (!l.trim()) {
          const prox = linhas[n + 1] ?? "";
          if (ITEM.test(prox) || /^\s+\S/.test(prox)) continue;
          break;
        }
        if (!ITEM.test(l) && !/^\s+/.test(l)) break;
        grupo.push(l);
      }
      saida.push({ tipo: "lista", ordenada, itens: itensDeLista(grupo) });
      continue;
    }
    const grupo: string[] = [];
    for (; n < linhas.length; n++) {
      const l = linhas[n]!;
      if (
        !l.trim() ||
        /^(#{1,6})\s/.test(l) ||
        l.trim().startsWith("|") ||
        l.startsWith(">") ||
        /^\s*```/.test(l)
      )
        break;
      if (ITEM.test(l) && grupo.length) break;
      grupo.push(l.trim());
    }
    saida.push({ tipo: "paragrafo", texto: grupo.join(" ") });
  }
  return saida;
}

/** Texto sem marcação (para busca e títulos curtos). */
export function textoSimples(md: string): string {
  return md
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]*)\*\*/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(^|\s)_([^_]+)_(?=\s|$|[.,;:])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** Título curto de um item: o primeiro trecho em negrito ou o começo do texto. */
export function tituloDoItem(md: string): { titulo: string; resto: string } {
  const negrito = /^\*\*([^*]+)\*\*[:.]?\s*(.*)$/.exec(md.trim());
  if (negrito) return { titulo: textoSimples(negrito[1]!).replace(/[:.]$/, ""), resto: negrito[2]! };
  const simples = textoSimples(md);
  const corte = simples.search(/[.:;](\s|$)/);
  if (corte > 0 && corte < 140)
    return { titulo: simples.slice(0, corte), resto: simples.slice(corte + 1).trim() };
  return { titulo: simples.length > 140 ? `${simples.slice(0, 137)}…` : simples, resto: "" };
}

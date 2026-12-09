import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  blocos,
  itensDeLista,
  secoes,
  tabela,
  textoSimples,
  tituloDoItem,
  type Bloco,
  type ItemDeLista,
  type Secao,
} from "./markdown";

/**
 * Fontes da página Documentação do console: os próprios arquivos de docs/
 * (fonte única; nada é digitado duas vezes). Na produção eles vão junto com
 * a aplicação (outputFileTracingIncludes em next.config.ts).
 */

const raiz = () => path.join(process.cwd(), "docs");

async function ler(relativo: string): Promise<string> {
  try {
    return await readFile(path.join(raiz(), relativo), "utf8");
  } catch {
    return "";
  }
}

export type Adr = { numero: string; tema: string; decisao: string };
export type TabelaMd = { cabecalho: string[]; linhas: string[][] };
export type ItemDoBacklog = {
  area: string;
  referencia: string | null;
  titulo: string;
  resto: string;
  esforco: "configuracao" | "P" | "M" | "G" | null;
  grupo: string;
};
export type ItemSimples = { titulo: string; resto: string };
export type DiaDoHistorico = { data: string; itens: { area: string; texto: string }[] };
export type BlocoDoRoteiro = { titulo: string; itens: ItemDeLista[]; feitos: number; total: number };

export type Documentacao = {
  adrs: Adr[];
  ambientes: TabelaMd | null;
  historico: DiaDoHistorico[];
  backlog: { v1: ItemDoBacklog[]; futura: ItemDoBacklog[]; duvidas: ItemSimples[] };
  roteiro: { arquivo: string; titulo: string; aviso: string | null; blocos: BlocoDoRoteiro[] } | null;
  pendencias: { titulo: string; abertas: ItemSimples[] }[];
  resolvidas: ItemSimples[];
  procedimentos: { titulo: string; blocos: Bloco[] }[];
  contas: { titulo: string; blocos: Bloco[] }[];
};

const corpo = (s: Secao[], titulo: RegExp) => s.find((x) => titulo.test(x.titulo));

/** Tabela "Decisões em vigor" do resumo dos ADRs. */
export function lerAdrs(md: string): Adr[] {
  const tb = tabela(corpo(secoes(md), /^Decisões em vigor/)?.linhas ?? []);
  return (tb?.linhas ?? []).map((l) => ({
    numero: /\[(\d{4})\]/.exec(l[0] ?? "")?.[1] ?? textoSimples(l[0] ?? ""),
    tema: textoSimples(l[1] ?? ""),
    decisao: l[2] ?? "",
  }));
}

/** Tabela "Ambientes" de ambientes-e-dominios.md. */
export function lerAmbientes(md: string): TabelaMd | null {
  return tabela(corpo(secoes(md), /^Ambientes$/)?.linhas ?? []);
}

/** historico.md: "## AAAA-MM-DD" e linhas "- [Área] texto", da mais nova para a mais antiga. */
export function lerHistorico(md: string): DiaDoHistorico[] {
  return secoes(md)
    .filter((s) => s.nivel === 2 && /^\d{4}-\d{2}-\d{2}$/.test(s.titulo))
    .map((s) => ({
      data: s.titulo,
      itens: itensDeLista(s.linhas).map((i) => {
        const m = /^\[([^\]]+)\]\s*(.*)$/.exec(i.texto);
        return { area: m ? m[1]!.trim() : "", texto: m ? m[2]! : i.texto };
      }),
    }))
    .sort((a, b) => b.data.localeCompare(a.data));
}

function itemDoBacklog(
  texto: string,
  grupo: string,
  esforcoDoGrupo: ItemDoBacklog["esforco"],
): ItemDoBacklog {
  const m = /^\[([^\]]+)\]\s*(.*)$/.exec(texto);
  const partes = (m?.[1] ?? "").split(",").map((p) => p.trim());
  const referencia = partes.find((p) => /^ADR-\d{4}$/.test(p)) ?? null;
  const area = partes.filter((p) => p !== referencia).join(", ");
  const { titulo, resto } = tituloDoItem(m ? m[2]! : texto);
  const g = /\(Esforço ([PMG])\)/.exec(texto)?.[1] as "P" | "M" | "G" | undefined;
  return { area, referencia, titulo, resto, esforco: g ?? esforcoDoGrupo, grupo };
}

/** backlog-futuro.md: versão cliente (por esforço), versão futura e dúvidas. */
export function lerBacklog(md: string): Documentacao["backlog"] {
  const s = secoes(md);
  const v1: ItemDoBacklog[] = [];
  const futura: ItemDoBacklog[] = [];
  let parte: "v1" | "futura" | "duvidas" | null = null;
  const duvidas: ItemSimples[] = [];
  for (const x of s) {
    if (x.nivel === 2) {
      parte = /Versão cliente/i.test(x.titulo)
        ? "v1"
        : /Versão futura/i.test(x.titulo)
          ? "futura"
          : /Dúvidas/i.test(x.titulo)
            ? "duvidas"
            : null;
    }
    const esforco: ItemDoBacklog["esforco"] = /configura/i.test(x.titulo)
      ? "configuracao"
      : (((/Esforço ([PMG])/.exec(x.titulo)?.[1] as "P" | "M" | "G" | undefined) ??
          null) as ItemDoBacklog["esforco"]);
    const itens = itensDeLista(x.linhas).filter((i) => i.marcado === false);
    if (parte === "v1") v1.push(...itens.map((i) => itemDoBacklog(i.texto, x.titulo, esforco)));
    if (parte === "futura") futura.push(...itens.map((i) => itemDoBacklog(i.texto, x.titulo, esforco)));
    if (parte === "duvidas") duvidas.push(...itensDeLista(x.linhas).map((i) => tituloDoItem(i.texto)));
  }
  return { v1, futura, duvidas };
}

/** Roteiro de testes: blocos "## N. ..." com as caixas marcadas no arquivo. */
export function lerRoteiro(md: string, arquivo: string): NonNullable<Documentacao["roteiro"]> {
  const s = secoes(md);
  const titulo = s.find((x) => x.nivel === 1)?.titulo ?? arquivo;
  const aviso =
    s
      .filter((x) => x.nivel <= 1)
      .flatMap((x) => blocos(x.linhas.join("\n")))
      .find((b): b is Extract<Bloco, { tipo: "citacao" }> => b.tipo === "citacao")?.texto ?? null;
  const blocosDoRoteiro = s
    .filter((x) => x.nivel === 2)
    .map((x) => {
      const itens = itensDeLista(x.linhas);
      const comCaixa = itens.filter((i) => i.marcado !== null);
      return {
        titulo: x.titulo,
        itens,
        feitos: comCaixa.filter((i) => i.marcado).length,
        total: comCaixa.length,
      };
    });
  return { arquivo, titulo, aviso, blocos: blocosDoRoteiro };
}

/** pendencias.md: abertas por seção; marcadas e a seção "Resolvidas" vão para o fim. */
export function lerPendencias(md: string): Pick<Documentacao, "pendencias" | "resolvidas"> {
  const pendencias: Documentacao["pendencias"] = [];
  const resolvidas: ItemSimples[] = [];
  for (const x of secoes(md).filter((y) => y.nivel === 2)) {
    const itens = itensDeLista(x.linhas).filter((i) => i.marcado !== null);
    const todasResolvidas = /^Resolvidas/i.test(x.titulo);
    const abertas = itens.filter((i) => !i.marcado && !todasResolvidas).map((i) => tituloDoItem(i.texto));
    resolvidas.push(...itens.filter((i) => i.marcado || todasResolvidas).map((i) => tituloDoItem(i.texto)));
    if (abertas.length) pendencias.push({ titulo: x.titulo, abertas });
  }
  return { pendencias, resolvidas };
}

/** procedimentos.md: um cartão por título de nível 2. */
export function lerProcedimentos(md: string): Documentacao["procedimentos"] {
  return secoes(md)
    .filter((x) => x.nivel === 2)
    .map((x) => ({ titulo: x.titulo, blocos: blocos(x.linhas.join("\n")) }));
}

/** Registro do teste de restauração da cópia do banco (publicacao-v0-drw.md, seção 5). */
export function lerRestauracao(md: string): { data: string; resultado: string } | null {
  const tb = tabela(corpo(secoes(md), /Registro da publicação/)?.linhas ?? []);
  const linha = tb?.linhas.find((l) => /restaura/i.test(l[0] ?? ""));
  if (!linha) return null;
  const data = textoSimples(linha[1] ?? "");
  return /\d{4}|\d{2}\/\d{2}/.test(data) ? { data, resultado: textoSimples(linha[2] ?? "") } : null;
}

async function roteiroMaisRecente(): Promise<string | null> {
  try {
    const nomes = (await readdir(path.join(raiz(), "projeto"))).filter((n) =>
      /^testes-manuais-.*\.md$/.test(n),
    );
    return nomes.sort().at(-1) ?? null;
  } catch {
    return null;
  }
}

/** Monta tudo o que a página mostra (menos o texto completo de cada ADR). */
export async function montarDocumentacao(): Promise<Documentacao> {
  const arquivoDoRoteiro = await roteiroMaisRecente();
  const [resumo, ambientes, historico, backlog, roteiro, pendencias, procedimentos, contas] =
    await Promise.all([
      ler("decisions/README.md"),
      ler("projeto/ambientes-e-dominios.md"),
      ler("projeto/historico.md"),
      ler("projeto/backlog-futuro.md"),
      arquivoDoRoteiro ? ler(`projeto/${arquivoDoRoteiro}`) : Promise.resolve(""),
      ler("projeto/pendencias.md"),
      ler("projeto/procedimentos.md"),
      ler("projeto/contas-de-producao-v0.md"),
    ]);
  return {
    adrs: lerAdrs(resumo),
    ambientes: lerAmbientes(ambientes),
    historico: lerHistorico(historico),
    backlog: lerBacklog(backlog),
    roteiro: arquivoDoRoteiro && roteiro ? lerRoteiro(roteiro, arquivoDoRoteiro) : null,
    ...lerPendencias(pendencias),
    procedimentos: lerProcedimentos(procedimentos),
    // Mesmo formato dos procedimentos: um cartão por título de nível 2.
    contas: lerProcedimentos(contas),
  };
}

/** Texto completo de um ADR, em blocos. */
export async function lerAdrCompleto(numero: string): Promise<{ titulo: string; blocos: Bloco[] } | null> {
  if (!/^\d{4}$/.test(numero)) return null;
  const nomes = await readdir(path.join(raiz(), "decisions")).catch(() => [] as string[]);
  const nome = nomes.find((n) => n.startsWith(`${numero}-`) && n.endsWith(".md"));
  if (!nome) return null;
  const md = (await ler(`decisions/${nome}`)).replace(/^---\n[\s\S]*?\n---\n/, "");
  const todos = blocos(md);
  const i = todos.findIndex((b) => b.tipo === "titulo" && b.nivel === 1);
  const titulo = i >= 0 ? (todos[i] as { texto: string }).texto : nome;
  return { titulo, blocos: todos.filter((_, n) => n !== i) };
}

/** Linha do registro de restauração, para a situação das rotinas. */
export async function restauracaoRegistrada() {
  return lerRestauracao(await ler("projeto/publicacao-v0-drw.md"));
}

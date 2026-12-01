import Docxtemplater from "docxtemplater";
import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { conferirZip, descompactarZip } from "@/server/arquivos/zip-seguro";
import PizZip from "pizzip";
import { cnpjValido, formatarCnpj, soDigitos } from "@/config/documentos";
import {
  CATALOGO,
  MAXIMO_DE_ITENS,
  comExtenso,
  type AlvoDoTemplate,
  type CampoLivre,
  type TipoDaTag,
} from "@/config/templates";
import { anonimizarOoxml, desfazer } from "@/server/anonimizacao/ooxml";
import { criarBuscador, type Termo } from "@/server/anonimizacao/termos";

/**
 * Motor dos templates de documentos (ADR-0027). Funções puras: nada aqui lê
 * banco ou armazenamento, nem registra conteúdo em log.
 *
 * - Preenchimento pela biblioteca docxtemplater: delimitadores `{{ }}`,
 *   repetição de parágrafos, tags com caminho (`negocio.codinome`) e tag sem
 *   valor vira vazio.
 * - Proposta de tags: acha no texto dos parágrafos os valores de um registro
 *   de base ou os padrões (CNPJ, datas, valores em R$) e troca só os
 *   confirmados, com o mesmo motor de troca de texto da anonimização.
 */

export const TIPO_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Dados de preenchimento: grupos de tags simples e listas de itens. */
export type DadosDoTemplate = Record<string, Record<string, string> | Record<string, string>[]>;

type Escopo = Record<string, unknown> | null | undefined;

const opcoesBase = {
  delimiters: { start: "{{", end: "}}" },
  paragraphLoop: true,
  linebreaks: true,
  errorLogging: false,
  // "negocio.codinome" anda pelo objeto; "." é o próprio item da lista.
  parser: (tag: string) => ({
    get: (escopo: Escopo) =>
      tag.trim() === "."
        ? escopo
        : tag
            .trim()
            .split(".")
            .reduce<unknown>(
              (o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined),
              escopo,
            ),
  }),
  nullGetter: () => "",
};

/** Erros de montagem do modelo (tag sem fechar, repetição sem fim...), sem conteúdo do documento. */
export type ErroDoModelo = { erro: "arquivo_invalido" } | { erro: "modelo_invalido"; detalhes: string[] };

function detalhesDoErro(e: unknown): string[] {
  const x = e as { properties?: { errors?: { properties?: { explanation?: string; xtag?: string } }[] } };
  const lista = x.properties?.errors ?? [];
  const textos = lista
    .map((y) => y.properties?.explanation ?? y.properties?.xtag ?? "")
    .filter(Boolean)
    .slice(0, 10);
  return textos.length ? textos : [String((e as Error)?.message ?? "")];
}

function abrir(conteudo: Uint8Array): Docxtemplater | ErroDoModelo {
  let zip: PizZip;
  try {
    conferirZip(conteudo);
    zip = new PizZip(conteudo);
    if (!zip.file("word/document.xml")) return { erro: "arquivo_invalido" };
  } catch {
    return { erro: "arquivo_invalido" };
  }
  try {
    return new Docxtemplater(zip, opcoesBase);
  } catch (e) {
    return { erro: "modelo_invalido", detalhes: detalhesDoErro(e) };
  }
}

/** Preenche o modelo com os dados. */
export function preencherModelo(conteudo: Uint8Array, dados: DadosDoTemplate): Uint8Array | ErroDoModelo {
  const doc = abrir(conteudo);
  if ("erro" in doc) return doc;
  try {
    doc.render(dados);
  } catch (e) {
    return { erro: "modelo_invalido", detalhes: detalhesDoErro(e) };
  }
  return doc.getZip().generate({ type: "uint8array", compression: "DEFLATE" });
}

/** Tags usadas no modelo: simples (`negocio.codinome`) e listas com os campos usados dentro. */
export type TagsDoModelo = { simples: string[]; listas: Record<string, string[]> };

/**
 * Tags do modelo, depois de o docxtemplater conferir a montagem (tags
 * fechadas, repetições com fim). Lidas do texto dos parágrafos, na ordem.
 */
export function tagsDoModelo(conteudo: Uint8Array): TagsDoModelo | ErroDoModelo {
  const doc = abrir(conteudo);
  if ("erro" in doc) return doc;
  const simples = new Set<string>();
  const listas: Record<string, string[]> = {};
  const pilha: string[] = [];
  for (const m of paragrafosDoModelo(conteudo)
    .join("\n")
    .matchAll(/\{\{([^{}]+)\}\}/g)) {
    const tag = m[1].trim();
    if (/^[#^]/.test(tag)) {
      const lista = tag.slice(1).trim();
      listas[lista] ??= [];
      pilha.push(lista);
    } else if (tag.startsWith("/")) pilha.pop();
    else if (pilha.length) {
      const campos = listas[pilha[pilha.length - 1]];
      if (!campos.includes(tag)) campos.push(tag);
    } else simples.add(tag);
  }
  return { simples: [...simples], listas };
}

/**
 * Tags do modelo que não estão no catálogo do destino (apontadas antes de
 * gravar). Valem também os itens de lista por posição
 * (`{{signatariosVendedor.0.nome}}`) e os campos livres do template.
 */
export function tagsForaDoCatalogo(
  alvo: AlvoDoTemplate,
  tags: TagsDoModelo,
  livres: CampoLivre[] = [],
): string[] {
  const c = CATALOGO[alvo];
  const simples = new Set(c.tags.map((t) => t.tag));
  const listas = new Map(c.listas.map((l) => [l.lista, new Set(l.campos.map((f) => f.tag))]));
  const livresValidos = new Set(
    livres.flatMap((x) =>
      comExtenso(x.tipo) ? [`livre.${x.nome}`, `livre.${x.nome}Extenso`] : [`livre.${x.nome}`],
    ),
  );
  const valida = (t: string) => {
    if (simples.has(t) || livresValidos.has(t)) return true;
    const item = /^(\w+)\.(\d{1,2})\.(\w+)$/.exec(t);
    return Boolean(item && Number(item[2]) < MAXIMO_DE_ITENS && listas.get(item[1])?.has(item[3]));
  };
  const fora: string[] = [];
  for (const t of tags.simples) if (!valida(t) && !listas.has(t)) fora.push(`{{${t}}}`);
  for (const [lista, campos] of Object.entries(tags.listas)) {
    const validos = listas.get(lista);
    if (!validos) {
      fora.push(`{{#${lista}}}`);
      continue;
    }
    // Dentro da repetição valem os campos do item e as tags simples (escritório, data...).
    for (const f of campos) if (!validos.has(f) && !valida(f)) fora.push(`{{${lista}: ${f}}}`);
  }
  return [...new Set(fora)];
}

// --- Texto dos parágrafos ---------------------------------------------------------------------

/** Partes do documento cujo texto vira modelo (corpo, cabeçalhos, rodapés e notas). */
const PARTES_DE_TEXTO = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;
const RE_PARAGRAFO = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
const RE_PEDACO = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)(<\/w:t>)/g;

/** Ordem das partes: o corpo primeiro, depois as outras em ordem de nome. */
const ordemDasPartes = (nomes: string[]) =>
  nomes
    .filter((n) => PARTES_DE_TEXTO.test(n))
    .sort((a, b) =>
      a === b ? 0 : a === "word/document.xml" ? -1 : b === "word/document.xml" ? 1 : a.localeCompare(b),
    );

const textoDoBloco = (bloco: string) => [...bloco.matchAll(RE_PEDACO)].map((m) => desfazer(m[2])).join("");

/**
 * Texto de cada parágrafo com texto (pedaços de formatação juntados), na
 * ordem do documento. A posição na lista é o "número do parágrafo" usado na
 * proposta de tags e na troca (`aplicarTrocas`).
 */
export function paragrafosDoModelo(conteudo: Uint8Array): string[] {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = descompactarZip(conteudo, { filter: (f) => PARTES_DE_TEXTO.test(f.name) });
  } catch {
    return [];
  }
  const saida: string[] = [];
  for (const nome of ordemDasPartes(Object.keys(arquivos)))
    for (const p of strFromU8(arquivos[nome]).matchAll(RE_PARAGRAFO)) {
      const texto = textoDoBloco(p[0]);
      if (texto.trim()) saida.push(texto);
    }
  return saida;
}

const escaparXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Troca trechos [inicio, fim) do texto do parágrafo, reescrevendo os pedaços de formatação. */
function trocarNoParagrafo(bloco: string, trocas: { inicio: number; fim: number; codigo: string }[]): string {
  const pedacos = [...bloco.matchAll(RE_PEDACO)].map((m) => ({
    inicio: m.index,
    fim: m.index + m[0].length,
    abre: m[1],
    texto: desfazer(m[2]),
    fecha: m[3],
  }));
  const limites: number[] = [];
  let acumulado = 0;
  for (const p of pedacos) {
    limites.push(acumulado);
    acumulado += p.texto.length;
  }
  const ondeEsta = (pos: number) => {
    let i = 0;
    while (i + 1 < limites.length && limites[i + 1] <= pos) i++;
    return i;
  };
  const novos = pedacos.map((p) => p.texto.split(""));
  // De trás para frente, para não deslocar as posições.
  for (const o of [...trocas].sort((a, b) => b.inicio - a.inicio)) {
    const primeiro = ondeEsta(o.inicio);
    const ultimo = ondeEsta(o.fim - 1);
    for (let i = primeiro; i <= ultimo; i++) {
      const de = Math.max(o.inicio, limites[i]) - limites[i];
      const ate = Math.min(o.fim, limites[i] + pedacos[i].texto.length) - limites[i];
      novos[i].splice(de, ate - de, ...(i === primeiro ? [o.codigo] : []));
    }
  }
  let saida = "";
  let pos = 0;
  pedacos.forEach((p, i) => {
    const texto = novos[i].join("");
    const abre =
      /^\s|\s$/.test(texto) && !/xml:space=/.test(p.abre)
        ? p.abre.replace(/>$/, ' xml:space="preserve">')
        : p.abre;
    saida += bloco.slice(pos, p.inicio) + abre + escaparXml(texto) + p.fecha;
    pos = p.fim;
  });
  return saida + bloco.slice(pos);
}

/** Troca confirmada: trecho de um parágrafo (posição da proposta) pelo código da tag. */
export type TrocaPorPosicao = { paragrafo: number; inicio: number; fim: number; valor: string; tag: string };

/**
 * Troca cada trecho confirmado pela tag, na posição exata (a mesma palavra
 * pode virar tags diferentes em lugares diferentes). Trecho que não confere
 * com o texto do parágrafo, ou que se sobrepõe a outro, é ignorado.
 */
export function aplicarTrocas(
  conteudo: Uint8Array,
  trocas: TrocaPorPosicao[],
): { conteudo: Uint8Array; trocadas: number } | ErroDoModelo {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = descompactarZip(conteudo);
  } catch {
    return { erro: "arquivo_invalido" };
  }
  const porParagrafo = new Map<number, TrocaPorPosicao[]>();
  for (const t of trocas) {
    if (!porParagrafo.has(t.paragrafo)) porParagrafo.set(t.paragrafo, []);
    porParagrafo.get(t.paragrafo)!.push(t);
  }
  let indice = 0;
  let trocadas = 0;
  const saida: Zippable = { ...arquivos };
  for (const nome of ordemDasPartes(Object.keys(arquivos))) {
    const xml = strFromU8(arquivos[nome]).replace(RE_PARAGRAFO, (bloco) => {
      const texto = textoDoBloco(bloco);
      if (!texto.trim()) return bloco;
      const meu = indice++;
      const lista = (porParagrafo.get(meu) ?? [])
        .filter((t) => t.inicio >= 0 && t.fim <= texto.length && texto.slice(t.inicio, t.fim) === t.valor)
        .sort((a, b) => a.inicio - b.inicio)
        .filter((t, i, xs) => i === 0 || t.inicio >= xs[i - 1].fim);
      if (!lista.length) return bloco;
      trocadas += lista.length;
      return trocarNoParagrafo(
        bloco,
        lista.map((t) => ({ inicio: t.inicio, fim: t.fim, codigo: t.tag })),
      );
    });
    saida[nome] = strToU8(xml);
  }
  return { conteudo: zipSync(saida, { level: 6 }), trocadas };
}

// --- Proposta de tags ---------------------------------------------------------------------------

/** Valor encontrado no texto, com a tag proposta ("" = quem envia escolhe ou ignora). */
export type OcorrenciaProposta = {
  /** Valor procurado (forma de referência); é ele que volta na confirmação. */
  valor: string;
  /** Como aparece no documento (primeira ocorrência). */
  trecho: string;
  vezes: number;
  tipo: TipoDaTag;
  tag: string;
};

export type ValorConhecido = { valor: string; tag: string; tipo: TipoDaTag };

/** Conta no texto as ocorrências dos valores (sem diferenciar acentos, maiúsculas e espaços). */
export function acharValores(paragrafos: string[], valores: ValorConhecido[]): OcorrenciaProposta[] {
  // O mesmo valor em mais de uma tag fica com a primeira (ordem do catálogo).
  const porValor = new Map<string, ValorConhecido>();
  for (const v of valores) if (!porValor.has(v.valor)) porValor.set(v.valor, v);
  const b = criarBuscador(valores.map((v) => ({ termo: v.valor, codigo: v.valor })));
  const achados = new Map<string, OcorrenciaProposta>();
  for (const p of paragrafos)
    for (const o of b.ocorrencias(p)) {
      const v = porValor.get(o.codigo);
      if (!v) continue;
      const atual = achados.get(v.valor);
      if (atual) atual.vezes++;
      else
        achados.set(v.valor, {
          valor: v.valor,
          trecho: p.slice(o.inicio, o.fim),
          vezes: 1,
          tipo: v.tipo,
          tag: v.tag,
        });
    }
  // Na ordem em que aparecem no documento.
  return [...achados.values()];
}

const MESES =
  "janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro";
const PADROES: { tipo: TipoDaTag; re: RegExp; valido?: (s: string) => boolean }[] = [
  { tipo: "cnpj", re: /(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)/g },
  { tipo: "cnpj", re: /(?<![\d./-])\d{14}(?![\d./-])/g, valido: cnpjValido },
  { tipo: "valor", re: /R\$\s?\d{1,3}(?:\.\d{3})*(?:,\d{2})?(?!\d)/g },
  {
    tipo: "data",
    re: new RegExp(`(?<![\\p{L}\\d])\\d{1,2}º?\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}(?!\\d)`, "giu"),
  },
  { tipo: "data", re: /(?<![\d/])(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\/\d{4}(?![\d/])/g },
];

/**
 * Modo genérico: CNPJs, datas e valores em R$ do texto, cada valor distinto
 * uma vez, para quem envia escolher a tag (ou ignorar).
 */
export function acharPadroes(paragrafos: string[]): OcorrenciaProposta[] {
  const achados = new Map<string, OcorrenciaProposta>();
  for (const p of paragrafos)
    for (const { tipo, re, valido } of PADROES)
      for (const m of p.matchAll(re)) {
        const trecho = m[0].replace(/\s+/g, " ");
        if (valido && !valido(trecho)) continue;
        const chave = tipo === "cnpj" ? soDigitos(trecho) : trecho.toLowerCase();
        const atual = achados.get(chave);
        if (atual) atual.vezes++;
        else achados.set(chave, { valor: trecho, trecho, vezes: 1, tipo, tag: "" });
      }
  return [...achados.values()];
}

/** Formas do mesmo valor procuradas no texto (CNPJ com e sem pontuação; R$ com e sem espaço). */
export function variantes(valor: string, tipo: TipoDaTag): string[] {
  if (tipo === "cnpj") {
    const d = soDigitos(valor);
    return d.length === 14 ? [formatarCnpj(d), d] : [valor];
  }
  if (tipo === "valor") {
    const numero = valor.replace(/^R\$\s*/, "");
    return [`R$ ${numero}`, `R$${numero}`];
  }
  return [valor];
}

/**
 * Troca no modelo só os valores confirmados pelas tags (texto dos
 * parágrafos; atributos e propriedades ficam como estão).
 */
export function aplicarTags(
  conteudo: Uint8Array,
  trocas: { valor: string; tag: string }[],
): { conteudo: Uint8Array; trocadas: number } | ErroDoModelo {
  if (!trocas.length) return { conteudo, trocadas: 0 };
  const termos: Termo[] = trocas.map((t) => ({ termo: t.valor, codigo: t.tag }));
  const r = anonimizarOoxml(conteudo, criarBuscador(termos), 0, { soParagrafos: true });
  if ("erro" in r) return { erro: "arquivo_invalido" };
  let trocadas = 0;
  for (const n of r.contagem.values()) trocadas += n;
  return { conteudo: r.conteudo, trocadas };
}

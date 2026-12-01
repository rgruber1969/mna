import { strFromU8, strToU8, zipSync, type Zippable } from "fflate";
import { descompactarZip } from "@/server/arquivos/zip-seguro";
import type { Buscador, Ocorrencia } from "./termos";

/**
 * Substituição nos arquivos do Office (DOCX, XLSX, PPTX): são pacotes ZIP com
 * XML dentro. Passos, em cada XML:
 * 1. Parágrafos (w:p, a:p) e textos ricos de planilha (si, is): junta os
 *    pedaços de texto (o Word parte um nome em vários trechos de formatação),
 *    acha os nomes no texto inteiro e reescreve os pedaços.
 * 2. Qualquer texto ou valor de atributo que sobrou (nomes de abas, texto
 *    excluído com controle de alterações, propriedades do arquivo, caches de
 *    gráficos e tabelas dinâmicas).
 * Planilhas e documentos embutidos (XLSX/DOCX/PPTX dentro do arquivo) são
 * tratados do mesmo jeito. No fim, `restantes` confere se sobrou algum nome.
 */

export const desfazer = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
const escapar = (s: string, atributo = false) => {
  const r = s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return atributo ? r.replace(/"/g, "&quot;") : r;
};

/** Contêineres cujo texto é juntado antes da busca, com a etiqueta dos pedaços de texto. */
const CONTEINERES: { conteiner: string; texto: string }[] = [
  { conteiner: "w:p", texto: "w:t" },
  { conteiner: "w:p", texto: "w:delText" },
  { conteiner: "a:p", texto: "a:t" },
  { conteiner: "si", texto: "t" },
  { conteiner: "is", texto: "t" },
];

type Contagem = Map<string, number>;
const somar = (contagem: Contagem, ocorrencias: Ocorrencia[]) => {
  for (const o of ocorrencias) contagem.set(o.codigo, (contagem.get(o.codigo) ?? 0) + 1);
};

const re = (s: string) => s.replace(/:/g, "\\:");

/** Passo 1: junta os pedaços de texto de cada contêiner e substitui no texto inteiro. */
function substituirEmConteineres(xml: string, b: Buscador, contagem: Contagem): string {
  for (const { conteiner, texto } of CONTEINERES) {
    const reConteiner = new RegExp(`<${re(conteiner)}(?:\\s[^>]*)?>[\\s\\S]*?</${re(conteiner)}>`, "g");
    const rePedaco = new RegExp(`(<${re(texto)}(?:\\s[^>]*)?>)([\\s\\S]*?)(</${re(texto)}>)`, "g");
    xml = xml.replace(reConteiner, (bloco) => {
      const pedacos = [...bloco.matchAll(rePedaco)].map((m) => ({
        inicio: m.index,
        fim: m.index + m[0].length,
        abre: m[1],
        texto: desfazer(m[2]),
        fecha: m[3],
      }));
      if (!pedacos.length) return bloco;
      const inteiro = pedacos.map((p) => p.texto).join("");
      const achadas = b.ocorrencias(inteiro);
      if (!achadas.length) return bloco;
      somar(contagem, achadas);
      // Posição de cada pedaço no texto inteiro.
      const novos = pedacos.map((p) => p.texto.split(""));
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
      // De trás para frente, para não deslocar as posições.
      for (const o of [...achadas].reverse()) {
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
        const textoNovo = novos[i].join("");
        // Espaço no começo ou no fim precisa de xml:space="preserve" no Word.
        const abre =
          /^w:/.test(texto) && /^\s|\s$/.test(textoNovo) && !/xml:space=/.test(p.abre)
            ? p.abre.replace(/>$/, ' xml:space="preserve">')
            : p.abre;
        saida += bloco.slice(pos, p.inicio) + abre + escapar(textoNovo) + p.fecha;
        pos = p.fim;
      });
      return saida + bloco.slice(pos);
    });
  }
  return xml;
}

/** Passo 2: todo texto entre etiquetas e todo valor de atributo. */
function substituirNoResto(xml: string, b: Buscador, contagem: Contagem): string {
  return xml.replace(
    /(<[^>]+>)|([^<]+)/g,
    (todo, etiqueta: string | undefined, texto: string | undefined) => {
      if (texto !== undefined) {
        const r = b.substituir(desfazer(texto));
        if (!r.ocorrencias.length) return todo;
        somar(contagem, r.ocorrencias);
        return escapar(r.texto);
      }
      if (!etiqueta || etiqueta.startsWith("<?") || etiqueta.startsWith("<!")) return todo;
      return etiqueta.replace(
        /(\s[\w:.-]+=")([^"]*)(")/g,
        (attr, antes: string, valor: string, depois: string) => {
          // Atributos técnicos (identificadores, relações, tipos) ficam como estão.
          if (/\s(xmlns(:\w+)?|r:id|Id|Target|Type|ContentType|PartName|Extension|w:rsid\w*)="$/.test(antes))
            return attr;
          const r = b.substituir(desfazer(valor));
          if (!r.ocorrencias.length) return attr;
          somar(contagem, r.ocorrencias);
          return antes + escapar(r.texto, true) + depois;
        },
      );
    },
  );
}

const EH_XML = /\.(xml|rels|vml)$/i;
const EMBUTIDO = /\.(xlsx|docx|pptx|xlsm|docm)$/i;

export type ResultadoOoxml =
  { conteudo: Uint8Array; contagem: Contagem; avisos: string[] } | { erro: "arquivo_invalido" };

/**
 * Substitui os nomes em todo o pacote (inclusive pacotes embutidos). Com
 * `soParagrafos` (templates, ADR-0027), só o passo 1: o texto dos parágrafos,
 * sem atributos nem propriedades do arquivo.
 */
export function anonimizarOoxml(
  conteudo: Uint8Array,
  b: Buscador,
  profundidade = 0,
  opcoes: { soParagrafos?: boolean } = {},
): ResultadoOoxml {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = descompactarZip(conteudo);
  } catch {
    return { erro: "arquivo_invalido" };
  }
  const contagem: Contagem = new Map();
  const avisos: string[] = [];
  const saida: Zippable = {};
  for (const [nome, dados] of Object.entries(arquivos)) {
    if (EH_XML.test(nome)) {
      let xml = strFromU8(dados);
      xml = substituirEmConteineres(xml, b, contagem);
      if (!opcoes.soParagrafos) xml = substituirNoResto(xml, b, contagem);
      saida[nome] = strToU8(xml);
    } else if (EMBUTIDO.test(nome) && profundidade < 2) {
      const r = anonimizarOoxml(dados, b, profundidade + 1, opcoes);
      if ("erro" in r) {
        saida[nome] = dados;
        avisos.push("embutido_ilegivel");
      } else {
        saida[nome] = r.conteudo;
        for (const [c, n] of r.contagem) contagem.set(c, (contagem.get(c) ?? 0) + n);
        avisos.push(...r.avisos);
      }
    } else {
      if (/embeddings\/.+\.bin$/i.test(nome)) avisos.push("objeto_embutido");
      saida[nome] = dados;
    }
  }
  return { conteudo: zipSync(saida, { level: 6 }), contagem, avisos: [...new Set(avisos)] };
}

/** Quantos nomes ainda aparecem no pacote (texto juntado por contêiner, textos soltos e atributos). */
export function restantesNoOoxml(conteudo: Uint8Array, b: Buscador, profundidade = 0): number {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = descompactarZip(conteudo);
  } catch {
    return 0;
  }
  let n = 0;
  for (const [nome, dados] of Object.entries(arquivos)) {
    if (EH_XML.test(nome)) {
      const xml = strFromU8(dados);
      for (const { conteiner, texto } of CONTEINERES) {
        const reConteiner = new RegExp(`<${re(conteiner)}(?:\\s[^>]*)?>[\\s\\S]*?</${re(conteiner)}>`, "g");
        const rePedaco = new RegExp(`<${re(texto)}(?:\\s[^>]*)?>([\\s\\S]*?)</${re(texto)}>`, "g");
        for (const m of xml.matchAll(reConteiner))
          n += b.ocorrencias([...m[0].matchAll(rePedaco)].map((p) => desfazer(p[1])).join("")).length;
      }
      for (const m of xml.matchAll(/>([^<]+)</g)) n += b.ocorrencias(desfazer(m[1])).length;
      for (const m of xml.matchAll(/\s[\w:.-]+="([^"]*)"/g)) n += b.ocorrencias(desfazer(m[1])).length;
    } else if (EMBUTIDO.test(nome) && profundidade < 2) n += restantesNoOoxml(dados, b, profundidade + 1);
  }
  return n;
}

/** Texto do pacote para procurar nomes parecidos (parágrafos em linhas). */
export function textoDoOoxml(conteudo: Uint8Array): string {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = descompactarZip(conteudo, { filter: (f) => EH_XML.test(f.name) });
  } catch {
    return "";
  }
  return Object.values(arquivos)
    .map((d) =>
      desfazer(
        strFromU8(d)
          .replace(/<\/(w:p|a:p|si|c|row)>|<w:tab\/>|<w:br\/>/g, "\n")
          .replace(/<[^>]+>/g, ""),
      ),
    )
    .join("\n");
}

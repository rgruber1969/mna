import {
  comprimir,
  decodificar,
  dic,
  ehDic,
  ehFluxo,
  ehNome,
  ehRef,
  ehTexto,
  escrever,
  gravarPdf,
  latin1,
  Lexico,
  lerPdf,
  nome,
  ref,
  textoLiteralPdf,
  type DocumentoPdf,
  type PdfDic,
  type PdfFluxo,
  type PdfObj,
  type PdfOp,
  type PdfTexto,
} from "./pdf-objetos";
import type { Buscador } from "./termos";

/**
 * Anonimização de PDF por "tarja + código" (decisão do responsável,
 * 2026-11-26): as letras de cada nome de cliente são removidas de verdade do
 * conteúdo da página (não ficam escondidas por baixo), uma tarja branca cobre
 * o lugar e o código do cliente é escrito por cima. O arquivo é regravado do
 * zero só com os objetos usados, então o conteúdo antigo não fica no arquivo.
 * Também troca os nomes em textos fora da página (marcadores, comentários,
 * campos de formulário, textos alternativos) e remove metadados e anexos.
 * Quem chama confere o resultado com outro leitor de PDF (ver index.ts).
 */

type Matriz = [number, number, number, number, number, number];
const IDENTIDADE: Matriz = [1, 0, 0, 1, 0, 0];
const mult = (m: Matriz, n: Matriz): Matriz => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const aplicar = (m: Matriz, x: number, y: number): [number, number] => [
  x * m[0] + y * m[2] + m[4],
  x * m[1] + y * m[3] + m[5],
];

// --- Fontes ---------------------------------------------------------------------------------

type Fonte = {
  doisBytes: boolean;
  /** Tamanhos de código aceitos (fontes compostas com CMap próprio). */
  tamanhosDeCodigo: number[];
  unicode: (codigo: number) => string;
  largura: (codigo: number) => number;
  subida: number;
  descida: number;
};

/** Larguras da Helvetica (fontes padrão sem tabela de larguras), de 32 a 126. */
const HELVETICA =
  "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584"
    .split(",")
    .map(Number);

const WINANSI = new TextDecoder("windows-1252");
const MACROMAN = (() => {
  try {
    return new TextDecoder("macintosh");
  } catch {
    return WINANSI;
  }
})();

const NOMES_DE_GLIFOS: Record<string, string> = {
  space: " ",
  period: ".",
  comma: ",",
  hyphen: "-",
  ampersand: "&",
  slash: "/",
  colon: ":",
  semicolon: ";",
  quoteright: "’",
  quotesingle: "'",
  parenleft: "(",
  parenright: ")",
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  fi: "fi",
  fl: "fl",
  germandbls: "ß",
  ordfeminine: "ª",
  ordmasculine: "º",
};
const ACENTOS: Record<string, string> = {
  acute: "́",
  grave: "̀",
  circumflex: "̂",
  tilde: "̃",
  dieresis: "̈",
  cedilla: "̧",
  ring: "̊",
};

/** Nome de glifo (Differences) → texto. */
export function textoDoGlifo(n: string): string {
  if (n in NOMES_DE_GLIFOS) return NOMES_DE_GLIFOS[n];
  if (/^[A-Za-z]$/.test(n)) return n;
  let m = n.match(/^uni([0-9A-F]{4,})$/i);
  if (m) return String.fromCodePoint(...(m[1].match(/.{4}/g) ?? []).map((h) => parseInt(h, 16)));
  m = n.match(/^u([0-9A-F]{4,6})$/i);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  m = n.match(/^([A-Za-z])(acute|grave|circumflex|tilde|dieresis|cedilla|ring)$/);
  if (m) return (m[1] + ACENTOS[m[2]]).normalize("NFC");
  return "";
}

/** CMap ToUnicode: bfchar e bfrange; também devolve os tamanhos de código. */
function lerToUnicode(dados: Uint8Array): { mapa: Map<number, string>; tamanhos: number[] } {
  const s = latin1(dados);
  const mapa = new Map<number, string>();
  const tamanhos = new Set<number>();
  const hexTexto = (h: string) => {
    const b = Buffer.from(h.length % 2 ? `${h}0` : h, "hex");
    let r = "";
    for (let i = 0; i + 1 < b.length; i += 2) r += String.fromCharCode((b[i] << 8) | b[i + 1]);
    return r;
  };
  for (const bloco of s.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g))
    for (const m of bloco[1].matchAll(/<([0-9a-fA-F]+)>/g)) tamanhos.add(m[1].length / 2);
  for (const bloco of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const m of bloco[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g))
      mapa.set(parseInt(m[1], 16), hexTexto(m[2]));
  for (const bloco of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of bloco[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const de = parseInt(m[1], 16);
      const ate = Math.min(parseInt(m[2], 16), de + 65535);
      if (m[3].startsWith("[")) {
        const lista = [...m[3].matchAll(/<([0-9a-fA-F]*)>/g)].map((x) => hexTexto(x[1]));
        for (let c = de; c <= ate && c - de < lista.length; c++) mapa.set(c, lista[c - de]);
      } else {
        const base = m[3].slice(1, -1);
        const ultimo = parseInt(base.slice(-4) || "0", 16);
        const prefixo = hexTexto(base.slice(0, -4));
        for (let c = de; c <= ate; c++) mapa.set(c, prefixo + String.fromCharCode(ultimo + (c - de)));
      }
    }
  }
  return { mapa, tamanhos: [...tamanhos].sort() };
}

function criarLeitorDeFontes(doc: DocumentoPdf) {
  const r = (o: PdfObj | undefined): PdfObj => resolverEm(doc, o ?? null);
  const cache = new Map<PdfObj, Fonte>();
  return (fonteObj: PdfObj): Fonte => {
    const chave = ehRef(fonteObj) ? (doc.objetos.get(fonteObj.n) ?? fonteObj) : fonteObj;
    const salvo = cache.get(chave);
    if (salvo) return salvo;
    const f = r(fonteObj);
    const d = ehDic(f) ? f : dic();
    const subtipo = r(d.v.get("Subtype"));
    const tu = r(d.v.get("ToUnicode"));
    const toUnicode = ehFluxo(tu) ? lerToUnicode(decodificar(tu, r) ?? new Uint8Array()) : null;
    let fonte: Fonte;
    if (ehNome(subtipo) && subtipo.v === "Type0") {
      const enc = r(d.v.get("Encoding"));
      const identidade = ehNome(enc) && /^Identity-[HV]$/.test(enc.v);
      let tamanhos = [2];
      if (!identidade && ehFluxo(enc)) {
        const lido = lerToUnicode(decodificar(enc, r) ?? new Uint8Array());
        if (lido.tamanhos.length) tamanhos = lido.tamanhos;
      } else if (!identidade && toUnicode?.tamanhos.length) tamanhos = toUnicode.tamanhos;
      const desc = r((r(d.v.get("DescendantFonts")) as PdfObj[] | null)?.[0]);
      const dd = ehDic(desc) ? desc : dic();
      const padrao = Number(r(dd.v.get("DW")) ?? 1000) || 1000;
      const larguras = new Map<number, number>();
      const w = r(dd.v.get("W"));
      if (Array.isArray(w)) {
        for (let i = 0; i < w.length;) {
          const primeiro = Number(r(w[i]));
          const seguinte = r(w[i + 1]);
          if (Array.isArray(seguinte)) {
            seguinte.forEach((x, j) => larguras.set(primeiro + j, Number(r(x))));
            i += 2;
          } else {
            const ultimo = Number(seguinte);
            const larg = Number(r(w[i + 2]));
            for (let c = primeiro; c <= ultimo && c - primeiro < 65536; c++) larguras.set(c, larg);
            i += 3;
          }
        }
      }
      const fd = r(dd.v.get("FontDescriptor"));
      fonte = {
        doisBytes: true,
        tamanhosDeCodigo: tamanhos,
        unicode: (c) => toUnicode?.mapa.get(c) ?? "�",
        largura: (c) => larguras.get(c) ?? padrao,
        ...subidaDescida(fd, r),
      };
    } else {
      const primeiro = Number(r(d.v.get("FirstChar")) ?? 0);
      const w = r(d.v.get("Widths"));
      const fd = r(d.v.get("FontDescriptor"));
      const faltante = ehDic(fd) ? Number(r(fd.v.get("MissingWidth")) ?? 0) : 0;
      // Type3: larguras no espaço do glifo, convertidas pela FontMatrix para milésimos.
      const fm = r(d.v.get("FontMatrix"));
      const escala =
        ehNome(subtipo) && subtipo.v === "Type3" && Array.isArray(fm) ? Number(r(fm[0])) * 1000 || 1 : 1;
      const base = r(d.v.get("BaseFont"));
      const courier = ehNome(base) && /Courier/i.test(base.v);
      // Codificação: nome ou dicionário com Differences.
      const enc = r(d.v.get("Encoding"));
      const nomeBase = ehNome(enc)
        ? enc.v
        : ehDic(enc) && ehNome(r(enc.v.get("BaseEncoding")))
          ? (r(enc.v.get("BaseEncoding")) as { v: string }).v
          : "WinAnsiEncoding";
      const decod = nomeBase === "MacRomanEncoding" ? MACROMAN : WINANSI;
      const diferencas = new Map<number, string>();
      if (ehDic(enc)) {
        const dif = r(enc.v.get("Differences"));
        if (Array.isArray(dif)) {
          let c = 0;
          for (const x of dif) {
            const v = r(x);
            if (typeof v === "number") c = v;
            else if (ehNome(v)) diferencas.set(c++, textoDoGlifo(v.v));
          }
        }
      }
      const unicode = (c: number) => {
        const tu2 = toUnicode?.mapa.get(c);
        if (tu2 !== undefined) return tu2;
        if (diferencas.has(c)) return diferencas.get(c)!;
        return decod.decode(Uint8Array.of(c));
      };
      fonte = {
        doisBytes: false,
        tamanhosDeCodigo: [1],
        unicode,
        largura: (c) => {
          if (Array.isArray(w) && c >= primeiro && c - primeiro < w.length)
            return Number(r(w[c - primeiro])) * escala || faltante;
          if (courier) return 600;
          const u = unicode(c).normalize("NFD")[0] ?? "";
          const cp = u.charCodeAt(0);
          return (cp >= 32 && cp <= 126 ? HELVETICA[cp - 32] : 0) || faltante || 556;
        },
        ...subidaDescida(fd, r),
      };
    }
    cache.set(chave, fonte);
    return fonte;
  };
}

function subidaDescida(fd: PdfObj, r: (o: PdfObj | undefined) => PdfObj) {
  if (!ehDic(fd)) return { subida: 0.8, descida: -0.2 };
  const sobe = Number(r(fd.v.get("Ascent")) ?? 800) / 1000;
  const desce = Number(r(fd.v.get("Descent")) ?? -200) / 1000;
  return { subida: sobe > 0.3 && sobe < 1.5 ? sobe : 0.8, descida: desce < 0 && desce > -0.8 ? desce : -0.2 };
}

export function resolverEm(doc: DocumentoPdf, o: PdfObj): PdfObj {
  let atual = o;
  for (let i = 0; i < 10 && ehRef(atual); i++) atual = doc.objetos.get(atual.n) ?? null;
  return atual;
}

// --- Conteúdo -------------------------------------------------------------------------------

type Glifo = {
  texto: string;
  op: number;
  elemento: number;
  /** Posição do código dentro dos bytes do texto. */
  byteInicio: number;
  byteFim: number;
  /** Deslocamento equivalente para o TJ (milésimos), se o glifo for removido. */
  ajuste: number;
  caixa: [number, number, number, number];
  origem: [number, number];
  fimX: [number, number];
  altura: number;
  bloco: number;
};

type OpLida = { inicio: number; fim: number; operador: string; operandos: PdfObj[] };

/** Lê o fluxo de conteúdo em operações com a posição de cada uma nos bytes. */
function lerOperacoes(dados: Uint8Array): OpLida[] {
  const lx = new Lexico(dados);
  const ops: OpLida[] = [];
  let operandos: PdfObj[] = [];
  let inicio = -1;
  for (;;) {
    lx.pularBrancos();
    const antes = lx.pos;
    const x = lx.proximo();
    if (typeof x === "object" && x !== null && "t" in x && x.t === "fim") break;
    if (inicio < 0) inicio = antes;
    if (typeof x === "object" && x !== null && "t" in x && x.t === "fecha") continue;
    if (typeof x === "object" && x !== null && "t" in x && x.t === "op") {
      const op = (x as PdfOp).v;
      if (op === "BI") {
        // Imagem embutida: pula até EI (dados binários).
        const resto = latin1(dados.subarray(lx.pos));
        const m = /\sID\s/.exec(resto);
        if (!m) break;
        const depoisId = lx.pos + m.index + m[0].length;
        const resto2 = latin1(dados.subarray(depoisId));
        const e = /\sEI(?=\s|$)/.exec(resto2);
        lx.pos = e ? depoisId + e.index + e[0].length : dados.length;
        ops.push({ inicio, fim: lx.pos, operador: "BI", operandos: [] });
      } else ops.push({ inicio, fim: lx.pos, operador: op, operandos });
      operandos = [];
      inicio = -1;
      continue;
    }
    operandos.push(x as PdfObj);
  }
  return ops;
}

type Estado = {
  ctm: Matriz;
  tc: number;
  tw: number;
  th: number;
  tl: number;
  ts: number;
  tfs: number;
  fonte: PdfObj | null;
};

export type ResultadoConteudo = { dados: Uint8Array; contagem: Map<string, number>; mudou: boolean };

/**
 * Remove os nomes de um fluxo de conteúdo (página ou formulário) e acrescenta
 * as tarjas com os códigos no fim, no espaço de coordenadas do próprio fluxo.
 */
function anonimizarConteudo(
  dados: Uint8Array,
  fontesDoRecurso: PdfDic | null,
  lerFonte: (o: PdfObj) => Fonte,
  b: Buscador,
  substituirTextos: (o: PdfObj) => number,
): ResultadoConteudo {
  const ops = lerOperacoes(dados);
  const glifos: Glifo[] = [];
  let e: Estado = { ctm: IDENTIDADE, tc: 0, tw: 0, th: 1, tl: 0, ts: 0, tfs: 0, fonte: null };
  const pilha: Estado[] = [];
  let tm: Matriz = IDENTIDADE;
  let tlm: Matriz = IDENTIDADE;
  let bloco = 0;
  const contagem = new Map<string, number>();
  const trocasDeOp = new Map<number, string>();
  const num = (o: PdfObj) => (typeof o === "number" ? o : 0);

  const proximaLinha = (tx: number, ty: number) => {
    tlm = mult([1, 0, 0, 1, tx, ty], tlm);
    tm = tlm;
  };

  const mostrar = (texto: PdfTexto, iOp: number, elemento: number) => {
    if (!e.fonte) return;
    const fonte = lerFonte(e.fonte);
    const bytes = texto.v;
    let p = 0;
    while (p < bytes.length) {
      let tam = fonte.doisBytes ? (fonte.tamanhosDeCodigo.includes(2) ? 2 : fonte.tamanhosDeCodigo[0]) : 1;
      if (
        fonte.doisBytes &&
        fonte.tamanhosDeCodigo.length > 1 &&
        fonte.tamanhosDeCodigo.includes(1) &&
        bytes[p] < 0x80
      )
        tam = 1;
      let codigo = 0;
      for (let k = 0; k < tam && p + k < bytes.length; k++) codigo = (codigo << 8) | bytes[p + k];
      const w0 = fonte.largura(codigo);
      const espaco = tam === 1 && codigo === 32;
      const tx = ((w0 / 1000) * e.tfs + e.tc + (espaco ? e.tw : 0)) * e.th;
      const trm = mult(mult([e.tfs * e.th, 0, 0, e.tfs, 0, e.ts], tm), e.ctm);
      const cantos = [
        aplicar(trm, 0, fonte.descida),
        aplicar(trm, w0 / 1000, fonte.descida),
        aplicar(trm, 0, fonte.subida),
        aplicar(trm, w0 / 1000, fonte.subida),
      ];
      const xs = cantos.map((c) => c[0]);
      const ys = cantos.map((c) => c[1]);
      const origem = aplicar(trm, 0, 0);
      const fimX = aplicar(trm, w0 / 1000, 0);
      glifos.push({
        texto: fonte.unicode(codigo),
        op: iOp,
        elemento,
        byteInicio: p,
        byteFim: p + tam,
        ajuste: e.tfs ? -(w0 + ((e.tc + (espaco ? e.tw : 0)) * 1000) / e.tfs) : -w0,
        caixa: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        origem,
        fimX,
        altura: Math.hypot(trm[2], trm[3]) || Math.abs(e.tfs),
        bloco,
      });
      tm = mult([1, 0, 0, 1, tx, 0], tm);
      p += tam;
    }
  };

  ops.forEach((o, i) => {
    const a = o.operandos;
    switch (o.operador) {
      case "q":
        pilha.push({ ...e });
        break;
      case "Q":
        e = pilha.pop() ?? e;
        break;
      case "cm":
        if (a.length === 6) e.ctm = mult(a.map(num) as Matriz, e.ctm);
        break;
      case "BT":
        tm = IDENTIDADE;
        tlm = IDENTIDADE;
        bloco++;
        break;
      case "Tf":
        e.fonte = fontesDoRecurso && ehNome(a[0]) ? (fontesDoRecurso.v.get(a[0].v) ?? null) : null;
        e.tfs = num(a[1]);
        break;
      case "Tc":
        e.tc = num(a[0]);
        break;
      case "Tw":
        e.tw = num(a[0]);
        break;
      case "Tz":
        e.th = num(a[0]) / 100;
        break;
      case "TL":
        e.tl = num(a[0]);
        break;
      case "Ts":
        e.ts = num(a[0]);
        break;
      case "Td":
        proximaLinha(num(a[0]), num(a[1]));
        break;
      case "TD":
        e.tl = -num(a[1]);
        proximaLinha(num(a[0]), num(a[1]));
        break;
      case "Tm":
        if (a.length === 6) {
          tlm = a.map(num) as Matriz;
          tm = tlm;
        }
        break;
      case "T*":
        proximaLinha(0, -e.tl);
        break;
      case "Tj":
        if (ehTexto(a[0])) mostrar(a[0], i, 0);
        break;
      case "'":
        proximaLinha(0, -e.tl);
        if (ehTexto(a[0])) mostrar(a[0], i, 0);
        break;
      case '"':
        e.tw = num(a[0]);
        e.tc = num(a[1]);
        proximaLinha(0, -e.tl);
        if (ehTexto(a[2])) mostrar(a[2], i, 0);
        break;
      case "TJ":
        if (Array.isArray(a[0]))
          a[0].forEach((x, j) => {
            if (ehTexto(x)) mostrar(x, i, j);
            else if (typeof x === "number") tm = mult([1, 0, 0, 1, (-x / 1000) * e.tfs * e.th, 0], tm);
          });
        break;
      case "BDC":
      case "DP":
        // Texto alternativo (ActualText, Alt) em dicionário dentro do conteúdo.
        if (ehDic(a[1]) && substituirTextos(a[1]) > 0)
          trocasDeOp.set(i, `${escrever(a[0])} ${escrever(a[1])} ${o.operador}`);
        break;
    }
  });

  // Texto corrido com separadores virtuais (espaço ou quebra) entre glifos.
  let texto = "";
  const dono: number[] = [];
  glifos.forEach((g, i) => {
    if (i > 0) {
      const ant = glifos[i - 1];
      const dx = g.origem[0] - ant.fimX[0];
      const dy = g.origem[1] - ant.fimX[1];
      const h = Math.max(ant.altura, 0.01);
      let sep = "";
      if (g.bloco !== ant.bloco && (Math.abs(dy) > h * 0.5 || dx < -h)) sep = "\n";
      else if (Math.abs(dy) > h * 0.5 || dx < -h * 0.5) sep = "\n";
      else if (dx > h * 0.15 && !/\s$/.test(ant.texto) && !/^\s/.test(g.texto)) sep = " ";
      for (const c of sep) {
        texto += c;
        dono.push(-1);
      }
    }
    for (const c of g.texto || "�") {
      texto += c;
      dono.push(i);
    }
  });

  const removidos = new Set<number>();
  const tarjas: { caixa: [number, number, number, number]; codigo: string | null; altura: number }[] = [];
  for (const oc of b.ocorrencias(texto)) {
    contagem.set(oc.codigo, (contagem.get(oc.codigo) ?? 0) + 1);
    const indices = [...new Set(dono.slice(oc.inicio, oc.fim).filter((x) => x >= 0))];
    // Trechos contínuos (o nome pode quebrar de linha).
    let trecho: number[] = [];
    let primeiro = true;
    const fechar = () => {
      if (!trecho.length) return;
      const cx = trecho.map((k) => glifos[k].caixa);
      tarjas.push({
        caixa: [
          Math.min(...cx.map((c) => c[0])),
          Math.min(...cx.map((c) => c[1])),
          Math.max(...cx.map((c) => c[2])),
          Math.max(...cx.map((c) => c[3])),
        ],
        codigo: primeiro ? oc.codigo : null,
        altura: Math.max(...trecho.map((k) => glifos[k].altura)),
      });
      primeiro = false;
      trecho = [];
    };
    for (const k of indices) {
      removidos.add(k);
      const ant = trecho[trecho.length - 1];
      if (ant !== undefined) {
        const ga = glifos[ant];
        const g = glifos[k];
        if (Math.abs(g.origem[1] - ga.origem[1]) > ga.altura * 0.5) fechar();
      }
      trecho.push(k);
    }
    fechar();
  }
  if (!removidos.size && !trocasDeOp.size) return { dados, contagem, mudou: false };

  // Reescreve as operações de texto afetadas como TJ, trocando cada glifo removido pelo deslocamento.
  const porOp = new Map<number, Glifo[]>();
  glifos.forEach((g, k) => {
    if (!removidos.has(k)) return;
    if (!porOp.has(g.op)) porOp.set(g.op, []);
    porOp.get(g.op)!.push(g);
  });
  for (const [iOp, lista] of porOp) {
    const o = ops[iOp];
    const textoDe = (x: PdfObj) => (ehTexto(x) ? x : null);
    const elementos: PdfObj[] =
      o.operador === "TJ" && Array.isArray(o.operandos[0])
        ? o.operandos[0]
        : [o.operador === '"' ? o.operandos[2] : o.operandos[0]];
    const saida: PdfObj[] = [];
    const pushNum = (n: number) => {
      const ult = saida[saida.length - 1];
      if (typeof ult === "number") saida[saida.length - 1] = ult + n;
      else saida.push(n);
    };
    elementos.forEach((x, j) => {
      const t = textoDe(x);
      if (!t) {
        if (typeof x === "number") pushNum(x);
        return;
      }
      const daqui = lista.filter((g) => g.elemento === j).sort((p, q) => p.byteInicio - q.byteInicio);
      let pos = 0;
      for (const g of daqui) {
        if (g.byteInicio > pos) saida.push({ t: "texto", v: t.v.slice(pos, g.byteInicio), hex: t.hex });
        pushNum(g.ajuste);
        pos = g.byteFim;
      }
      if (pos < t.v.length) saida.push({ t: "texto", v: t.v.slice(pos), hex: t.hex });
    });
    const tj = `${escrever(saida.map((x) => (typeof x === "number" ? Math.round(x * 1000) / 1000 : x)))} TJ`;
    let novo = tj;
    if (o.operador === "'") novo = `T* ${tj}`;
    if (o.operador === '"') novo = `${escrever(o.operandos[0])} Tw ${escrever(o.operandos[1])} Tc T* ${tj}`;
    trocasDeOp.set(iOp, novo);
  }

  // Monta o conteúdo novo: trechos originais + operações trocadas.
  const partes: Buffer[] = [Buffer.from("q\n", "latin1")];
  let pos = 0;
  [...trocasDeOp.keys()]
    .sort((x, y) => x - y)
    .forEach((iOp) => {
      const o = ops[iOp];
      partes.push(Buffer.from(dados.subarray(pos, o.inicio)));
      partes.push(Buffer.from(trocasDeOp.get(iOp)!, "latin1"));
      pos = o.fim;
    });
  partes.push(Buffer.from(dados.subarray(pos)));
  // Fecha estados deixados abertos pelo conteúdo original e desenha as tarjas.
  let abertos = 0;
  for (const o of ops) {
    if (o.operador === "q") abertos++;
    if (o.operador === "Q" && abertos > 0) abertos--;
  }
  let fim = `\n${"Q\n".repeat(abertos)}Q\n`;
  for (const t of tarjas) {
    const [x0, y0, x1, y1] = t.caixa;
    const larg = x1 - x0;
    const alt = y1 - y0;
    fim += `q 1 g ${f(x0 - 0.5)} ${f(y0 - 0.5)} ${f(larg + 1)} ${f(alt + 1)} re f Q\n`;
    if (t.codigo) {
      const tam = Math.max(4, Math.min(alt * 0.8, t.altura, larg / (0.56 * t.codigo.length) || alt));
      const y = y0 + (alt - tam * 0.72) / 2;
      fim += `q 0 g BT /FAnon1 ${f(tam)} Tf ${f(x0)} ${f(y)} Td ${textoLiteralPdf(Buffer.from(t.codigo, "latin1"))} Tj ET Q\n`;
    }
  }
  partes.push(Buffer.from(fim, "latin1"));
  return { dados: new Uint8Array(Buffer.concat(partes)), contagem, mudou: true };
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

// --- Documento inteiro ----------------------------------------------------------------------

export type ResultadoPdf =
  | { conteudo: Uint8Array; contagem: Map<string, number>; avisos: string[] }
  | { erro: "pdf_protegido" | "arquivo_invalido" };

/** Texto de um PdfTexto fora da página (PDFDocEncoding ou UTF-16 com BOM). */
function decodificarTextoPdf(v: Uint8Array): { s: string; utf16: boolean } {
  if (v[0] === 0xfe && v[1] === 0xff) {
    let s = "";
    for (let i = 2; i + 1 < v.length; i += 2) s += String.fromCharCode((v[i] << 8) | v[i + 1]);
    return { s, utf16: true };
  }
  return { s: latin1(v), utf16: false };
}
function codificarTextoPdf(s: string, utf16: boolean): Uint8Array {
  if (!utf16 && [...s].every((c) => c.charCodeAt(0) < 256)) return Uint8Array.from(Buffer.from(s, "latin1"));
  const b = [0xfe, 0xff];
  for (let i = 0; i < s.length; i++) b.push(s.charCodeAt(i) >> 8, s.charCodeAt(i) & 0xff);
  return Uint8Array.from(b);
}

export function anonimizarPdf(bytes: Uint8Array, b: Buscador): ResultadoPdf {
  let doc: DocumentoPdf;
  try {
    doc = lerPdf(bytes);
  } catch {
    return { erro: "arquivo_invalido" };
  }
  if (doc.criptografado) return { erro: "pdf_protegido" };
  const r = (o: PdfObj | undefined) => resolverEm(doc, o ?? null);
  const contagem = new Map<string, number>();
  const somar = (c: Map<string, number>) => {
    for (const [k, n] of c) contagem.set(k, (contagem.get(k) ?? 0) + n);
  };
  const avisos = new Set<string>();

  // Textos fora das páginas (substitui dentro do próprio objeto).
  const substituirTextos = (o: PdfObj): number => {
    let n = 0;
    const visitar = (x: PdfObj, trocar: (novo: PdfObj) => void) => {
      if (ehTexto(x)) {
        const { s, utf16 } = decodificarTextoPdf(x.v);
        const res = b.substituir(s);
        if (res.ocorrencias.length) {
          n += res.ocorrencias.length;
          for (const oc of res.ocorrencias) contagem.set(oc.codigo, (contagem.get(oc.codigo) ?? 0) + 1);
          trocar({ t: "texto", v: codificarTextoPdf(res.texto, utf16), hex: x.hex });
        }
      } else if (Array.isArray(x)) x.forEach((y, i) => visitar(y, (novo) => (x[i] = novo)));
      else if (ehDic(x)) for (const [k, y] of x.v) visitar(y, (novo) => x.v.set(k, novo));
      else if (ehFluxo(x)) visitar(x.dic, () => undefined);
    };
    visitar(o, () => undefined);
    return n;
  };

  const catalogo = r(doc.raiz);
  if (!ehDic(catalogo)) return { erro: "arquivo_invalido" };
  // Metadados XMP e arquivos anexados podem conter os nomes: saem do arquivo.
  if (catalogo.v.delete("Metadata")) avisos.add("metadados_removidos");
  const nomes = r(catalogo.v.get("Names"));
  if (ehDic(nomes) && nomes.v.delete("EmbeddedFiles")) avisos.add("anexos_removidos");
  catalogo.v.delete("PieceInfo");

  const lerFonte = criarLeitorDeFontes(doc);
  const fonteAnon = doc.proximoNumero++;
  doc.objetos.set(
    fonteAnon,
    dic([
      ["Type", nome("Font")],
      ["Subtype", nome("Type1")],
      ["BaseFont", nome("Helvetica")],
      ["Encoding", nome("WinAnsiEncoding")],
    ]),
  );

  /** Recursos com a fonte das tarjas (cópia, para não alterar recursos compartilhados). */
  const recursosComFonte = (recursos: PdfObj): PdfDic => {
    const base = r(recursos);
    const copia = dic(ehDic(base) ? [...base.v] : []);
    const fontes = r(copia.v.get("Font"));
    const novasFontes = dic(ehDic(fontes) ? [...fontes.v] : []);
    novasFontes.v.set("FAnon1", ref(fonteAnon));
    copia.v.set("Font", novasFontes);
    return copia;
  };
  const fontesDe = (recursos: PdfObj): PdfDic | null => {
    const base = r(recursos);
    const fontes = ehDic(base) ? r(base.v.get("Font")) : null;
    return ehDic(fontes) ? fontes : null;
  };

  const formulariosFeitos = new Set<number>();
  const tratarFormulario = (o: PdfObj, recursosHerdados: PdfObj) => {
    if (!ehRef(o) || formulariosFeitos.has(o.n)) return;
    formulariosFeitos.add(o.n);
    const fx = doc.objetos.get(o.n);
    if (!ehFluxo(fx)) return;
    const sub = r(fx.dic.v.get("Subtype"));
    if (ehNome(sub) && sub.v !== "Form") return;
    const recursos = fx.dic.v.get("Resources") ?? recursosHerdados;
    tratarXObjects(recursos);
    const dados = decodificar(fx, r);
    if (!dados) {
      avisos.add("conteudo_ilegivel");
      return;
    }
    const res = anonimizarConteudo(dados, fontesDe(recursos), lerFonte, b, substituirTextos);
    if (!res.mudou) return;
    somar(res.contagem);
    fx.dic.v.set("Resources", recursosComFonte(recursos));
    fx.dic.v.delete("DecodeParms");
    fx.dic.v.set("Filter", nome("FlateDecode"));
    fx.dados = comprimir(res.dados);
  };
  const tratarXObjects = (recursos: PdfObj) => {
    const base = r(recursos);
    const xo = ehDic(base) ? r(base.v.get("XObject")) : null;
    if (ehDic(xo)) for (const v of xo.v.values()) tratarFormulario(v, recursos);
  };

  // Páginas (com recursos herdados da árvore).
  const visitarPaginas = (no: PdfObj, recursosHerdados: PdfObj, vistos: Set<PdfObj>) => {
    const d = r(no);
    if (!ehDic(d) || vistos.has(d)) return;
    vistos.add(d);
    const recursos = d.v.get("Resources") ?? recursosHerdados;
    const tipo = r(d.v.get("Type"));
    const filhos = r(d.v.get("Kids"));
    if (Array.isArray(filhos) && !(ehNome(tipo) && tipo.v === "Page")) {
      for (const k of filhos) visitarPaginas(k, recursos, vistos);
      return;
    }
    d.v.delete("Metadata");
    d.v.delete("PieceInfo");
    tratarXObjects(recursos);
    // Anotações: anexos saem; aparências são formulários.
    const anot = r(d.v.get("Annots"));
    if (Array.isArray(anot)) {
      const ficam = anot.filter((x) => {
        const a = r(x);
        if (!ehDic(a)) return true;
        const st = r(a.v.get("Subtype"));
        if (ehNome(st) && st.v === "FileAttachment") {
          avisos.add("anexos_removidos");
          return false;
        }
        const ap = r(a.v.get("AP"));
        if (ehDic(ap))
          for (const v of ap.v.values()) {
            const vv = r(v);
            if (ehDic(vv)) for (const s of vv.v.values()) tratarFormulario(s, recursos);
            else tratarFormulario(v, recursos);
          }
        return true;
      });
      d.v.set("Annots", ficam);
    }
    const conteudos = r(d.v.get("Contents"));
    const fluxos = (Array.isArray(conteudos) ? conteudos.map((x) => r(x)) : [conteudos]).filter(
      ehFluxo,
    ) as PdfFluxo[];
    if (!fluxos.length) return;
    const decodificados = fluxos.map((fx) => decodificar(fx, r));
    if (decodificados.some((x) => !x)) {
      avisos.add("conteudo_ilegivel");
      return;
    }
    const juntos = Buffer.concat(decodificados.flatMap((x) => [Buffer.from(x!), Buffer.from("\n")]));
    const res = anonimizarConteudo(new Uint8Array(juntos), fontesDe(recursos), lerFonte, b, substituirTextos);
    if (!res.mudou) return;
    somar(res.contagem);
    const n = doc.proximoNumero++;
    doc.objetos.set(n, {
      t: "fluxo",
      dic: dic([["Filter", nome("FlateDecode")]]),
      dados: comprimir(res.dados),
    });
    d.v.set("Contents", ref(n));
    d.v.set("Resources", recursosComFonte(recursos));
  };
  visitarPaginas(catalogo.v.get("Pages") ?? null, null, new Set());

  // Por último, textos soltos em todos os objetos (marcadores, comentários, formulários...).
  for (const o of doc.objetos.values()) substituirTextos(o);

  return { conteudo: gravarPdf(doc), contagem, avisos: [...avisos] };
}

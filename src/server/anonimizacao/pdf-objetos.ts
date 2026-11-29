import { deflateSync, inflateSync, constants } from "node:zlib";

/**
 * Leitura e escrita de objetos PDF (só o necessário para a anonimização):
 * analisador léxico, objetos indiretos (inclusive dentro de fluxos de
 * objetos), filtros de fluxo e gravação de um arquivo novo, do zero, só com
 * os objetos usados (versões antigas de conteúdo não vão para o arquivo).
 */

export type PdfNome = { t: "nome"; v: string };
export type PdfTexto = { t: "texto"; v: Uint8Array; hex: boolean };
export type PdfRef = { t: "ref"; n: number; g: number };
export type PdfDic = { t: "dic"; v: Map<string, PdfObj> };
export type PdfFluxo = { t: "fluxo"; dic: PdfDic; dados: Uint8Array };
export type PdfOp = { t: "op"; v: string };
export type PdfObj = number | boolean | null | PdfNome | PdfTexto | PdfRef | PdfDic | PdfFluxo | PdfObj[];

export const nome = (v: string): PdfNome => ({ t: "nome", v });
export const ref = (n: number, g = 0): PdfRef => ({ t: "ref", n, g });
export const dic = (entradas: [string, PdfObj][] = []): PdfDic => ({ t: "dic", v: new Map(entradas) });

export const ehNome = (o: unknown): o is PdfNome =>
  typeof o === "object" && o !== null && (o as PdfNome).t === "nome";
export const ehTexto = (o: unknown): o is PdfTexto =>
  typeof o === "object" && o !== null && (o as PdfTexto).t === "texto";
export const ehRef = (o: unknown): o is PdfRef =>
  typeof o === "object" && o !== null && (o as PdfRef).t === "ref";
export const ehDic = (o: unknown): o is PdfDic =>
  typeof o === "object" && o !== null && (o as PdfDic).t === "dic";
export const ehFluxo = (o: unknown): o is PdfFluxo =>
  typeof o === "object" && o !== null && (o as PdfFluxo).t === "fluxo";

const BRANCO = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITADOR = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

export class ErroPdf extends Error {}

/** Analisador léxico sobre os bytes (usado para objetos e para fluxos de conteúdo). */
export class Lexico {
  pos: number;
  constructor(
    readonly b: Uint8Array,
    inicio = 0,
  ) {
    this.pos = inicio;
  }

  pularBrancos() {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos];
      if (BRANCO.has(c)) this.pos++;
      else if (c === 0x25) {
        while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }

  /** Próximo elemento: objeto, operador ou marcadores de estrutura ("]", ">>", fim). */
  proximo(): PdfObj | PdfOp | { t: "fim" } | { t: "fecha"; v: "]" | ">>" } {
    this.pularBrancos();
    const b = this.b;
    if (this.pos >= b.length) return { t: "fim" };
    const c = b[this.pos];
    if (c === 0x5b) {
      this.pos++;
      const arr: PdfObj[] = [];
      for (;;) {
        const x = this.proximo();
        if (typeof x === "object" && x !== null && "t" in x && (x.t === "fecha" || x.t === "fim")) break;
        if (typeof x === "object" && x !== null && "t" in x && x.t === "op" && x.v !== "R") {
          arr.push(nome(`__op:${x.v}`));
          continue;
        }
        arr.push(this.comporRef(arr, x as PdfObj));
      }
      return arr;
    }
    if (c === 0x5d) {
      this.pos++;
      return { t: "fecha", v: "]" };
    }
    if (c === 0x3c && b[this.pos + 1] === 0x3c) {
      this.pos += 2;
      const mapa = new Map<string, PdfObj>();
      for (;;) {
        const k = this.proximo();
        if (!ehNome(k)) break;
        let v = this.proximo();
        if (typeof v === "object" && v !== null && "t" in v && (v.t === "fecha" || v.t === "fim")) break;
        // Referência "n g R" dentro de dicionário.
        if (typeof v === "number") {
          const salvo = this.pos;
          const g = this.proximo();
          const r = typeof g === "number" ? this.proximo() : null;
          if (typeof g === "number" && r && typeof r === "object" && "t" in r && r.t === "op" && r.v === "R")
            v = ref(v, g);
          else this.pos = salvo;
        }
        mapa.set(k.v, v as PdfObj);
      }
      return { t: "dic", v: mapa };
    }
    if (c === 0x3e && b[this.pos + 1] === 0x3e) {
      this.pos += 2;
      return { t: "fecha", v: ">>" };
    }
    if (c === 0x3c) return this.textoHex();
    if (c === 0x28) return this.textoLiteral();
    if (c === 0x2f) {
      this.pos++;
      let s = "";
      while (this.pos < b.length && !BRANCO.has(b[this.pos]) && !DELIMITADOR.has(b[this.pos])) {
        if (b[this.pos] === 0x23 && this.pos + 2 < b.length) {
          s += String.fromCharCode(parseInt(String.fromCharCode(b[this.pos + 1], b[this.pos + 2]), 16));
          this.pos += 3;
        } else s += String.fromCharCode(b[this.pos++]);
      }
      return nome(s);
    }
    // Número ou palavra (operador, true, false, null).
    const inicio = this.pos;
    while (this.pos < b.length && !BRANCO.has(b[this.pos]) && !DELIMITADOR.has(b[this.pos])) this.pos++;
    if (this.pos === inicio) {
      this.pos++;
      return { t: "op", v: String.fromCharCode(c) };
    }
    const palavra = latin1(b.subarray(inicio, this.pos));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(palavra)) return Number(palavra);
    if (palavra === "true") return true;
    if (palavra === "false") return false;
    if (palavra === "null") return null;
    return { t: "op", v: palavra };
  }

  /** Dentro de arrays: "n g R" vira referência. */
  private comporRef(arr: PdfObj[], x: PdfObj | PdfOp): PdfObj {
    if (typeof x === "object" && x !== null && "t" in x && x.t === "op" && x.v === "R" && arr.length >= 2) {
      const g = arr.pop() as number;
      const n = arr.pop() as number;
      return ref(n, g);
    }
    return x as PdfObj;
  }

  private textoHex(): PdfTexto {
    const b = this.b;
    this.pos++;
    let hex = "";
    while (this.pos < b.length && b[this.pos] !== 0x3e) {
      const ch = b[this.pos++];
      if (!BRANCO.has(ch)) hex += String.fromCharCode(ch);
    }
    this.pos++;
    if (hex.length % 2) hex += "0";
    return { t: "texto", v: Uint8Array.from(Buffer.from(hex, "hex")), hex: true };
  }

  private textoLiteral(): PdfTexto {
    const b = this.b;
    this.pos++;
    const saida: number[] = [];
    let nivel = 1;
    while (this.pos < b.length) {
      let c = b[this.pos++];
      if (c === 0x5c) {
        c = b[this.pos++];
        const escapes: Record<number, number> = { 0x6e: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12 };
        if (c in escapes) saida.push(escapes[c]);
        else if (c >= 0x30 && c <= 0x37) {
          let oct = c - 0x30;
          for (let i = 0; i < 2 && b[this.pos] >= 0x30 && b[this.pos] <= 0x37; i++)
            oct = oct * 8 + (b[this.pos++] - 0x30);
          saida.push(oct & 0xff);
        } else if (c === 13) {
          if (b[this.pos] === 10) this.pos++;
        } else if (c !== 10) saida.push(c);
        continue;
      }
      if (c === 0x28) nivel++;
      if (c === 0x29 && --nivel === 0) break;
      saida.push(c);
    }
    return { t: "texto", v: Uint8Array.from(saida), hex: false };
  }
}

export const latin1 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1");

// --- Filtros -------------------------------------------------------------------------------

function preditorPng(dados: Uint8Array, colunas: number, cores = 1, bits = 8): Uint8Array {
  const bpp = Math.max(1, Math.ceil((cores * bits) / 8));
  const linha = Math.ceil((colunas * cores * bits) / 8);
  const saida = new Uint8Array(Math.floor(dados.length / (linha + 1)) * linha);
  let anterior = new Uint8Array(linha);
  for (let r = 0, o = 0; r + linha < dados.length + 1 && o < saida.length; r += linha + 1, o += linha) {
    const tipo = dados[r];
    const atual = dados.slice(r + 1, r + 1 + linha);
    for (let i = 0; i < linha; i++) {
      const a = i >= bpp ? atual[i - bpp] : 0;
      const c = i >= bpp ? anterior[i - bpp] : 0;
      const up = anterior[i];
      if (tipo === 1) atual[i] = (atual[i] + a) & 0xff;
      else if (tipo === 2) atual[i] = (atual[i] + up) & 0xff;
      else if (tipo === 3) atual[i] = (atual[i] + ((a + up) >> 1)) & 0xff;
      else if (tipo === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        atual[i] = (atual[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 0xff;
      }
    }
    saida.set(atual, o);
    anterior = atual;
  }
  return saida;
}

function ascii85(dados: Uint8Array): Uint8Array {
  const s = latin1(dados).replace(/\s/g, "").replace(/^<~/, "").replace(/~>.*$/, "");
  const saida: number[] = [];
  let grupo: number[] = [];
  for (const ch of s) {
    if (ch === "z" && grupo.length === 0) {
      saida.push(0, 0, 0, 0);
      continue;
    }
    grupo.push(ch.charCodeAt(0) - 33);
    if (grupo.length === 5) {
      const n = grupo.reduce((acc, d) => acc * 85 + d, 0);
      saida.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
      grupo = [];
    }
  }
  if (grupo.length) {
    const faltam = 5 - grupo.length;
    while (grupo.length < 5) grupo.push(84);
    const n = grupo.reduce((acc, d) => acc * 85 + d, 0);
    saida.push(...[(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].slice(0, 4 - faltam));
  }
  return Uint8Array.from(saida);
}

/** Dados decodificados do fluxo, ou null se o filtro não é suportado. */
export function decodificar(f: PdfFluxo, resolver: (o: PdfObj) => PdfObj): Uint8Array | null {
  const filtroObj = resolver(f.dic.v.get("Filter") ?? null);
  const filtros = (Array.isArray(filtroObj) ? filtroObj : filtroObj ? [filtroObj] : []).map((x) =>
    resolver(x),
  );
  const parmsObj = resolver(f.dic.v.get("DecodeParms") ?? null);
  const parms = Array.isArray(parmsObj) ? parmsObj : [parmsObj];
  let dados = f.dados;
  for (let i = 0; i < filtros.length; i++) {
    const fi = filtros[i];
    if (!ehNome(fi)) return null;
    const p = resolver(parms[i] ?? null);
    if (fi.v === "FlateDecode" || fi.v === "Fl") {
      try {
        dados = inflateSync(dados, { finishFlush: constants.Z_SYNC_FLUSH });
      } catch {
        return null;
      }
      if (ehDic(p)) {
        const preditor = Number(resolver(p.v.get("Predictor") ?? 1));
        if (preditor >= 10)
          dados = preditorPng(
            dados,
            Number(resolver(p.v.get("Columns") ?? 1)),
            Number(resolver(p.v.get("Colors") ?? 1)),
            Number(resolver(p.v.get("BitsPerComponent") ?? 8)),
          );
        else if (preditor !== 1) return null;
      }
    } else if (fi.v === "ASCIIHexDecode" || fi.v === "AHx") {
      dados = Uint8Array.from(
        Buffer.from(
          latin1(dados)
            .replace(/[^0-9a-f]/gi, "")
            .replace(/^(.(..)*)$/, "$10"),
          "hex",
        ),
      );
    } else if (fi.v === "ASCII85Decode" || fi.v === "A85") dados = ascii85(dados);
    else return null;
  }
  return dados;
}

export const comprimir = (dados: Uint8Array) => new Uint8Array(deflateSync(dados));

// --- Documento ------------------------------------------------------------------------------

export type DocumentoPdf = {
  objetos: Map<number, PdfObj>;
  raiz: PdfRef;
  criptografado: boolean;
  proximoNumero: number;
};

/** Lê todos os objetos do arquivo (o último com o mesmo número vale) e o trailer. */
export function lerPdf(bytes: Uint8Array): DocumentoPdf {
  const texto = latin1(bytes);
  if (!texto.startsWith("%PDF")) throw new ErroPdf("não é PDF");
  const objetos = new Map<number, PdfObj>();
  const reObj = /(\d+)\s+(\d+)\s+obj\b/g;
  let raiz: PdfRef | null = null;
  let criptografado = false;
  const fluxosDeObjetos: PdfFluxo[] = [];
  const doTrailer = (d: PdfDic) => {
    const r = d.v.get("Root");
    if (ehRef(r)) raiz = r;
    if (d.v.has("Encrypt")) criptografado = true;
  };
  let m: RegExpExecArray | null;
  while ((m = reObj.exec(texto))) {
    const n = Number(m[1]);
    const lx = new Lexico(bytes, m.index + m[0].length);
    let obj = lx.proximo() as PdfObj;
    if (typeof obj === "number") {
      // "n g R" solto no topo (raro): ignora.
    }
    const depois = lx.pos;
    lx.pularBrancos();
    if (ehDic(obj) && texto.startsWith("stream", lx.pos)) {
      let inicio = lx.pos + 6;
      if (bytes[inicio] === 13) inicio++;
      if (bytes[inicio] === 10) inicio++;
      const tamanho = obj.v.get("Length");
      let fim = -1;
      if (
        typeof tamanho === "number" &&
        texto.startsWith("endstream", pularBrancosEm(bytes, inicio + tamanho))
      )
        fim = inicio + tamanho;
      if (fim < 0) {
        const achado = texto.indexOf("endstream", inicio);
        if (achado < 0) break;
        fim = achado;
        while (fim > inicio && (bytes[fim - 1] === 10 || bytes[fim - 1] === 13)) fim--;
      }
      const fluxo: PdfFluxo = { t: "fluxo", dic: obj, dados: bytes.slice(inicio, fim) };
      obj = fluxo;
      const tipo = obj.dic.v.get("Type");
      if (ehNome(tipo) && tipo.v === "ObjStm") fluxosDeObjetos.push(fluxo);
      if (ehNome(tipo) && tipo.v === "XRef") doTrailer(obj.dic);
      reObj.lastIndex = fim + 9;
    } else reObj.lastIndex = Math.max(depois, reObj.lastIndex);
    objetos.set(n, obj);
  }
  for (const t of texto.matchAll(/trailer\s*<</g)) {
    const d = new Lexico(bytes, t.index + 7).proximo();
    if (ehDic(d)) doTrailer(d);
  }
  const resolver = (o: PdfObj): PdfObj => (ehRef(o) ? (objetos.get(o.n) ?? null) : o);
  // Objetos dentro de fluxos de objetos (PDF 1.5+): só valem se não houver versão solta.
  for (const f of fluxosDeObjetos) {
    const dados = decodificar(f, resolver);
    if (!dados) continue;
    const quantos = Number(resolver(f.dic.v.get("N") ?? 0));
    const primeiro = Number(resolver(f.dic.v.get("First") ?? 0));
    const cab = new Lexico(dados);
    const pares: [number, number][] = [];
    for (let i = 0; i < quantos; i++) pares.push([cab.proximo() as number, cab.proximo() as number]);
    for (const [n, desloc] of pares) {
      if (objetos.has(n) && !ehFluxoDeObjetos(objetos.get(n)!)) continue;
      objetos.set(n, new Lexico(dados, primeiro + desloc).proximo() as PdfObj);
    }
  }
  for (const [n, o] of objetos)
    if (ehFluxo(o) && ehNome(o.dic.v.get("Type")) && (o.dic.v.get("Type") as PdfNome).v === "XRef")
      objetos.delete(n);
  if (!raiz) {
    // Sem trailer legível: procura o catálogo.
    for (const [n, o] of objetos)
      if (ehDic(o) && ehNome(o.v.get("Type")) && (o.v.get("Type") as PdfNome).v === "Catalog") raiz = ref(n);
  }
  if (!raiz) throw new ErroPdf("sem catálogo");
  return { objetos, raiz, criptografado, proximoNumero: Math.max(0, ...objetos.keys()) + 1 };
}

const ehFluxoDeObjetos = (o: PdfObj) =>
  ehFluxo(o) && ehNome(o.dic.v.get("Type")) && (o.dic.v.get("Type") as PdfNome).v === "ObjStm";

function pularBrancosEm(b: Uint8Array, pos: number) {
  while (pos < b.length && BRANCO.has(b[pos])) pos++;
  return pos;
}

// --- Escrita --------------------------------------------------------------------------------

const fmtNumero = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(5).replace(/0+$/, "").replace(/\.$/, "");

export function textoLiteralPdf(v: Uint8Array): string {
  let s = "(";
  for (const c of v) {
    if (c === 0x28 || c === 0x29 || c === 0x5c) s += `\\${String.fromCharCode(c)}`;
    else if (c < 32 || c > 126) s += `\\${c.toString(8).padStart(3, "0")}`;
    else s += String.fromCharCode(c);
  }
  return `${s})`;
}

function nomePdf(v: string) {
  let s = "/";
  for (const ch of v) {
    const c = ch.charCodeAt(0);
    if (c < 33 || c > 126 || "#()<>[]{}/%".includes(ch)) s += `#${c.toString(16).padStart(2, "0")}`;
    else s += ch;
  }
  return s;
}

export function escrever(o: PdfObj): string {
  if (o === null) return "null";
  if (typeof o === "number") return fmtNumero(o);
  if (typeof o === "boolean") return String(o);
  if (Array.isArray(o)) return `[${o.map(escrever).join(" ")}]`;
  switch (o.t) {
    case "nome":
      return o.v.startsWith("__op:") ? o.v.slice(5) : nomePdf(o.v);
    case "texto":
      return o.hex ? `<${Buffer.from(o.v).toString("hex")}>` : textoLiteralPdf(o.v);
    case "ref":
      // Todos os objetos são gravados com geração 0.
      return `${o.n} 0 R`;
    case "dic":
      return `<<${[...o.v].map(([k, v]) => `${nomePdf(k)} ${escrever(v)}`).join(" ")}>>`;
    case "fluxo":
      return escrever(o.dic);
  }
}

/** Grava um PDF novo só com os objetos alcançáveis a partir do catálogo. */
export function gravarPdf(doc: DocumentoPdf): Uint8Array {
  const usados = new Set<number>();
  const pilha: PdfObj[] = [doc.raiz];
  while (pilha.length) {
    const o = pilha.pop()!;
    if (ehRef(o)) {
      if (usados.has(o.n) || !doc.objetos.has(o.n)) continue;
      usados.add(o.n);
      pilha.push(doc.objetos.get(o.n)!);
    } else if (Array.isArray(o)) pilha.push(...o);
    else if (ehDic(o)) pilha.push(...o.v.values());
    else if (ehFluxo(o)) pilha.push(...o.dic.v.values());
  }
  const partes: Buffer[] = [Buffer.from("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let tamanho = partes[0].length;
  const posicoes = new Map<number, number>();
  const numeros = [...usados].sort((a, b) => a - b);
  for (const n of numeros) {
    const o = doc.objetos.get(n)!;
    posicoes.set(n, tamanho);
    let parte: Buffer;
    if (ehFluxo(o)) {
      o.dic.v.set("Length", o.dados.length);
      parte = Buffer.concat([
        Buffer.from(`${n} 0 obj\n${escrever(o.dic)}\nstream\n`, "latin1"),
        Buffer.from(o.dados),
        Buffer.from("\nendstream\nendobj\n", "latin1"),
      ]);
    } else parte = Buffer.from(`${n} 0 obj\n${escrever(o)}\nendobj\n`, "latin1");
    partes.push(parte);
    tamanho += parte.length;
  }
  const maior = numeros.length ? numeros[numeros.length - 1] : 0;
  let xref = `xref\n0 ${maior + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= maior; n++) {
    const p = posicoes.get(n);
    xref += p === undefined ? "0000000000 00000 f \n" : `${String(p).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<</Size ${maior + 1} /Root ${doc.raiz.n} 0 R>>\nstartxref\n${tamanho}\n%%EOF\n`;
  partes.push(Buffer.from(xref, "latin1"));
  return new Uint8Array(Buffer.concat(partes));
}

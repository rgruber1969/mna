import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";

/**
 * Higienização de SVG enviado como logo do tenant (ADR-0010, regra 10: "SVG
 * só se higienizado"). Duas camadas:
 *
 * 1. **DOMPurify** (biblioteca mantida, no servidor com jsdom), só com o
 *    perfil SVG: tira scripts, atributos de evento (on*), foreignObject e
 *    elementos/atributos fora da lista de permissões. A leitura é feita pelo
 *    analisador HTML, que não processa DOCTYPE nem entidades declaradas
 *    (sem XXE nem "billion laughs").
 * 2. **Revisão própria por lista de permissões**, em cima do resultado:
 *    href/xlink:href só "#fragmento" ou imagem embutida (data:image PNG, JPG,
 *    GIF ou WebP em base64); qualquer url() que não seja "#fragmento" (em
 *    atributos, style e <style>) remove o atributo ou o elemento; @import
 *    remove o <style>; animações (que poderiam trocar um href) saem; links
 *    <a> saem, mantendo o desenho de dentro.
 *
 * O resultado é serializado de novo como XML (arquivo SVG autônomo, com
 * xmlns). Devolve null se não for um SVG válido ou passar do limite.
 */

export const SVG_TAMANHO_MAXIMO = 512 * 1024; // 512 KB

const SVG_NS = "http://www.w3.org/2000/svg";

/** Elementos recusados mesmo que a biblioteca permita (minúsculas). */
const ELEMENTOS_PROIBIDOS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "embed",
  "object",
  "audio",
  "video",
  "canvas",
  "animate",
  "animatemotion",
  "animatetransform",
  "animatecolor",
  "set",
  "discard",
  "handler",
  "listener",
]);

const HREF_PERMITIDO = /^\s*(#[^\s]*|data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]*)\s*$/i;
/** url(...) que não aponta para um fragmento do próprio SVG. */
const URL_EXTERNA = /url\(\s*(?!['"]?\s*#)/i;
const IMPORTACAO = /@import|expression\s*\(|javascript:|-moz-binding|behavior\s*:/i;

const janela = new JSDOM("").window;
const purificador = createDOMPurify(janela as unknown as Parameters<typeof createDOMPurify>[0]);

/** O conteúdo parece SVG (texto que começa com "<" e tem um elemento <svg>)? */
export function pareceSvg(conteudo: Uint8Array): boolean {
  const inicio = Buffer.from(conteudo.subarray(0, 4096)).toString("utf8").replace(/^﻿/, "");
  return /^\s*</.test(inicio) && /<svg[\s>/]/i.test(inicio);
}

function revisar(raiz: Element) {
  const todos = [raiz, ...Array.from(raiz.querySelectorAll("*"))];
  for (const el of todos) {
    if (!raiz.contains(el)) continue;
    const nome = el.localName.toLowerCase();
    // Link: fica só o conteúdo (o desenho), sem o link.
    if (nome === "a" && el !== raiz) {
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    if (ELEMENTOS_PROIBIDOS.has(nome)) {
      el.remove();
      continue;
    }
    if (nome === "style") {
      const css = el.textContent ?? "";
      if (URL_EXTERNA.test(css) || IMPORTACAO.test(css)) el.remove();
      continue;
    }
    for (const atributo of Array.from(el.attributes)) {
      const n = atributo.localName.toLowerCase();
      const v = atributo.value;
      const remover =
        n.startsWith("on") ||
        ((n === "href" || n === "src") && !HREF_PERMITIDO.test(v)) ||
        URL_EXTERNA.test(v) ||
        IMPORTACAO.test(v);
      if (remover) el.removeAttributeNode(atributo);
    }
  }
}

/** Higieniza o SVG; devolve o texto do SVG limpo ou null (inválido, vazio ou grande demais). */
export function higienizarSvg(conteudo: Uint8Array): string | null {
  if (conteudo.byteLength === 0 || conteudo.byteLength > SVG_TAMANHO_MAXIMO) return null;
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(conteudo);
  } catch {
    return null;
  }
  // Só do <svg> em diante: declaração XML, DOCTYPE (com entidades) e comentários anteriores saem.
  const inicio = texto.search(/<svg[\s>/]/i);
  if (inicio < 0) return null;
  texto = texto.slice(inicio);
  if (/<!(DOCTYPE|ENTITY)/i.test(texto)) return null;

  const corpo = purificador.sanitize(texto, {
    USE_PROFILES: { svg: true, svgFilters: true },
    // <use> fica (logos usam para repetir formas); o href dele só vale "#fragmento" (revisão abaixo).
    ADD_TAGS: ["use"],
    FORBID_TAGS: [...ELEMENTOS_PROIBIDOS],
    RETURN_DOM: true,
  }) as unknown as HTMLElement;
  const raiz = corpo.firstElementChild;
  if (!raiz || raiz.namespaceURI !== SVG_NS || raiz.localName !== "svg") return null;
  revisar(raiz);
  const limpo = new janela.XMLSerializer().serializeToString(raiz);
  if (Buffer.byteLength(limpo, "utf8") > SVG_TAMANHO_MAXIMO) return null;
  return limpo;
}

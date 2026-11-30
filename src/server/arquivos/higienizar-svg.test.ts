import { describe, expect, it } from "vitest";
import { higienizarSvg, pareceSvg, SVG_TAMANHO_MAXIMO } from "./higienizar-svg";

const bytes = (s: string) => new TextEncoder().encode(s);
const limpar = (s: string) => higienizarSvg(bytes(s));
const SVG = `xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 30"`;

describe("higienização de SVG (logo do tenant)", () => {
  it("mantém um logo comum (formas, gradiente, <style> com classes, <use> interno)", () => {
    const r = limpar(
      `<?xml version="1.0"?><svg ${SVG}><defs><linearGradient id="g"><stop offset="0" stop-color="#123e7a"/></linearGradient>` +
        `<style>.c{fill:#123e7a}</style></defs><rect id="r" class="c" width="10" height="10" fill="url(#g)"/>` +
        `<use href="#r" x="20"/><text x="40" y="20">Logo Fictício</text></svg>`,
    )!;
    expect(r.startsWith("<svg")).toBe(true);
    expect(r).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(r).toContain('fill="url(#g)"');
    expect(r).toContain(".c{fill:#123e7a}");
    expect(r).toContain('href="#r"');
    expect(r).toContain("Logo Fictício");
  });

  it("remove <script>, inclusive com CDATA e no namespace SVG", () => {
    const r = limpar(
      `<svg ${SVG}><script>alert(1)</script><script><![CDATA[alert(2)]]></script><rect/></svg>`,
    )!;
    expect(r).not.toMatch(/script|alert/i);
    expect(r).toContain("<rect");
  });

  it("remove atributos de evento (onload, onclick, onmouseover…)", () => {
    const r = limpar(
      `<svg ${SVG} onload="alert(1)"><rect onclick="alert(2)" onMouseOver="alert(3)" width="5"/></svg>`,
    )!;
    expect(r).not.toMatch(/\bon\w+=|alert/i);
    expect(r).toContain('width="5"');
  });

  it("remove foreignObject (HTML dentro do SVG)", () => {
    const r = limpar(
      `<svg ${SVG}><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(1)"/></body></foreignObject></svg>`,
    )!;
    expect(r).not.toMatch(/foreignObject|img|onerror|alert/i);
  });

  it("remove href javascript: (em <a> e em xlink:href) e mantém o desenho do link", () => {
    const r = limpar(
      `<svg ${SVG}><a href="javascript:alert(1)"><rect id="dentro"/></a><a xlink:href="jAvAsCrIpT:alert(2)"><circle r="1"/></a></svg>`,
    )!;
    expect(r).not.toMatch(/javascript|alert|<a[\s>]/i);
    expect(r).toContain('id="dentro"');
    expect(r).toContain("<circle");
  });

  it("remove <use> e <image> com referência externa; mantém imagem embutida em PNG", () => {
    const r = limpar(
      `<svg ${SVG}><use href="https://exemplo.invalid/x.svg#a"/><use xlink:href="//exemplo.invalid/y.svg#b"/>` +
        `<image href="http://exemplo.invalid/rastreio.png"/><image href="data:image/svg+xml;base64,PHN2Zy8+"/>` +
        `<image href="data:image/png;base64,iVBORw0KGgo="/></svg>`,
    )!;
    expect(r).not.toMatch(/exemplo\.invalid|svg\+xml/);
    expect(r).toContain('href="data:image/png;base64,iVBORw0KGgo="');
  });

  it("remove url() externas em atributos, style e <style>, e @import", () => {
    const r = limpar(
      `<svg ${SVG}><style>@import url(https://exemplo.invalid/a.css);</style><style>.x{fill:url(https://exemplo.invalid/p)}</style>` +
        `<rect style="fill:url('http://exemplo.invalid/q')" width="1"/><rect fill="url(https://exemplo.invalid/r#g)" width="2"/>` +
        `<rect filter="url(#f)" width="3"/></svg>`,
    )!;
    expect(r).not.toMatch(/exemplo\.invalid|@import/);
    expect(r).toContain('filter="url(#f)"');
  });

  it("remove animações que poderiam trocar um href", () => {
    const r = limpar(
      `<svg ${SVG}><a><animate attributeName="href" values="javascript:alert(1)"/><set attributeName="href" to="javascript:alert(2)"/><rect/></a></svg>`,
    )!;
    expect(r).not.toMatch(/animate|<set|javascript/i);
  });

  it("descarta DOCTYPE e entidades declaradas (sem XXE nem expansão de entidades)", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd"><!ENTITY a "aaaa">]><svg ${SVG}><text>&xxe;&a;</text></svg>`;
    const r = limpar(xxe)!;
    expect(r).not.toMatch(/DOCTYPE|ENTITY|passwd|aaaa/);
    expect(limpar(`<svg ${SVG}><!DOCTYPE x><rect/></svg>`)).toBeNull();
  });

  it("recusa o que não é SVG, vazio, texto inválido e acima do limite", () => {
    expect(limpar("<html><body>oi</body></html>")).toBeNull();
    expect(limpar("")).toBeNull();
    expect(higienizarSvg(new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0xff, 0xfe]))).toBeNull();
    expect(limpar(`<svg ${SVG}>${" ".repeat(SVG_TAMANHO_MAXIMO)}</svg>`)).toBeNull();
    expect(pareceSvg(bytes(`﻿<?xml version="1.0"?>\n<svg ${SVG}/>`))).toBe(true);
    expect(pareceSvg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });
});

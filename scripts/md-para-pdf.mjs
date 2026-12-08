// Converte um documento Markdown simples (títulos, parágrafos, listas, tabelas,
// citações, negrito, itálico, código e links) em PDF A4, para compartilhar
// minutas e roteiros fora do repositório. Usa o Chromium do Playwright.
//
// Uso: node scripts/md-para-pdf.mjs <entrada.md> <saida.pdf> ["Título do rodapé"]
import fs from "node:fs";
import { chromium } from "@playwright/test";

const [entrada, saida, rodape = ""] = process.argv.slice(2);
if (!entrada || !saida) {
  console.error("Uso: node scripts/md-para-pdf.mjs <entrada.md> <saida.pdf> [rodapé]");
  process.exit(1);
}

const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (t) =>
  esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/&lt;(https?:\/\/[^&]+)&gt;/g, '<a href="$1">$1</a>');

function converter(md) {
  const linhas = md.replace(/\r/g, "").split("\n");
  const html = [];
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
      html.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);
      i++;
    } else if (/^---+$/.test(l.trim())) {
      html.push("<hr>");
      i++;
    } else if (l.startsWith(">")) {
      const bloco = [];
      while (i < linhas.length && linhas[i].startsWith(">")) bloco.push(linhas[i++].replace(/^>\s?/, ""));
      html.push(`<blockquote>${inline(bloco.join(" "))}</blockquote>`);
    } else if (l.startsWith("|")) {
      const bloco = [];
      while (i < linhas.length && linhas[i].startsWith("|")) bloco.push(linhas[i++]);
      const celulas = (x) =>
        x
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim());
      const [cab, , ...corpo] = bloco;
      html.push(
        `<table><thead><tr>${celulas(cab)
          .map((c) => `<th>${inline(c)}</th>`)
          .join("")}</tr></thead><tbody>${corpo
          .map(
            (r) =>
              `<tr>${celulas(r)
                .map((c) => `<td>${inline(c) || "&nbsp;"}</td>`)
                .join("")}</tr>`,
          )
          .join("")}</tbody></table>`,
      );
    } else if (/^(\s*)([*-]|\d+\.)\s+/.test(l)) {
      const ordenada = /^\s*\d+\./.test(l);
      const itens = [];
      while (i < linhas.length && linhas[i].trim() && !/^#{1,4}\s/.test(linhas[i])) {
        if (/^\s*([*-]|\d+\.)\s+/.test(linhas[i])) itens.push(linhas[i].replace(/^\s*([*-]|\d+\.)\s+/, ""));
        else itens[itens.length - 1] += " " + linhas[i].trim();
        i++;
      }
      const tag = ordenada ? "ol" : "ul";
      html.push(`<${tag}>${itens.map((x) => `<li>${inline(x)}</li>`).join("")}</${tag}>`);
    } else {
      const bloco = [];
      while (
        i < linhas.length &&
        linhas[i].trim() &&
        !/^(#{1,4}\s|\||>|---+$|\s*([*-]|\d+\.)\s)/.test(linhas[i])
      )
        bloco.push(linhas[i++].trim());
      html.push(`<p>${inline(bloco.join(" "))}</p>`);
    }
  }
  return html.join("\n");
}

const corpo = converter(fs.readFileSync(entrada, "utf8"));
const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
  body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10.5pt; line-height: 1.45; color: #1a1a1a; }
  h1 { font-size: 16pt; margin: 0 0 12pt; } h2 { font-size: 12.5pt; margin: 16pt 0 6pt; }
  h3 { font-size: 11pt; margin: 12pt 0 4pt; } p, li { margin: 0 0 6pt; } ul, ol { padding-left: 18pt; }
  blockquote { margin: 0 0 12pt; padding: 6pt 10pt; border-left: 3pt solid #999; background: #f3f3f3; }
  table { border-collapse: collapse; width: 100%; margin: 8pt 0; } th, td { border: 1px solid #999; padding: 6pt; text-align: left; vertical-align: top; }
  td { height: 28pt; } code { font-family: Consolas, monospace; font-size: 9.5pt; } a { color: #1a1a1a; }
  hr { border: 0; border-top: 1px solid #bbb; margin: 16pt 0; }
</style></head><body>${corpo}</body></html>`;

const navegador = await chromium.launch();
const p = await navegador.newPage();
await p.setContent(pagina, { waitUntil: "load" });
await p.pdf({
  path: saida,
  format: "A4",
  margin: { top: "20mm", bottom: "20mm", left: "20mm", right: "20mm" },
  displayHeaderFooter: true,
  headerTemplate: "<span></span>",
  footerTemplate: `<div style="font-size:8pt;width:100%;text-align:center;color:#666;">${esc(rodape)} — página <span class="pageNumber"></span> de <span class="totalPages"></span></div>`,
});
await navegador.close();
console.log("PDF gerado:", saida);

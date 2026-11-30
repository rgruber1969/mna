/**
 * Gera a lista de componentes de código aberto usados em produção, mostrada
 * na tela "Sobre" (aba "Componentes de código aberto").
 *
 * Lê `pnpm licenses list --prod --json` (só dependências de produção, diretas
 * e indiretas) e grava `src/config/componentes-de-codigo-aberto.json` com
 * nome, versão, licença e link de cada pacote. Roda antes do `build`
 * (script "prebuild") e pode ser rodado à mão: `pnpm licencas:gerar`.
 */
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const destino = fileURLToPath(new URL("../src/config/componentes-de-codigo-aberto.json", import.meta.url));

const saida = execSync("pnpm licenses list --prod --json", {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  shell: true,
});
const porLicenca = JSON.parse(saida);

/** Link do pacote: a página dele, se for http(s); senão, a página no npm. */
function linkDo(nome, homepage) {
  if (typeof homepage === "string" && /^https?:\/\//i.test(homepage)) return homepage;
  return `https://www.npmjs.com/package/${nome}`;
}

const itens = [];
for (const [licenca, pacotes] of Object.entries(porLicenca)) {
  for (const p of pacotes) {
    for (const versao of p.versions ?? []) {
      itens.push({ nome: p.name, versao, licenca: p.license ?? licenca, link: linkDo(p.name, p.homepage) });
    }
  }
}
itens.sort((a, b) => a.nome.localeCompare(b.nome) || a.versao.localeCompare(b.versao));

writeFileSync(destino, `${JSON.stringify(itens, null, 2)}\n`, "utf8");
console.log(`Componentes de código aberto: ${itens.length} pacotes gravados em ${destino}`);

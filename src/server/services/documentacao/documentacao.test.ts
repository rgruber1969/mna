import { describe, expect, it } from "vitest";
import { blocos, itensDeLista, secoes, tabela, tituloDoItem } from "./markdown";
import {
  lerAdrs,
  lerBacklog,
  lerHistorico,
  lerPendencias,
  lerRestauracao,
  lerRoteiro,
  montarDocumentacao,
} from "./fontes";

describe("leitor de markdown", () => {
  it("divide em seções e ignora # dentro de código", () => {
    const s = secoes("intro\n# Título\n```\n# não é título\n```\n## Sub\ntexto");
    expect(s.map((x) => [x.nivel, x.titulo])).toEqual([
      [0, ""],
      [1, "Título"],
      [2, "Sub"],
    ]);
  });

  it("lê itens com caixas, níveis, continuação e código recuado", () => {
    const itens = itensDeLista([
      "- [ ] **Um:** começo",
      "      continuação",
      "  - [x] filho",
      "- dois",
      "   ```bash",
      "   echo oi",
      "   ```",
    ]);
    expect(itens[0]).toMatchObject({ texto: "**Um:** começo continuação", marcado: false });
    expect(itens[0]!.filhos[0]).toMatchObject({ texto: "filho", marcado: true });
    expect(itens[1]).toMatchObject({ texto: "dois", marcado: null, codigos: ["echo oi"] });
  });

  it("mantém a lista numerada através de código recuado", () => {
    const b = blocos(
      "1. Subir:\n   ```\n   docker compose up -d\n   ```\n2. Restaurar:\n   ```\n   x\n   ```",
    );
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ tipo: "lista", ordenada: true });
    expect((b[0] as { itens: unknown[] }).itens).toHaveLength(2);
  });

  it("lê tabela, citação e código solto", () => {
    expect(tabela(["| a | b |", "|---|---|", "| 1 | 2 |"])).toEqual({
      cabecalho: ["a", "b"],
      linhas: [["1", "2"]],
    });
    const b = blocos("> **Aviso:** x\n\n```\nls\n```\n\ntexto\ncontinua");
    expect(b.map((x) => x.tipo)).toEqual(["citacao", "codigo", "paragrafo"]);
    expect(b[2]).toEqual({ tipo: "paragrafo", texto: "texto continua" });
  });

  it("tira o título do item pelo negrito ou pela primeira frase", () => {
    expect(tituloDoItem("**Cofre KMS (ADR-0017):** falta o cofre")).toEqual({
      titulo: "Cofre KMS (ADR-0017)",
      resto: "falta o cofre",
    });
    expect(tituloDoItem("Teste que confere. Depois.").titulo).toBe("Teste que confere");
  });
});

describe("fontes da documentação", () => {
  it("lê a tabela de ADRs", () => {
    const md =
      "## Decisões em vigor\n\n| ADR | Tema | Decisão |\n|---|---|---|\n| [0034](0034-x.md) | Produção | Oracle `SP` |\n\n## Outra";
    expect(lerAdrs(md)).toEqual([{ numero: "0034", tema: "Produção", decisao: "Oracle `SP`" }]);
  });

  it("lê o histórico da data mais nova para a mais antiga", () => {
    const h = lerHistorico("# N\n\n## 2026-12-01\n\n- [Busca] A\n\n## 2026-12-08\n\n- [IA] B\n- sem área");
    expect(h.map((d) => d.data)).toEqual(["2026-12-08", "2026-12-01"]);
    expect(h[0]!.itens).toEqual([
      { area: "IA", texto: "B" },
      { area: "", texto: "sem área" },
    ]);
  });

  it("lê o backlog por versão e esforço, só itens abertos", () => {
    const md = [
      "## 1. Versão cliente",
      "### Para colocar no ar (configuração, sem código)",
      "- [ ] [IA, ADR-0030] **Ligar a IA:** depois do contrato",
      "### Esforço P",
      "- [ ] [Qualidade] Teste. Detalhe",
      "- [x] [Feito] não aparece",
      "## 2. Versão futura",
      "- [ ] [IA] **Etapa 2** (Esforço G).",
      "## Dúvidas pendentes",
      "- Resumos: local ou IA?",
    ].join("\n");
    const b = lerBacklog(md);
    expect(b.v1).toHaveLength(2);
    expect(b.v1[0]).toMatchObject({
      area: "IA",
      referencia: "ADR-0030",
      titulo: "Ligar a IA",
      esforco: "configuracao",
    });
    expect(b.v1[1]).toMatchObject({ area: "Qualidade", esforco: "P" });
    expect(b.futura[0]).toMatchObject({ titulo: "Etapa 2", esforco: "G" });
    expect(b.duvidas).toHaveLength(1);
  });

  it("lê o roteiro com aviso e progresso por bloco", () => {
    const r = lerRoteiro(
      "# Roteiro\n\n> **Em espera**\n\n## 1. Login\n\n- [x] a\n- [ ] b\n  - [ ] b1\n",
      "testes.md",
    );
    expect(r).toMatchObject({ titulo: "Roteiro", aviso: "**Em espera**" });
    expect(r.blocos[0]).toMatchObject({ titulo: "1. Login", feitos: 1, total: 2 });
  });

  it("separa pendências abertas das resolvidas", () => {
    const p = lerPendencias("## Antes\n\n- [ ] **A:** x\n- [x] **B:** y\n\n## Resolvidas\n\n- [x] **C:** z");
    expect(p.pendencias).toEqual([{ titulo: "Antes", abertas: [{ titulo: "A", resto: "x" }] }]);
    expect(p.resolvidas.map((r) => r.titulo)).toEqual(["B", "C"]);
  });

  it("só aceita o teste de restauração com data anotada", () => {
    const base = "## 5. Registro da publicação\n\n| Item | Data | Resultado |\n|---|---|---|\n";
    expect(lerRestauracao(`${base}| Teste de restauração | _ainda não feito_ | |`)).toBeNull();
    expect(lerRestauracao(`${base}| Teste de restauração | 2026-12-20 | ok |`)).toEqual({
      data: "2026-12-20",
      resultado: "ok",
    });
  });

  it("monta a documentação a partir dos arquivos reais de docs/", async () => {
    const d = await montarDocumentacao();
    expect(d.adrs.length).toBeGreaterThan(30);
    expect(d.ambientes?.cabecalho.length).toBeGreaterThan(3);
    expect(d.historico.length).toBeGreaterThan(0);
    expect(d.backlog.v1.length).toBeGreaterThan(0);
    // Roteiro sem pendências (tudo aprovado) é válido: sem blocos.
    expect(d.roteiro?.titulo).toBeTruthy();
    expect(d.procedimentos.length).toBeGreaterThan(0);
    expect(d.contas.map((c) => c.titulo)).toContain("AWS (arquivos, chaves e e-mail)");
  });
});

describe("acesso à documentação", () => {
  it("recusa quem não é da equipe da plataforma", async () => {
    const { documentacaoDoConsole, adrDoConsole, situacaoDasRotinas } = await import("../documentacao");
    await expect(documentacaoDoConsole(null)).rejects.toThrow();
    await expect(adrDoConsole(null, "0034")).rejects.toThrow();
    await expect(situacaoDasRotinas(null)).rejects.toThrow();
  });
});

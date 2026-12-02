import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import { estaLigada } from "@/config/funcionalidades";
import { pdfDeTexto } from "@/server/arquivos/pdf-simples";
import { exigirAdministrador, type Acesso } from "./acesso";
import { auditar } from "./empresas";
import { etapasDoNegocio } from "./etapas";
import { mensagensParaExportacao, type ConversaExportada } from "./mensagens";
import { obterNegocio } from "./negocios";
import { exigirConfirmacaoRecente } from "./confirmacao-recente";

const LINHAS_POR_PAGINA = 50;
const COLUNAS = 95;

/** Texto que a fonte do PDF simples mostra (WinAnsi): sem controles nem emojis. */
function paraPdf(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[^\u0020-\u00ff]/gu, "?");
}

/** Quebra o texto em linhas de até `largura` caracteres, com recuo. */
export function quebrarLinhas(texto: string, recuo = "", largura = COLUNAS): string[] {
  const saida: string[] = [];
  const max = Math.max(10, largura - recuo.length);
  for (const paragrafo of texto.split(/\r?\n/)) {
    let linha = "";
    for (const palavra of paraPdf(paragrafo).split(/ +/)) {
      let p = palavra;
      while (p.length > max) {
        if (linha) saida.push(recuo + linha);
        linha = "";
        saida.push(recuo + p.slice(0, max));
        p = p.slice(max);
      }
      if (!linha) linha = p;
      else if (linha.length + 1 + p.length <= max) linha += ` ${p}`;
      else {
        saida.push(recuo + linha);
        linha = p;
      }
    }
    saida.push(recuo + linha);
  }
  return saida;
}

/** Divide as linhas em páginas. */
function emPaginas(linhas: string[]): string[][] {
  const paginas: string[][] = [];
  for (let i = 0; i < linhas.length; i += LINHAS_POR_PAGINA)
    paginas.push(linhas.slice(i, i + LINHAS_POR_PAGINA));
  return paginas;
}

/**
 * Exportação completa do negócio em PDF (item 22, **simulada**): no fim da
 * retenção, o administrador exporta o negócio antes da exclusão. Na
 * demonstração, o PDF traz o resumo do negócio (dados, empresas, pessoas
 * e etapas) e as mensagens que quem exporta vê (mesmo sigilo entre lados e
 * compradoras da aba Mensagens; anexos só pelo nome), com a marca de
 * demonstração; documentos e histórico completos entram na versão real. Só
 * administradores do tenant; auditado (com a contagem de mensagens, sem texto).
 */
export async function exportarNegocio(
  acesso: Acesso | null,
  dealId: string,
): Promise<{ nome: string; conteudo: string } | ErroDeServico> {
  const a = exigirAdministrador(acesso);
  if (!estaLigada("exportacaoDoNegocio")) return { erro: "negocios.erros.funcionalidadeDesligada" };
  const confirmacao = await exigirConfirmacaoRecente(a);
  if (confirmacao) return confirmacao;
  const [n, etapas, conversas] = await Promise.all([
    obterNegocio(a, dealId),
    etapasDoNegocio(a, dealId),
    mensagensParaExportacao(a, dealId),
  ]);
  if (!n) return { erro: "negocios.erros.naoEncontrado" };
  const tr = await tradutor();
  const t = (chave: string, p?: Record<string, string | number>) => tr(`negocios.exportacao.${chave}`, p);
  const br = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");
  const pagina1 = [
    t("pdf.demonstracao"),
    "",
    n.nome,
    `${t("pdf.nomeInterno")}: ${n.nomeInterno ?? "—"}`,
    `${t("pdf.tipo")}: ${n.tipo ?? "—"}`,
    `${t("pdf.inicio")}: ${br(n.dataInicio)}   ${t("pdf.previsao")}: ${br(n.previsaoFechamento)}`,
    `${t("pdf.valor")}: ${n.valorEstimado ? Number(n.valorEstimado).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—"}`,
    "",
    t("pdf.empresas"),
    ...n.empresas.map((e) => `  • ${e.nome} (${e.papel})`),
    "",
    t("pdf.pessoas"),
    ...n.participantes.map((p) => `  • ${p.nome}${p.perfil ? ` (${p.perfil})` : ""}`),
  ];
  const pagina2 = [
    t("pdf.etapas"),
    ...(etapas?.etapas ?? []).flatMap((e) => [
      `  • ${e.nome}: ${t(`pdf.situacoes.${e.situacao}`)}  ${br(e.inicioReal ?? e.inicioPrevisto)} → ${br(e.fimReal ?? e.fimPrevisto)}`,
      ...e.subetapas.map((s) => `      - ${s.nome}: ${t(`pdf.situacoes.${s.situacao}`)}`),
    ]),
    "",
    t("pdf.faltam"),
    "",
    t("pdf.geradoEm", { data: new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) }),
  ];
  const lista = conversas ?? [];
  const totalDeMensagens = lista.reduce((s, c) => s + c.mensagens.length, 0);
  const paginasDeMensagens = emPaginas(linhasDasMensagens(lista, t, tr));
  const pdf = pdfDeTexto([
    pagina1.slice(0, LINHAS_POR_PAGINA),
    pagina2.slice(0, LINHAS_POR_PAGINA),
    ...paginasDeMensagens,
  ]);
  await auditar(a, "negocio.exportado", "deal", dealId, {
    simulada: true,
    conversas: lista.length,
    mensagens: totalDeMensagens,
  });
  const arquivo = `${n.nome.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}-demonstracao.pdf`;
  return { nome: arquivo, conteudo: Buffer.from(pdf).toString("base64") };
}

type Traducao = (chave: string, p?: Record<string, string | number>) => string;

/** Linhas da seção "Mensagens": uma conversa por bloco (item e canal), mensagens em ordem. */
function linhasDasMensagens(
  conversas: ConversaExportada[],
  t: Traducao,
  tr: (chave: string, p?: Record<string, string | number>) => string,
): string[] {
  const quando = (iso: string) =>
    new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    });
  const linhas = [t("pdf.mensagens"), ""];
  if (conversas.length === 0) return [...linhas, t("pdf.semMensagens")];
  for (const c of conversas) {
    const item =
      c.alvo.tipo === "deal" ? tr("mensagens.geral") : `${tr(`mensagens.tipos.${c.alvo.tipo}`)}: ${c.rotulo}`;
    const canal = tr(`mensagens.canais.${c.canal.tipo}`, { compradora: c.canal.compradora ?? "" });
    linhas.push(...quebrarLinhas(`${item} · ${canal}`));
    linhas.push(t("pdf.totalNaConversa", { n: c.mensagens.length }));
    for (const m of c.mensagens) {
      linhas.push(...quebrarLinhas(`[${quando(m.em)}] ${m.autor ?? t("pdf.autorRemovido")}:`, "  "));
      linhas.push(...quebrarLinhas(m.texto, "      "));
      if (m.anexos.length)
        linhas.push(...quebrarLinhas(t("pdf.anexos", { nomes: m.anexos.join(", ") }), "      "));
    }
    linhas.push("");
  }
  return linhas;
}

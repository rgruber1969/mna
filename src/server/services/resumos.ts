import { asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { comTenant } from "@/server/db/cliente";
import { documento, documentoTexto, documentoVersao } from "@/server/db/esquema";
import { exigirTenant, type Acesso } from "./acesso";
import { dataRoomDoNegocio } from "./documentos";
import { conversasDoNegocio, linkDaConversa, recentesDe } from "./mensagens";
import { nomeVisivel } from "./negocios";

/**
 * Resumos automáticos (item 31; decisão menor "Resumos automáticos"): módulo
 * único. Por ora, resumo **local, sem IA**, por regras no servidor (nada sai
 * do ambiente). Se a produção adotar IA, a troca é feita aqui, sem mudar as
 * telas: elas recebem os mesmos dados estruturados e montam o texto.
 */

const uuidValido = (id: string) => z.uuid().safeParse(id).success;

// --- Mensagens ---------------------------------------------------------------------------

export type ResumoDasMensagens = {
  naoLidas: number;
  pessoas: number;
  negocios: number;
  /** Quantas das não lidas mencionam a pessoa. */
  mencoes: number;
  /** Data da não lida mais antiga. */
  desde: string | null;
  /** Até 3 trechos: primeiro as que mencionam a pessoa, depois as mais recentes. */
  trechos: { autor: string | null; negocio: string; rotulo: string; trecho: string; link: string }[];
};

export async function resumoDasMensagens(
  acesso: Acesso | null,
  dealId?: string | null,
): Promise<ResumoDasMensagens> {
  const a = exigirTenant(acesso);
  const naoLidas = (await recentesDe(a)).filter((m) => m.naoLida && (!dealId || m.dealId === dealId));
  const minhas = (m: (typeof naoLidas)[number]) => m.mencoes.includes(a.usuario.id);
  const ordenadas = [...naoLidas.filter(minhas), ...naoLidas.filter((m) => !minhas(m))];
  return {
    naoLidas: naoLidas.length,
    pessoas: new Set(naoLidas.map((m) => m.autorId ?? "?")).size,
    negocios: new Set(naoLidas.map((m) => m.dealId)).size,
    mencoes: naoLidas.filter(minhas).length,
    desde: naoLidas.length ? naoLidas[naoLidas.length - 1].criadoEm.toISOString() : null,
    trechos: ordenadas.slice(0, 3).map((m) => ({
      autor: m.autor,
      negocio: nomeVisivel(m.numero, m.codinome),
      rotulo: m.rotulo,
      trecho: m.texto.length > 160 ? `${m.texto.slice(0, 160)}…` : m.texto,
      link: linkDaConversa(m.dealId, { tipo: m.alvoTipo, id: m.alvoId }, m.canal),
    })),
  };
}

// --- Histórico de um documento -----------------------------------------------------------

export type MudancasEntreVersoes = {
  /** Linhas que entraram e que saíram do texto. */
  adicionadas: number;
  removidas: number;
  /** Cláusulas, seções ou itens numerados onde houve mudança (até 8). */
  secoes: string[];
};

export type ResumoDoDocumento = {
  versoes: number;
  /** Dias entre a primeira e a última versão que a pessoa vê. */
  dias: number;
  autores: string[];
  comentarios: number;
  ultima: { numero: number; mudancas: MudancasEntreVersoes | null };
};

/** "Cláusula 7", "Seção 4.2", "Artigo 3º", "Capítulo II" ou itens numerados ("4.1 ..."). */
const TITULO =
  /^(?:(cl[áa]usula|se[çc][ãa]o|artigo|art\.|cap[íi]tulo|item|anexo)\s+([\w.º°ª-]+)|(\d+(?:\.\d+){0,3})[.)]?\s+\S)/i;

function rotuloDaSecao(linha: string): string | null {
  const m = TITULO.exec(linha.trim());
  if (!m) return null;
  if (m[3]) return m[3];
  const tipo = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
  return `${tipo} ${m[2].replace(/[.-]+$/, "")}`;
}

/** Comparação por linhas (texto extraído): o que entrou, o que saiu e em quais seções. */
export function compararTextos(anterior: string, atual: string): MudancasEntreVersoes {
  const limpa = (t: string) =>
    t
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  const antes = limpa(anterior);
  const depois = limpa(atual);
  const conjuntoAntes = new Set(antes);
  const conjuntoDepois = new Set(depois);
  const secoes = new Set<string>();
  const percorrer = (linhas: string[], outro: Set<string>) => {
    let secao: string | null = null;
    let mudou = 0;
    for (const l of linhas) {
      secao = rotuloDaSecao(l) ?? secao;
      if (!outro.has(l)) {
        mudou++;
        if (secao) secoes.add(secao);
      }
    }
    return mudou;
  };
  const adicionadas = percorrer(depois, conjuntoAntes);
  const removidas = percorrer(antes, conjuntoDepois);
  return { adicionadas, removidas, secoes: [...secoes].slice(0, 8) };
}

export async function resumoDoDocumento(
  acesso: Acesso | null,
  documentoId: string,
): Promise<ResumoDoDocumento | null> {
  const a = exigirTenant(acesso);
  if (!uuidValido(documentoId)) return null;
  const [doc] = await comTenant(a.tenant.id, (tx) =>
    tx.select({ dealId: documento.dealId }).from(documento).where(eq(documento.id, documentoId)),
  );
  if (!doc) return null;
  const dr = await dataRoomDoNegocio(a, doc.dealId).catch(() => null);
  const naTela = dr?.documentos.find((d) => d.id === documentoId);
  if (!naTela || naTela.versoes.length === 0) return null;
  // Só as versões que a pessoa vê, da mais antiga para a mais nova.
  const ids = naTela.versoes.map((v) => v.id);
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: documentoVersao.id, numero: documentoVersao.numero, texto: documentoTexto.texto })
      .from(documentoVersao)
      .leftJoin(documentoTexto, eq(documentoTexto.versaoId, documentoVersao.id))
      .where(inArray(documentoVersao.id, ids))
      .orderBy(asc(documentoVersao.numero)),
  );
  const versoes = [...naTela.versoes].sort((x, y) => x.numero - y.numero);
  const primeira = new Date(versoes[0].criadoEm).getTime();
  const ultima = versoes[versoes.length - 1];
  const textoDe = new Map(linhas.map((l) => [l.numero, l.texto]));
  const anterior = versoes.length > 1 ? textoDe.get(versoes[versoes.length - 2].numero) : null;
  const atual = textoDe.get(ultima.numero);
  const conversas = await conversasDoNegocio(a, doc.dealId);
  const comentarios = (conversas ?? [])
    .filter((c) => c.alvo.tipo === "versao" && c.alvo.id && ids.includes(c.alvo.id))
    .reduce((s, c) => s + c.total, 0);
  return {
    versoes: versoes.length,
    dias: Math.round((new Date(ultima.criadoEm).getTime() - primeira) / 86_400_000),
    autores: [...new Set(versoes.map((v) => v.enviadoPor).filter((x): x is string => Boolean(x)))],
    comentarios,
    ultima: { numero: ultima.numero, mudancas: anterior && atual ? compararTextos(anterior, atual) : null },
  };
}

// --- OnePager a partir do e-book ---------------------------------------------------------

/** Seções do OnePager e de quais seções do e-book cada uma tira o resumo (na ordem). */
const ONEPAGER_DE: Record<"sumario" | "tese" | "proximos", readonly string[]> = {
  sumario: ["sumario", "historico", "produtos", "mercado", "clientes", "operacao", "parcerias"],
  tese: ["tese", "financeiro", "plano"],
  proximos: ["transacao", "proximos"],
};
/** Seções do e-book que não entram no OnePager (capa, aviso legal, agenda, estrutura societária). */
const FORA_DO_ONEPAGER = new Set(["capa", "avisoLegal", "agenda", "societaria"]);
const LIMITE_DA_SECAO = 1200;

export type SecaoDoMaterial = { titulo: string; texto: string };

export type PedidoDeOnePager = {
  /** Seções da última versão montada do e-book correspondente. */
  secoes: SecaoDoMaterial[];
  /** Título de cada seção padrão do e-book (para reconhecer a seção pelo título). */
  titulos: Record<string, string>;
  /** Títulos das seções do OnePager. */
  titulosDoOnePager: Record<"sumario" | "tese" | "proximos", string>;
  /** Teaser: troca o nome real das vendedoras por `substituto` (codinome). */
  teaser: boolean;
  nomesProibidos: string[];
  substituto: string;
};

const semAcento = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Primeiras frases do texto (ou itens de lista), até `max` frases. */
export function frasesPrincipais(texto: string, max: number): string[] {
  const frases: string[] = [];
  for (const bloco of texto.split(/\n+/)) {
    const limpo = bloco.replace(/\s+/g, " ").trim();
    if (!limpo) continue;
    if (/^[-•*·]\s/.test(limpo)) frases.push(limpo.replace(/^[-•*·]\s+/, "• "));
    else frases.push(...(limpo.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [limpo]).map((f) => f.trim()));
    if (frases.length >= max) break;
  }
  return frases.filter(Boolean).slice(0, max);
}

/** Sem acento e em minúsculas, letra a letra (mesmo comprimento, para achar a posição no original). */
const dobrar = (x: string) =>
  x
    .split("")
    .map((c) => (c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() || c)[0])
    .join("");

/**
 * Tira do texto o nome real das vendedoras (razão social, nome fantasia e o
 * nome sem "Ltda", "S.A." etc.), sem diferenciar maiúsculas e acentos.
 */
export function semNomesProibidos(texto: string, nomes: string[], substituto: string): string {
  const variantes = new Set<string>();
  for (const n of nomes) {
    const nome = n.trim();
    if (nome.length < 3) continue;
    variantes.add(nome);
    const nucleo = nome.replace(/[\s,.-]+(ltda|s\.?\s?a|s\/a|eireli|me|epp|ss)\.?$/i, "").trim();
    if (nucleo.length >= 3) variantes.add(nucleo);
  }
  // Mais longas primeiro, para "Vendedora Exemplo Ltda" sair inteira antes de "Vendedora Exemplo".
  let saida = texto;
  for (const v of [...variantes].sort((x, y) => y.length - x.length)) {
    const alvo = dobrar(v);
    let i = dobrar(saida).indexOf(alvo);
    while (i >= 0) {
      saida = saida.slice(0, i) + substituto + saida.slice(i + alvo.length);
      i = dobrar(saida).indexOf(alvo, i + substituto.length);
    }
  }
  return saida;
}

/**
 * Proposta das seções do OnePager a partir das seções do e-book, pelo resumo
 * local (sem IA): cada seção do OnePager junta as primeiras frases das seções
 * do e-book que a alimentam (a seção de mesmo tema inteira até 3 frases; as
 * demais, a primeira frase). Seções próprias do e-book (título fora do
 * padrão) entram no sumário. Sempre revisada pela pessoa antes de salvar.
 *
 * PONTO DE TROCA PARA A IA: quando a IA externa etapa 2 for aprovada
 * (decisão menor "OnePager a partir do e-book", 2026-11-30), é só aqui que
 * muda: esta função passa a pedir o resumo à IA (pelo módulo de IA externa,
 * com as mesmas regras de dados) e devolve o mesmo formato. Telas, serviço
 * do e-book e a regra do teaser (`semNomesProibidos`, aplicada também ao
 * que a IA devolver) ficam como estão.
 */
export function propostaDeOnePager(p: PedidoDeOnePager): SecaoDoMaterial[] {
  const chaveDe = new Map(Object.entries(p.titulos).map(([chave, titulo]) => [semAcento(titulo), chave]));
  const porChave = new Map<string, string[]>();
  for (const s of p.secoes) {
    if (!s.texto.trim()) continue;
    const chave = chaveDe.get(semAcento(s.titulo.trim())) ?? `proprio:${s.titulo}`;
    if (FORA_DO_ONEPAGER.has(chave)) continue;
    porChave.set(chave, [...(porChave.get(chave) ?? []), s.texto]);
  }
  const proprias = [...porChave.keys()].filter((k) => k.startsWith("proprio:"));
  const limpar = (x: string) => (p.teaser ? semNomesProibidos(x, p.nomesProibidos, p.substituto) : x);
  return (Object.keys(ONEPAGER_DE) as (keyof typeof ONEPAGER_DE)[]).map((destino) => {
    const fontes = [...ONEPAGER_DE[destino], ...(destino === "sumario" ? proprias : [])];
    const linhas: string[] = [];
    for (const fonte of fontes)
      for (const texto of porChave.get(fonte) ?? [])
        linhas.push(frasesPrincipais(texto, fonte === destino ? 3 : 1).join(" "));
    let texto = linhas.filter(Boolean).join("\n\n");
    if (texto.length > LIMITE_DA_SECAO) texto = `${texto.slice(0, LIMITE_DA_SECAO - 1).trimEnd()}…`;
    return { titulo: p.titulosDoOnePager[destino], texto: limpar(texto) };
  });
}

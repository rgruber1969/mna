import { inArray } from "drizzle-orm";
import type { ErroDeServico } from "@/i18n/servidor";
import { soDigitos } from "@/config/documentos";
import { hojeNoBrasil } from "@/config/prazos";
import { comTenant } from "@/server/db/cliente";
import { empresa } from "@/server/db/esquema";
import { paragrafosDoModelo, TIPO_DOCX } from "@/server/templates/motor";
import { reconhecer, type Achado } from "@/server/templates/reconhecer";
import { exigirTenant, type Acesso } from "./acesso";
import { gravarDocumentoNoDataRoom } from "./documentos-gerados";
import { auditar } from "./empresas";
import { textoDoPdf } from "./leitor-de-documentos";
import {
  acessoDaOferta,
  criarOferta,
  ligarDocumentoAOferta,
  opcoesDaOferta,
  type DadosOferta,
} from "./ofertas";

/**
 * Importar uma oferta a partir do documento (carta de intenções; adendo de
 * 2026-11-30 ao ADR-0027). Etapa 1: lê o texto (DOCX pelos parágrafos; PDF
 * pelo leitor de texto, sem conversão), roda a análise dos templates e monta
 * a oferta proposta para a pessoa conferir, sem gravar nada. Etapa 2: cria a
 * oferta pelo serviço de sempre (permissões, funil e auditoria) e grava o
 * documento no data room com a lista de acesso da oferta (sigilo entre
 * compradoras), ligado à oferta como arquivo dela.
 */

export const TAMANHO_MAXIMO_CARTA = 10 * 1024 * 1024;

const ehPdf = (c: Uint8Array) => c[0] === 0x25 && c[1] === 0x50 && c[2] === 0x44 && c[3] === 0x46;
const ehZip = (c: Uint8Array) => c[0] === 0x50 && c[1] === 0x4b;

/** Oferta proposta no formato do formulário (textos, como digitados). */
export type OfertaImportada = {
  compradoraId: string;
  data: string;
  instrumento: "informal" | "term_sheet" | "loi" | "mou";
  enterpriseValue: string;
  equityValue: string;
  parcelaVista: string;
  parcelas: { valor: string; data: string; meses: string }[];
  earnout: string;
  earnoutValor: string;
  retencao: string;
  retencaoValor: string;
  correcaoParcelas: string;
  termos: {
    [campo: string]: string | { nome: string; email: string }[];
    testemunhas: { nome: string; email: string }[];
  };
};

export type PreviaDaOfertaImportada = {
  oferta: OfertaImportada;
  /** Compradora reconhecida pelo CNPJ ou pela razão social entre as do negócio. */
  compradoraReconhecida: boolean;
  /** Nome da compradora como está no documento (quando não reconhecida). */
  compradoraNoDocumento: string;
  /** Quantos trechos a análise usou para preencher a oferta. */
  usados: number;
};

/** Parágrafos do documento (DOCX ou PDF); null se o formato não serve. */
async function paragrafosDoDocumento(conteudo: Uint8Array): Promise<string[] | null> {
  if (ehPdf(conteudo))
    return (await textoDoPdf(conteudo))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  if (ehZip(conteudo)) {
    const p = paragrafosDoModelo(conteudo);
    return p.length ? p : null;
  }
  return null;
}

const NUMEROS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  três: 3,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  doze: 12,
  quinze: 15,
  dezoito: 18,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  sessenta: 60,
  noventa: 90,
};
/** "90 (noventa) dias" → { n: 90, unidade: "dias" }; "um ano" → { n: 1, unidade: "anos" }. */
function lerPrazo(texto: string): { n: number; unidade: "dias" | "meses" | "anos" } | null {
  const t = texto.toLowerCase();
  const n =
    /\d+/.exec(t)?.[0] ?? Object.entries(NUMEROS).find(([p]) => new RegExp(`\\b${p}\\b`).test(t))?.[1];
  if (n === undefined) return null;
  const unidade = /\bano/.test(t) ? "anos" : /\bm[eê]s|\bmeses/.test(t) ? "meses" : "dias";
  return { n: Number(n), unidade };
}
const emMeses = (p: { n: number; unidade: string } | null) =>
  p
    ? String(p.unidade === "anos" ? p.n * 12 : p.unidade === "dias" ? Math.max(1, Math.round(p.n / 30)) : p.n)
    : "";
const emDias = (p: { n: number; unidade: string } | null) =>
  p ? String(p.unidade === "anos" ? p.n * 365 : p.unidade === "meses" ? p.n * 30 : p.n) : "";
const emAnos = (p: { n: number; unidade: string } | null) =>
  p
    ? String(
        p.unidade === "anos" ? p.n : Math.max(1, Math.round(p.unidade === "meses" ? p.n / 12 : p.n / 365)),
      )
    : "";
const semReais = (v: string) => v.replace(/R\$[\s ]?/, "").trim();
const semPorcento = (v: string) => v.replace(/\s?%$/, "").trim();

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
/** "31 de março de 2026" ou "31/03/2026" → "2026-03-31". */
function lerData(texto: string): string {
  const ext = /(\d{1,2})º?\s+de\s+([a-zç]+)\s+de\s+(\d{4})/i.exec(texto);
  if (ext) {
    const mes = MESES.indexOf(ext[2].toLowerCase().replace("marco", "março")) + 1;
    if (mes) return `${ext[3]}-${String(mes).padStart(2, "0")}-${ext[1].padStart(2, "0")}`;
  }
  const num = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(texto);
  return num ? `${num[3]}-${num[2].padStart(2, "0")}-${num[1].padStart(2, "0")}` : "";
}

/** Razão social para comparar: sem acento, sem pontuação e sem o tipo (LTDA, S.A.…). */
const chaveDaRazao = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\b(LTDA|S ?A|EIRELI|EPP|ME)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Monta a oferta a partir dos achados da análise (o primeiro achado de cada tag vale). */
export function ofertaDosAchados(
  achados: Achado[],
  texto: string,
): { oferta: OfertaImportada; usados: number } {
  const usados = new Set<string>();
  const por = (codigo: string) => {
    const a = achados.find((x) => x.sugestao === codigo && !x.ignorado);
    if (a) usados.add(a.id);
    return a?.valor ?? "";
  };
  const termos: OfertaImportada["termos"] = { testemunhas: [] };
  const prazo = (codigo: string) => {
    const v = por(codigo);
    return v ? lerPrazo(v) : null;
  };
  termos.exclusividadeDias = emDias(prazo("{{condicoes.exclusividadeDiasTexto}}"));
  termos.negociacaoDias = emDias(prazo("{{condicoes.negociacaoDiasTexto}}"));
  termos.renovacaoDias = emDias(prazo("{{condicoes.renovacaoDiasTexto}}"));
  termos.validadeDias = emDias(prazo("{{condicoes.validadeDiasTexto}}"));
  termos.confidencialidadeAnos = emAnos(prazo("{{condicoes.confidencialidadeAnosTexto}}"));
  termos.earnoutMeses = emMeses(prazo("{{condicoes.earnoutMesesTexto}}"));
  const retencaoPrazo = por("{{condicoes.retencaoPrazo}}");
  termos.retencaoPrazo = retencaoPrazo;
  termos.retencaoMeses = retencaoPrazo ? emMeses(lerPrazo(retencaoPrazo)) : "";
  termos.prazoClosing = por("{{condicoes.prazoClosing}}");
  termos.naoConcorrenciaPrazo = por("{{condicoes.naoConcorrenciaPrazo}}");
  termos.naoConcorrenciaLimite = por("{{condicoes.naoConcorrenciaLimite}}");
  termos.exclusividadeMulta = semReais(por("{{condicoes.exclusividadeMulta}}"));
  termos.naoConcorrenciaMulta = semReais(por("{{condicoes.naoConcorrenciaMulta}}"));
  termos.exclusividadeMultaPercentual = semPorcento(por("{{condicoes.exclusividadeMultaPercentual}}"));
  termos.naoConcorrenciaMultaPercentual = semPorcento(por("{{condicoes.naoConcorrenciaMultaPercentual}}"));
  termos.dataAlvo = lerData(por("{{condicoes.dataAlvoExtenso}}"));
  termos.apelidoVendedoras = por("{{condicoes.apelidoVendedoras}}");
  termos.apelidoCompradora = por("{{condicoes.apelidoCompradora}}");
  for (const a of achados)
    if (/^\{\{testemunhas\.\d+\.nome\}\}$/.test(a.sugestao)) {
      usados.add(a.id);
      termos.testemunhas.push({ nome: a.valor, email: "" });
    }
  // Parcelas: valores por posição e os prazos achados perto deles ("após um ano", "após 2 anos").
  const parcelas: OfertaImportada["parcelas"] = [];
  for (const a of achados) {
    const m = /^\{\{parcelas\.(\d+)\.valor\}\}$/.exec(a.sugestao);
    if (!m) continue;
    usados.add(a.id);
    const prazoDaParcela = achados.find(
      (x) =>
        x.tipo === "prazo" &&
        x.paragrafo === a.paragrafo &&
        x.inicio > a.fim &&
        !achados.some(
          (y) =>
            /^\{\{parcelas\.\d+\.valor\}\}$/.test(y.sugestao) &&
            y.paragrafo === a.paragrafo &&
            y.inicio > a.fim &&
            y.inicio < x.inicio,
        ),
    );
    if (prazoDaParcela) usados.add(prazoDaParcela.id);
    parcelas[Number(m[1])] = {
      valor: semReais(a.valor),
      data: "",
      meses: prazoDaParcela ? emMeses(lerPrazo(prazoDaParcela.valor)) : "",
    };
  }
  const cabecalho = por("{{data.localEData}}");
  const instrumento = /term sheet/i.test(texto)
    ? "term_sheet"
    : /memorando de entendimentos?|\bMOU\b/.test(texto)
      ? "mou"
      : /carta de inten|letter of intent|\bLOI\b/i.test(texto)
        ? "loi"
        : "informal";
  return {
    oferta: {
      compradoraId: "",
      data: lerData(cabecalho) || hojeNoBrasil(),
      instrumento,
      enterpriseValue: semReais(por("{{condicoes.valuation}}")),
      equityValue: semReais(por("{{condicoes.equity}}")),
      parcelaVista: semReais(por("{{condicoes.vista}}")),
      parcelas: parcelas.filter(Boolean),
      earnout: por("{{condicoes.earnout}}"),
      earnoutValor: semReais(por("{{condicoes.earnoutValor}}")),
      retencao: "",
      retencaoValor: semReais(por("{{condicoes.retencaoValor}}")),
      correcaoParcelas: por("{{condicoes.correcao}}"),
      termos,
    },
    usados: usados.size,
  };
}

/** Etapa 1: lê o documento e propõe a oferta (nada é gravado). */
export async function previaDeOfertaDoDocumento(
  acesso: Acesso | null,
  dealId: string,
  conteudo: Uint8Array,
): Promise<PreviaDaOfertaImportada | ErroDeServico> {
  const a = exigirTenant(acesso);
  const opcoes = await opcoesDaOferta(a, dealId);
  if (!opcoes) return { erro: "erros.acessoNegado" };
  if (!conteudo.length || conteudo.length > TAMANHO_MAXIMO_CARTA)
    return { erro: "ofertas.importar.erros.arquivo" };
  const paragrafos = await paragrafosDoDocumento(conteudo);
  if (!paragrafos) return { erro: "ofertas.importar.erros.formato" };
  if (!paragrafos.some((p) => p.trim())) return { erro: "ofertas.importar.erros.semTexto" };
  const achados = reconhecer(paragrafos, "oferta");
  const { oferta, usados } = ofertaDosAchados(achados, paragrafos.join("\n"));
  // Compradora: pelo CNPJ ou pela razão social, entre as compradoras do negócio que a pessoa pode usar.
  const ids = opcoes.compradoras.map((c) => c.id);
  const cnpjs = ids.length
    ? await comTenant(a.tenant.id, (tx) =>
        tx.select({ id: empresa.id, cnpj: empresa.cnpj }).from(empresa).where(inArray(empresa.id, ids)),
      )
    : [];
  const razao = achados.find((x) => x.sugestao === "{{compradora.razaoSocial}}")?.valor ?? "";
  const cnpj = soDigitos(achados.find((x) => x.sugestao === "{{compradora.cnpj}}")?.valor ?? "");
  const porCnpj = cnpj ? cnpjs.find((c) => c.cnpj === cnpj)?.id : undefined;
  const porNome = razao
    ? opcoes.compradoras.find((c) => chaveDaRazao(c.nome) === chaveDaRazao(razao))?.id
    : undefined;
  oferta.compradoraId =
    porCnpj ?? porNome ?? (opcoes.compradoras.length === 1 ? opcoes.compradoras[0].id : "");
  return {
    oferta,
    compradoraReconhecida: Boolean(porCnpj ?? porNome),
    compradoraNoDocumento: razao,
    usados,
  };
}

/**
 * Etapa 2: cria a oferta (serviço de sempre) e grava o documento no data
 * room com a lista de acesso da oferta, ligado a ela. Se o documento não
 * puder ir ao data room (ex.: sem permissão de criar documentos), a oferta
 * fica criada e o aviso volta.
 */
export async function importarOfertaDoDocumento(
  acesso: Acesso | null,
  dealId: string,
  dados: DadosOferta,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<{ id: string; versaoId: string | null; avisoDocumento?: ErroDeServico } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!conteudo.length || conteudo.length > TAMANHO_MAXIMO_CARTA)
    return { erro: "ofertas.importar.erros.arquivo" };
  const pdf = ehPdf(conteudo);
  if (!pdf && !ehZip(conteudo)) return { erro: "ofertas.importar.erros.formato" };
  const criada = await criarOferta(a, dealId, dados);
  if ("erro" in criada) return criada;
  const o = await acessoDaOferta(a, criada.id);
  const nome = nomeArquivo.trim().slice(0, 200) || (pdf ? "carta.pdf" : "carta.docx");
  const doc = o
    ? await gravarDocumentoNoDataRoom(a, dealId, {
        titulo: `${o.compradora} – ${nome.replace(/\.(pdf|docx)$/i, "")}`,
        nomeArquivo: nome,
        conteudo,
        tipo: pdf ? "application/pdf" : TIPO_DOCX,
        categoria: /oferta|proposta/i,
        perfis: o.perfis,
        usuarios: o.usuarios,
      })
    : ({ erro: "ofertas.erros.naoEncontrada" } as ErroDeServico);
  if ("erro" in doc) {
    await auditar(a, "oferta.importada", "deal", dealId, { ofertaId: criada.id, documento: false });
    return { id: criada.id, versaoId: null, avisoDocumento: doc };
  }
  const ligado = await ligarDocumentoAOferta(a, criada.id, doc.versaoId);
  await auditar(a, "oferta.importada", "deal", dealId, { ofertaId: criada.id, versaoId: doc.versaoId });
  return "erro" in ligado
    ? { id: criada.id, versaoId: doc.versaoId, avisoDocumento: ligado }
    : { id: criada.id, versaoId: doc.versaoId };
}

import { cnpjValido, soDigitos } from "@/config/documentos";
import {
  APAGAR_TRECHO,
  CATALOGO,
  codigoValido,
  opcoesDeCpf,
  opcoesDeTag,
  type AlvoDoTemplate,
  type CampoLivre,
  type TipoDaTag,
  type TipoDeCampoLivre,
} from "@/config/templates";
import { criarBuscador } from "@/server/anonimizacao/termos";
import type { ValorConhecido } from "./motor";

/**
 * Análise do modelo enviado (ADR-0027 e adendo dos campos livres): acha no
 * texto dos parágrafos os trechos que devem virar tags e sugere a tag de
 * cada um pelo contexto (palavras em volta). Reconhece valores em R$ (com ou
 * sem espaço, e o extenso entre parênteses logo depois), percentuais (e o
 * extenso), datas, prazos, CNPJ, CEP, e-mails, razões sociais, endereço,
 * cidade e estado, apelidos definidos entre aspas, destinatários com e-mail,
 * "Prezado(a) Fulano", blocos de assinatura ("Pela X:") e cláusulas de
 * correção e condição. O que não existe no banco vira sugestão de campo
 * livre (`{{livre.nome}}`, preenchido ao gerar). O log da plataforma de
 * assinatura é marcado como ignorado.
 *
 * CPF e RG (ADR-0007, adendo de 2026-12-12): nenhum fica no modelo. Todo CPF
 * achado vem marcado para troca, com as opções do destino: as tags de CPF
 * (Negócio, Oferta e Contrato; a da pessoa reconhecida no registro de base,
 * se houver) e "apagar"; nos materiais e no RG, só "apagar".
 *
 * Funções puras: nada aqui lê banco, arquivo ou registra texto em log.
 */

export type TipoDoAchado =
  TipoDaTag | "percentual" | "prazo" | "email" | "cep" | "cpf" | "rg" | "nome" | "endereco";
export type MotivoIgnorado = "plataforma";
/** Dado pessoal que não pode ficar no modelo (CPF ou RG). */
export type Sensivel = "cpf" | "rg";

export type Achado = {
  id: string;
  /** Posição no texto dos parágrafos (`paragrafosDoModelo`): é ela que volta na confirmação. */
  paragrafo: number;
  inicio: number;
  fim: number;
  valor: string;
  /** Texto em volta, para a revisão destacar o achado. */
  antes: string;
  depois: string;
  tipo: TipoDoAchado;
  /** Código sugerido ("" = ignorar). */
  sugestao: string;
  /** Campo livre sugerido (quando a sugestão é `{{livre.…}}`). */
  livre?: CampoLivre;
  origem: "registro" | "generico";
  ignorado?: MotivoIgnorado;
  /** Assunto da sugestão (agrupa a revisão): os do catálogo, "livres", "outros", "ignorados" ou "sensiveis". */
  assunto: string;
  /**
   * CPF ou RG: não pode ficar no modelo. Vem marcado para troca; a sugestão é
   * a tag da pessoa reconhecida, "apagar" ou "" (quem envia escolhe).
   */
  sensivel?: Sensivel;
  /** Escolhas permitidas para o trecho sensível (tags de CPF do destino e `APAGAR_TRECHO`). */
  opcoes?: string[];
  /** A sugestão de CPF veio da pessoa reconhecida no registro de base. */
  reconhecido?: boolean;
};

// --- CPF e RG -----------------------------------------------------------------------------------

/** CPF com pontuação, ou 11 dígitos logo depois de "CPF". */
const RE_CPF = /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)|(?<=CPF[^\d]{0,15})\d{11}(?!\d)/g;
/** Número do RG ou da CNH logo depois de "RG", "CNH" ou "carteira/cédula de identidade" (com "nº", ":" etc.). */
const RE_RG =
  /(?<=(?<![\p{L}])(?:RG|R\.G\.|CNH|[Cc]arteira [Nn]acional de [Hh]abilita[çc][ãa]o|[Cc]arteira de [Ii]dentidade|[Cc][ée]dula de [Ii]dentidade)(?:\s*(?:n[º°o]\.?|n\.|número|sob o n[º°o]\.?))?\s*:?\s*)\d[\d.\-]{3,12}[\dxX](?![\d])/gu;

/** CPF e RG escritos no texto (posições no parágrafo). Também usado ao salvar, para bloquear. */
export function acharSensiveis(texto: string): { inicio: number; fim: number; tipo: Sensivel }[] {
  const achados: { inicio: number; fim: number; tipo: Sensivel }[] = [];
  for (const m of texto.matchAll(RE_CPF))
    achados.push({ inicio: m.index, fim: m.index + m[0].length, tipo: "cpf" });
  for (const m of texto.matchAll(RE_RG)) {
    const inicio = m.index;
    const fim = inicio + m[0].length;
    if (!achados.some((x) => x.inicio < fim && inicio < x.fim)) achados.push({ inicio, fim, tipo: "rg" });
  }
  return achados.sort((a, b) => a.inicio - b.inicio);
}

/** Escolhas de um trecho sensível no destino: tags de CPF (se o destino aceita) e "apagar". */
export const opcoesDoSensivel = (alvo: AlvoDoTemplate, tipo: Sensivel): string[] =>
  tipo === "cpf" ? [...opcoesDeCpf(alvo), APAGAR_TRECHO] : [APAGAR_TRECHO];

// --- Utilidades ---------------------------------------------------------------------------------

/** Minúsculas sem acento (para procurar as palavras-chave). */
const sem = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const MAIUSCULA = "A-ZÀ-ÖØ-Þ";
const PALAVRA_NOME = `[${MAIUSCULA}][\\p{Ll}'’-]+`;
/** Nome de pessoa: 2 a 6 palavras com inicial maiúscula (preposições no meio). */
const NOME_PESSOA = `${PALAVRA_NOME}(?:\\s+(?:d[aeo]s?\\s+)?${PALAVRA_NOME}){1,5}`;
/** Nome de lugar: palavras com inicial maiúscula. */
const NOME_LUGAR = `[${MAIUSCULA}][\\p{L}'’-]*(?:\\s+(?:d[aeo]s?\\s+)?[${MAIUSCULA}][\\p{L}'’-]*)*`;
const EMAIL = `[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+`;
const MESES =
  "janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro";
const DATA_EXTENSO = `\\d{1,2}º?\\s+de\\s+(?:${MESES})\\s+de\\s+\\d{4}`;
const NUMEROS_POR_EXTENSO =
  "um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez|doze|quinze|dezoito|vinte|trinta|quarenta|sessenta|noventa|cento e vinte|cento e oitenta";

/** Corte do contexto na frase (ponto ou ponto e vírgula seguido de espaço, fora de "1. "). */
function frase(texto: string, inicio: number, fim: number, largura = 140) {
  let antes = texto.slice(Math.max(0, inicio - largura), inicio);
  const cortes = [...antes.matchAll(/(?<!\d)[.;]\s+/g)];
  if (cortes.length) {
    const ultimo = cortes[cortes.length - 1];
    antes = antes.slice(ultimo.index + ultimo[0].length);
  }
  let depois = texto.slice(fim, fim + largura);
  const corte = /(?<!\d)[.;](\s|$)/.exec(depois);
  if (corte) depois = depois.slice(0, corte.index);
  return { antes, depois };
}

/** Posição da última ocorrência (-1 se não há). */
function ultima(texto: string, re: RegExp): number {
  let pos = -1;
  for (const m of texto.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`)))
    pos = m.index;
  return pos;
}

/** Assunto do trecho (para o nome do campo livre): a palavra-chave mais próxima antes, ou a primeira depois. */
const TOPICOS: [RegExp, string][] = [
  [/nao[- ]?concorr|nao[- ]?compet|competir|competicao/, "nao_concorrencia"],
  [/confidencial|sigilo/, "confidencialidade"],
  [/renova/, "renovacao"],
  [/exclusividade/, "exclusividade"],
  [/validade/, "validade"],
  [/earn[- ]?out/, "earnout"],
  [/retid|retenc|garantia/, "retencao"],
  [/parcela(?!d)/, "parcela"],
  [/contrato definitivo|assinatura do contrato/, "assinatura"],
  [/closing|fechamento|proximos passos/, "closing"],
  [/negocia/, "negociacao"],
];
function topico(antes: string, depois: string, paragrafo = ""): string {
  // Título da cláusula ("7. Não-concorrência: …") manda no assunto do parágrafo todo.
  const titulo = /^\s*\d+(?:\.\d+)*[.)]?\s*([^:]{3,40}):/.exec(paragrafo);
  if (titulo) {
    const t = sem(titulo[1]);
    const doTitulo = TOPICOS.find(([re]) => re.test(t));
    if (doTitulo) return doTitulo[1];
  }
  const a = sem(antes);
  let melhor = { pos: -1, nome: "" };
  for (const [re, nome] of TOPICOS) {
    const pos = ultima(a, re);
    if (pos > melhor.pos) melhor = { pos, nome };
  }
  if (melhor.nome) return melhor.nome;
  const d = sem(depois);
  let primeira = { pos: Infinity, nome: "" };
  for (const [re, nome] of TOPICOS) {
    const m = re.exec(d);
    if (m && m.index < primeira.pos) primeira = { pos: m.index, nome };
  }
  return primeira.nome || "geral";
}

/** Palavra-chave mais próxima antes do achado, entre as opções. */
function maisProxima<T>(antes: string, opcoes: [RegExp, T][]): T | null {
  const a = sem(antes);
  let melhor: { pos: number; valor: T | null } = { pos: -1, valor: null };
  for (const [re, valor] of opcoes) {
    const pos = ultima(a, re);
    if (pos > melhor.pos) melhor = { pos, valor };
  }
  return melhor.valor;
}

const extensoDe = (codigo: string) => codigo.replace(/\}\}$/, "Extenso}}");

// --- Candidatos -----------------------------------------------------------------------------------

type Candidato = {
  paragrafo: number;
  inicio: number;
  fim: number;
  tipo: TipoDoAchado;
  sugestao: string;
  /** Campo livre sugerido: nome-base (o nome final é único no documento). */
  livre?: { base: string; tipo: TipoDeCampoLivre };
  /** Extenso de outro candidato (o campo livre é o mesmo, com "Extenso"). */
  extensoDe?: Candidato;
  prioridade: number;
  origem: "registro" | "generico";
  ignorado?: MotivoIgnorado;
  sensivel?: Sensivel;
  reconhecido?: boolean;
};

/** Papel da empresa no documento; contratante e contratada só no destino Contrato. */
type Papel = { papel: "compradora" | "vendedora" | "contratante" | "contratada"; indice: number };

/**
 * Prefixo das tags da empresa conforme o papel ("compradora.", "vendedora.", "vendedoras.1.",
 * "contratantes.0." ou "contratadas.0.").
 */
const prefixo = (p: Papel) =>
  p.papel === "contratante" || p.papel === "contratada"
    ? `${p.papel}s.${p.indice}.`
    : p.papel === "compradora"
      ? "compradora."
      : p.indice === 0
        ? "vendedora."
        : `vendedoras.${p.indice}.`;
const tagDaEmpresa = (p: Papel, campo: string) => {
  const naLista =
    (p.papel === "vendedora" && p.indice > 0) || p.papel === "contratante" || p.papel === "contratada";
  const nomeNaLista = campo === "razaoSocial" && naLista ? "nome" : campo;
  return `{{${prefixo(p)}${nomeNaLista}}}`;
};

/** Linha de log de plataforma de assinatura eletrônica (hash, IP, CPF informado...). */
const RUIDO =
  /clicksign|docusign|zapsign|d4sign|assinou (em|como)|cpf informado|endere[cç]o ip|\bIP:|latitude|longitude|\bhash\b|geolocaliza|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const PALAVRAS_SOLTAS = new Set([
  "A",
  "O",
  "À",
  "AO",
  "AS",
  "OS",
  "PELA",
  "PELO",
  "E",
  "DE",
  "DA",
  "DO",
  "DAS",
  "DOS",
  "EMPRESA",
  "EMPRESAS",
  "COMO",
]);

/**
 * Análise genérica dos parágrafos. `jaAchados` (do registro de base) entram
 * com prioridade e o genérico só completa o que sobrou. `cpfsConhecidos`
 * (registro de base, só para quem vê dado sensível): CPF em dígitos → tag de
 * CPF da pessoa; nunca sai daqui nem vai para log.
 */
/** Palavras de ligação: linha que termina nelas continua na seguinte ("inscrita no" | "CNPJ..."). */
const LIGACAO =
  /(?:^|\s)(?:no|na|nos|nas|do|da|dos|das|de|em|e|ou|a|o|as|os|ao|aos|à|às|com|por|pelo|pela|para|sob|seu|sua|que|um|uma|neste|nesta|rua|avenida|rodovia|alameda|travessa|praça|estrada)$/iu;

/**
 * Linhas que continuam a frase anterior (modelo vindo de PDF, onde cada linha vira um parágrafo):
 * a anterior termina em vírgula ou em palavra de ligação, ou a seguinte começa em minúscula.
 */
function continua(antes: string, depois: string): boolean {
  const a = antes.trimEnd();
  const d = depois.trimStart();
  if (!a || !d || /[.;:!?]$/.test(a)) return false;
  return /,$/.test(a) || LIGACAO.test(a) || /^\p{Ll}/u.test(d);
}

type Grupo = { texto: string; ruido: boolean; membros: { p: number; desloc: number; tam: number }[] };

/** Junta as linhas de uma mesma frase (separadas por espaço) para a análise do contexto. */
function agrupar(paragrafos: string[], ruido: Set<number>): Grupo[] {
  const grupos: Grupo[] = [];
  paragrafos.forEach((t, p) => {
    const g = grupos[grupos.length - 1];
    if (g && !g.ruido && !ruido.has(p) && continua(paragrafos[p - 1], t)) {
      g.membros.push({ p, desloc: g.texto.length + 1, tam: t.length });
      g.texto += ` ${t}`;
      return;
    }
    grupos.push({ texto: t, ruido: ruido.has(p), membros: [{ p, desloc: 0, tam: t.length }] });
  });
  return grupos;
}

export function reconhecer(
  paragrafos: string[],
  alvo: AlvoDoTemplate,
  jaAchados: Candidato[] = [],
  cpfsConhecidos: ReadonlyMap<string, string> = new Map(),
): Achado[] {
  const candidatos: Candidato[] = [...jaAchados];
  const ruido = new Set(paragrafos.flatMap((p, i) => (RUIDO.test(p) ? [i] : [])));
  const empresas = new Map<string, Papel>();
  let vendedoras = 0;
  const noContrato = alvo === "contrato";
  const contagem = { contratante: 0, contratada: 0 };
  /** Papel quando nada no texto indica: no contrato, a (primeira) contratante. */
  const papelPadrao = (): Papel =>
    noContrato ? { papel: "contratante", indice: 0 } : { papel: "compradora", indice: 0 };
  let parcelaValor = 0;
  let testemunhas = 0;
  const add = (c: Omit<Candidato, "origem"> & { origem?: Candidato["origem"] }) => {
    const x = { origem: "generico" as const, ...c };
    candidatos.push(x);
    return x;
  };

  /** Papel de uma razão social (o mesmo texto fica com o mesmo papel no documento todo). */
  function papelDe(nome: string, antes: string, depois: string): Papel {
    const chave = sem(nome).replace(/\s+/g, " ");
    const conhecido = empresas.get(chave);
    if (conhecido) return conhecido;
    const a = sem(antes).slice(-70);
    const d = sem(depois).slice(0, 45);
    if (noContrato) {
      // Contrato: "CONTRATANTE: X" / "CONTRATADA: Y"; sem rótulo, a primeira é a contratante.
      const qual: "contratante" | "contratada" = /contratad[ao]s?\W*$/.test(a)
        ? "contratada"
        : /contratantes?\W*$/.test(a)
          ? "contratante"
          : /advogad/.test(d) || contagem.contratante > 0
            ? "contratada"
            : "contratante";
      const p: Papel = { papel: qual, indice: contagem[qual]++ };
      empresas.set(chave, p);
      return p;
    }
    const temCompradora = [...empresas.values()].some((e) => e.papel === "compradora");
    let papel: Papel["papel"];
    if (/compradora|adquirente|proponente/.test(a)) papel = "compradora";
    else if (
      /^\s*,?\s*(de |inscrit[ao] no |sob o )?cnpj/.test(d) ||
      /quotas|acoes|participac|empresas?|sociedades?|vendedor/.test(a)
    )
      papel = "vendedora";
    else papel = temCompradora ? "vendedora" : "compradora";
    const p: Papel = { papel, indice: papel === "vendedora" ? vendedoras++ : 0 };
    empresas.set(chave, p);
    return p;
  }

  // Análise por frase: linhas quebradas (PDF) são lidas juntas; cada achado volta depois à sua
  // linha, e o que atravessa duas linhas fica de fora (a troca é feita dentro de um parágrafo).
  const grupos = agrupar(paragrafos, ruido);
  const inicioDosGrupos = candidatos.length;
  grupos.forEach(({ texto, ruido: ehRuido }, p) => {
    const ctx = (inicio: number, fim: number) => frase(texto, inicio, fim);

    // CPF e RG: nunca ficam no modelo. CPF vira a tag de CPF (a da pessoa reconhecida) ou é
    // apagado; no log da plataforma de assinatura, nos materiais e no RG, a sugestão é apagar.
    for (const x of acharSensiveis(texto)) {
      const podeTag = x.tipo === "cpf" && opcoesDeCpf(alvo).length > 0;
      const daPessoa = podeTag ? cpfsConhecidos.get(soDigitos(texto.slice(x.inicio, x.fim))) : undefined;
      add({
        paragrafo: p,
        inicio: x.inicio,
        fim: x.fim,
        tipo: x.tipo,
        sugestao: daPessoa ?? (podeTag && !ehRuido ? "" : APAGAR_TRECHO),
        prioridade: 120,
        sensivel: x.tipo,
        reconhecido: Boolean(daPessoa),
      });
    }

    // Cabeçalho: "Cidade, 08 de dezembro de 2025".
    const cabecalho = new RegExp(`^\\s*(${NOME_LUGAR}),\\s+${DATA_EXTENSO}\\.?\\s*$`, "u").exec(texto);
    if (cabecalho && p < 6) {
      const inicio = texto.indexOf(cabecalho[1]);
      const fim = texto.trimEnd().replace(/\.$/, "").length;
      add({ paragrafo: p, inicio, fim, tipo: "data", sugestao: "{{data.localEData}}", prioridade: 100 });
    }

    // Destinatários: "Nome (e-mail), Nome (e-mail) e Nome (e-mail)".
    const par = `${NOME_PESSOA}\\s*\\(\\s*${EMAIL}\\s*\\)`;
    for (const m of texto.matchAll(new RegExp(`${par}(?:\\s*(?:,|\\be\\b)\\s*${par})*`, "gu")))
      add({
        paragrafo: p,
        inicio: m.index,
        fim: m.index + m[0].length,
        tipo: "nome",
        sugestao: "{{negocio.destinatarios}}",
        prioridade: 95,
      });

    // "Prezado(a) Fulano" → primeiro destinatário.
    for (const m of texto.matchAll(
      new RegExp(`\\bPrezad[oa]s?\\s+(?:(?:Sra?|Dra?)\\.?\\s+|Senhora?\\s+)?(${NOME_PESSOA})`, "gu"),
    )) {
      const inicio = m.index + m[0].indexOf(m[1]);
      add({
        paragrafo: p,
        inicio,
        fim: inicio + m[1].length,
        tipo: "nome",
        sugestao: "{{socios.0.nome}}",
        prioridade: 85,
      });
    }

    // Razões sociais (LTDA, S.A., SA, EIRELI, ME, EPP).
    type Razao = { inicio: number; fim: number; papel: Papel };
    const razoes: Razao[] = [];
    const reRazao = new RegExp(
      `(?<![\\p{L}\\p{N}])((?:[${MAIUSCULA}0-9][\\p{L}\\p{N}&'’.-]*\\s+){1,8}?)(LTDA|Ltda|S\\.\\s?A|S/A|SA|EIRELI|Eireli|EPP|ME)\\.?(?![\\p{L}\\p{N}])`,
      "gu",
    );
    for (const m of texto.matchAll(reRazao)) {
      let inicio = m.index;
      let nome = m[0].replace(/\.$/, (x) => (/S\.\s?A\.$/.test(m[0]) ? x : ""));
      // Tira artigos e palavras soltas do começo ("A ALFA SOFT SA" → "ALFA SOFT SA").
      for (;;) {
        const w = /^(\S+)\s+/.exec(nome);
        if (!w || !PALAVRAS_SOLTAS.has(w[1].toUpperCase())) break;
        nome = nome.slice(w[0].length);
        inicio += w[0].length;
      }
      if (nome.split(/\s+/).length < 2) continue;
      const fim = inicio + nome.length;
      const { antes, depois } = ctx(inicio, fim);
      const papel = papelDe(nome, antes, depois);
      razoes.push({ inicio, fim, papel });
      add({
        paragrafo: p,
        inicio,
        fim,
        tipo: "texto",
        sugestao: tagDaEmpresa(papel, "razaoSocial"),
        prioridade: 80,
      });
    }
    // Contrato: "CONTRATANTE: Nome da parte," mesmo sem LTDA/SA (ex.: sociedade de advogados).
    if (noContrato) {
      for (const m of texto.matchAll(
        /\b(?:CONTRATANTE|CONTRATAD[AO])S?\s*:\s*([^,;:]{3,120}?)\.?(?=\s*[,;]|$)/gu,
      )) {
        const inicio = m.index + m[0].indexOf(m[1]);
        const fim = inicio + m[1].length;
        if (razoes.some((r) => r.inicio < fim && inicio < r.fim)) continue;
        const { antes, depois } = ctx(inicio, fim);
        const papel = papelDe(m[1], antes, depois);
        razoes.push({ inicio, fim, papel });
        add({
          paragrafo: p,
          inicio,
          fim,
          tipo: "texto",
          sugestao: tagDaEmpresa(papel, "razaoSocial"),
          prioridade: 80,
        });
      }
      razoes.sort((x, y) => x.inicio - y.inicio);
    }
    const papelAntes = (pos: number): Papel | null => {
      const r = razoes.filter((x) => x.fim <= pos).pop();
      if (!noContrato) return r?.papel ?? null;
      // Contrato: o rótulo "CONTRATANTE"/"CONTRATADA" mais próximo vale quando vem depois da
      // última razão social (ex.: sociedade de advogados sem LTDA no nome).
      const rotulos = [...texto.slice(0, pos).matchAll(/\b(CONTRATANTE|CONTRATAD[AO])S?\b/g)];
      const rotulo = rotulos[rotulos.length - 1];
      if (rotulo && (!r || rotulo.index >= r.fim)) {
        const qual = rotulo[1] === "CONTRATANTE" ? "contratante" : "contratada";
        return razoes.filter((x) => x.papel.papel === qual).pop()?.papel ?? { papel: qual, indice: 0 };
      }
      return r?.papel ?? null;
    };

    // CNPJ.
    const cnpjs: { inicio: number; fim: number }[] = [];
    for (const m of texto.matchAll(
      /(?<!\d)\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}(?!\d)|(?<![\d./-])\d{14}(?![\d./-])/g,
    )) {
      if (!cnpjValido(m[0]) && soDigitos(m[0]).length === 14 && !m[0].includes("/")) continue;
      const papel = papelAntes(m.index) ?? (noContrato ? papelPadrao() : { papel: "vendedora", indice: 0 });
      cnpjs.push({ inicio: m.index, fim: m.index + m[0].length });
      add({
        paragrafo: p,
        inicio: m.index,
        fim: m.index + m[0].length,
        tipo: "cnpj",
        sugestao: tagDaEmpresa(papel, "cnpj"),
        prioridade: 75,
      });
    }

    // Vendedoras em sequência: "X LTDA de CNPJ … e Y LTDA de CNPJ …" ou "X LTDA e Y LTDA".
    const vend = razoes.filter((r) => r.papel.papel === "vendedora");
    const comCnpj = vend
      .map((r) => {
        const c = cnpjs.find(
          (x) =>
            x.inicio > r.fim &&
            /^\s*(?:,\s*)?(?:de\s+|inscrit[ao]\s+no\s+)?CNPJ[^0-9]{0,25}$/i.test(
              texto.slice(r.fim, x.inicio),
            ),
        );
        return c ? { inicio: r.inicio, fim: c.fim } : null;
      })
      .filter((x): x is { inicio: number; fim: number } => Boolean(x));
    const sequencias = (itens: { inicio: number; fim: number }[], tag: string) => {
      let grupo: { inicio: number; fim: number }[] = [];
      const fechar = () => {
        if (grupo.length >= 2)
          add({
            paragrafo: p,
            inicio: grupo[0].inicio,
            fim: grupo[grupo.length - 1].fim,
            tipo: "texto",
            sugestao: tag,
            prioridade: 90,
          });
        grupo = [];
      };
      for (const x of itens) {
        const anterior = grupo[grupo.length - 1];
        if (anterior && !/^\s*(?:,|\be\b)\s*$/.test(texto.slice(anterior.fim, x.inicio))) fechar();
        grupo.push(x);
      }
      fechar();
    };
    sequencias(comCnpj, "{{negocio.vendedorasComCnpj}}");
    sequencias(vend, "{{negocio.vendedorasNomes}}");

    // Endereço: logradouro, número, complemento, bairro e CEP. No contrato, o de quem é
    // "residente e domiciliado" é do representante da parte, não da empresa.
    const enderecos: { inicio: number; tag: (campo: string) => string }[] = [];
    const tagDoEndereco = (pos: number, papel: Papel) => {
      const daPessoa = noContrato && /resident|domiciliad/i.test(texto.slice(Math.max(0, pos - 60), pos));
      const lista = papel.papel === "contratada" ? "representantesContratadas" : "representantesContratantes";
      return (campo: string) => (daPessoa ? `{{${lista}.0.${campo}}}` : tagDaEmpresa(papel, campo));
    };
    for (const m of texto.matchAll(
      /(?<![\p{L}])(?:Rua|Avenida|Av\.|Rodovia|Rod\.|Alameda|Travessa|Praça|Estrada|Servidão)\s+[^,;()]+/gu,
    )) {
      const tag = tagDoEndereco(m.index, papelAntes(m.index) ?? papelPadrao());
      enderecos.push({ inicio: m.index, tag });
      const fimLog = m.index + m[0].trimEnd().length;
      add({
        paragrafo: p,
        inicio: m.index,
        fim: fimLog,
        tipo: "endereco",
        sugestao: tag("logradouro"),
        prioridade: 70,
      });
      // Partes depois do logradouro, separadas por vírgula, até o CEP ou o fim da frase:
      // número ("nº 1000", "Km 120", "s/n"), complemento ("10º andar", "sala 5"),
      // bairro ("bairro X" ou o nome antes da cidade), cidade e UF ("Uberaba/MG", "São Paulo - SP").
      const resto = texto.slice(fimLog);
      const corte = /\bCEP\b|;|\.(?=\s+\p{Lu}|\s*$)|\(|\b[Nn]este ato\b|\binscrit|\brepresentad|$/u.exec(
        resto,
      );
      const trecho = resto.slice(0, corte?.index ?? resto.length);
      const partes: { inicio: number; texto: string }[] = [];
      for (const m2 of trecho.matchAll(/,\s*([^,]+)/g)) {
        const t = m2[1].trimEnd();
        if (t) partes.push({ inicio: fimLog + m2.index + m2[0].indexOf(m2[1]), texto: t });
      }
      const marcar = (x: { inicio: number; texto: string }, campo: string, desloc = 0, valor = x.texto) =>
        add({
          paragrafo: p,
          inicio: x.inicio + desloc,
          fim: x.inicio + desloc + valor.length,
          tipo: "endereco",
          sugestao: tag(campo),
          prioridade: 70,
        });
      // Cidade e UF em tags separadas, com "/" ou "-" entre elas (o separador fica no modelo).
      const CIDADE_UF = new RegExp(`^(${NOME_LUGAR})\\s*[/–-]\\s*([A-Z]{2})$`, "u");
      let bairroAchado = false;
      for (const [i, x] of partes.entries()) {
        const num = /^(?:n[º°o]\.?\s*|número\s*)?(\d+[A-Za-z]?)$/.exec(x.texto);
        if (i === 0 && num) {
          marcar(x, "numero", x.texto.lastIndexOf(num[1]), num[1]);
          continue;
        }
        if (i === 0 && /^(?:km\s*\d+(?:[.,]\d+)?|s\/n[º°o]?)$/i.test(x.texto)) {
          marcar(x, "numero");
          continue;
        }
        if (
          /^(?:(?:sala|salas|conjunto|conj\.|apto\.?|apartamento|andar|bloco|loja|pavimento|galpão|casa|lote|quadra)\s+\S|\d+[º°o]?\s*(?:andar|pavimento)\b|térreo\b)/i.test(
            x.texto,
          )
        ) {
          marcar(x, "complemento");
          continue;
        }
        const bairroDito = /^bairro\s+(.+)$/i.exec(x.texto);
        if (bairroDito) {
          marcar(x, "bairro", x.texto.indexOf(bairroDito[1]), bairroDito[1]);
          bairroAchado = true;
          continue;
        }
        const cu = CIDADE_UF.exec(x.texto);
        if (cu) {
          marcar(x, "cidade", 0, cu[1]);
          marcar(x, "uf", x.texto.lastIndexOf(cu[2]), cu[2]);
          break;
        }
        // Nome solto logo antes da cidade/UF: bairro.
        const proxima = partes[i + 1];
        if (
          !bairroAchado &&
          proxima &&
          CIDADE_UF.test(proxima.texto) &&
          new RegExp(`^${NOME_LUGAR}$`, "u").test(x.texto)
        ) {
          marcar(x, "bairro");
          bairroAchado = true;
        }
      }
    }
    for (const m of texto.matchAll(/\bCEP:?\s*(\d{5}-?\d{3})(?!\d)/g)) {
      const inicio = m.index + m[0].indexOf(m[1]);
      // CEP logo depois de um endereço (até 200 caracteres) é desse endereço.
      const doEndereco = enderecos.filter((e) => e.inicio < m.index && m.index - e.inicio < 200).pop();
      const tag =
        doEndereco?.tag ?? ((campo: string) => tagDaEmpresa(papelAntes(m.index) ?? papelPadrao(), campo));
      add({
        paragrafo: p,
        inicio,
        fim: inicio + m[1].length,
        tipo: "cep",
        sugestao: tag("cep"),
        prioridade: 65,
      });
    }
    for (const [re, campo] of [
      [new RegExp(`\\bcidade de\\s+(${NOME_LUGAR})`, "gu"), "cidade"],
      [new RegExp(`\\b[Ee]stado d[eo]\\s+(${NOME_LUGAR})`, "gu"), "estado"],
    ] as const)
      for (const m of texto.matchAll(re)) {
        const inicio = m.index + m[0].indexOf(m[1]);
        const papel = papelAntes(m.index) ?? papelPadrao();
        add({
          paragrafo: p,
          inicio,
          fim: inicio + m[1].length,
          tipo: "endereco",
          sugestao: tagDaEmpresa(papel, campo),
          prioridade: 70,
        });
      }

    // Apelidos definidos: (“Alfa Soft”), denominadas “GD”.
    for (const m of texto.matchAll(
      /\(\s*[“"«]([^”"»]{2,60})[”"»]\s*\)|denominad[ao]s?\s+(?:(?:simplesmente|em conjunto|como|de)\s+)*[“"«]([^”"»]{2,60})[”"»]/giu,
    )) {
      const apelido = m[1] ?? m[2];
      const inicio = m.index + m[0].indexOf(apelido);
      const antesDoApelido = texto.slice(0, m.index);
      const papel = papelAntes(m.index);
      const coletivo =
        /denominad[ao]s|em conjunto/i.test(m[0]) ||
        (papel?.papel === "vendedora" && vend.length > 1 && /\be\b/.test(antesDoApelido.slice(-120)));
      const apelidoDe = papel?.papel === "compradora" ? "{{condicoes.apelidoCompradora}}" : null;
      add({
        paragrafo: p,
        inicio,
        fim: inicio + apelido.length,
        tipo: "texto",
        sugestao: apelidoDe && !coletivo ? apelidoDe : "",
        livre:
          apelidoDe && !coletivo
            ? undefined
            : {
                base: `apelido_${papel?.papel === "compradora" ? "compradora" : "vendedoras"}`,
                tipo: "texto",
              },
        prioridade: 70,
      });
    }

    // Valores em R$ (com ou sem espaço, inclusive espaço não separável) e o extenso entre parênteses.
    for (const m of texto.matchAll(/R\$[\s ]?\d{1,3}(?:\.\d{3})*(?:,\d{2})?(?!\d)/g)) {
      const inicio = m.index;
      const fim = inicio + m[0].length;
      const { antes, depois } = ctx(inicio, fim);
      const janela = sem(`${antes} ${depois}`);
      const assunto = topico(antes, depois, texto);
      let sugestao = "";
      let livre: Candidato["livre"];
      if (/multa/.test(janela)) livre = { base: `multa_${assunto}`, tipo: "valor" };
      else if (/earn[- ]?out/.test(janela)) sugestao = "{{condicoes.earnoutValor}}";
      else if (/retid|retenc|garantia/.test(janela)) sugestao = "{{condicoes.retencaoValor}}";
      else {
        const semReferencia = antes.replace(/d[oa] valuation( m[aá]ximo)?/gi, "");
        const alvoDoValor = maisProxima(semReferencia, [
          [/parcela(?!d)/, "parcela"],
          [/parcelad|a prazo/, "{{condicoes.parcelado}}"],
          [/a vista/, "{{condicoes.vista}}"],
          [/equity/, "{{condicoes.equity}}"],
          [/valuation|enterprise value|preco|valor da empresa/, "{{condicoes.valuation}}"],
        ]);
        if (alvoDoValor === "parcela") sugestao = `{{parcelas.${parcelaValor++}.valor}}`;
        else if (alvoDoValor) sugestao = alvoDoValor;
        else livre = { base: `valor_${assunto}`, tipo: "valor" };
      }
      const principal = add({ paragrafo: p, inicio, fim, tipo: "valor", sugestao, livre, prioridade: 60 });
      const ext = /^\s*\(([^()]{3,200})\)/.exec(texto.slice(fim));
      if (ext && /rea(l|is)|centavo/i.test(ext[1])) {
        const inicioE = fim + ext[0].indexOf(ext[1]);
        add({
          paragrafo: p,
          inicio: inicioE,
          fim: inicioE + ext[1].length,
          tipo: "texto",
          sugestao: sugestao ? extensoDe(sugestao) : "",
          extensoDe: principal,
          prioridade: 60,
        });
      }
    }

    // Percentuais e o extenso: "58,82%", "100% (cem por cento)".
    for (const m of texto.matchAll(/(?<![\d,.])\d{1,3}(?:,\d{1,2})?\s?%/g)) {
      const inicio = m.index;
      const fim = inicio + m[0].length;
      const { antes, depois } = ctx(inicio, fim);
      const janela = sem(`${antes} ${depois}`);
      const assunto = topico(antes, depois, texto);
      let sugestao = "";
      let livre: Candidato["livre"];
      if (/multa/.test(janela)) livre = { base: `multa_percentual_${assunto}`, tipo: "percentual" };
      else if (/earn[- ]?out/.test(janela)) sugestao = "{{condicoes.earnoutPercentual}}";
      else if (/^\s*(?:\([^)]*\)\s*)?d[aoe]s?\s+(quotas|acoes|capital|participac)/.test(sem(depois)))
        sugestao = "{{negocio.percentual}}";
      else {
        const qual = maisProxima(antes, [
          [/parcelad|a prazo/, "{{condicoes.parceladoPercentual}}"],
          [/a vista/, "{{condicoes.vistaPercentual}}"],
        ]);
        if (qual) sugestao = qual;
        else livre = { base: `percentual_${assunto}`, tipo: "percentual" };
      }
      const principal = add({
        paragrafo: p,
        inicio,
        fim,
        tipo: "percentual",
        sugestao,
        livre,
        prioridade: 60,
      });
      const ext = /^\s*\(([^()]{3,120})\)/.exec(texto.slice(fim));
      if (ext && /por cento/i.test(ext[1])) {
        const inicioE = fim + ext[0].indexOf(ext[1]);
        add({
          paragrafo: p,
          inicio: inicioE,
          fim: inicioE + ext[1].length,
          tipo: "texto",
          sugestao: sugestao ? extensoDe(sugestao) : "",
          extensoDe: principal,
          prioridade: 60,
        });
      }
    }

    // Datas por extenso e numéricas.
    for (const m of texto.matchAll(
      new RegExp(
        `(?<![\\p{L}\\d])${DATA_EXTENSO}|(?<![\\d/])(?:0?[1-9]|[12]\\d|3[01])\\/(?:0?[1-9]|1[0-2])\\/\\d{4}(?![\\d/])`,
        "giu",
      ),
    )) {
      const inicio = m.index;
      const fim = inicio + m[0].length;
      const { antes, depois } = ctx(inicio, fim);
      const validade = /validade|valida ate/.test(sem(antes));
      add({
        paragrafo: p,
        inicio,
        fim,
        tipo: "data",
        sugestao: validade ? "{{condicoes.validade}}" : "",
        livre: validade ? undefined : { base: `data_${topico(antes, depois, texto)}`, tipo: "data" },
        prioridade: 50,
      });
    }

    // Prazos: "90 (noventa) dias", "2 anos", "um ano", "18 meses", "5º ano", "entre 3 e 6 meses".
    const rePrazo = new RegExp(
      `(?<![\\p{L}\\d,])(?:entre\\s+\\d{1,3}\\s+e\\s+\\d{1,3}\\s+|\\d{1,3}\\s*(?:\\([\\p{L}\\s]+\\)\\s*)?|(?:${NUMEROS_POR_EXTENSO})\\s+|\\d{1,2}º\\s+)(?:dias?|m[eê]s|meses|anos?)(?:\\s+(?:úteis|uteis|corridos))?(?![\\p{L}])`,
      "giu",
    );
    for (const m of texto.matchAll(rePrazo)) {
      const inicio = m.index;
      const fim = inicio + m[0].length;
      const { antes, depois } = ctx(inicio, fim);
      const limite = /limit/.test(sem(antes).slice(-30));
      add({
        paragrafo: p,
        inicio,
        fim,
        tipo: "prazo",
        sugestao: "",
        livre: { base: `${limite ? "limite" : "prazo"}_${topico(antes, depois, texto)}`, tipo: "prazo" },
        prioridade: 50,
      });
    }

    // Correção: "corrigidas pelo CDI".
    for (const m of texto.matchAll(
      /corrigid[ao]s?\s+(?:monetariamente\s+)?pel[ao]\s+((?:IPCA|CDI|SELIC|Selic|IGP-?M|INPC|TR)(?:\s*\+\s*\d+(?:,\d+)?\s*%(?:\s*a\.?\s?a\.?)?)?)/g,
    )) {
      const inicio = m.index + m[0].lastIndexOf(m[1]);
      add({
        paragrafo: p,
        inicio,
        fim: inicio + m[1].length,
        tipo: "texto",
        sugestao: "{{condicoes.correcao}}",
        prioridade: 40,
      });
    }

    // Condição: "condicionado ao atingimento das metas…".
    for (const m of texto.matchAll(/condicionad[oa]s?\s+(?:a|ao|à|aos|às)\s+[^.;]+/giu)) {
      const { antes, depois } = ctx(m.index, m.index + m[0].length);
      const assunto = topico(antes, depois, texto);
      add({
        paragrafo: p,
        inicio: m.index,
        fim: m.index + m[0].trimEnd().length,
        tipo: "texto",
        sugestao: assunto === "earnout" ? "{{condicoes.earnout}}" : "",
        livre: assunto === "earnout" ? undefined : { base: `condicao_${assunto}`, tipo: "texto" },
        prioridade: 40,
      });
    }

    // E-mails soltos (fora da lista de destinatários).
    for (const m of texto.matchAll(new RegExp(EMAIL, "g")))
      add({
        paragrafo: p,
        inicio: m.index,
        fim: m.index + m[0].length,
        tipo: "email",
        sugestao: "",
        livre: { base: "email", tipo: "texto" },
        prioridade: 30,
      });

    // Testemunha: o nome não vem do cadastro (campo livre).
    const test = new RegExp(`[Tt]estemunhas?:?\\s*(${NOME_PESSOA})?`, "u").exec(texto);
    if (test && !ehRuido) {
      const alvoTexto = test[1] ? { p, texto: test[1], pos: test.index + test[0].indexOf(test[1]) } : null;
      const proximo = grupos[p + 1]?.texto ?? "";
      const nome =
        alvoTexto ??
        (new RegExp(`^\\s*${NOME_PESSOA}\\s*$`, "u").test(proximo)
          ? { p: p + 1, texto: proximo.trim(), pos: proximo.indexOf(proximo.trim()) }
          : null);
      if (nome)
        add({
          paragrafo: nome.p,
          inicio: nome.pos,
          fim: nome.pos + nome.texto.length,
          tipo: "nome",
          sugestao: "",
          livre: { base: `testemunha_${++testemunhas}`, tipo: "texto" },
          prioridade: 85,
        });
    }
  });

  // Achados da análise por frase de volta às linhas.
  const foraDaLinha = new Set<Candidato>();
  for (const c of candidatos.slice(inicioDosGrupos)) {
    const m = grupos[c.paragrafo].membros.find((x) => x.desloc <= c.inicio && c.fim <= x.desloc + x.tam);
    if (!m) {
      foraDaLinha.add(c);
      continue;
    }
    c.paragrafo = m.p;
    c.inicio -= m.desloc;
    c.fim -= m.desloc;
  }
  if (foraDaLinha.size) {
    const ficam = candidatos.filter((c) => !foraDaLinha.has(c));
    candidatos.length = 0;
    candidatos.push(...ficam);
  }

  // Blocos de assinatura: "Pela X:" seguido de nomes (e cargos).
  paragrafos.forEach((texto, p) => {
    if (!/^\s*Pel[ao]s?\s+.+:\s*$/u.test(texto) || ruido.has(p)) return;
    const vendedor = [...empresas.entries()].some(
      ([nome, x]) => x.papel === "vendedora" && sem(texto).includes(nome),
    );
    const lista = vendedor ? "signatariosVendedor" : "signatariosComprador";
    let k = -1;
    let ultimoFoiNome = false;
    for (let j = p + 1; j < Math.min(paragrafos.length, p + 12); j++) {
      const linha = paragrafos[j];
      if (/^\s*Pel[ao]s?\s/u.test(linha) || /testemunha/i.test(linha) || ruido.has(j)) break;
      const limpo = linha.trim();
      const pos = linha.indexOf(limpo);
      const cargo =
        /diretor|presidente|s[oó]ci[oa]|administrador|gerente|ceo|cfo|cto|coo|procurador|representante|conselheir|vice|tesoureir|advogad|contador/i.test(
          limpo,
        );
      if (!cargo && new RegExp(`^${NOME_PESSOA}$`, "u").test(limpo)) {
        k++;
        ultimoFoiNome = true;
        add({
          paragrafo: j,
          inicio: pos,
          fim: pos + limpo.length,
          tipo: "nome",
          sugestao: `{{${lista}.${k}.nome}}`,
          prioridade: 86,
        });
      } else if (
        ultimoFoiNome &&
        limpo.length <= 60 &&
        !/\d/.test(limpo) &&
        (cargo || !/\s{2}/.test(limpo))
      ) {
        ultimoFoiNome = false;
        add({
          paragrafo: j,
          inicio: pos,
          fim: pos + limpo.length,
          tipo: "texto",
          sugestao: `{{${lista}.${k}.cargo}}`,
          prioridade: 86,
        });
      } else break;
    }
  });

  // Outras ocorrências dos apelidos definidos (mesmo texto, mesma sugestão).
  for (const c of [...candidatos].filter(
    (x) => x.prioridade === 70 && x.tipo === "texto" && x.origem === "generico",
  )) {
    const valor = paragrafos[c.paragrafo].slice(c.inicio, c.fim);
    const re = new RegExp(
      `(?<![\\p{L}\\p{N}])${valor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
      "gu",
    );
    paragrafos.forEach((texto, p) => {
      for (const m of texto.matchAll(re))
        if (p !== c.paragrafo || m.index !== c.inicio)
          add({
            paragrafo: p,
            inicio: m.index,
            fim: m.index + m[0].length,
            tipo: "texto",
            sugestao: c.sugestao,
            livre: c.livre,
            prioridade: 55,
          });
    });
  }

  return resolver(paragrafos, alvo, candidatos, ruido);
}

/**
 * Campos livres que hoje existem na oferta (termos da carta): a análise
 * sugere a tag das condições no lugar do campo livre.
 */
const LIVRE_PARA_OFERTA: Record<string, string> = {
  prazo_exclusividade: "{{condicoes.exclusividadeDiasTexto}}",
  prazo_negociacao: "{{condicoes.negociacaoDiasTexto}}",
  prazo_renovacao: "{{condicoes.renovacaoDiasTexto}}",
  prazo_confidencialidade: "{{condicoes.confidencialidadeAnosTexto}}",
  prazo_validade: "{{condicoes.validadeDiasTexto}}",
  prazo_closing: "{{condicoes.prazoClosing}}",
  prazo_nao_concorrencia: "{{condicoes.naoConcorrenciaPrazo}}",
  limite_nao_concorrencia: "{{condicoes.naoConcorrenciaLimite}}",
  multa_nao_concorrencia: "{{condicoes.naoConcorrenciaMulta}}",
  multa_percentual_nao_concorrencia: "{{condicoes.naoConcorrenciaMultaPercentual}}",
  multa_exclusividade: "{{condicoes.exclusividadeMulta}}",
  multa_percentual_exclusividade: "{{condicoes.exclusividadeMultaPercentual}}",
  prazo_retencao: "{{condicoes.retencaoPrazo}}",
  prazo_earnout: "{{condicoes.earnoutMesesTexto}}",
  data_assinatura: "{{condicoes.dataAlvoExtenso}}",
  apelido_vendedoras: "{{condicoes.apelidoVendedoras}}",
  apelido_compradora: "{{condicoes.apelidoCompradora}}",
};
function daOferta(base: string, alvo: AlvoDoTemplate): string | null {
  const testemunha = /^testemunha_(\d+)$/.exec(base);
  const codigo = testemunha ? `{{testemunhas.${Number(testemunha[1]) - 1}.nome}}` : LIVRE_PARA_OFERTA[base];
  return codigo && codigoValido(alvo, codigo) ? codigo : null;
}

/** Escolhe entre candidatos sobrepostos (maior prioridade, depois o mais longo) e dá nome único aos campos livres. */
function resolver(
  paragrafos: string[],
  alvo: AlvoDoTemplate,
  candidatos: Candidato[],
  ruido: Set<number>,
): Achado[] {
  const aceitos: Candidato[] = [];
  const ordenados = [...candidatos].sort(
    (a, b) =>
      b.prioridade - a.prioridade ||
      b.fim - b.inicio - (a.fim - a.inicio) ||
      a.paragrafo - b.paragrafo ||
      a.inicio - b.inicio,
  );
  for (const c of ordenados) {
    if (c.fim <= c.inicio) continue;
    if (aceitos.some((x) => x.paragrafo === c.paragrafo && x.inicio < c.fim && c.inicio < x.fim)) continue;
    aceitos.push(c);
  }
  aceitos.sort((a, b) => a.paragrafo - b.paragrafo || a.inicio - b.inicio);
  // Nomes dos campos livres: um por valor e assunto; repetidos ganham _2, _3...
  const nomes = new Map<Candidato, string>();
  const usados = new Map<string, string>(); // nome → valor
  const porChave = new Map<string, string>(); // base|valor → nome
  for (const c of aceitos) {
    if (!c.livre || c.extensoDe) continue;
    const valor = paragrafos[c.paragrafo].slice(c.inicio, c.fim);
    const chave = `${c.livre.base}|${valor}`;
    let nome = porChave.get(chave);
    if (!nome) {
      nome = c.livre.base;
      for (let i = 2; usados.has(nome) && usados.get(nome) !== valor; i++) nome = `${c.livre.base}_${i}`;
      usados.set(nome, valor);
      porChave.set(chave, nome);
    }
    nomes.set(c, nome);
  }
  const rotulo = (nome: string) => {
    const t = nome.replace(/_/g, " ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const assuntoDe = (codigo: string): string => {
    if (!codigo) return "outros";
    if (codigo.startsWith("{{livre.")) return "livres";
    const o = opcoesDeTag(alvo).find((x) => x.codigo === codigo);
    if (o) return o.assunto;
    const item = /^\{\{(\w+)\.\d+\.\w+\}\}$/.exec(codigo);
    return CATALOGO[alvo].listas.find((l) => l.lista === item?.[1])?.assunto ?? "outros";
  };
  return aceitos.map((c) => {
    const texto = paragrafos[c.paragrafo];
    const valor = texto.slice(c.inicio, c.fim);
    let sugestao = c.sugestao;
    let livre: CampoLivre | undefined;
    const base = c.extensoDe ?? c;
    const nome = nomes.get(base);
    // Campo da oferta que corresponde ao campo livre (termos da carta, 2026-11-30): a tag do catálogo vence.
    const doCatalogo = base.livre ? daOferta(base.livre.base, alvo) : null;
    if (doCatalogo) sugestao = c.extensoDe ? extensoDe(doCatalogo) : doCatalogo;
    else if (nome && base.livre) {
      const exemplo = paragrafos[base.paragrafo].slice(base.inicio, base.fim);
      livre = { nome, rotulo: rotulo(nome), exemplo, tipo: base.livre.tipo };
      sugestao = `{{livre.${nome}${c.extensoDe ? "Extenso" : ""}}}`;
    }
    if (c.sensivel) {
      const opcoes = opcoesDoSensivel(alvo, c.sensivel);
      return {
        id: `${c.paragrafo}:${c.inicio}`,
        paragrafo: c.paragrafo,
        inicio: c.inicio,
        fim: c.fim,
        valor,
        antes: texto.slice(Math.max(0, c.inicio - 60), c.inicio),
        depois: texto.slice(c.fim, c.fim + 60),
        tipo: c.tipo,
        sugestao: opcoes.includes(sugestao) ? sugestao : "",
        origem: c.reconhecido ? "registro" : c.origem,
        assunto: "sensiveis",
        sensivel: c.sensivel,
        opcoes,
        reconhecido: c.reconhecido || undefined,
      };
    }
    // Sugestão fora do catálogo do destino (ex.: tag de negócio num template de contrato): a pessoa escolhe.
    if (sugestao && !livre && !codigoValido(alvo, sugestao)) sugestao = "";
    const ignorado = c.ignorado ?? (ruido.has(c.paragrafo) ? "plataforma" : undefined);
    if (ignorado) {
      sugestao = "";
      livre = undefined;
    }
    return {
      id: `${c.paragrafo}:${c.inicio}`,
      paragrafo: c.paragrafo,
      inicio: c.inicio,
      fim: c.fim,
      valor,
      antes: texto.slice(Math.max(0, c.inicio - 60), c.inicio),
      depois: texto.slice(c.fim, c.fim + 60),
      tipo: c.tipo,
      sugestao,
      livre,
      origem: c.origem,
      ignorado,
      assunto: ignorado ? "ignorados" : assuntoDe(sugestao),
    };
  });
}

/**
 * Registro de base: cada ocorrência dos valores do registro vira candidato
 * com prioridade sobre o genérico (que completa o resto).
 */
export function reconhecerComRegistro(
  paragrafos: string[],
  alvo: AlvoDoTemplate,
  valores: ValorConhecido[],
  cpfsConhecidos: ReadonlyMap<string, string> = new Map(),
): Achado[] {
  const porValor = new Map<string, ValorConhecido>();
  for (const v of valores) if (!porValor.has(v.valor)) porValor.set(v.valor, v);
  const b = criarBuscador(valores.map((v) => ({ termo: v.valor, codigo: v.valor })));
  const doRegistro: Candidato[] = [];
  paragrafos.forEach((texto, p) => {
    for (const o of b.ocorrencias(texto)) {
      const v = porValor.get(o.codigo);
      if (v)
        doRegistro.push({
          paragrafo: p,
          inicio: o.inicio,
          fim: o.fim,
          tipo: v.tipo,
          sugestao: v.tag,
          prioridade: 110,
          origem: "registro",
        });
    }
  });
  return reconhecer(paragrafos, alvo, doRegistro, cpfsConhecidos);
}

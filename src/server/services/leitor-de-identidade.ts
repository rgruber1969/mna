import { encontrarDocumentos, normalizarNome } from "./leitor-de-documentos";
import { nomeProprio } from "./pessoas";

/**
 * Leitura local de documento de identidade (ADR-0021): RG, CNH e passaporte ou
 * visto (pela zona de leitura por máquina, MRZ). Função pura sobre o texto já
 * extraído (camada de texto do PDF ou OCR), tolerante ao ruído do OCR: espaços
 * extras, maiúsculas e linhas quebradas. O resultado é só uma proposta, sempre
 * conferida por quem envia. Nada aqui vai para logs.
 */

export type Identidade = {
  tipo: "rg" | "cnh" | "passaporte" | "visto";
  /** Nome em "Nome Próprio" (vazio se não achou). */
  nome: string;
  /** RG, registro da CNH ou número do passaporte/visto (vazio se não achou ou não conferiu). */
  numero: string;
  /** AAAA-MM-DD (vazio se não achou). */
  dataNascimento: string;
  /** Órgão emissor (RG e CNH): "SSP", "DETRAN" ou vazio. */
  orgao: string;
  /** UF de emissão (RG e CNH), sigla de 2 letras ou vazio. */
  uf: string;
  /** País emissor do passaporte/visto (código de 3 letras). */
  pais: string;
  /** Nacionalidade (código de 3 letras, só no passaporte/visto). */
  nacionalidade: string;
  /** Primeiro CPF válido do texto (CNH e RG novo), para ligar à pessoa já proposta pelo CPF. */
  cpf: string | null;
};

const ESTADOS: [string, string][] = (
  [
    ["ACRE", "AC"],
    ["ALAGOAS", "AL"],
    ["AMAPA", "AP"],
    ["AMAZONAS", "AM"],
    ["BAHIA", "BA"],
    ["CEARA", "CE"],
    ["DISTRITO FEDERAL", "DF"],
    ["ESPIRITO SANTO", "ES"],
    ["GOIAS", "GO"],
    ["MARANHAO", "MA"],
    ["MATO GROSSO", "MT"],
    ["MATO GROSSO DO SUL", "MS"],
    ["MINAS GERAIS", "MG"],
    ["PARA", "PA"],
    ["PARAIBA", "PB"],
    ["PARANA", "PR"],
    ["PERNAMBUCO", "PE"],
    ["PIAUI", "PI"],
    ["RIO DE JANEIRO", "RJ"],
    ["RIO GRANDE DO NORTE", "RN"],
    ["RIO GRANDE DO SUL", "RS"],
    ["RONDONIA", "RO"],
    ["RORAIMA", "RR"],
    ["SANTA CATARINA", "SC"],
    ["SAO PAULO", "SP"],
    ["SERGIPE", "SE"],
    ["TOCANTINS", "TO"],
  ] as [string, string][]
).sort((x, y) => y[0].length - x[0].length); // o nome mais longo primeiro (Mato Grosso do Sul antes de Mato Grosso)
const SIGLAS = new Set(ESTADOS.map(([, s]) => s));

/** UF pelo "ESTADO DO <NOME>" (ou "DISTRITO FEDERAL"), no texto normalizado numa linha só. */
function ufPeloEstado(corrido: string): string {
  for (const [nome, sigla] of ESTADOS) {
    const prefixo = sigla === "DF" ? "" : String.raw`ESTADO\s+D[OAE]S?\s+`;
    if (new RegExp(String.raw`\b${prefixo}${nome.replace(/ /g, String.raw`\s+`)}\b`).test(corrido))
      return sigla;
  }
  return "";
}

/** dd/mm/aaaa → AAAA-MM-DD, se for uma data plausível. */
function dataBr(d: string, m: string, a: string): string {
  const dia = Number(d);
  const mes = Number(m);
  const ano = Number(a);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || ano < 1900 || ano > new Date().getFullYear()) return "";
  return `${a}-${m}-${d}`;
}

/** Primeira data depois do rótulo de nascimento (na mesma linha ou na seguinte). */
function nascimentoDepoisDoRotulo(corrido: string): string {
  const m = corrido.match(
    /(?:NASCIMENTO|NASC\b\.?)[\s\S]{0,120}?(?<!\d)(\d{2})\s?[/.:-]\s?(\d{2})\s?[/.:-]\s?(\d{4})(?!\d)/,
  );
  return m ? dataBr(m[1], m[2], m[3]) : "";
}

/** Rótulos que encerram o nome (o que vem depois do rótulo NOME). */
const FIM_DO_NOME =
  /^(FILIACAO|NATURALIDADE|DATA|DOC|CPF|REGISTRO|NASCIMENTO|ASSINATURA|VALIDADE|PERMISSAO|CAT|CATEGORIA|NACIONALIDADE|RG|IDENTIDADE|ORGAO|EXPEDICAO|OBSERVACOES|LOCAL|PAI|MAE|ENDERECO|E-?MAIL|TELEFONE|CELULAR|FONE|PROFISSAO|ESTADO CIVIL|RUA|AVENIDA|BAIRRO|CIDADE|CEP|SEXO|CARGO)\b/;
const ROTULO_NOME =
  /^(?:\d\s*(?:E\s*\d\s*)?)?NOME(?!\s+(?:SOCIAL|DO|DA|DE|DOS|EMPRESARIAL|FANTASIA)\b)(?:\s+(?:E\s+SOBRENOME|COMPLETO))?\b[\s:.-]*(.*)$/;

/** Nome depois do rótulo "NOME" (mesma linha, ou até `maxLinhas` seguintes), parando nos outros rótulos. */
/**
 * Tira as sobras que o OCR põe nas pontas de uma linha de foto (reflexo e padrão do fundo
 * lidos como "|", "o", "á", aspas): sinais soltos e letras sozinhas no começo e no fim.
 */
const semSobras = (linha: string) => {
  const partes = linha.split(" ");
  const sobra = (t: string | undefined) => t !== undefined && /^(?:[^\p{L}\d]+|\p{L})$/u.test(t);
  while (sobra(partes.at(-1))) partes.pop();
  while (sobra(partes[0])) partes.shift();
  return partes.join(" ");
};

function nomeDepoisDoRotulo(linhasDoTexto: string[], maxLinhas = 2): string {
  const linhas = linhasDoTexto.map(semSobras);
  const i = linhas.findIndex((l) => ROTULO_NOME.test(normalizarNome(l)));
  if (i < 0) return "";
  // O que vem na mesma linha do rótulo (o rótulo não tem acento: dá para cortar no original).
  // Outro rótulo na mesma linha (ex.: "Nome: Fulana de Tal  CPF: …") encerra o nome.
  const mesmaLinha = (linhas[i].toUpperCase().replace(/\s+/g, " ").trim().match(ROTULO_NOME)?.[1] ?? "")
    .split(
      /\s+(?=(?:CPF|RG|DATA|NASC|E-?MAIL|TELEFONE|CELULAR|FONE|IDENTIDADE|SEXO|ESTADO CIVIL|NACIONALIDADE|PROFISS)\b)/,
    )[0]
    .trim();
  const partes: string[] = [];
  // Nome na mesma linha do rótulo: só ela; rótulo sozinho (ou só com 1–2 letras de sobra do
  // OCR, ex.: "NOME ro"): as linhas seguintes (nome quebrado).
  const candidatas =
    mesmaLinha.replace(/[^\p{L}]/gu, "").length > 2 ? [mesmaLinha] : linhas.slice(i + 1, i + 1 + maxLinhas);
  for (const c of candidatas) {
    const n = normalizarNome(c);
    if (!n || FIM_DO_NOME.test(n) || !/^[A-Z' ]+$/.test(n)) break;
    partes.push(c.replace(/[^\p{L}' ]/gu, " "));
  }
  const nome = partes.join(" ").replace(/\s+/g, " ").trim();
  return nome.split(" ").length >= 2 ? nomeProprio(nome) : "";
}

/**
 * CPF da pessoa lida: o que tem o nome dela logo antes; num documento de identidade, também o
 * único CPF do texto (fora o registro da CNH, que pode passar pelo teste de CPF).
 */
function cpfDaPessoa(texto: string, nome: string, unicoServe: boolean, registro = ""): string | null {
  const cpfs = encontrarDocumentos(texto).cpfs.filter((c) => c.cpf !== registro);
  const n = normalizarNome(nome);
  const perto = n ? cpfs.find((c) => c.nomeProximo && normalizarNome(c.nomeProximo) === n) : undefined;
  return perto?.cpf ?? (unicoServe && cpfs.length === 1 ? cpfs[0].cpf : null);
}

// --- MRZ (passaporte e visto) ---------------------------------------------------------

const PESOS = [7, 3, 1];
/** Valor de um caractere da MRZ para o dígito verificador (0–9, A=10…Z=35, < = 0). */
const valorMrz = (c: string) => (/\d/.test(c) ? Number(c) : c === "<" ? 0 : c.charCodeAt(0) - 55);
export const digitoMrz = (campo: string) =>
  [...campo].reduce((soma, c, i) => soma + valorMrz(c) * PESOS[i % 3], 0) % 10;

/** Campos de letras: o OCR costuma trocar letras por números parecidos. */
const comoLetras = (t: string) =>
  t.replace(/0/g, "O").replace(/1/g, "I").replace(/5/g, "S").replace(/8/g, "B").replace(/2/g, "Z");

const LINHA_2 = /([A-Z0-9<]{9})([0-9OILSBZ])([A-Z0-9<]{3})([0-9OQDILSBZGT]{6})([0-9OQDILSBZGT])([MF<X])/;

/** Dígitos que o OCR confunde com cada letra (na MRZ, "S" pode ser 5 ou 8; "Z", 2 ou 7). */
const DIGITOS_PARECIDOS: Record<string, string[]> = {
  O: ["0"],
  Q: ["0"],
  D: ["0"],
  I: ["1"],
  L: ["1"],
  Z: ["2", "7"],
  S: ["5", "8"],
  B: ["8"],
  G: ["6"],
  T: ["7"],
};
const comoDigitos = (c: string) => (/\d/.test(c) ? [c] : (DIGITOS_PARECIDOS[c] ?? []));

/**
 * Campo numérico da MRZ (data) corrigido pelo dígito verificador: entre as leituras possíveis
 * das letras parecidas com números, a única que confere com o dígito. Null se nenhuma (ou mais de
 * uma) confere.
 */
function numerosPeloDigito(campo: string, dv: string): string | null {
  let opcoes = [""];
  for (const c of campo) {
    opcoes = opcoes.flatMap((o) => comoDigitos(c).map((d) => o + d));
    if (opcoes.length > 256) return null;
  }
  const dvs = comoDigitos(dv).map(Number);
  const certas = opcoes.filter((o) => dvs.includes(digitoMrz(o)));
  return certas.length === 1 ? certas[0] : null;
}

function lerMrz(texto: string): Identidade | null {
  const linhas = texto
    .toUpperCase()
    .replace(/«/g, "<<")
    .replace(/[‹〈]/g, "<")
    .split(/\n/)
    .map((l) => l.replace(/\s+/g, ""))
    .filter(Boolean);
  for (let i = 0; i < linhas.length; i++) {
    const l1 = linhas[i].match(/^([PV])[A-Z<]([A-Z0-9<]{3})([A-Z0-9<]*<<[A-Z0-9<]*)$/);
    if (!l1) continue;
    // Linha 2: a seguinte (ou ela com a próxima, quando o OCR quebrou a linha).
    const seguinte = [linhas[i + 1] ?? "", (linhas[i + 1] ?? "") + (linhas[i + 2] ?? "")]
      .map((l) => l.match(LINHA_2))
      .find(Boolean);
    const tipo = l1[1] === "P" ? "passaporte" : "visto";
    const pais = comoLetras(l1[2]).replace(/</g, "");
    // Nome: SOBRENOME<<NOMES; o enchimento (<<<…) no fim e sobras do OCR ficam de fora.
    const [sobrenome = "", nomes = ""] = comoLetras(l1[3]).split(/<{3,}/)[0].split("<<");
    const limpo = (t: string) =>
      t
        .replace(/</g, " ")
        .replace(/[^A-Z ]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    const nomeCompleto = [limpo(nomes), limpo(sobrenome)].filter(Boolean).join(" ");
    let numero = "";
    let nacionalidade = "";
    let dataNascimento = "";
    if (seguinte) {
      const [, num, dvNum, nac, nasc, dvNasc] = seguinte;
      if (comoDigitos(dvNum).map(Number).includes(digitoMrz(num))) numero = num.replace(/</g, "");
      nacionalidade = comoLetras(nac).replace(/</g, "");
      const n = numerosPeloDigito(nasc, dvNasc);
      if (n) {
        const aa = Number(n.slice(0, 2));
        const seculo = aa > new Date().getFullYear() % 100 ? "19" : "20";
        const mes = Number(n.slice(2, 4));
        const dia = Number(n.slice(4, 6));
        if (mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31)
          dataNascimento = `${seculo}${n.slice(0, 2)}-${n.slice(2, 4)}-${n.slice(4, 6)}`;
      }
    }
    return {
      tipo,
      nome: nomeCompleto.split(" ").length >= 2 ? nomeProprio(nomeCompleto) : "",
      numero,
      dataNascimento,
      orgao: "",
      uf: "",
      pais: /^[A-Z]{3}$/.test(pais) ? pais : "",
      nacionalidade: /^[A-Z]{3}$/.test(nacionalidade) ? nacionalidade : "",
      cpf: null,
    };
  }
  return null;
}

// --- RG e CNH --------------------------------------------------------------------------

const NUMERO_DO_RG =
  /REGISTRO\s+GERAL\s*[:.-]?\s*(?:N[º°O]?\s*[.:]?\s*)?(\d{1,3}(?:\s?\.\s?\d{3}|\s\d{3}){1,3}|\d{5,11})(?:\s?[-.]\s?([\dX]))?(?![\d/])/;
const REGISTRO_DA_CNH = /REGISTRO[\s\S]{0,120}?(?<![\d./-])(\d(?:\s?\d){10})(?![\d/.-])/;

/**
 * Lê um documento de identidade do texto. Devolve null se o texto não parece
 * RG, CNH nem passaporte/visto. Campos não achados vêm vazios.
 */
export function lerIdentidade(texto: string): Identidade | null {
  const mrz = lerMrz(texto);
  if (mrz) return mrz;
  const linhas = texto
    .split(/\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  const corrido = normalizarNome(texto);
  const ehCnh = /CARTEIRA NACIONAL DE HABILITA|HABILITACAO/.test(corrido);
  const ehRg = !ehCnh && /REGISTRO GERAL|CARTEIRA DE IDENTIDADE/.test(corrido);
  if (!ehCnh && !ehRg) return null;
  const nome = nomeDepoisDoRotulo(linhas);
  const reg = ehCnh ? corrido.match(REGISTRO_DA_CNH) : null;
  const registro = reg ? reg[1].replace(/\s/g, "") : "";
  // O documento é da própria pessoa: o CPF perto do nome ou, se só houver um, ele.
  const cpf = cpfDaPessoa(texto, nome, true, registro);
  const base = {
    nome,
    dataNascimento: nascimentoDepoisDoRotulo(corrido),
    pais: "",
    nacionalidade: "",
    cpf,
  };
  if (ehCnh) {
    const detran = corrido.match(/DETRAN\s*[-–/]?\s*([A-Z]{2})\b/);
    const uf = detran && SIGLAS.has(detran[1]) ? detran[1] : ufPeloEstado(corrido);
    return { tipo: "cnh", ...base, numero: registro, orgao: "DETRAN", uf };
  }
  const rg = corrido.match(NUMERO_DO_RG);
  const orgao = /\bDETRAN\b/.test(corrido)
    ? "DETRAN"
    : /SECRETARIA (DE |DA )?SEGURANCA|\bSSP\b/.test(corrido)
      ? "SSP"
      : "";
  return {
    tipo: "rg",
    ...base,
    // Grupos separados por espaço (foto) viram pontos; o dígito, sempre depois do hífen.
    numero: rg ? rg[1].replace(/\s*\.\s*|\s+/g, ".") + (rg[2] ? `-${rg[2]}` : "") : "",
    orgao,
    uf: ufPeloEstado(corrido),
  };
}

// --- Formulário com rótulo "NOME" (ficha cadastral, procuração, documento de veículo…) -----------

export type Formulario = {
  nome: string;
  dataNascimento: string;
  email: string;
  telefone: string;
  cpf: string | null;
};

/** Forma jurídica no "nome": é empresa, não pessoa. */
const EMPRESA = /\b(LTDA|S\/?A|EIRELI|ME|EPP|LIMITADA|COMPANHIA|CIA)\b/;

/**
 * Pessoa de um formulário qualquer, só pelo rótulo "NOME" ("Nome:", "Nome completo"), com a data
 * de nascimento, o e-mail e o telefone dos rótulos, se houver. Sem rótulo, nada: nomes não são
 * adivinhados de texto corrido (isso fica para a leitura por IA).
 */
export function lerFormulario(texto: string): Formulario | null {
  const linhas = texto
    .split(/\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  const nome = nomeDepoisDoRotulo(linhas, 1);
  if (!nome || EMPRESA.test(normalizarNome(nome))) return null;
  const corrido = normalizarNome(texto);
  const email = texto.match(/E-?MAIL\s*[:.-]?\s*([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/i)?.[1]?.toLowerCase() ?? "";
  const fone = texto.match(/(?:TELEFONE|CELULAR|FONE|TEL\.?)\s*[:.-]?\s*(\+?[\d()\s.-]{8,22}\d)/i)?.[1] ?? "";
  const digitos = fone.replace(/\D/g, "");
  return {
    nome,
    dataNascimento: nascimentoDepoisDoRotulo(corrido),
    email,
    telefone: digitos.length >= 10 && digitos.length <= 13 ? fone.trim().replace(/\s+/g, " ") : "",
    cpf: cpfDaPessoa(texto, nome, false),
  };
}

/** A identidade lida tem algo que valha propor (nome ou número)? */
export const identidadeUtil = (i: Identidade | null): i is Identidade => !!i && !!(i.nome || i.numero);

/** Categoria do anexo para o documento de identidade lido. */
export const categoriaDaIdentidade = (i: Identidade): "rg" | "cnh" | "outro" =>
  i.tipo === "rg" ? "rg" : i.tipo === "cnh" ? "cnh" : "outro";

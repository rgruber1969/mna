import { inspect } from "node:util";
import { cpfValido, soDigitos } from "@/config/documentos";

/**
 * Máscara de identificadores pessoais antes de qualquer texto sair para o
 * provedor de IA (ADR-0030, regras 1 e 2).
 *
 * - Acha CPF, RG, CNH, passaporte, título de eleitor, e-mail, telefone,
 *   endereço com número (e CEP) e dados bancários (agência e conta) e troca
 *   cada um por um marcador (`[CPF_1]`, `[RG_1]` etc.).
 * - CNPJ de empresa NÃO é mascarado (dado público de pessoa jurídica).
 * - A tabela marcador → valor fica só na memória desta instância, durante o
 *   pedido; nunca é gravada nem registrada em log (a instância se esconde de
 *   `JSON.stringify`, `console.log` e `util.inspect`).
 * - A máscara depende de padrões: identificador escrito de forma incomum pode
 *   passar (risco aceito na decisão, mitigado pelos testes e pelo contrato).
 */

export type TipoDeIdentificador =
  "CPF" | "RG" | "CNH" | "PASSAPORTE" | "TITULO" | "EMAIL" | "TELEFONE" | "ENDERECO" | "AGENCIA" | "CONTA";

const RE_MARCADOR = /\[([A-Z]+_\d+)\]/g;
const RE_MARCADOR_SEM_COLCHETES =
  /\b((?:CPF|RG|CNH|PASSAPORTE|TITULO|EMAIL|TELEFONE|ENDERECO|AGENCIA|CONTA)_\d+)\b/g;

// CNPJ (com ou sem pontuação): protegido durante a máscara para não virar CPF/telefone.
const CNPJ = /(?<![\d./])\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?![\d/])/g;
const EMAIL = /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu;
const CPF_PONTUADO = /(?<![\d./])\d{3}\.\d{3}\.\d{3}-\d{2}(?![\d/-])/g;
const SEQUENCIA_DE_11 = /(?<![\d./-])\d{11}(?![\d/-])/g;
const CEP = /(?<![\d.])\d{5}-\d{3}(?!\d)/g;
const ENDERECO =
  /\b(?:Rua|R\.|Avenida|Av\.|Alameda|Al\.|Travessa|Tv\.|Pra[çc]a|Rodovia|Rod\.|Estrada|Largo)\s+[^,;\n\d]{2,70}?,?\s*(?:n[ºo°.]{0,2}\s*)?\d{1,6}(?:\s*[-–]\s*[\p{L}\d]{1,10})?(?:\s*,?\s*(?:apto?\.?|apartamento|sala|conj\.?|conjunto|cj\.?|bloco|bl\.?|andar|loja|galp[ãa]o)\s*[\p{L}\d-]{1,10})*/giu;
const TELEFONE_FORMATADO = /(?<![\d])(?:\+55[\s-]?)?(?:\(\d{2}\)\s?|\d{2}[\s-])9?\d{4}[-\s]?\d{4}(?![\d])/g;
const TELEFONE_COM_ROTULO =
  /\b(?:tel(?:efone)?|fone|cel(?:ular)?|whats(?:app)?|contato)\b\.?[:\s-]*([+\d][\d\s().-]{7,18}\d)/gi;
const CELULAR_SEM_PONTUACAO = /(?<![\d./-])\d{2}9\d{8}(?![\d/-])/g;

/** Rótulo + valor: só o valor vira marcador (o rótulo fica para a IA entender). O último grupo é o valor. */
const ROTULADOS: { tipo: TipoDeIdentificador; padrao: RegExp }[] = [
  {
    tipo: "RG",
    padrao:
      /\b((?:RG|R\.G\.|Carteira de Identidade|Registro Geral|Identidade)\b[^\d\n]{0,25}?)([A-Z]{0,2}-?\d[\d.-]{4,12}[\dXx])/g,
  },
  {
    tipo: "CNH",
    padrao:
      /\b((?:CNH|Carteira Nacional de Habilita[çc][ãa]o|Habilita[çc][ãa]o)\b[^\d\n]{0,25}?)(\d{9,11})(?!\d)/gi,
  },
  {
    tipo: "PASSAPORTE",
    padrao: /\b((?:Passaporte|Passport)\b[^\dA-Z\n]{0,25}?)([A-Z]{1,2}\s?\d{6,8})(?!\d)/gi,
  },
  {
    tipo: "TITULO",
    padrao: /\b(T[íi]tulo\s+(?:de\s+)?Eleitor(?:al)?\b[^\d\n]{0,25}?)(\d{4}\s?\d{4}\s?\d{4})(?!\d)/gi,
  },
  {
    tipo: "AGENCIA",
    padrao: /\b(Ag[êe]ncia\b[^\d\n]{0,12}?)(\d{3,5}(?:-[\dXx])?)(?!\d)/gi,
  },
  {
    tipo: "CONTA",
    padrao: /\b(Conta(?:\s+corrente|\s+poupan[çc]a)?\b[^\d\n]{0,12}?)(\d{3,12}(?:-[\dXx])?)(?!\d)/gi,
  },
];

export class Mascara {
  private porMarcador = new Map<string, string>();
  private porValor = new Map<string, string>();
  private contagem = new Map<TipoDeIdentificador, number>();

  private marcar(tipo: TipoDeIdentificador, valor: string): string {
    const chave = `${tipo}|${tipo === "EMAIL" ? valor.toLowerCase() : valor.replace(/\s+/g, " ")}`;
    const ja = this.porValor.get(chave);
    if (ja) return `[${ja}]`;
    const n = (this.contagem.get(tipo) ?? 0) + 1;
    this.contagem.set(tipo, n);
    const marcador = `${tipo}_${n}`;
    this.porValor.set(chave, marcador);
    this.porMarcador.set(marcador, valor);
    return `[${marcador}]`;
  }

  /** Quantos identificadores foram trocados, por tipo (sem valores). */
  resumo(): Partial<Record<TipoDeIdentificador, number>> {
    return Object.fromEntries(this.contagem);
  }

  /** Troca os identificadores pessoais do texto por marcadores. */
  mascarar(texto: string): string {
    // CNPJ: guardado em marcadores internos e devolvido no fim, intacto.
    const cnpjs: string[] = [];
    let t = texto.replace(CNPJ, (m) => `${cnpjs.push(m) - 1}`);

    t = t.replace(EMAIL, (m) => this.marcar("EMAIL", m));
    t = t.replace(CPF_PONTUADO, (m) => this.marcar("CPF", m));
    t = t.replace(SEQUENCIA_DE_11, (m) => (cpfValido(soDigitos(m)) ? this.marcar("CPF", m) : m));
    for (const { tipo, padrao } of ROTULADOS) {
      t = t.replace(padrao, (...g) => {
        const grupos = g.slice(1, -2) as string[];
        const valor = grupos.at(-1)!;
        return `${grupos.slice(0, -1).join("")}${this.marcar(tipo, valor)}`;
      });
    }
    t = t.replace(ENDERECO, (m) => this.marcar("ENDERECO", m.trim()));
    t = t.replace(CEP, (m) => this.marcar("ENDERECO", m));
    t = t.replace(TELEFONE_COM_ROTULO, (m, num: string) => m.replace(num, this.marcar("TELEFONE", num)));
    t = t.replace(TELEFONE_FORMATADO, (m) => this.marcar("TELEFONE", m));
    t = t.replace(CELULAR_SEM_PONTUACAO, (m) => this.marcar("TELEFONE", m));

    return t.replace(/(\d+)/g, (_, i: string) => cnpjs[Number(i)]!);
  }

  /** Devolve os valores originais no lugar dos marcadores (marcador desconhecido fica como veio). */
  restaurar(texto: string): string {
    const troca = (m: string, marcador: string) => this.porMarcador.get(marcador) ?? m;
    return texto.replace(RE_MARCADOR, troca).replace(RE_MARCADOR_SEM_COLCHETES, troca);
  }

  /** Restaura todos os textos de um objeto/lista (resposta JSON da IA). */
  restaurarTudo<T>(valor: T): T {
    if (typeof valor === "string") return this.restaurar(valor) as T;
    if (Array.isArray(valor)) return valor.map((v) => this.restaurarTudo(v)) as T;
    if (valor && typeof valor === "object")
      return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, this.restaurarTudo(v)])) as T;
    return valor;
  }

  // A tabela nunca vai para log, JSON nem banco.
  toJSON() {
    return { mascara: "oculta" };
  }
  toString() {
    return "[Mascara]";
  }
  [inspect.custom]() {
    return "[Mascara]";
  }
}

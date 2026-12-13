import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { cnpjDoSocio, formatarCep, formatarCnpj, formatarCpf } from "@/config/documentos";
import type { ErroDeServico } from "@/i18n/servidor";
import { comTenant } from "@/server/db/cliente";
import { empresa, pessoa, tipoVinculo, vinculoPessoaEmpresa } from "@/server/db/esquema";
import type { Acesso, AcessoTenant } from "./acesso";
import { anexarArquivo, CATEGORIAS_DE_EMPRESA, CATEGORIAS_DE_PESSOA } from "./anexos";
import { tipoRealDoArquivo, verificarArquivo } from "./antivirus";
import { consultarCnpj } from "./consultas-publicas";
import { indiceCego } from "./cripto/cripto";
import { auditar, completarEmpresa, criarEmpresa, empresaParecidaSemCnpj } from "./empresas";
import { lerTexto, normalizarNome, textoDoPdf } from "./leitor-de-documentos";
import { combinarComLeituraDaIa, lerCadastroComIa } from "./leitura-por-ia";
import {
  lerImagemComIa,
  PAGINAS_MAXIMAS_PARA_IA,
  TIPOS_DE_IMAGEM_PARA_IA,
  type LeituraDeImagem,
  type TipoDeImagemParaIa,
} from "./leitura-de-imagem-por-ia";
import type { ChamadaDaIa } from "./assistente-ia";
import { textoDoDocumento } from "./texto-de-documento";
import {
  ehImagem,
  lerComOcr,
  LIMITE_DE_PAGINAS_OCR_NA_TELA,
  officeTemImagens,
  pdfTemImagens,
} from "@/server/arquivos/ocr";
import {
  categoriaDaIdentidade,
  identidadeUtil,
  lerFormulario,
  lerIdentidade,
  type Identidade,
} from "./leitor-de-identidade";
import {
  adicionarVinculo,
  completarCamposVazios,
  criarPessoa,
  nomeProprio,
  pessoaVazia,
  vinculoDaQualificacao,
} from "./pessoas";
import { cadastrarEmpresaSocia } from "./participacoes";
import { exigirPermissao } from "./permissoes/verificador";

/**
 * Cadastro de empresas, pessoas e vínculos a partir de um documento
 * (ADR-0021, escopo-v1.md item 34). Duas etapas:
 * 1. `proporCadastro`: lê o PDF, DOCX ou imagem no servidor e devolve uma PROPOSTA (nada é
 *    gravado), indicando o que já existe no cadastro;
 * 2. `confirmarCadastro`: grava só o que o usuário conferiu e marcou, pelos
 *    serviços de sempre (mesmas validações, permissões e auditoria).
 */

export const TAMANHO_MAXIMO_DOCUMENTO = 10 * 1024 * 1024;

export type SocioProposto = {
  nome: string;
  qualificacao: string;
  /** "pj": empresa sócia (cadastrada como empresa e ligada como sócia). */
  tipo: "pf" | "pj" | "estrangeiro";
  /** Documento como a Receita informa (CNPJ ou raiz, no caso de empresa sócia). */
  documento: string;
  /** CPF completo, quando encontrado no texto e compatível com o quadro público. */
  cpf: string | null;
  /** Participação no capital (só o número), quando a leitura por IA a encontrou; vazio se não. */
  percentual: string;
  existenteId: string | null;
};

export type EmpresaProposta = {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnae: string;
  telefone: string;
  email: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  /** Dados vieram da base pública? (fora do ar: só o CNPJ) */
  consultada: boolean;
  existenteId: string | null;
  /** Empresa já cadastrada sem CNPJ e com nome parecido (ex.: a do contratante): pode ser completada. */
  parecida: { id: string; nome: string } | null;
  socios: SocioProposto[];
};

export type PessoaProposta = {
  /** CPF do texto; vazio quando a leitura por IA achou a pessoa sem CPF. */
  cpf: string;
  nome: string;
  existenteId: string | null;
  /** Cargo e participação lidos pela IA (só para conferir na tela). */
  cargo?: string;
  percentual?: string;
  /** Lidos do documento de identidade (RG, CNH, passaporte): só para pessoa nova, conferidos na tela. */
  dataNascimento?: string;
  documento?: { tipo: "rg" | "cnh"; numero: string; orgao: string; uf: string };
  passaporte?: { numero: string; pais: string; tipo?: "passaporte" | "visto" };
  /** Código de 3 letras (ex.: BRA), do passaporte. */
  nacionalidade?: string;
  /** Lidos de formulário com rótulo (ficha cadastral etc.). */
  email?: string;
  telefone?: string;
};

export type Proposta = {
  temTexto: boolean;
  /** Houve OCR (imagem, PDF escaneado ou imagens dentro do PDF/DOCX): pode ter letras e números errados; conferir tudo. */
  viaOcr: boolean;
  /** OCR leu só as primeiras páginas (o arquivo tem mais). */
  ocrParcial: boolean;
  /** Páginas lidas pelo OCR e total do arquivo (para a mensagem de leitura parcial). */
  paginasOcr?: { lidas: number; total: number };
  categoriaSugerida: string;
  empresas: EmpresaProposta[];
  /** CPFs do texto que não correspondem a nenhum sócio do quadro público. */
  pessoas: PessoaProposta[];
  /** Leitura por IA (ADR-0030): null = não pedida; "usada" = aplicada; senão ficou a leitura local. */
  leituraPorIa: null | "usada" | "falhou" | "limite";
  /**
   * Leitura da imagem do documento de identidade por IA (adendo de 2026-12-12 ao ADR-0030): null =
   * não pedida; "usada" = proposta veio da IA; senão ficou a leitura local (OCR).
   */
  leituraDeImagemPorIa: null | "usada" | "falhou" | "limite";
};

const uuidOuNulo = z.uuid().nullable();

/** O CPF do texto bate com o CPF mascarado do quadro público ("***456789**")? */
function cpfCompativel(cpf: string, parcial: string): boolean {
  const visiveis = parcial.replace(/\D/g, "");
  return visiveis.length === 6 && cpf.slice(3, 9) === visiveis;
}

async function pessoasExistentes(a: AcessoTenant, cpfs: string[]) {
  if (cpfs.length === 0) return new Map<string, string>();
  const indices = new Map(cpfs.map((c) => [indiceCego(a.tenant.id, c), c]));
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: pessoa.id, indice: pessoa.cpfIndice })
      .from(pessoa)
      .where(inArray(pessoa.cpfIndice, [...indices.keys()])),
  );
  return new Map(linhas.map((l) => [indices.get(l.indice!)!, l.id]));
}

async function pessoasPorNome(a: AcessoTenant) {
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx.select({ id: pessoa.id, nome: pessoa.nome }).from(pessoa),
  );
  const mapa = new Map<string, string>();
  for (const l of linhas) mapa.set(normalizarNome(l.nome), l.id);
  return mapa;
}

/** Etapa 1: lê o documento e propõe o cadastro. Não grava nada (só a auditoria da leitura). */
export async function proporCadastro(
  acesso: Acesso | null,
  arquivo: { nome: string; conteudo: Uint8Array },
  opcoes: { comIa?: boolean; comImagemIa?: boolean; chamarIa?: ChamadaDaIa } = {},
): Promise<Proposta | ErroDeServico> {
  const a = await exigirPermissao(acesso, "empresas", "criar");
  if (arquivo.conteudo.length === 0) return { erro: "cadastros.porDocumento.erros.escolhaArquivo" };
  if (arquivo.conteudo.length > TAMANHO_MAXIMO_DOCUMENTO) return { erro: "cadastros.anexos.erros.grande" };
  const tipo = tipoRealDoArquivo(arquivo.conteudo, arquivo.nome);
  const ehPdf = tipo === "application/pdf";
  const ehDocx = tipo?.includes("wordprocessingml") ?? false;
  if (!ehPdf && !ehDocx && !ehImagem(tipo)) return { erro: "cadastros.porDocumento.erros.formatoNaoLido" };
  if ((await verificarArquivo(arquivo.conteudo)) === "bloqueado")
    return { erro: "cadastros.anexos.erros.bloqueado" };

  // "Ler a imagem com IA" (adendo de 2026-12-12 ao ADR-0030): só imagem ou PDF de até 2 páginas; a
  // confirmação do aviso é feita na tela. Se a IA falhar ou o limite acabar, segue a leitura local.
  let leituraDeImagemPorIa: Proposta["leituraDeImagemPorIa"] = null;
  if (opcoes.comImagemIa) {
    const ehImagemParaIa = (TIPOS_DE_IMAGEM_PARA_IA as readonly string[]).includes(tipo ?? "");
    if (!ehPdf && !ehImagemParaIa) return { erro: "cadastros.porDocumento.erros.imagemIaFormato" };
    const paginas = ehPdf ? await paginasDoPdf(arquivo.conteudo) : 1;
    if (paginas < 1 || paginas > PAGINAS_MAXIMAS_PARA_IA)
      return { erro: "cadastros.porDocumento.erros.imagemIaPaginas" };
    const ia = await lerImagemComIa(
      a,
      { conteudo: arquivo.conteudo, tipo: tipo as TipoDeImagemParaIa | "application/pdf", paginas },
      { chamar: opcoes.chamarIa },
    );
    if ("semIa" in ia) {
      if (ia.semIa === "semContrato" || ia.semIa === "desligada")
        return { erro: "leituraPorIa.erros.imagemDesligada" };
      leituraDeImagemPorIa = ia.semIa === "limite" ? "limite" : "falhou";
    } else return propostaDaImagem(a, ia);
  }

  // DOCX: texto do XML de dentro do arquivo (leitor seguro de ZIP); arquivo corrompido = sem texto.
  let texto = ehPdf
    ? await textoDoPdf(arquivo.conteudo)
    : ehDocx
      ? ((await textoDoDocumento(arquivo.conteudo, tipo!).catch(() => null)) ?? "")
      : "";
  let leitura = lerTexto(texto);
  let paginasOcr: number | null = null;
  // Imagem, ou PDF sem camada de texto (escaneado): OCR local na hora (ADR-0029). A proposta
  // sempre passa pela conferência de quem envia, que é o que cobre os erros de leitura.
  let viaOcr = false;
  let ocrParcial = false;
  let totalOcr = 0;
  if (!leitura.temTexto && !ehDocx) {
    const o = await lerComOcr(arquivo.conteudo, tipo!, LIMITE_DE_PAGINAS_OCR_NA_TELA);
    if (!("erro" in o)) {
      viaOcr = true;
      ocrParcial = o.paginasLidas < o.paginasTotal;
      paginasOcr = o.paginasLidas;
      totalOcr = o.paginasTotal;
      texto = o.texto;
      leitura = lerTexto(texto);
    }
  } else if (
    // PDF ou DOCX com imagens relevantes (ex.: CNH digital: só o aviso de assinatura no rodapé, o
    // documento é imagem; tabela ou RG colados no Word): lê também as imagens e junta ao texto.
    ehPdf ? await pdfTemImagens(arquivo.conteudo) : officeTemImagens(arquivo.conteudo)
  ) {
    const o = await lerComOcr(arquivo.conteudo, tipo!, LIMITE_DE_PAGINAS_OCR_NA_TELA);
    if (!("erro" in o) && o.texto.trim()) {
      viaOcr = true;
      ocrParcial = o.paginasLidas < o.paginasTotal;
      paginasOcr = o.paginasLidas;
      totalOcr = o.paginasTotal;
      texto = texto.trim() ? `${texto}\n\n${o.texto}` : o.texto;
      leitura = lerTexto(texto);
    }
  }
  // Leitura por IA (ADR-0030): texto com identificadores mascarados; a resposta só complementa a
  // proposta, que passa pela mesma conferência. Sem contrato/liga recusa; se falhar, fica a local.
  let leituraPorIa: Proposta["leituraPorIa"] = null;
  let cargosPorNome = new Map<string, { cargo: string; percentual: string }>();
  let semCpfDaIa: { nome: string; cargo: string; percentual: string }[] = [];
  if (opcoes.comIa) {
    if (!leitura.temTexto) return { erro: "cadastros.porDocumento.erros.semTextoParaIa" };
    const ia = await lerCadastroComIa(
      a,
      {
        texto,
        formato: ehPdf ? "pdf" : ehDocx ? "docx" : "imagem",
        categoria: leitura.categoriaSugerida,
        paginas: paginasOcr,
      },
      { chamar: opcoes.chamarIa },
    );
    if ("semIa" in ia) {
      if (ia.semIa === "semContrato" || ia.semIa === "desligada")
        return { erro: "leituraPorIa.erros.desligada" };
      leituraPorIa = ia.semIa === "limite" ? "limite" : "falhou";
    } else {
      const c = combinarComLeituraDaIa(leitura, ia);
      leitura = c.leitura;
      cargosPorNome = c.porNome;
      semCpfDaIa = c.semCpf;
      leituraPorIa = "usada";
    }
  }
  // Documento de identidade ou formulário com rótulo "NOME" (pessoa mesmo sem CPF). O registro da
  // CNH tem 11 dígitos e pode passar pelo teste de CPF: não é proposto como CPF.
  const identidade = lerIdentidade(texto);
  const formulario = identidadeUtil(identidade) ? null : lerFormulario(texto);
  if (identidade?.tipo === "cnh" && identidade.numero)
    leitura = { ...leitura, cpfs: leitura.cpfs.filter((c) => c.cpf !== identidade.numero) };

  const [porCpf, porNome] = await Promise.all([
    pessoasExistentes(
      a,
      leitura.cpfs.map((c) => c.cpf),
    ),
    pessoasPorNome(a),
  ]);
  const usados = new Set<string>();
  const nomesDeSocios = new Set<string>();

  const empresas: EmpresaProposta[] = [];
  for (const cnpj of leitura.cnpjs.slice(0, 10)) {
    const [existente] = await comTenant(a.tenant.id, (tx) =>
      tx.select({ id: empresa.id }).from(empresa).where(eq(empresa.cnpj, cnpj)),
    );
    const d = await consultarCnpj(a, cnpj);
    const socios: SocioProposto[] = [];
    for (const s of d?.socios ?? []) {
      if (s.tipo === "pj") {
        const cnpjDaSocia = cnpjDoSocio(s.documentoParcial);
        const [ja] = cnpjDaSocia
          ? await comTenant(a.tenant.id, (tx) =>
              tx.select({ id: empresa.id }).from(empresa).where(eq(empresa.cnpj, cnpjDaSocia)),
            )
          : [];
        socios.push({
          nome: s.nome,
          qualificacao: s.qualificacao,
          tipo: "pj",
          documento: s.documentoParcial,
          cpf: null,
          percentual: "",
          existenteId: ja?.id ?? null,
        });
        continue;
      }
      socios.push(socioPessoa(s));
    }
    function socioPessoa(s: {
      nome: string;
      qualificacao: string;
      documentoParcial: string;
      tipo: "pf" | "pj" | "estrangeiro";
    }): SocioProposto {
      // CPF do texto: pelo nome próximo ou pelos dígitos visíveis do quadro público.
      const doTexto =
        leitura.cpfs.find((c) => c.nomeProximo && normalizarNome(c.nomeProximo) === normalizarNome(s.nome)) ??
        leitura.cpfs.find((c) => s.documentoParcial && cpfCompativel(c.cpf, s.documentoParcial));
      if (doTexto) usados.add(doTexto.cpf);
      const cpf = doTexto?.cpf ?? null;
      const daIa = cargosPorNome.get(normalizarNome(s.nome));
      nomesDeSocios.add(normalizarNome(s.nome));
      return {
        nome: nomeProprio(s.nome),
        qualificacao: s.qualificacao || daIa?.cargo || "",
        tipo: s.tipo,
        documento: s.documentoParcial,
        cpf,
        percentual: daIa?.percentual ?? "",
        existenteId: (cpf && porCpf.get(cpf)) || porNome.get(normalizarNome(s.nome)) || null,
      };
    }
    empresas.push({
      cnpj,
      razaoSocial: d?.razaoSocial ?? "",
      nomeFantasia: d?.nomeFantasia ?? "",
      cnae: d?.cnae ?? "",
      telefone: d?.telefone ?? "",
      email: d?.email ?? "",
      cep: d?.endereco.cep ?? "",
      logradouro: d?.endereco.logradouro ?? "",
      numero: d?.numero ?? "",
      complemento: d?.endereco.complemento ?? "",
      bairro: d?.endereco.bairro ?? "",
      cidade: d?.endereco.cidade ?? "",
      uf: d?.endereco.uf ?? "",
      consultada: !!d,
      existenteId: existente?.id ?? null,
      parecida: existente || !d ? null : await empresaParecidaSemCnpj(a, [d.razaoSocial, d.nomeFantasia]),
      socios,
    });
  }

  const pessoas: PessoaProposta[] = leitura.cpfs
    .filter((c) => !usados.has(c.cpf))
    .slice(0, 30)
    .map((c) => {
      const daIa = c.nomeProximo ? cargosPorNome.get(normalizarNome(c.nomeProximo)) : undefined;
      return {
        cpf: c.cpf,
        nome: c.nomeProximo ? nomeProprio(c.nomeProximo) : "",
        existenteId: porCpf.get(c.cpf) ?? null,
        ...(daIa ? { cargo: daIa.cargo, percentual: daIa.percentual } : {}),
      };
    });
  // Pessoas que a IA achou sem CPF e que não são sócias do quadro público nem já listadas.
  const nomesListados = new Set(pessoas.map((p) => normalizarNome(p.nome)));
  for (const p of semCpfDaIa) {
    const n = normalizarNome(p.nome);
    if (pessoas.length >= 30 || nomesDeSocios.has(n) || nomesListados.has(n)) continue;
    nomesListados.add(n);
    pessoas.push({
      cpf: "",
      nome: nomeProprio(p.nome),
      existenteId: porNome.get(n) ?? null,
      cargo: p.cargo,
      percentual: p.percentual,
    });
  }

  // Documento de identidade (RG, CNH, passaporte) ou formulário com rótulo "NOME": completa a pessoa
  // do CPF ou propõe a pessoa sem CPF (o resto é completado no cadastro).
  let categoriaSugerida: string = leitura.categoriaSugerida;
  const lida = identidadeUtil(identidade)
    ? { nome: identidade.nome, cpf: identidade.cpf, dados: dadosDaIdentidade(identidade) }
    : formulario
      ? {
          nome: formulario.nome,
          cpf: formulario.cpf,
          dados: {
            ...(formulario.dataNascimento ? { dataNascimento: formulario.dataNascimento } : {}),
            ...(formulario.email ? { email: formulario.email } : {}),
            ...(formulario.telefone ? { telefone: formulario.telefone } : {}),
          },
        }
      : null;
  if (identidadeUtil(identidade)) categoriaSugerida = categoriaDaIdentidade(identidade);
  if (lida) {
    const n = normalizarNome(lida.nome);
    const mesma =
      (lida.cpf ? pessoas.find((p) => p.cpf === lida.cpf) : undefined) ??
      (n ? pessoas.find((p) => normalizarNome(p.nome) === n) : undefined);
    if (mesma) {
      Object.assign(mesma, lida.dados);
      if (!mesma.nome && lida.nome) mesma.nome = lida.nome;
    } else if (!(lida.cpf && usados.has(lida.cpf)) && !nomesDeSocios.has(n) && pessoas.length < 30) {
      pessoas.push({
        cpf: "",
        nome: lida.nome,
        existenteId: (n && porNome.get(n)) || null,
        ...lida.dados,
      });
    }
  }

  await auditar(a, "documento.lido", "tenant", a.tenant.id, {
    empresas: empresas.length,
    pessoas: pessoas.length + empresas.reduce((n, e) => n + e.socios.length, 0),
  });
  return {
    temTexto: leitura.temTexto,
    viaOcr,
    ocrParcial,
    ...(ocrParcial && paginasOcr ? { paginasOcr: { lidas: paginasOcr, total: totalOcr } } : {}),
    categoriaSugerida,
    empresas,
    pessoas,
    leituraPorIa,
    leituraDeImagemPorIa,
  };
}

/** Número de páginas do PDF (0 se inválido). */
async function paginasDoPdf(conteudo: Uint8Array): Promise<number> {
  try {
    const { getDocumentProxy } = await import("unpdf");
    return (await getDocumentProxy(new Uint8Array(conteudo))).numPages;
  } catch {
    return 0;
  }
}

/** Proposta montada só com as pessoas lidas da imagem pela IA (mesma conferência de sempre). */
async function propostaDaImagem(a: AcessoTenant, ia: LeituraDeImagem): Promise<Proposta> {
  const [porCpf, porNome] = await Promise.all([
    pessoasExistentes(
      a,
      ia.pessoas.flatMap((p) => (p.cpf ? [p.cpf] : [])),
    ),
    pessoasPorNome(a),
  ]);
  const pessoas: PessoaProposta[] = ia.pessoas.map((p) => {
    const { cpf, nome, ...dados } = p;
    return {
      cpf: cpf ?? "",
      nome: nomeProprio(nome),
      existenteId: (cpf && porCpf.get(cpf)) || porNome.get(normalizarNome(nome)) || null,
      ...dados,
    };
  });
  await auditar(a, "documento.lido", "tenant", a.tenant.id, { empresas: 0, pessoas: pessoas.length });
  return {
    temTexto: true,
    viaOcr: false,
    ocrParcial: false,
    categoriaSugerida: ia.tipoDocumento === "rg" || ia.tipoDocumento === "cnh" ? ia.tipoDocumento : "outro",
    empresas: [],
    pessoas,
    leituraPorIa: null,
    leituraDeImagemPorIa: "usada",
  };
}

/** Campos da proposta vindos do documento de identidade (só os achados). */
function dadosDaIdentidade(i: Identidade): Partial<PessoaProposta> {
  const d: Partial<PessoaProposta> = {};
  if (i.dataNascimento) d.dataNascimento = i.dataNascimento;
  if ((i.tipo === "rg" || i.tipo === "cnh") && i.numero)
    d.documento = { tipo: i.tipo, numero: i.numero, orgao: i.orgao, uf: i.uf };
  if ((i.tipo === "passaporte" || i.tipo === "visto") && i.numero)
    d.passaporte = { numero: i.numero, pais: i.pais, tipo: i.tipo };
  if (i.nacionalidade) d.nacionalidade = i.nacionalidade;
  return d;
}

// --- Etapa 2: confirmação ------------------------------------------------------------

const Texto = z.string().trim().max(300).default("");
const SelecaoSchema = z.object({
  empresas: z
    .array(
      z.object({
        incluir: z.boolean(),
        existenteId: uuidOuNulo,
        /** Completar esta empresa existente (sem CNPJ) em vez de criar outra. */
        completarId: uuidOuNulo.optional(),
        cnpj: z.string(),
        razaoSocial: Texto,
        nomeFantasia: Texto,
        cnae: Texto,
        telefone: Texto,
        email: Texto,
        cep: Texto,
        logradouro: Texto,
        numero: Texto,
        complemento: Texto,
        bairro: Texto,
        cidade: Texto,
        uf: Texto,
        socios: z
          .array(
            z.object({
              incluir: z.boolean(),
              existenteId: uuidOuNulo,
              nome: Texto,
              qualificacao: Texto,
              tipo: z.enum(["pf", "pj", "estrangeiro"]).default("pf"),
              documento: z.string().max(20).default(""),
              cpf: z.string().nullable(),
              percentual: z.string().max(10).default(""),
            }),
          )
          .max(50),
      }),
    )
    .max(10),
  pessoas: z
    .array(
      z.object({
        incluir: z.boolean(),
        existenteId: uuidOuNulo,
        nome: Texto,
        cpf: z.string(),
        cargo: Texto.optional(),
        percentual: Texto.optional(),
        // Lidos do documento de identidade: gravados só ao criar a pessoa.
        dataNascimento: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
        documento: z
          .object({
            tipo: z.enum(["rg", "cnh"]),
            numero: z.string().trim().max(30),
            orgao: z.string().trim().max(20),
            uf: z
              .string()
              .trim()
              .regex(/^([A-Za-z]{2})?$/),
          })
          .optional(),
        passaporte: z
          .object({
            numero: z
              .string()
              .trim()
              .regex(/^[A-Za-z0-9]{0,20}$/),
            pais: z
              .string()
              .trim()
              .regex(/^([A-Za-z]{3})?$/),
            tipo: z.enum(["passaporte", "visto"]).optional(),
          })
          .optional(),
        nacionalidade: z
          .string()
          .trim()
          .regex(/^([A-Za-z]{3})?$/)
          .optional(),
        email: z.union([z.literal(""), z.email().max(200)]).optional(),
        telefone: z.string().trim().max(40).optional(),
      }),
    )
    .max(30),
  anexo: z.object({ guardar: z.boolean(), categoria: z.string() }),
  /** "Completar dados com documento" aberto de uma pessoa ou empresa: o documento vai para ela. */
  alvo: z.object({ tipo: z.enum(["pessoa", "empresa"]), id: z.uuid() }).optional(),
});
export type Selecao = z.input<typeof SelecaoSchema>;

export type ResultadoDoCadastro = {
  empresasCriadas: number;
  pessoasCriadas: number;
  vinculosCriados: number;
  anexoGuardado: boolean;
  /** Pessoas já cadastradas que tiveram campos vazios completados com o que foi lido. */
  pessoasCompletadas: number;
  /** Itens que não puderam ser gravados (ex.: dado inválido), com o erro. */
  falhas: { item: string; erro: ErroDeServico }[];
  /** Primeiro cadastro tocado, para abrir depois. */
  destino: string | null;
};

/** Etapa 2: grava o que foi conferido e marcado. Cada item segue as regras de sempre. */
export async function confirmarCadastro(
  acesso: Acesso | null,
  selecao: unknown,
  arquivo: { nome: string; conteudo: Uint8Array } | null,
): Promise<ResultadoDoCadastro | ErroDeServico> {
  const a = await exigirPermissao(acesso, "empresas", "criar");
  const s = SelecaoSchema.safeParse(selecao);
  if (!s.success) return { erro: "cadastros.porDocumento.erros.selecaoInvalida" };
  const r: ResultadoDoCadastro = {
    empresasCriadas: 0,
    pessoasCriadas: 0,
    vinculosCriados: 0,
    anexoGuardado: false,
    pessoasCompletadas: 0,
    falhas: [],
    destino: null,
  };

  // Nada marcado: avisa em vez de "concluir" sem fazer nada (nem guardar o documento).
  if (
    !s.data.empresas.some((e) => e.incluir) &&
    !s.data.pessoas.some((p) => p.incluir) &&
    !(s.data.alvo && s.data.anexo.guardar)
  )
    return { erro: "cadastros.porDocumento.erros.nadaMarcado" };

  const tipos = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: tipoVinculo.id, padrao: tipoVinculo.padrao })
      .from(tipoVinculo)
      .where(inArray(tipoVinculo.padrao, ["socio", "administrador"])),
  );
  const tipoDe = (qualificacao: string) =>
    tipos.find((t) => t.padrao === vinculoDaQualificacao(qualificacao)) ??
    tipos.find((t) => t.padrao === "socio");
  let primeiraEmpresa: string | null = null;
  let primeiraPessoa: string | null = null;

  const pessoaDe = async (
    p: { existenteId: string | null; nome: string; cpf: string | null } & Pick<
      PessoaProposta,
      "dataNascimento" | "documento" | "passaporte" | "nacionalidade" | "email" | "telefone"
    >,
  ) => {
    const nacionalidade = p.nacionalidade?.toUpperCase();
    const lidos = {
      cpf: p.cpf ? formatarCpf(p.cpf) : "",
      dataNascimento: p.dataNascimento ?? "",
      email: p.email ?? "",
      telefone: p.telefone ?? "",
      ...(p.documento?.numero
        ? {
            documentoIdentidadeTipo: p.documento.tipo,
            rg: p.documento.numero,
            rgOrgao: p.documento.orgao,
            rgUf: p.documento.uf,
          }
        : {}),
      documentoEstrangeiro: p.passaporte?.numero
        ? [
            p.passaporte.tipo === "visto" ? "Visto" : "Passaporte",
            p.passaporte.numero.toUpperCase(),
            p.passaporte.pais && `(${p.passaporte.pais.toUpperCase()})`,
          ]
            .filter(Boolean)
            .join(" ")
        : "",
      nacionalidade: !nacionalidade ? "" : nacionalidade === "BRA" ? "brasileira" : nacionalidade,
    };
    // Pessoa já cadastrada: só os campos VAZIOS são completados com o que foi lido; nada é sobrescrito.
    if (p.existenteId) {
      const c = await completarCamposVazios(a, p.existenteId, lidos);
      if ("erro" in c) r.falhas.push({ item: p.nome || "", erro: c });
      else if (c.campos.length) r.pessoasCompletadas++;
      return p.existenteId;
    }
    const criada = await criarPessoa(a, { ...pessoaVazia, nome: p.nome, ...lidos });
    if ("erro" in criada) {
      r.falhas.push({ item: p.nome || (p.cpf ?? ""), erro: criada });
      return null;
    }
    r.pessoasCriadas++;
    return criada.id;
  };

  for (const e of s.data.empresas.filter((x) => x.incluir)) {
    let empresaId = e.existenteId;
    const dados = {
      cnpj: formatarCnpj(e.cnpj),
      identificadorEstrangeiro: "",
      razaoSocial: e.razaoSocial,
      nomeFantasia: e.nomeFantasia,
      cnae: e.cnae,
      cep: e.cep ? formatarCep(e.cep) : "",
      logradouro: e.logradouro,
      numero: e.numero,
      complemento: e.complemento,
      bairro: e.bairro,
      cidade: e.cidade,
      uf: e.uf,
      pais: "",
      site: "",
      telefone: e.telefone,
      email: e.email,
      observacoes: "",
      grupoId: "",
    };
    if (!empresaId && e.completarId) {
      const completada = await completarEmpresa(a, e.completarId, dados);
      if ("erro" in completada) {
        r.falhas.push({ item: e.razaoSocial || formatarCnpj(e.cnpj), erro: completada });
        continue;
      }
      empresaId = completada.id;
    } else if (!empresaId) {
      // A escolha entre completar e criar já foi feita na conferência.
      const criada = await criarEmpresa(a, dados, { ignorarParecida: true });
      if ("erro" in criada) {
        r.falhas.push({ item: e.razaoSocial || formatarCnpj(e.cnpj), erro: criada });
        continue;
      }
      r.empresasCriadas++;
      empresaId = criada.id;
    }
    primeiraEmpresa ??= empresaId;

    for (const sc of e.socios.filter((x) => x.incluir)) {
      if (sc.tipo === "pj") {
        const socia = await cadastrarEmpresaSocia(a, empresaId, {
          nome: sc.nome,
          documento: sc.documento,
          qualificacao: sc.qualificacao,
        });
        if ("erro" in socia) r.falhas.push({ item: sc.nome, erro: socia });
        else if (!sc.existenteId) r.empresasCriadas++;
        continue;
      }
      const pessoaId = await pessoaDe({ existenteId: sc.existenteId, nome: sc.nome, cpf: sc.cpf });
      if (!pessoaId) continue;
      primeiraPessoa ??= pessoaId;
      const socio = tipoDe(sc.qualificacao);
      if (!socio) continue;
      const [jaVinculada] = await comTenant(a.tenant.id, (tx) =>
        tx
          .select({ id: vinculoPessoaEmpresa.id })
          .from(vinculoPessoaEmpresa)
          .where(
            and(
              eq(vinculoPessoaEmpresa.pessoaId, pessoaId),
              eq(vinculoPessoaEmpresa.empresaId, empresaId),
              eq(vinculoPessoaEmpresa.tipoId, socio.id),
            ),
          ),
      );
      if (jaVinculada) continue;
      const v = await adicionarVinculo(a, {
        pessoaId,
        empresaId,
        tipoId: socio.id,
        cargo: sc.qualificacao,
        percentual: sc.percentual,
      });
      if ("erro" in v) r.falhas.push({ item: sc.nome, erro: v });
      else r.vinculosCriados++;
    }
  }

  for (const p of s.data.pessoas.filter((x) => x.incluir)) {
    const id = await pessoaDe(p);
    if (id) primeiraPessoa ??= id;
  }

  // Documento lido guardado como anexo: na primeira empresa ou, sem empresa, na primeira pessoa.
  // Aberto de um cadastro ("Completar dados com documento"): o anexo vai sempre para ele.
  if (s.data.anexo.guardar && arquivo && (s.data.alvo || primeiraEmpresa || primeiraPessoa)) {
    const alvo = s.data.alvo
      ? s.data.alvo
      : primeiraEmpresa
        ? { tipo: "empresa" as const, id: primeiraEmpresa }
        : { tipo: "pessoa" as const, id: primeiraPessoa! };
    const lista: readonly string[] = alvo.tipo === "empresa" ? CATEGORIAS_DE_EMPRESA : CATEGORIAS_DE_PESSOA;
    const anexo = await anexarArquivo(a, alvo, {
      categoria: lista.includes(s.data.anexo.categoria) ? s.data.anexo.categoria : "outro",
      nome: arquivo.nome,
      conteudo: arquivo.conteudo,
    });
    if ("erro" in anexo) r.falhas.push({ item: arquivo.nome, erro: anexo });
    else r.anexoGuardado = true;
  }

  r.destino = s.data.alvo
    ? `/${s.data.alvo.tipo === "empresa" ? "empresas" : "pessoas"}/${s.data.alvo.id}`
    : primeiraEmpresa
      ? `/empresas/${primeiraEmpresa}`
      : primeiraPessoa
        ? `/pessoas/${primeiraPessoa}`
        : null;
  await auditar(a, "documento.cadastro_confirmado", "tenant", a.tenant.id, {
    empresas: r.empresasCriadas,
    pessoas: r.pessoasCriadas,
    vinculos: r.vinculosCriados,
  });
  return r;
}

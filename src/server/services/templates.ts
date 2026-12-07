import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { tradutor, type ErroDeServico } from "@/i18n/servidor";
import { estaLigada } from "@/config/funcionalidades";
import {
  ALVOS_DE_TEMPLATE,
  TIPOS_DE_CAMPO_LIVRE,
  aceitaCpf,
  codigoValido,
  ehMaterial,
  type MaterialDeTemplate,
  nomeLivreValido,
  temTagDeCpf,
  type AlvoDoTemplate,
  type CampoLivre,
} from "@/config/templates";
import {
  apagarArquivo,
  chaveDoArquivo,
  gerarLinkDeDownload,
  gravarArquivo,
  lerArquivo,
} from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import { contratoArquivo, ofertaArquivo, templateDocumento, usuario } from "@/server/db/esquema";
import {
  aplicarTrocas,
  paragrafosDoModelo,
  preencherModelo,
  tagsDoModelo,
  tagsForaDoCatalogo,
  TIPO_DOCX,
  type ErroDoModelo,
  type ValorConhecido,
} from "@/server/templates/motor";
import { reconhecer, reconhecerComRegistro, type Achado } from "@/server/templates/reconhecer";
import { AcessoNegado, exigirTenant, type Acesso, type AcessoTenant } from "./acesso";
import { soDigitos } from "@/config/documentos";
import { verificarArquivo } from "./antivirus";
import {
  arquivoLiberadoPara,
  concluirArquivoDoContrato,
  iniciarArquivoDoContrato,
  listarContratos,
  obterContrato,
} from "./contratos";
import { versaoAcessivel } from "./documentos";
import { converterDocxEmPdf, converterPdfEmDocx, editorDocxLigado, type Conversor } from "./editor-docx";
import { criarVersaoDoEbook, guardarWordDaVersao, proximaVersaoDoMaterial, versaoVisivel } from "./ebook";
import { auditar } from "./empresas";
import { paginaDeNegocios } from "./negocios";
import { gravarDocumentoNoDataRoom } from "./documentos-gerados";
import { acessoDaOferta, ligarDocumentoAOferta } from "./ofertas";
import {
  dadosDoContrato,
  dadosDoMaterial,
  dadosDoNegocio,
  podeVerDadoSensivel,
  valoresDoRegistro,
  valoresLivres,
  type OpcoesDoMaterial,
} from "./templates-dados";
import type { Acao } from "./permissoes/catalogo";
import { exigirPermissao, pode } from "./permissoes/verificador";

/**
 * Templates de documentos (ADR-0027): modelos Word (DOCX) do tenant com
 * tags `{{grupo.campo}}` de um catálogo fechado por destino (Negócio ou
 * Contrato), preenchidos pela biblioteca docxtemplater com os dados que
 * quem gera pode ver. PDF enviado é convertido em DOCX pelo servidor de
 * edição. Ao enviar, as tags são propostas (registro de base ou modo
 * genérico) e só as confirmadas são trocadas; o modelo é gravado depois da
 * confirmação. O documento gerado vai para o data room (negócio) ou para os
 * arquivos do contrato. Cadastrar: "Cadastros gerais"; gerar: criar
 * documentos no negócio ou editar o contrato. Tudo auditado, sem conteúdo.
 */

export const TAMANHO_MAXIMO_TEMPLATE = 10 * 1024 * 1024;

const desligada = { erro: "templates.erros.funcionalidadeDesligada" } as const;
const semPermissao = { erro: "erros.acessoNegado" } as const;

/** Permissão em "Cadastros gerais"; recusa auditada (acesso.negado) e devolvida como erro. */
async function permitido(acesso: Acesso | null, acao: Acao): Promise<AcessoTenant | ErroDeServico> {
  try {
    return await exigirPermissao(acesso, "cadastros", acao);
  } catch (e) {
    if (e instanceof AcessoNegado) return semPermissao;
    throw e;
  }
}

const erroDoModelo = (e: ErroDoModelo): ErroDeServico =>
  e.erro === "arquivo_invalido"
    ? { erro: "templates.erros.arquivoInvalido" }
    : { erro: "templates.erros.modeloInvalido", parametros: { detalhes: e.detalhes.join("; ") } };

// --- Consulta --------------------------------------------------------------------------------

export type TemplateNaLista = {
  id: string;
  nome: string;
  alvo: AlvoDoTemplate;
  nomeArquivo: string;
  tamanho: number;
  origem: "docx" | "pdf";
  camposLivres: CampoLivre[];
  criadoPor: string | null;
  atualizadoEm: string;
};

export type TelaDeTemplates = {
  templates: TemplateNaLista[];
  /** Registros de base que a pessoa vê (para propor as tags a partir dos valores). */
  negocios: { id: string; nome: string }[];
  contratos: { id: string; nome: string }[];
  editorDocx: boolean;
};

async function listar(a: AcessoTenant, alvo?: AlvoDoTemplate): Promise<TemplateNaLista[]> {
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ t: templateDocumento, criadoPor: usuario.name })
      .from(templateDocumento)
      .leftJoin(usuario, eq(usuario.id, templateDocumento.criadoPor))
      .where(alvo ? eq(templateDocumento.alvo, alvo) : undefined)
      .orderBy(asc(templateDocumento.alvo), asc(templateDocumento.nome)),
  );
  return linhas.map(({ t, criadoPor }) => ({
    id: t.id,
    nome: t.nome,
    alvo: t.alvo,
    nomeArquivo: t.nomeArquivo,
    tamanho: t.tamanho,
    origem: t.origem,
    camposLivres: t.camposLivres,
    criadoPor,
    atualizadoEm: t.atualizadoEm.toISOString(),
  }));
}

/** Tela de Configurações → Documentos → Templates (quem vê os cadastros gerais). */
export async function telaDeTemplates(acesso: Acesso | null): Promise<TelaDeTemplates | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "ver");
  if ("erro" in a) return a;
  const [templates, pagina, contratos] = await Promise.all([
    listar(a),
    paginaDeNegocios(a, {}, { pagina: 1, porPagina: 100, ordem: "numero", direcao: "desc" }).catch(
      () => null,
    ),
    listarContratos(a, {}).catch(() => []),
  ]);
  return {
    templates,
    negocios: (pagina?.itens ?? []).map((n) => ({ id: n.id, nome: n.nome })),
    contratos: contratos.map((c) => ({
      id: c.id,
      nome: c.negocio ? `${c.titulo} · ${c.negocio}` : c.titulo,
    })),
    editorDocx: editorDocxLigado(),
  };
}

/** Templates de um destino, para gerar (quem gera; a permissão é conferida ao gerar). */
export async function templatesParaGerar(
  acesso: Acesso | null,
  alvo: string,
): Promise<{ id: string; nome: string; alvo: AlvoDoTemplate; camposLivres: CampoLivre[] }[] | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("templatesDocx")) return desligada;
  if (!(ALVOS_DE_TEMPLATE as readonly string[]).includes(alvo)) return { erro: "templates.erros.alvo" };
  return (await listar(a, alvo as AlvoDoTemplate)).map((t) => ({
    id: t.id,
    nome: t.nome,
    alvo: t.alvo,
    camposLivres: t.camposLivres,
  }));
}

// --- Envio do modelo (prévia e confirmação) ----------------------------------------------------

const ehPdf = (c: Uint8Array) => c[0] === 0x25 && c[1] === 0x50 && c[2] === 0x44 && c[3] === 0x46;
const ehZip = (c: Uint8Array) => c[0] === 0x50 && c[1] === 0x4b;
const nomeDocx = (nome: string) =>
  (nome
    .replace(/\.(pdf|docx)$/i, "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .trim()
    .slice(0, 150) || "modelo") + ".docx";

const DadosDaPrevia = z.object({
  alvo: z.enum(ALVOS_DE_TEMPLATE),
  modo: z.enum(["registro", "generico"]),
  baseId: z.string().optional(),
});

export type PreviaDoTemplate = {
  /** Trechos achados no texto, cada um com a tag (ou campo livre) sugerida e o contexto. */
  achados: Achado[];
  /** Tags que o arquivo já tem. */
  tagsExistentes: string[];
  /** Tags do arquivo fora do catálogo do destino (ficam vazias ao gerar). */
  foraDoCatalogo: string[];
  origem: "docx" | "pdf";
  nomeArquivo: string;
  /** DOCX convertido do PDF (base64): volta na confirmação, sem converter de novo. */
  convertido: string | null;
};

/** Confere o arquivo enviado e, se for PDF, converte em DOCX. */
async function modeloEnviado(
  a: AcessoTenant,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<{ docx: Uint8Array; origem: "docx" | "pdf" } | ErroDeServico> {
  if (!conteudo.length) return { erro: "templates.erros.arquivo" };
  if (conteudo.length > TAMANHO_MAXIMO_TEMPLATE) return { erro: "templates.erros.grande" };
  if ((await verificarArquivo(conteudo)) === "bloqueado") return { erro: "documentos.erros.bloqueado" };
  if (ehPdf(conteudo)) {
    if (!editorDocxLigado()) return { erro: "templates.erros.pdfSemEditor" };
    const docx = await converterPdfEmDocx(a.tenant.id, conteudo, nomeArquivo);
    if ("erro" in docx) return docx;
    return { docx, origem: "pdf" };
  }
  if (!ehZip(conteudo)) return { erro: "templates.erros.formato" };
  return { docx: conteudo, origem: "docx" };
}

/**
 * Etapa 1 do envio (nada é gravado): converte o PDF, lê o texto e propõe as
 * tags. Modo genérico: reconhecimento por padrões e contexto (valores e
 * extenso, percentuais, prazos, datas, CNPJ, CEP, e-mails, empresas,
 * endereço, apelidos, destinatários, assinaturas), com campos livres para o
 * que não existe no banco. Registro de base: os valores do registro primeiro
 * e o reconhecimento genérico no que sobrar (cada achado diz de onde veio).
 */
export async function previaDoTemplate(
  acesso: Acesso | null,
  dados: z.input<typeof DadosDaPrevia>,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<PreviaDoTemplate | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "criar");
  if ("erro" in a) return a;
  const p = DadosDaPrevia.safeParse(dados);
  if (!p.success) return { erro: "templates.erros.dadosInvalidos" };
  const { alvo, modo, baseId } = p.data;
  let valores: ValorConhecido[] = [];
  if (modo === "registro") {
    const base = baseId && z.uuid().safeParse(baseId).success ? await dadosDoRegistro(a, alvo, baseId) : null;
    if (!base) return { erro: `templates.erros.${alvo}Obrigatorio` };
    valores = valoresDoRegistro(alvo, base.dados);
  }
  const enviado = await modeloEnviado(a, conteudo, nomeArquivo);
  if ("erro" in enviado) return enviado;
  const tags = tagsDoModelo(enviado.docx);
  if ("erro" in tags) return erroDoModelo(tags);
  if (!aceitaCpf(alvo) && temTagDeCpf(tags)) return { erro: "templates.erros.cpfForaDeContrato" };
  const paragrafos = paragrafosDoModelo(enviado.docx);
  return {
    achados:
      modo === "registro" ? reconhecerComRegistro(paragrafos, alvo, valores) : reconhecer(paragrafos, alvo),
    tagsExistentes: [
      ...tags.simples.map((t) => `{{${t}}}`),
      ...Object.entries(tags.listas).map(([l, fs]) => `{{#${l}}} ${fs.join(", ")} {{/${l}}}`),
    ],
    // Campos livres que o arquivo já tem ({{livre.x}}) contam como declarados na prévia.
    foraDoCatalogo: tagsForaDoCatalogo(alvo, tags, livresDoArquivo(tags)),
    origem: enviado.origem,
    nomeArquivo: nomeDocx(nomeArquivo),
    convertido: enviado.origem === "pdf" ? Buffer.from(enviado.docx).toString("base64") : null,
  };
}

/** Campos livres já escritos no arquivo (`{{livre.x}}`), como texto. */
function livresDoArquivo(tags: { simples: string[]; listas: Record<string, string[]> }): CampoLivre[] {
  return [...tags.simples, ...Object.values(tags.listas).flat()]
    .filter((t) => t.startsWith("livre."))
    .map((t) => t.slice(6).replace(/Extenso$/, ""))
    .filter((n, i, xs) => nomeLivreValido(n) && xs.indexOf(n) === i)
    .map((nome) => ({ nome, rotulo: nome.replace(/_/g, " "), exemplo: "", tipo: "texto" as const }));
}

const DadosDoTemplate = z.object({
  nome: z.string().trim().min(2, "templates.erros.nome").max(150, "templates.erros.nome"),
  alvo: z.enum(ALVOS_DE_TEMPLATE),
  /** "pdf" quando o arquivo é o DOCX convertido devolvido pela prévia. */
  origem: z.enum(["docx", "pdf"]).default("docx"),
  trocas: z
    .array(
      z.object({
        paragrafo: z.number().int().min(0),
        inicio: z.number().int().min(0),
        fim: z.number().int().min(1),
        valor: z.string().min(1).max(500),
        tag: z.string().min(1).max(200),
      }),
    )
    .max(1000)
    .default([]),
  livres: z
    .array(
      z.object({
        nome: z.string().refine(nomeLivreValido, "templates.erros.nomeDoCampoLivre"),
        rotulo: z.string().trim().max(80).default(""),
        exemplo: z.string().max(300).default(""),
        tipo: z.enum(TIPOS_DE_CAMPO_LIVRE),
      }),
    )
    .max(100)
    .default([]),
});

/** CPF nunca vira tag por troca (ADR-0007): trecho com cara de CPF é recusado; a tag de CPF vai escrita no modelo (só em contrato). */
const PARECE_CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/;

/**
 * Etapa 2 do envio: troca só os valores confirmados pelas tags, confere a
 * montagem do modelo e grava. O arquivo é o DOCX enviado (ou o convertido
 * pela prévia, com `origem: "pdf"`).
 */
export async function criarTemplate(
  acesso: Acesso | null,
  dados: z.input<typeof DadosDoTemplate>,
  conteudo: Uint8Array,
  nomeArquivo: string,
): Promise<{ id: string; trocadas: number; foraDoCatalogo: string[] } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "criar");
  if ("erro" in a) return a;
  const p = DadosDoTemplate.safeParse(dados);
  if (!p.success)
    return {
      erro: p.error.issues[0].message.startsWith("templates.")
        ? p.error.issues[0].message
        : "templates.erros.dadosInvalidos",
    };
  const d = p.data;
  const nomes = d.livres.map((x) => x.nome);
  if (new Set(nomes).size !== nomes.length) return { erro: "templates.erros.nomeDoCampoLivre" };
  const fora = d.trocas.find((t) => !codigoValido(d.alvo, t.tag, d.livres));
  if (fora) return { erro: "templates.erros.tagInvalida", parametros: { tag: fora.tag } };
  if (d.trocas.some((t) => PARECE_CPF.test(t.valor) && soDigitos(t.valor).length === 11))
    return { erro: "templates.erros.cpf" };
  // O DOCX convertido volta da prévia; um PDF aqui seria converter de novo sem revisão.
  if (ehPdf(conteudo)) return { erro: "templates.erros.formato" };
  const enviado = await modeloEnviado(a, conteudo, nomeArquivo);
  if ("erro" in enviado) return enviado;
  const trocado = aplicarTrocas(enviado.docx, d.trocas);
  if ("erro" in trocado) return erroDoModelo(trocado);
  const tags = tagsDoModelo(trocado.conteudo);
  if ("erro" in tags) return erroDoModelo(tags);
  // CPF só em template de contrato (ADR-0007, adendo de 2026-12-02).
  if (!aceitaCpf(d.alvo) && temTagDeCpf(tags)) return { erro: "templates.erros.cpfForaDeContrato" };
  // Guarda só os campos livres que ficaram no modelo.
  const usadas = new Set([...tags.simples, ...Object.values(tags.listas).flat()]);
  const camposLivres: CampoLivre[] = d.livres
    .filter((x) => usadas.has(`livre.${x.nome}`) || usadas.has(`livre.${x.nome}Extenso`))
    .map((x) => ({ ...x, rotulo: x.rotulo || x.nome.replace(/_/g, " ") }));
  const id = randomUUID();
  const chave = chaveDoArquivo(a.tenant.id, "templates", id);
  await gravarArquivo(chave, trocado.conteudo, TIPO_DOCX);
  await comTenant(a.tenant.id, (tx) =>
    tx.insert(templateDocumento).values({
      id,
      tenantId: a.tenant.id,
      nome: d.nome,
      alvo: d.alvo,
      chave,
      nomeArquivo: nomeDocx(nomeArquivo),
      tamanho: trocado.conteudo.length,
      origem: d.origem,
      camposLivres,
      criadoPor: a.usuario.id,
    }),
  );
  await auditar(a, "template.criado", "template", id, {
    alvo: d.alvo,
    origem: d.origem,
    trocadas: trocado.trocadas,
    livres: camposLivres.length,
  });
  return { id, trocadas: trocado.trocadas, foraDoCatalogo: tagsForaDoCatalogo(d.alvo, tags, camposLivres) };
}

/** O arquivo do modelo tem alguma tag de CPF? (arquivo ilegível: não.) */
async function modeloTemTagDeCpf(chave: string): Promise<boolean> {
  const arquivo = await lerArquivo(chave);
  if (!arquivo) return false;
  const tags = tagsDoModelo(arquivo);
  return !("erro" in tags) && temTagDeCpf(tags);
}

async function linha(a: AcessoTenant, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const [x] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(templateDocumento).where(eq(templateDocumento.id, id)),
  );
  return x ?? null;
}

/** Renomeia ou troca o destino do template. */
export async function editarTemplate(
  acesso: Acesso | null,
  id: string,
  dados: { nome: string; alvo: string },
): Promise<{ ok: true } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "editar");
  if ("erro" in a) return a;
  const p = DadosDoTemplate.pick({ nome: true, alvo: true }).safeParse(dados);
  if (!p.success)
    return {
      erro: p.error.issues[0].message.startsWith("templates.")
        ? p.error.issues[0].message
        : "templates.erros.dadosInvalidos",
    };
  const x = await linha(a, id);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  if (!aceitaCpf(p.data.alvo) && (await modeloTemTagDeCpf(x.chave)))
    return { erro: "templates.erros.cpfForaDeContrato" };
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(templateDocumento)
      .set({ nome: p.data.nome, alvo: p.data.alvo, atualizadoEm: new Date() })
      .where(eq(templateDocumento.id, id)),
  );
  await auditar(a, "template.editado", "template", id, { alvo: p.data.alvo });
  return { ok: true };
}

export async function excluirTemplate(
  acesso: Acesso | null,
  id: string,
): Promise<{ ok: true } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "excluir");
  if ("erro" in a) return a;
  const x = await linha(a, id);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  await comTenant(a.tenant.id, (tx) => tx.delete(templateDocumento).where(eq(templateDocumento.id, id)));
  await apagarArquivo(x.chave).catch(() => undefined);
  await auditar(a, "template.excluido", "template", id, { alvo: x.alvo });
  return { ok: true };
}

/** Link temporário para baixar o modelo (auditado). */
export async function linkDoTemplate(
  acesso: Acesso | null,
  id: string,
): Promise<{ url: string } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "ver");
  if ("erro" in a) return a;
  const x = await linha(a, id);
  if (!x) return { erro: "templates.erros.templateInexistente" };
  await auditar(a, "template.baixado", "template", id);
  return { url: await gerarLinkDeDownload(x.chave, x.nomeArquivo) };
}

/**
 * Aviso antes de gerar: o template tem tag de CPF e quem gera não pode ver
 * dado sensível, então o CPF sairá em branco (ADR-0007, adendo de 2026-12-02).
 */
export async function avisosDaGeracao(
  acesso: Acesso | null,
  templateId: string,
): Promise<{ cpfEmBranco: boolean } | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("templatesDocx")) return desligada;
  const t = await linha(a, templateId);
  if (!t) return { erro: "templates.erros.templateInexistente" };
  if (!aceitaCpf(t.alvo)) return { cpfEmBranco: false };
  const comCpf = await modeloTemTagDeCpf(t.chave);
  return { cpfEmBranco: comCpf && !(await podeVerDadoSensivel(a)) };
}

// --- Gerar o documento -----------------------------------------------------------------------

export type FormatoGerado = "docx" | "pdf";

export type DocumentoGerado =
  | {
      alvo: "negocio";
      dealId: string;
      versaoId: string;
      nomeArquivo: string;
      formato: FormatoGerado;
      /** Cita clientes de uma anonimização: espera a decisão de quem gerou no data room. */
      anonimizacao: boolean;
    }
  | {
      alvo: "oferta";
      dealId: string;
      ofertaId: string;
      versaoId: string;
      nomeArquivo: string;
      formato: FormatoGerado;
      anonimizacao: boolean;
    }
  | {
      alvo: "contrato";
      contratoId: string;
      arquivoId: string;
      nomeArquivo: string;
      formato: FormatoGerado;
      /** O template tem CPF e quem gerou não pode ver dado sensível: o CPF saiu em branco. */
      cpfEmBranco: boolean;
      /** Arquivo com CPF: acesso restrito a quem gerou. */
      restrito: boolean;
    }
  | {
      alvo: "material";
      dealId: string;
      ebookVersaoId: string;
      numero: number;
      nomeArquivo: string;
      formato: FormatoGerado;
    };

/** Dados do registro do destino (negócio, contrato, oferta ou material) que a pessoa vê. */
async function dadosDoRegistro(
  a: AcessoTenant,
  alvo: AlvoDoTemplate,
  id: string,
  material?: Omit<OpcoesDoMaterial, "material">,
  comCpf = false,
) {
  if (alvo === "negocio") return dadosDoNegocio(a, id);
  if (alvo === "contrato") return dadosDoContrato(a, id, { comCpf });
  // Materiais: o registro é o negócio (a versão e a identidade vêm da tela do material).
  if (ehMaterial(alvo)) return dadosDoMaterial(a, id, { ...material, material: alvo });
  const o = await acessoDaOferta(a, id);
  return o ? dadosDoNegocio(a, o.dealId, { ofertaId: id }) : null;
}

const paraNome = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 60);

export type OpcoesDeGeracao = {
  etapaId?: string | null;
  /** Destino Negócio: título do documento no data room (padrão: nome do template). */
  titulo?: string;
  campos?: Record<string, string>;
  /**
   * "pdf": gera o Word pelo template, converte em PDF pelo servidor de edição
   * e grava só o PDF (sem edição); "docx" (padrão): grava o Word, para
   * conferir e editar no navegador e converter em PDF depois. Materiais
   * sempre gravam o PDF como versão; com "docx", o Word fica ligado à versão
   * para editar e gerar o PDF de novo.
   */
  formato?: FormatoGerado;
  /** Material: identidade, valuation e observações da nova versão. */
  material?: { identidade?: string; incluiValuation?: boolean; observacoes?: string };
  /** Conversão em PDF (trocada nos testes). */
  converter?: Conversor;
};

/**
 * Gera o documento do template com os dados do registro (só o que quem gera
 * vê) e grava: negócio e oferta no data room (oferta com o acesso dela e
 * ligada a ela), contrato nos arquivos do contrato, material como nova
 * versão do e-book ou OnePager (PDF no data room).
 */
export async function gerarDoTemplate(
  acesso: Acesso | null,
  templateId: string,
  alvoId: string,
  opcoes: OpcoesDeGeracao = {},
): Promise<DocumentoGerado | ErroDeServico> {
  const a = exigirTenant(acesso);
  if (!estaLigada("templatesDocx")) return desligada;
  const t = await linha(a, templateId);
  if (!t) return { erro: "templates.erros.templateInexistente" };
  const material = ehMaterial(t.alvo);
  const formato: FormatoGerado = opcoes.formato === "pdf" ? "pdf" : "docx";
  // Sem servidor de edição não há PDF (nem materiais, que são PDF).
  if ((formato === "pdf" || material) && !editorDocxLigado())
    return { erro: material ? "templates.erros.materialSemEditor" : "templates.erros.pdfSemEditorParaGerar" };
  const chaveDoAlvo = material ? "negocio" : t.alvo;
  if (!z.uuid().safeParse(alvoId).success) return { erro: `templates.erros.${chaveDoAlvo}Obrigatorio` };
  const proxima = material ? await proximaVersaoDoMaterial(a, alvoId, t.alvo as MaterialDeTemplate) : null;
  const modelo = await lerArquivo(t.chave);
  if (!modelo) return { erro: "templates.erros.arquivoIndisponivel" };
  // CPF (ADR-0007, adendo de 2026-12-02): só em contrato; fora dele o modelo é recusado.
  const tagsDoArquivo = tagsDoModelo(modelo);
  const comCpf = !("erro" in tagsDoArquivo) && temTagDeCpf(tagsDoArquivo);
  if (comCpf && !aceitaCpf(t.alvo)) return { erro: "templates.erros.cpfForaDeContrato" };
  const registro = await dadosDoRegistro(
    a,
    t.alvo,
    alvoId,
    {
      numero: proxima,
      identidade: opcoes.material?.identidade,
      incluiValuation: opcoes.material?.incluiValuation,
    },
    comCpf,
  );
  if (!registro) return { erro: `templates.erros.${chaveDoAlvo}Obrigatorio` };
  if ("podeEditar" in registro && !registro.podeEditar) return semPermissao;
  const cpfDePessoas: string[] = "cpfDePessoas" in registro ? (registro.cpfDePessoas as string[]) : [];
  const campos = Object.fromEntries(
    Object.entries(opcoes.campos ?? {})
      .filter(([k, v]) => nomeLivreValido(k) && typeof v === "string")
      .map(([k, v]) => [k, v.slice(0, 1000)]),
  );
  const docx = preencherModelo(modelo, { ...registro.dados, livre: valoresLivres(t.camposLivres, campos) });
  if ("erro" in docx) return erroDoModelo(docx);
  // O CPF foi escrito no documento: cada pessoa vai para a auditoria (sem o valor).
  for (const pessoaId of cpfDePessoas)
    await auditar(a, "pessoa.dados_sensiveis.vistos", "pessoa", pessoaId, {
      templateId: t.id,
      contratoId: alvoId,
    });
  const base = `${paraNome(t.nome) || "documento"}-${paraNome(registro.titulo) || "gerado"}`;
  let conteudo = docx;
  let pdf: Uint8Array | null = null;
  if (formato === "pdf" || material) {
    const r = await (opcoes.converter ?? converterDocxEmPdf)(a.tenant.id, docx, `${base}.docx`);
    if ("erro" in r) return r;
    pdf = r;
    if (formato === "pdf" || material) conteudo = r;
  }
  const nomeArquivo = `${base}.${formato === "pdf" || material ? "pdf" : "docx"}`;
  const tipo = formato === "pdf" || material ? "application/pdf" : TIPO_DOCX;
  const tr = await tradutor();
  const comentario = tr("templates.gerar.comentario", { nome: t.nome });
  if (material) {
    const m = t.alvo as MaterialDeTemplate;
    const r = await criarVersaoDoEbook(
      a,
      alvoId,
      {
        material: m,
        identidade: (opcoes.material?.identidade as never) ?? "tenant",
        incluiValuation: Boolean(opcoes.material?.incluiValuation),
        observacoes: opcoes.material?.observacoes ?? comentario,
      },
      { nome: nomeArquivo, conteudo: pdf! },
    );
    if ("erro" in r) return r;
    // Word: fica ligado à versão, para editar no navegador e gerar o PDF de novo.
    if (formato === "docx") await guardarWordDaVersao(a, r.id, docx);
    await auditar(a, "template.gerado", "deal", alvoId, {
      templateId: t.id,
      material: m,
      ebookVersaoId: r.id,
      formato,
    });
    return { alvo: "material", dealId: alvoId, ebookVersaoId: r.id, numero: r.numero, nomeArquivo, formato };
  }
  if (t.alvo === "negocio") {
    const r = await gravarDocumentoNoDataRoom(a, alvoId, {
      titulo: opcoes.titulo?.trim() || t.nome,
      etapaId: opcoes.etapaId ?? null,
      nomeArquivo,
      conteudo,
      tipo,
      comentario,
      templateOrigem: { id: t.id, nome: t.nome },
    });
    if ("erro" in r) return r;
    await auditar(a, "template.gerado", "deal", alvoId, { templateId: t.id, versaoId: r.versaoId, formato });
    return {
      alvo: "negocio",
      dealId: alvoId,
      versaoId: r.versaoId,
      nomeArquivo,
      formato,
      anonimizacao: r.anonimizacao,
    };
  }
  if (t.alvo === "oferta") {
    // Mesmo sigilo da oferta: a lista de acesso da versão é a da oferta.
    const o = await acessoDaOferta(a, alvoId);
    if (!o) return { erro: "templates.erros.ofertaObrigatorio" };
    const r = await gravarDocumentoNoDataRoom(a, o.dealId, {
      titulo: `${t.nome} – ${o.compradora}`,
      etapaId: opcoes.etapaId ?? null,
      categoria: /oferta|proposta/i,
      nomeArquivo,
      conteudo,
      tipo,
      comentario,
      perfis: o.perfis,
      usuarios: o.usuarios,
      templateOrigem: { id: t.id, nome: t.nome },
    });
    if ("erro" in r) return r;
    const ligado = await ligarDocumentoAOferta(a, alvoId, r.versaoId);
    if ("erro" in ligado) return ligado;
    await auditar(a, "template.gerado", "deal", o.dealId, {
      templateId: t.id,
      versaoId: r.versaoId,
      ofertaId: alvoId,
      formato,
    });
    return {
      alvo: "oferta",
      dealId: o.dealId,
      ofertaId: alvoId,
      versaoId: r.versaoId,
      nomeArquivo,
      formato,
      anonimizacao: r.anonimizacao,
    };
  }
  const restrito = cpfDePessoas.length > 0;
  const inicio = await iniciarArquivoDoContrato(a, alvoId, {
    nomeArquivo,
    tamanho: conteudo.length,
    comentario,
    restrito,
  });
  if ("erro" in inicio) return inicio;
  await comTenant(a.tenant.id, (tx) =>
    tx
      .update(contratoArquivo)
      .set({ templateOrigemId: t.id, templateOrigemNome: t.nome.slice(0, 200) })
      .where(eq(contratoArquivo.id, inicio.arquivoId)),
  );
  await gravarArquivo(chaveDoArquivo(a.tenant.id, "contratos", alvoId, inicio.arquivoId), conteudo, tipo);
  const fim = await concluirArquivoDoContrato(a, inicio.arquivoId);
  if ("erro" in fim) return fim;
  await auditar(a, "template.gerado", "contrato", alvoId, {
    templateId: t.id,
    arquivoId: inicio.arquivoId,
    formato,
    cpfPreenchidos: cpfDePessoas.length,
  });
  return {
    alvo: "contrato",
    contratoId: alvoId,
    arquivoId: inicio.arquivoId,
    nomeArquivo,
    formato,
    cpfEmBranco: comCpf && !(await podeVerDadoSensivel(a)),
    restrito,
  };
}

/** O que a pessoa pode fazer com templates nas telas (criar a partir de documentos; editor de Word ligado). */
export async function configuracaoDeTemplates(
  acesso: Acesso | null,
): Promise<{ ligado: boolean; podeCriar: boolean; editorDocx: boolean }> {
  const a = exigirTenant(acesso);
  const ligado = estaLigada("templatesDocx");
  return {
    ligado,
    podeCriar: ligado && (await pode(a, "cadastros", "criar")),
    editorDocx: editorDocxLigado(),
  };
}

// --- Transformar em template um documento já enviado (2026-11-30) --------------------------------

export type OrigemDoTemplate =
  | { tipo: "versao"; id: string }
  | { tipo: "contrato"; id: string }
  | { tipo: "oferta"; id: string }
  | { tipo: "material"; id: string };

/**
 * Arquivo de um documento já enviado numa tela (versão do data room, arquivo
 * do contrato, arquivo da oferta, versão do material), para abrir o fluxo de
 * criação de template com ele: quem cadastra templates e pode baixar o
 * documento. Auditado como download. Devolve o destino sugerido.
 */
export async function arquivoParaTemplate(
  acesso: Acesso | null,
  origem: OrigemDoTemplate,
): Promise<{ nome: string; conteudo: string; alvo: AlvoDoTemplate } | ErroDeServico> {
  if (!estaLigada("templatesDocx")) return desligada;
  const a = await permitido(acesso, "criar");
  if ("erro" in a) return a;
  const naoAchou = { erro: "templates.erros.origemIndisponivel" } as const;
  if (!z.uuid().safeParse(origem.id).success) return naoAchou;
  let chave: string | null = null;
  let nome = "";
  let alvo: AlvoDoTemplate = "negocio";
  if (origem.tipo === "versao") {
    const x = await versaoAcessivel(a, origem.id);
    if (!x || x.v.situacao !== "disponivel" || !x.ctx.podeDoc(x.etapaId, "baixar")) return naoAchou;
    ({ chave, nomeArquivo: nome } = x.v);
    await auditar(a, "documento.baixado", "deal", x.dealId, {
      documentoId: x.v.documentoId,
      versao: x.v.numero,
    });
  } else if (origem.tipo === "contrato") {
    const [x] = await comTenant(a.tenant.id, (tx) =>
      tx.select().from(contratoArquivo).where(eq(contratoArquivo.id, origem.id)),
    );
    const c = x ? await obterContrato(a, x.contratoId).catch(() => null) : null;
    if (!x || !c || !c.podeBaixar || x.situacao !== "disponivel" || !arquivoLiberadoPara(a, x))
      return naoAchou;
    ({ chave, nomeArquivo: nome } = x);
    alvo = "contrato";
    await auditar(a, "contrato.arquivo_baixado", "contrato", x.contratoId, {
      arquivoId: x.id,
      numero: x.numero,
    });
  } else if (origem.tipo === "oferta") {
    const [x] = await comTenant(a.tenant.id, (tx) =>
      tx.select().from(ofertaArquivo).where(eq(ofertaArquivo.id, origem.id)),
    );
    const o = x ? await acessoDaOferta(a, x.ofertaId) : null;
    if (!x || !o || x.situacao !== "disponivel") return naoAchou;
    ({ chave, nomeArquivo: nome } = x);
    alvo = "oferta";
    await auditar(a, "oferta.arquivo_baixado", "deal", o.dealId, { ofertaId: x.ofertaId, arquivoId: x.id });
  } else {
    const r = await versaoVisivel(a, origem.id);
    if (!r || !r.ctx.vendedor || !r.v.documentoVersaoId) return naoAchou;
    const x = await versaoAcessivel(a, r.v.documentoVersaoId);
    if (!x || x.v.situacao !== "disponivel") return naoAchou;
    ({ chave, nomeArquivo: nome } = x.v);
    alvo = r.v.material;
    await auditar(a, "documento.baixado", "deal", x.dealId, {
      documentoId: x.v.documentoId,
      versao: x.v.numero,
    });
  }
  const conteudo = chave ? await lerArquivo(chave) : null;
  if (!conteudo) return naoAchou;
  if (conteudo.length > TAMANHO_MAXIMO_TEMPLATE) return { erro: "templates.erros.grande" };
  return { nome, conteudo: Buffer.from(conteudo).toString("base64"), alvo };
}

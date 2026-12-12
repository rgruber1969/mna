import { and, asc, eq, inArray } from "drizzle-orm";
import { tradutor } from "@/i18n/servidor";
import { formatarCep, formatarCnpj, formatarCpf } from "@/config/documentos";
import { nomeDoEstado } from "@/config/estados";
import {
  formatarPercentual,
  formatarReais,
  inteiroPorExtenso,
  percentualPorExtenso,
  reaisPorExtenso,
  unirComE,
} from "@/config/extenso";
import {
  CATALOGO,
  LISTAS_QUE_REVELAM_A_VENDEDORA,
  LISTAS_SO_DO_NEGOCIO,
  TAGS_QUE_REVELAM_A_VENDEDORA,
  codigoDaTag,
  codigoDoCampo,
  ehTeaser,
  type AlvoDoTemplate,
  type CampoLivre,
  type MaterialDeTemplate,
} from "@/config/templates";
import { comTenant } from "@/server/db/cliente";
import {
  dealEmpresa,
  empresa,
  papelEmpresa,
  pessoa,
  tipoVinculo,
  vinculoPessoaEmpresa,
} from "@/server/db/esquema";
import { variantes, type DadosDoTemplate, type ValorConhecido } from "@/server/templates/motor";
import type { AcessoTenant } from "./acesso";
import { listarContratos, obterContrato } from "./contratos";
import { etapasDoNegocio } from "./etapas";
import { andamentoDoNegocio } from "./negocios-andamento";
import { obterNegocio } from "./negocios";
import { condicoesDaOferta, ofertasDoNegocio, type TermosDaOferta } from "./ofertas";
import { descriptografar } from "./cripto/cripto";
import { pode } from "./permissoes/verificador";
import { valuationsDoNegocio } from "./valuations";

/**
 * Dados dos templates de documentos (ADR-0027): monta, com os serviços de
 * sempre e as permissões de quem gera, os valores de cada tag do catálogo
 * (`src/config/templates.ts`). O que a pessoa não pode ver fica vazio:
 * vendedoras e nome interno só para quem vê o lado vendedor; condições só
 * de oferta que ela vê (nunca a de outra compradora); endereços, sócios,
 * cargos e e-mails só com "Empresas × ver". RG nunca entra. CPF nos destinos
 * Contrato, Negócio e Oferta (nunca nos materiais), só com a permissão de ver
 * dado sensível (ADR-0007, adendos de 2026-12-02 e 2026-12-12); sem ela o
 * campo fica em branco.
 */

type Linha = Record<string, string>;
type Registro = { titulo: string; dados: DadosDoTemplate };
/**
 * Pessoa cujo CPF foi preenchido (nunca o valor): a lista e a posição dela
 * nos dados, para a auditoria de quem gera e para reconhecer a pessoa na
 * revisão de um modelo.
 */
export type PessoaComCpf = { pessoaId: string; lista: string; indice: number };
type ComCpf = { cpfDePessoas: PessoaComCpf[] };

/** CPF decifrado (formatado) de cada pessoa que tem CPF, por id. Só para quem vê dado sensível. */
async function cpfsDasPessoas(a: AcessoTenant, ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return new Map();
  const linhas = await comTenant(a.tenant.id, (tx) =>
    tx
      .select({ id: pessoa.id, cpfCifrado: pessoa.cpfCifrado })
      .from(pessoa)
      .where(inArray(pessoa.id, unicos)),
  );
  const saida = new Map<string, string>();
  for (const l of linhas)
    if (l.cpfCifrado) saida.set(l.id, formatarCpf(await descriptografar(a.tenant.id, l.cpfCifrado)));
  return saida;
}

/** Pessoas com CPF preenchido em cada lista (posição pelo índice do item). */
function pessoasComCpf(listas: Record<string, { pessoaId: string; cpf: string }[]>): PessoaComCpf[] {
  return Object.entries(listas).flatMap(([lista, itens]) =>
    itens.flatMap((x, indice) => (x.cpf ? [{ pessoaId: x.pessoaId, lista, indice }] : [])),
  );
}
/** Tira o id da pessoa do item (não vai para os dados do documento). */
const semId = <T extends { pessoaId: string }>(x: T): Omit<T, "pessoaId"> => {
  const resto: Partial<T> = { ...x };
  delete resto.pessoaId;
  return resto as Omit<T, "pessoaId">;
};

const br = (d: string | null | undefined) => (d ? d.split("-").reverse().join("/") : "");
const cnpj = (v: string | null | undefined) => (v ? formatarCnpj(v) : "");
const num = (v: string | null | undefined) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const reaisEExtenso = (campo: string, v: string | number | null | undefined): Linha => {
  const n = typeof v === "number" ? v : num(v ?? null);
  return n === null
    ? { [campo]: "", [`${campo}Extenso`]: "" }
    : { [campo]: formatarReais(n), [`${campo}Extenso`]: reaisPorExtenso(n) };
};
const pctEExtenso = (campo: string, v: number | null): Linha =>
  v === null
    ? { [campo]: "", [`${campo}Extenso`]: "" }
    : { [campo]: formatarPercentual(v), [`${campo}Extenso`]: percentualPorExtenso(Number(v.toFixed(2))) };

function datasDeHoje(cidade: string) {
  const agora = new Date();
  const hojeExtenso = agora.toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  return {
    hoje: agora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
    hojeExtenso,
    localEData: cidade ? `${cidade}, ${hojeExtenso}` : hojeExtenso,
  };
}

type DadosDaEmpresa = Pick<
  typeof empresa.$inferSelect,
  "logradouro" | "numero" | "complemento" | "bairro" | "cidade" | "uf" | "cep"
>;

/** Endereço em campos e numa linha ("Rua X, 100, Sala 2, Centro, Cidade/UF, CEP 00000-000"). */
function endereco(e: DadosDaEmpresa | undefined, ver: boolean): Linha {
  if (!e || !ver)
    return {
      logradouro: "",
      numero: "",
      complemento: "",
      bairro: "",
      cidade: "",
      uf: "",
      estado: "",
      cep: "",
      cidadeUf: "",
      endereco: "",
    };
  const cidadeUf = [e.cidade, e.uf].filter(Boolean).join("/");
  const cep = e.cep ? formatarCep(e.cep) : "";
  return {
    logradouro: e.logradouro ?? "",
    numero: e.numero ?? "",
    complemento: e.complemento ?? "",
    bairro: e.bairro ?? "",
    cidade: e.cidade ?? "",
    uf: e.uf ?? "",
    estado: nomeDoEstado(e.uf),
    cep,
    cidadeUf,
    endereco: [e.logradouro, e.numero, e.complemento, e.bairro, cidadeUf, cep ? `CEP ${cep}` : ""]
      .filter(Boolean)
      .join(", "),
  };
}

async function empresasPorId(a: AcessoTenant, ids: string[]) {
  const linhas = ids.length
    ? await comTenant(a.tenant.id, (tx) => tx.select().from(empresa).where(inArray(empresa.id, ids)))
    : [];
  return new Map(linhas.map((e) => [e.id, e]));
}

/** Cidade e UF do escritório (empresa do próprio contratante). */
async function escritorio(a: AcessoTenant): Promise<Linha> {
  const [e] = await comTenant(a.tenant.id, (tx) =>
    tx.select().from(empresa).where(eq(empresa.doContratante, true)).limit(1),
  );
  return {
    nome: a.tenant.nomeExibido,
    cidade: e?.cidade ?? "",
    uf: e?.uf ?? "",
    cidadeUf: [e?.cidade, e?.uf].filter(Boolean).join("/"),
  };
}

const vazio = (campos: string[]): Linha => Object.fromEntries(campos.map((c) => [c, ""]));

// --- Negócio ---------------------------------------------------------------------------------

/** Tipos de vínculo que contam como sócios e representantes da vendedora (destinatários). */
const VINCULOS_DE_SOCIOS = new Set(["socio", "administrador", "representante-legal", "procurador"]);

/**
 * Dados do negócio para as tags. Com `ofertaId` (destino "oferta", adendo de
 * 2026-11-30), as condições, a compradora e as parcelas são as daquela oferta
 * (que a pessoa precisa ver), e entra o grupo `oferta`. Com `comCpf` (o
 * template tem tag de CPF; ADR-0007, adendo de 2026-12-12), o CPF dos sócios
 * e dos signatários é decifrado, só para quem pode ver dado sensível;
 * `cpfDePessoas` diz (sem valores) de quem ele foi preenchido.
 */
export async function dadosDoNegocio(
  a: AcessoTenant,
  id: string,
  opcoes: { ofertaId?: string; comCpf?: boolean } = {},
): Promise<(Registro & ComCpf) | null> {
  const n = await obterNegocio(a, id).catch(() => null);
  if (!n) return null;
  const tr = await tradutor();
  const verEmpresas = a.administrador || (await pode(a, "empresas", "ver"));
  const verCpf = opcoes.comCpf ? await podeVerDadoSensivel(a) : false;
  const [papeis, etapas, andamento, condicoes, ofertas, valuations, contratos, esc] = await Promise.all([
    n.empresas.length
      ? comTenant(a.tenant.id, (tx) =>
          tx
            .select({ id: dealEmpresa.id, padrao: papelEmpresa.padrao })
            .from(dealEmpresa)
            .innerJoin(papelEmpresa, eq(papelEmpresa.id, dealEmpresa.papelId))
            .where(
              inArray(
                dealEmpresa.id,
                n.empresas.map((e) => e.id),
              ),
            ),
        )
      : [],
    etapasDoNegocio(a, id).catch(() => null),
    andamentoDoNegocio(a, id).catch(() => null),
    condicoesDaOferta(a, id).catch(() => null),
    ofertasDoNegocio(a, id).catch(() => null),
    valuationsDoNegocio(a, id).catch(() => []),
    listarContratos(a, { dealId: id }).catch(() => []),
    escritorio(a),
  ]);
  const padraoDe = new Map(papeis.map((p) => [p.id, p.padrao]));
  const dados = await empresasPorId(a, [...new Set(n.empresas.map((e) => e.empresaId))]);
  const unicas = <T extends { empresaId: string }>(xs: T[]) =>
    xs.filter((x, i) => xs.findIndex((y) => y.empresaId === x.empresaId) === i);
  const ehVendedora = (e: (typeof n.empresas)[number]) =>
    padraoDe.get(e.id) === "vendedora" || (!padraoDe.get(e.id) && /^vendedora/i.test(e.papel));
  const ehCompradora = (e: (typeof n.empresas)[number]) =>
    padraoDe.get(e.id) === "compradora" || (e.situacaoFunil !== null && e.lado === "comprador");
  const vendedorasDoNegocio = unicas(n.empresas.filter(ehVendedora));
  const compradorasDoNegocio = unicas(
    n.empresas.filter((e) => ehCompradora(e) && e.situacaoFunil !== "descartada"),
  );
  const naLista = (e: { empresaId: string; nome: string; cnpj: string | null }) => {
    const d = dados.get(e.empresaId);
    return {
      nome: e.nome,
      nomeFantasia: d?.nomeFantasia ?? "",
      cnpj: cnpj(e.cnpj),
      ...endereco(d, verEmpresas),
    };
  };
  const vendedoras = vendedorasDoNegocio.map(naLista);
  const compradoras = compradorasDoNegocio.map(naLista);
  // Compradora escolhida: a "Escolhida" no funil, a da oferta aceita ou a única que a pessoa vê.
  // Destino oferta: a oferta pedida, entre as que a pessoa vê.
  const daOferta = opcoes.ofertaId ? ofertas?.ofertas.find((o) => o.id === opcoes.ofertaId) : undefined;
  if (opcoes.ofertaId && !daOferta) return null;
  const escolhida = daOferta
    ? (compradorasDoNegocio.find((e) => e.empresaId === daOferta.compradoraId) ??
      n.empresas.find((e) => e.empresaId === daOferta.compradoraId))
    : (compradorasDoNegocio.find((e) => e.situacaoFunil === "escolhida") ??
      compradorasDoNegocio.find((e) => e.empresaId === condicoes?.condicoes.compradoraId) ??
      (compradorasDoNegocio.length === 1 ? compradorasDoNegocio[0] : undefined));
  const comoEmpresa = (e: (typeof n.empresas)[number] | undefined): Linha =>
    e
      ? {
          razaoSocial: e.nome,
          nomeFantasia: dados.get(e.empresaId)?.nomeFantasia ?? "",
          cnpj: cnpj(e.cnpj),
          ...endereco(dados.get(e.empresaId), verEmpresas),
        }
      : { razaoSocial: "", nomeFantasia: "", cnpj: "", ...endereco(undefined, false) };

  // Pessoas: e-mail e cargo (vínculo com a empresa), sócios e representantes da vendedora.
  const pessoaIds = [...new Set(n.participantes.map((p) => p.pessoaId))];
  const vendedoraIds = vendedorasDoNegocio.map((e) => e.empresaId);
  // Sócios: das vendedoras e da compradora escolhida (ou a da oferta).
  const sociosIds = [...vendedoraIds, ...(escolhida ? [escolhida.empresaId] : [])];
  const [emails, vinculos, socios] = verEmpresas
    ? await comTenant(a.tenant.id, (tx) =>
        Promise.all([
          pessoaIds.length
            ? tx
                .select({
                  id: pessoa.id,
                  email: pessoa.email,
                  logradouro: pessoa.logradouro,
                  numero: pessoa.numero,
                  complemento: pessoa.complemento,
                  bairro: pessoa.bairro,
                  cidade: pessoa.cidade,
                  uf: pessoa.uf,
                  cep: pessoa.cep,
                })
                .from(pessoa)
                .where(inArray(pessoa.id, pessoaIds))
            : [],
          pessoaIds.length
            ? tx
                .select({
                  pessoaId: vinculoPessoaEmpresa.pessoaId,
                  cargo: vinculoPessoaEmpresa.cargo,
                  tipo: tipoVinculo.nome,
                  empresa: empresa.razaoSocial,
                })
                .from(vinculoPessoaEmpresa)
                .innerJoin(tipoVinculo, eq(tipoVinculo.id, vinculoPessoaEmpresa.tipoId))
                .innerJoin(empresa, eq(empresa.id, vinculoPessoaEmpresa.empresaId))
                .where(inArray(vinculoPessoaEmpresa.pessoaId, pessoaIds))
            : [],
          sociosIds.length
            ? tx
                .select({
                  empresaId: vinculoPessoaEmpresa.empresaId,
                  pessoaId: pessoa.id,
                  nome: pessoa.nome,
                  email: pessoa.email,
                  logradouro: pessoa.logradouro,
                  numero: pessoa.numero,
                  complemento: pessoa.complemento,
                  bairro: pessoa.bairro,
                  cidade: pessoa.cidade,
                  uf: pessoa.uf,
                  cep: pessoa.cep,
                  cargo: vinculoPessoaEmpresa.cargo,
                  tipo: tipoVinculo.nome,
                  padrao: tipoVinculo.padrao,
                  empresa: empresa.razaoSocial,
                })
                .from(vinculoPessoaEmpresa)
                .innerJoin(pessoa, eq(pessoa.id, vinculoPessoaEmpresa.pessoaId))
                .innerJoin(tipoVinculo, eq(tipoVinculo.id, vinculoPessoaEmpresa.tipoId))
                .innerJoin(empresa, eq(empresa.id, vinculoPessoaEmpresa.empresaId))
                .where(and(inArray(vinculoPessoaEmpresa.empresaId, sociosIds)))
            : [],
        ]),
      )
    : [[], [], []];
  // CPF (só com a permissão): sócios da vendedora e participantes (signatários).
  const cpfs = verCpf
    ? await cpfsDasPessoas(a, [...socios.map((x) => x.pessoaId), ...pessoaIds])
    : new Map<string, string>();
  const emailDe = new Map(emails.map((e) => [e.id, e.email ?? ""]));
  const enderecoDe = new Map(emails.map((e) => [e.id, endereco(e, verEmpresas)]));
  const semEndereco = endereco(undefined, false);
  const cargoDe = (pessoaId: string, empresaNome: string | null) => {
    const vs = vinculos.filter((v) => v.pessoaId === pessoaId);
    const v = vs.find((x) => x.empresa === empresaNome) ?? vs[0];
    return v ? v.cargo || v.tipo : "";
  };
  const signatarios = (lado: "vendedor" | "comprador") =>
    n.participantes
      .filter((p) => p.lado === lado)
      .map((p) => ({
        pessoaId: p.pessoaId,
        cpf: cpfs.get(p.pessoaId) ?? "",
        nome: p.nome,
        cargo: cargoDe(p.pessoaId, p.empresa),
        email: emailDe.get(p.pessoaId) ?? "",
        empresa: p.empresa ?? "",
        perfil: p.perfil ?? "",
        ...(enderecoDe.get(p.pessoaId) ?? semEndereco),
      }));

  // Preço e estrutura: condições da oferta escolhida (só para quem vê aquela oferta).
  const c = daOferta ?? condicoes?.condicoes;
  const base = num(c?.enterpriseValue) ?? num(c?.equityValue);
  const pctDe = (v: number | null) => (v !== null && base ? (v / base) * 100 : null);
  const vista = num(c?.parcelaVista);
  const parcelas = (c?.parcelas ?? []).map((p, i) => {
    const valor = num(p.valor);
    return {
      numero: String(i + 1),
      ...reaisEExtenso("valor", valor),
      ...pctEExtenso("percentual", pctDe(valor)),
      prazo: p.meses ? tr("templates.dados.mesesAposClosing", { n: p.meses }) : br(p.data),
      meses: p.meses ? String(p.meses) : "",
      data: br(p.data),
    };
  });
  const parcelado = (c?.parcelas ?? []).reduce((s, p) => s + (num(p.valor) ?? 0), 0);
  const earnout = num(c?.earnoutValor);
  const oferta =
    daOferta ?? (condicoes?.ofertaId ? ofertas?.ofertas.find((o) => o.id === condicoes.ofertaId) : undefined);
  const condicoesDados: Linha = c
    ? {
        compradora: c.compradora,
        instrumento: tr(`ofertas.instrumentos.${c.instrumento}`),
        data: br(c.data),
        validade: br(oferta?.validade),
        ...reaisEExtenso("valuation", c.enterpriseValue),
        ...reaisEExtenso("equity", c.equityValue),
        ...reaisEExtenso("vista", vista),
        ...pctEExtenso("vistaPercentual", pctDe(vista)),
        quantidadeParcelas: String(c.parcelas.length),
        ...reaisEExtenso("parcelado", c.parcelas.length ? parcelado : null),
        ...pctEExtenso("parceladoPercentual", c.parcelas.length ? pctDe(parcelado) : null),
        correcao: c.correcaoParcelas ?? "",
        retencao: c.retencao ?? "",
        ...reaisEExtenso("retencaoValor", c.retencaoValor),
        earnout: c.earnout ?? "",
        ...reaisEExtenso("earnoutValor", earnout),
        ...pctEExtenso("earnoutPercentual", pctDe(earnout)),
        condicoesPrecedentes: c.condicoesPrecedentes ?? "",
        garantiasCompradora: c.garantiasCompradora ?? "",
        garantiasVendedora: c.garantiasVendedora ?? "",
        transicao: c.condicoesTransicao ?? "",
        exclusividade: c.exclusividade ?? "",
        naoConcorrencia: c.naoConcorrencia ?? "",
        observacoes: c.observacoes ?? "",
        ...termosParaDados(c.termos, tr),
      }
    : {};

  const sociosDe = (ids: string[]) =>
    socios
      .filter((x) => ids.includes(x.empresaId) && (x.padrao === null || VINCULOS_DE_SOCIOS.has(x.padrao)))
      .map((x) => ({
        pessoaId: x.pessoaId,
        cpf: cpfs.get(x.pessoaId) ?? "",
        nome: x.nome,
        email: x.email ?? "",
        cargo: x.cargo || x.tipo,
        empresa: x.empresa,
        ...endereco(x, verEmpresas),
      }));
  const listaDeSocios = sociosDe(vendedoraIds);
  const sociosDaCompradora = escolhida ? sociosDe([escolhida.empresaId]) : [];
  const v = valuations[0];
  const exc = andamento?.exclusividade;
  const dias = exc ? Math.round((Date.parse(exc.fim) - Date.parse(exc.inicio)) / 86_400_000) : null;
  const fins = (etapas?.etapas ?? []).map((e) => e.fimPrevisto).filter((x): x is string => Boolean(x));
  // Aquisição total: 100%; operação com percentual: o do negócio; as demais, vazio.
  const percentual = n.tipoComPercentual ? num(n.percentual) : n.tipo && /total/i.test(n.tipo) ? 100 : null;
  const verVendedora = n.podeVerVendedora;
  const doVendedor = signatarios("vendedor");
  const doComprador = signatarios("comprador");

  return {
    titulo: n.codinome,
    cpfDePessoas: pessoasComCpf({
      socios: listaDeSocios,
      sociosCompradora: sociosDaCompradora,
      signatariosVendedor: doVendedor,
      signatariosComprador: doComprador,
    }),
    dados: {
      negocio: {
        numero: String(n.numero),
        codinome: n.codinome,
        nome: n.nome,
        nomeInterno: verVendedora ? (n.nomeInterno ?? "") : "",
        descricao: verVendedora ? (n.descricao ?? "") : "",
        tipo: n.tipo ?? "",
        situacao: tr(`negocios.situacoes.${n.situacao}`),
        etapaAtual: etapas?.principal?.nome ?? "",
        grupo: verVendedora ? (n.grupo ?? "") : "",
        ...reaisEExtenso("valorEstimado", n.valorEstimado),
        ...pctEExtenso("percentual", percentual),
        previsaoFechamento: br(n.previsaoFechamento),
        dataInicio: br(n.dataInicio),
        vendedoras: vendedoras.map((x) => x.nome).join("; "),
        vendedorasNomes: unirComE(vendedoras.map((x) => x.nome)),
        vendedorasComCnpj: unirComE(
          vendedoras.map((x) =>
            x.cnpj ? tr("templates.dados.comCnpj", { nome: x.nome, cnpj: x.cnpj }) : x.nome,
          ),
          "; ",
        ),
        compradoras: compradoras.map((x) => x.nome).join("; "),
        destinatarios: unirComE(listaDeSocios.map((x) => (x.email ? `${x.nome} (${x.email})` : x.nome))),
      },
      compradora: comoEmpresa(escolhida),
      vendedora: comoEmpresa(vendedorasDoNegocio[0]),
      condicoes: {
        ...vazio(
          CATALOGO.negocio.tags.filter((t) => t.tag.startsWith("condicoes.")).map((t) => t.tag.slice(10)),
        ),
        ...condicoesDados,
      },
      valuation: v
        ? {
            titulo: v.titulo,
            ...reaisEExtenso("ponderado", v.ponderado),
            ...reaisEExtenso("minimo", v.faixa.minimo),
            ...reaisEExtenso("maximo", v.faixa.maximo),
          }
        : {},
      prazos: {
        exclusividadeCompradora: exc?.compradora ?? "",
        exclusividadeInicio: br(exc?.inicio),
        exclusividadeFim: br(exc?.fim),
        exclusividadeDias: dias === null ? "" : String(dias),
        exclusividadeDiasExtenso: dias === null ? "" : inteiroPorExtenso(dias),
        prazoEstimado: br(fins.sort().pop()),
      },
      escritorio: esc,
      data: datasDeHoje(esc.cidade),
      vendedoras,
      compradoras,
      socios: listaDeSocios.map(semId),
      sociosCompradora: sociosDaCompradora.map(semId),
      parcelas,
      signatariosVendedor: doVendedor.map(semId),
      signatariosComprador: doComprador.map(semId),
      assessores: unicas(n.empresas.filter((e) => !ehVendedora(e) && !ehCompradora(e))).map((e) => ({
        nome: e.nome,
        papel: e.papel,
        lado: e.lado ? tr(`templates.lados.${e.lado}`) : "",
        cnpj: cnpj(e.cnpj),
      })),
      contratos: contratos.map((x) => ({
        titulo: x.titulo,
        tipo: tr(`contratos.tipos.${x.tipo}`),
        vigencia: [br(x.inicio), br(x.fim)].filter(Boolean).join(" a "),
      })),
      coordenadores: n.participantes
        .filter((p) => p.coordenador)
        .map((p) => ({ nome: p.nome, email: emailDe.get(p.pessoaId) ?? "" })),
      testemunhas: (c?.termos?.testemunhas ?? []).map((w) => ({ nome: w.nome, email: w.email ?? "" })),
      ...(daOferta
        ? {
            oferta: {
              rodada: String(daOferta.rodada),
              data: br(daOferta.data),
              dataExtenso: dataPorExtenso(daOferta.data),
              instrumento: tr(`ofertas.instrumentos.${daOferta.instrumento}`),
              compradora: daOferta.compradora,
            },
          }
        : {}),
    },
  };
}

/** "2026-03-31" → "31 de março de 2026". */
function dataPorExtenso(iso: string | null | undefined): string {
  if (!iso) return "";
  const [ano, mes, dia] = iso.split("-").map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia, 12)).toLocaleDateString("pt-BR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Termos da carta (2026-11-30) para as tags: números com extenso e o texto da carta ("90 (noventa) dias"). */
function termosParaDados(
  t: TermosDaOferta | undefined,
  tr: (k: string, p?: Record<string, string | number>) => string,
): Linha {
  const x = t ?? {};
  const saida: Linha = {};
  const prazo = (campo: keyof TermosDaOferta, unidade: "dias" | "meses" | "anos") => {
    const n = x[campo] as number | null | undefined;
    saida[campo] = n ? String(n) : "";
    saida[`${campo}Extenso`] = n ? inteiroPorExtenso(n) : "";
    saida[`${campo}Texto`] = n
      ? `${n} (${inteiroPorExtenso(n)}) ${tr(`templates.dados.${unidade}`, { n })}`
      : "";
  };
  prazo("negociacaoDias", "dias");
  prazo("renovacaoDias", "dias");
  prazo("validadeDias", "dias");
  prazo("exclusividadeDias", "dias");
  prazo("confidencialidadeAnos", "anos");
  prazo("retencaoMeses", "meses");
  prazo("earnoutMeses", "meses");
  saida.dataAlvo = br(x.dataAlvo);
  saida.dataAlvoExtenso = dataPorExtenso(x.dataAlvo);
  for (const k of [
    "prazoClosing",
    "naoConcorrenciaPrazo",
    "naoConcorrenciaLimite",
    "retencaoPrazo",
    "earnoutApuracao",
    "apelidoVendedoras",
    "apelidoCompradora",
  ] as const)
    saida[k] = x[k] ?? "";
  Object.assign(saida, reaisEExtenso("exclusividadeMulta", x.exclusividadeMulta));
  Object.assign(saida, reaisEExtenso("naoConcorrenciaMulta", x.naoConcorrenciaMulta));
  Object.assign(saida, pctEExtenso("exclusividadeMultaPercentual", num(x.exclusividadeMultaPercentual)));
  Object.assign(saida, pctEExtenso("naoConcorrenciaMultaPercentual", num(x.naoConcorrenciaMultaPercentual)));
  return saida;
}

// --- Contrato --------------------------------------------------------------------------------

/** Quem pode ver dado sensível das pessoas: a mesma regra de revelar o CPF no cadastro. */
export async function podeVerDadoSensivel(a: AcessoTenant): Promise<boolean> {
  return a.administrador || (await pode(a, "empresas", "editar"));
}

/**
 * Dados do contrato. Com `comCpf` (o template tem tag de CPF), o CPF dos
 * representantes das partes é decifrado, mas só para quem pode ver dado
 * sensível; `cpfDePessoas` lista (nunca os valores) as pessoas cujo CPF foi
 * preenchido, para a auditoria de quem gera.
 */
export async function dadosDoContrato(
  a: AcessoTenant,
  id: string,
  opcoes: { comCpf?: boolean } = {},
): Promise<(Registro & ComCpf & { podeEditar: boolean }) | null> {
  const c = await obterContrato(a, id).catch(() => null);
  if (!c) return null;
  const verEmpresas = a.administrador || (await pode(a, "empresas", "ver"));
  const verCpf = opcoes.comCpf ? await podeVerDadoSensivel(a) : false;
  const idsDasPartes = [...new Set(c.partes.map((p) => p.empresaId))];
  const representantes =
    verEmpresas && idsDasPartes.length
      ? await comTenant(a.tenant.id, (tx) =>
          tx
            .select({
              pessoaId: pessoa.id,
              nome: pessoa.nome,
              email: pessoa.email,
              logradouro: pessoa.logradouro,
              numero: pessoa.numero,
              complemento: pessoa.complemento,
              bairro: pessoa.bairro,
              cidade: pessoa.cidade,
              uf: pessoa.uf,
              cep: pessoa.cep,
              cpfCifrado: pessoa.cpfCifrado,
              cargo: vinculoPessoaEmpresa.cargo,
              tipo: tipoVinculo.nome,
              padrao: tipoVinculo.padrao,
              empresaId: empresa.id,
              empresa: empresa.razaoSocial,
            })
            .from(vinculoPessoaEmpresa)
            .innerJoin(pessoa, eq(pessoa.id, vinculoPessoaEmpresa.pessoaId))
            .innerJoin(tipoVinculo, eq(tipoVinculo.id, vinculoPessoaEmpresa.tipoId))
            .innerJoin(empresa, eq(empresa.id, vinculoPessoaEmpresa.empresaId))
            .where(inArray(vinculoPessoaEmpresa.empresaId, idsDasPartes))
            .orderBy(asc(pessoa.nome)),
        )
      : [];
  const representantesDe = (papel: "contratante" | "contratada") => {
    const ids = new Set(c.partes.filter((p) => p.papel === papel).map((p) => p.empresaId));
    return Promise.all(
      representantes
        .filter((r) => ids.has(r.empresaId) && (r.padrao === null || VINCULOS_DE_SOCIOS.has(r.padrao)))
        .map(async (r) => ({
          pessoaId: r.pessoaId,
          nome: r.nome,
          cargo: r.cargo || r.tipo,
          email: r.email ?? "",
          empresa: r.empresa,
          cpf: verCpf && r.cpfCifrado ? formatarCpf(await descriptografar(a.tenant.id, r.cpfCifrado)) : "",
          ...endereco(r, verEmpresas),
        })),
    );
  };
  const [doContratante, daContratada] = await Promise.all([
    representantesDe("contratante"),
    representantesDe("contratada"),
  ]);
  const [dados, esc, tr] = await Promise.all([
    empresasPorId(
      a,
      c.partes.map((p) => p.empresaId),
    ),
    escritorio(a),
    tradutor(),
  ]);
  const partes = (papel: "contratante" | "contratada") =>
    c.partes
      .filter((p) => p.papel === papel)
      .map((p) => {
        const d = dados.get(p.empresaId);
        return {
          nome: p.nome,
          nomeFantasia: d?.nomeFantasia ?? "",
          cnpj: cnpj(d?.cnpj),
          ...endereco(d, verEmpresas),
        };
      });
  const contratantes = partes("contratante");
  const percentual = num(c.successFeePercentual);
  const minimo = num(c.successFeeMinimo);
  return {
    titulo: c.titulo,
    podeEditar: c.podeEditar,
    cpfDePessoas: pessoasComCpf({
      representantesContratantes: doContratante,
      representantesContratadas: daContratada,
    }),
    dados: {
      contrato: {
        titulo: c.titulo,
        tipo: tr(`contratos.tipos.${c.tipo}`),
        objeto: c.objeto ?? "",
        negocio: c.negocio ?? "",
        formaPagamento: c.formaPagamento ?? "",
        ...reaisEExtenso("honorarioFixo", c.honorarioFixo),
        periodicidade: c.periodicidade ? tr(`contratos.periodicidades.${c.periodicidade}`) : "",
        ...pctEExtenso("successFeePercentual", percentual),
        ...reaisEExtenso("successFeeMinimo", minimo),
        ...reaisEExtenso("valorHora", c.honorarioVariavel ? c.variavelValorHora : null),
        ...pctEExtenso("variavelPercentual", c.honorarioVariavel ? num(c.variavelPercentual) : null),
        variavelBase: c.honorarioVariavel ? (c.variavelBase ?? "") : "",
        ...reaisEExtenso("variavelTeto", c.honorarioVariavel ? c.variavelTeto : null),
        successFee: [
          percentual === null ? "" : formatarPercentual(percentual),
          minimo === null ? "" : tr("templates.minimo", { valor: formatarReais(minimo) }),
        ]
          .filter(Boolean)
          .join(", "),
        inicio: br(c.inicio),
        fim: br(c.fim),
        vigencia: c.inicio || c.fim ? [br(c.inicio), br(c.fim)].filter(Boolean).join(" a ") : "",
        dataAssinatura: br(c.dataAssinatura),
        exclusividadeAte: c.exclusivo ? br(c.exclusividadeAte) : "",
        contratantes: c.contratantes.join("; "),
        contratadas: c.contratadas.join("; "),
        contratantesNomes: unirComE(contratantes.map((x) => x.nome)),
        contratantesComCnpj: unirComE(
          contratantes.map((x) =>
            x.cnpj ? tr("templates.dados.comCnpj", { nome: x.nome, cnpj: x.cnpj }) : x.nome,
          ),
          "; ",
        ),
      },
      escritorio: esc,
      data: datasDeHoje(esc.cidade),
      contratantes,
      contratadas: partes("contratada"),
      representantesContratantes: doContratante.map(semId),
      representantesContratadas: daContratada.map(semId),
    },
  };
}

// --- Proposta de tags por registro de base ----------------------------------------------------

/** Números curtos (número do endereço, dias, meses) dariam falsos achados no texto. */
const curto = (v: string) => /^\d{1,4}$/.test(v.trim());

/**
 * Valores do registro de base procurados no texto, cada um com a tag do
 * catálogo. CPF fica de fora: é comparado à parte (`cpfsDoRegistro`), sem
 * nunca virar valor procurado nem sair do servidor.
 */
export function valoresDoRegistro(alvo: AlvoDoTemplate, dados: DadosDoTemplate): ValorConhecido[] {
  const c = CATALOGO[alvo];
  const valores: ValorConhecido[] = [];
  for (const t of c.tags) {
    const [grupo, campo] = t.tag.split(".");
    const valor = (dados[grupo] as Linha | undefined)?.[campo];
    if (valor && !curto(valor))
      for (const v of variantes(valor, t.tipo))
        valores.push({ valor: v, tag: codigoDaTag(t.tag), tipo: t.tipo });
  }
  for (const l of c.listas)
    for (const item of (dados[l.lista] as Linha[] | undefined) ?? [])
      for (const f of l.campos)
        if (f.tipo !== "cpf" && item[f.tag] && !curto(item[f.tag]))
          for (const v of variantes(item[f.tag], f.tipo))
            valores.push({ valor: v, tag: codigoDoCampo(l.lista, f.tag), tipo: f.tipo });
  return valores;
}

/**
 * CPFs das pessoas do registro de base (só dígitos) → tag de CPF da pessoa
 * por posição (`{{socios.0.cpf}}`), para a revisão reconhecer a pessoa
 * (ADR-0007, adendo de 2026-12-12). Fica no servidor: nunca vai ao navegador,
 * a log ou à auditoria. Os dados precisam ter sido montados com `comCpf`.
 */
export function cpfsDoRegistro(
  dados: DadosDoTemplate,
  pessoas: PessoaComCpf[],
): { cpfs: Map<string, string>; pessoaDaTag: Map<string, string> } {
  const cpfs = new Map<string, string>();
  const pessoaDaTag = new Map<string, string>();
  for (const p of pessoas) {
    const cpf = (dados[p.lista] as Linha[] | undefined)?.[p.indice]?.cpf;
    if (!cpf) continue;
    const tag = `{{${p.lista}.${p.indice}.cpf}}`;
    const digitos = cpf.replace(/\D/g, "");
    if (!cpfs.has(digitos)) cpfs.set(digitos, tag);
    pessoaDaTag.set(tag, p.pessoaId);
  }
  return { cpfs, pessoaDaTag };
}

// --- Campos livres (adendo de 2026-11-29 ao ADR-0027) ------------------------------------------

/**
 * Valores dos campos livres ao gerar: o informado por quem gera ou, sem ele,
 * o exemplo achado no modelo. Valor em reais e percentual ganham também a
 * versão por extenso (`{{livre.nomeExtenso}}`).
 */
export function valoresLivres(campos: CampoLivre[], informados: Record<string, string> = {}): Linha {
  const saida: Linha = {};
  for (const c of campos) {
    const bruto = (informados[c.nome] ?? c.exemplo ?? "").trim();
    if (c.tipo === "valor") {
      saida[c.nome] = formatarReais(bruto) || bruto;
      saida[`${c.nome}Extenso`] = reaisPorExtenso(bruto);
    } else if (c.tipo === "percentual") {
      const n = Number(bruto.replace(/[%\s]/g, "").replace(/\./g, "").replace(",", "."));
      saida[c.nome] = !bruto || bruto.includes("%") ? bruto : `${bruto}%`;
      saida[`${c.nome}Extenso`] = bruto && Number.isFinite(n) ? percentualPorExtenso(n) : "";
    } else saida[c.nome] = bruto;
  }
  return saida;
}

// --- Materiais de apresentação (adendo de 2026-11-30) ------------------------------------------

export type OpcoesDoMaterial = {
  material: MaterialDeTemplate;
  numero?: number | null;
  identidade?: string;
  incluiValuation?: boolean;
};

/**
 * Dados de um material (e-book ou OnePager): os do negócio que quem gera vê
 * e os do material. No teaser, nada que revele a vendedora (regra do
 * teaser); sem "inclui valuation", o valuation fica vazio.
 */
export async function dadosDoMaterial(
  a: AcessoTenant,
  dealId: string,
  o: OpcoesDoMaterial,
): Promise<(Registro & ComCpf) | null> {
  const base = await dadosDoNegocio(a, dealId);
  if (!base) return null;
  const tr = await tradutor();
  const dados = { ...base.dados } as Record<string, Linha | Linha[]>;
  const negocio = { ...(dados.negocio as Linha) };
  if (ehTeaser(o.material)) {
    for (const tag of TAGS_QUE_REVELAM_A_VENDEDORA) {
      const [g, campo] = tag.split(".");
      if (g === "negocio") negocio[campo] = "";
      else if (dados[g]) dados[g] = { ...(dados[g] as Linha), [campo]: "" };
    }
    dados.vendedora = Object.fromEntries(Object.keys(dados.vendedora as Linha).map((k) => [k, ""]));
    for (const l of LISTAS_QUE_REVELAM_A_VENDEDORA) dados[l] = [];
  }
  for (const l of LISTAS_SO_DO_NEGOCIO) dados[l] = [];
  dados.negocio = negocio;
  if (!o.incluiValuation) dados.valuation = {};
  dados.material = {
    nome: tr(`ebook.materiais.${o.material}`),
    versao: o.numero ? String(o.numero) : "",
    identidade: o.identidade ? tr(`ebook.identidades.${o.identidade}`) : "",
    codinome: negocio.codinome ?? "",
    incluiValuation: tr(o.incluiValuation ? "templates.dados.sim" : "templates.dados.nao"),
  };
  // Materiais vão às compradoras: nunca com CPF.
  return { titulo: base.titulo, cpfDePessoas: [], dados: dados as DadosDoTemplate };
}

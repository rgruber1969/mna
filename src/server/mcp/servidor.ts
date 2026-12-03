import { z } from "zod";
import { produto } from "@/config/produto";
import { VERSAO } from "@/config/versao";
import {
  AcessoNegado,
  obterAcesso,
  PREFIXO_DA_CHAVE,
  type Acesso,
  type AcessoTenant,
} from "@/server/services/acesso";
import { buscarDocumentos } from "@/server/services/busca-de-documentos";
import { dataRoomDoNegocio } from "@/server/services/documentos";
import { auditar, ORDENS_DE_EMPRESAS, obterEmpresa, paginaDeEmpresas } from "@/server/services/empresas";
import { etapasDoNegocio } from "@/server/services/etapas";
import { ORDENS_DE_NEGOCIOS, obterNegocio, paginaDeNegocios } from "@/server/services/negocios";
import { ofertasDoNegocio } from "@/server/services/ofertas";
import { obterPedido, pedidosDoNegocio } from "@/server/services/pedidos";
import { ORDENS_DE_PESSOAS, obterPessoa, paginaDePessoas } from "@/server/services/pessoas";
import { tarefasDoNegocio } from "@/server/services/tarefas";
import { acessoPorTokenOAuth, desafioDoMcp, ehTokenOAuth } from "@/server/services/oauth-mcp";
import { limiteDaApi } from "@/server/services/limite-de-uso";

/**
 * Servidor MCP (Model Context Protocol), só de leitura (V2, item 8 do plano):
 * permite perguntar ao sistema por um assistente de IA (Claude Code, Claude
 * Desktop e outros clientes MCP). Transporte HTTP "streamable" simples: cada
 * POST traz uma mensagem JSON-RPC 2.0 e recebe a resposta em JSON.
 *
 * Regras (as mesmas da API v1): autenticação pela chave de API
 * (Authorization: Bearer chv_...) ou pelo token OAuth (Bearer oat_...,
 * ADR-0028: claude.ai, ChatGPT, voz), sempre no endereço do tenant da
 * credencial; o token OAuth age como a pessoa que autorizou. Cada
 * ferramenta chama a camada de serviços com esse acesso, então valem
 * as mesmas permissões e o mesmo sigilo entre lados e compradoras; toda
 * chamada de ferramenta é auditada (sem os argumentos de texto livre).
 * Nada de escrita nesta rodada.
 */

export const VERSAO_DO_PROTOCOLO = "2025-06-18";
const PROTOCOLOS_ACEITOS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const Id = z.object({ id: z.uuid() });
const DoNegocio = z.object({ negocio_id: z.uuid() });
const Lista = z.object({
  busca: z.string().max(200).optional(),
  pagina: z.number().int().min(1).max(1000).optional(),
});

type Ferramenta = {
  nome: string;
  descricao: string;
  entrada: z.ZodObject;
  executar: (a: Acesso, args: Record<string, unknown>) => Promise<unknown>;
};

const pagina = (p?: number) => ({ pagina: p ?? 1, porPagina: 25 });

/** As ferramentas: cada uma é uma consulta já existente na API v1. */
export const FERRAMENTAS: Ferramenta[] = [
  {
    nome: "listar_negocios",
    descricao:
      "Lista os negócios (processos de M&A) que a chave pode ver, 25 por página. Filtros opcionais: busca (número, codinome, nome ou empresa) e situacao (andamento, suspenso, concluido, encerrado).",
    entrada: Lista.extend({
      situacao: z.enum(["andamento", "suspenso", "concluido", "encerrado"]).optional(),
    }),
    executar: (a, x) =>
      paginaDeNegocios(
        a,
        { busca: x.busca as string | undefined, situacao: x.situacao as string | undefined },
        { ...pagina(x.pagina as number | undefined), ordem: ORDENS_DE_NEGOCIOS[0], direcao: "asc" },
      ),
  },
  {
    nome: "ver_negocio",
    descricao: "Detalhe de um negócio: dados gerais, empresas e participantes que a chave pode ver.",
    entrada: Id,
    executar: (a, x) => obterNegocio(a, x.id as string),
  },
  {
    nome: "listar_etapas",
    descricao: "Etapas e subetapas de um negócio, com situação, datas e responsáveis.",
    entrada: DoNegocio,
    executar: async (a, x) => {
      const r = await etapasDoNegocio(a, x.negocio_id as string);
      return r && { etapas: r.etapas };
    },
  },
  {
    nome: "listar_tarefas",
    descricao: "Tarefas de um negócio que a chave pode ver (título, prazo, situação, responsáveis).",
    entrada: DoNegocio,
    executar: async (a, x) => {
      const r = await tarefasDoNegocio(a, x.negocio_id as string);
      return r && { tarefas: r.tarefas };
    },
  },
  {
    nome: "listar_documentos",
    descricao:
      "Documentos e versões do data room de um negócio que a chave pode ver (títulos, categorias, etapas, datas). Não devolve o conteúdo dos arquivos.",
    entrada: DoNegocio,
    executar: async (a, x) => {
      const dr = await dataRoomDoNegocio(a, x.negocio_id as string);
      return dr && { documentos: dr.documentos, categorias: dr.categorias, etapas: dr.etapas };
    },
  },
  {
    nome: "buscar_documentos",
    descricao:
      "Busca documentos por nome, conteúdo (texto dos arquivos) ou assunto (pelo sentido, mesmo sem a palavra exata), só nas versões que a chave pode ver. Opcional: negocio_id para buscar num negócio só; modo: palavra (padrão), assunto ou ambos.",
    entrada: z.object({
      termo: z.string().min(2).max(200),
      negocio_id: z.uuid().optional(),
      modo: z.enum(["palavra", "assunto", "ambos"]).optional(),
    }),
    executar: (a, x) =>
      buscarDocumentos(a, {
        termo: x.termo as string,
        dealId: (x.negocio_id as string | undefined) ?? null,
        modo: x.modo as "palavra" | "assunto" | "ambos" | undefined,
      }),
  },
  {
    nome: "listar_pedidos",
    descricao:
      "Pedidos de documentos (listas de diligência) de um negócio, com a contagem de itens por situação. Do lado comprador, só os da própria compradora.",
    entrada: DoNegocio,
    executar: (a, x) => pedidosDoNegocio(a, x.negocio_id as string),
  },
  {
    nome: "ver_pedido",
    descricao: "Itens de um pedido de documentos, com situação, prazos e respostas.",
    entrada: Id,
    executar: (a, x) => obterPedido(a, x.id as string),
  },
  {
    nome: "listar_ofertas",
    descricao:
      "Ofertas recebidas num negócio (rodadas, valores, estrutura de pagamento e condições). Do lado comprador, só as da própria compradora.",
    entrada: DoNegocio,
    executar: (a, x) => ofertasDoNegocio(a, x.negocio_id as string),
  },
  {
    nome: "listar_empresas",
    descricao: "Empresas cadastradas, 25 por página. Filtro opcional: busca (nome ou CNPJ).",
    entrada: Lista,
    executar: (a, x) =>
      paginaDeEmpresas(
        a,
        { busca: x.busca as string | undefined },
        { ...pagina(x.pagina as number | undefined), ordem: ORDENS_DE_EMPRESAS[0], direcao: "asc" },
      ),
  },
  {
    nome: "ver_empresa",
    descricao: "Detalhe de uma empresa: dados cadastrais, endereço, pessoas e grupo econômico.",
    entrada: Id,
    executar: (a, x) => obterEmpresa(a, x.id as string),
  },
  {
    nome: "listar_pessoas",
    descricao: "Pessoas cadastradas, 25 por página. Filtro opcional: busca (nome ou e-mail).",
    entrada: Lista,
    executar: (a, x) =>
      paginaDePessoas(
        a,
        { busca: x.busca as string | undefined },
        { ...pagina(x.pagina as number | undefined), ordem: ORDENS_DE_PESSOAS[0], direcao: "asc" },
      ),
  },
  {
    nome: "ver_pessoa",
    descricao: "Detalhe de uma pessoa (dados sensíveis como CPF e RG vêm mascarados).",
    entrada: Id,
    executar: (a, x) => obterPessoa(a, x.id as string),
  },
];

// --- JSON-RPC ---------------------------------------------------------------------------------

type Mensagem = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};
type Resposta = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
};

const erro = (id: Mensagem["id"], code: number, message: string): Resposta => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});
const ok = (id: Mensagem["id"], result: unknown): Resposta => ({ jsonrpc: "2.0", id: id ?? null, result });
const texto = (dados: unknown, isError = false) => ({
  content: [{ type: "text", text: typeof dados === "string" ? dados : JSON.stringify(dados) }],
  isError,
});

/** Executa uma ferramenta com o acesso da chave; erros viram resultado com isError (padrão do MCP). */
export async function chamarFerramenta(
  a: AcessoTenant,
  nome: string,
  args: unknown,
  via?: { cliente: string },
) {
  const f = FERRAMENTAS.find((x) => x.nome === nome);
  if (!f) return null;
  const entrada = f.entrada.safeParse(args ?? {});
  if (!entrada.success)
    return texto(
      `Parâmetros inválidos: ${entrada.error.issues.map((i) => i.path.join(".") || i.message).join(", ")}`,
      true,
    );
  await auditar(
    a,
    "mcp.ferramenta",
    "tenant",
    a.tenant.id,
    via ? { ferramenta: nome, via: "oauth", cliente: via.cliente } : { ferramenta: nome },
  );
  try {
    const r = await f.executar(a, entrada.data as Record<string, unknown>);
    if (r === null || r === undefined) return texto("Não encontrado (ou a chave não tem acesso).", true);
    if (typeof r === "object" && r && "erro" in r)
      return texto(`Erro: ${String((r as { erro: string }).erro)}`, true);
    return texto(r);
  } catch (e) {
    if (e instanceof AcessoNegado) return texto("Sem permissão para esta consulta.", true);
    throw e;
  }
}

/** Responde a uma mensagem JSON-RPC (null para notificações, que não têm resposta). */
export async function responder(
  a: AcessoTenant,
  m: Mensagem,
  via?: { cliente: string },
): Promise<Resposta | null> {
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return erro(m.id, -32600, "Pedido inválido");
  const notificacao = m.id === undefined;
  switch (m.method) {
    case "initialize": {
      const pedida = String(m.params?.protocolVersion ?? "");
      return ok(m.id, {
        protocolVersion: PROTOCOLOS_ACEITOS.includes(pedida) ? pedida : VERSAO_DO_PROTOCOLO,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: produto.nome, version: VERSAO.numero },
        instructions: `Consultas somente de leitura ao ${a.tenant.nomeExibido}, com as permissões ${via ? `de ${a.usuario.nome}, que autorizou esta conexão` : "do usuário da chave de API"}. Valores em reais (R$). "Negócio" é o processo de M&A.`,
      });
    }
    case "ping":
      return notificacao ? null : ok(m.id, {});
    case "tools/list":
      return ok(m.id, {
        tools: FERRAMENTAS.map((f) => ({
          name: f.nome,
          description: f.descricao,
          inputSchema: z.toJSONSchema(f.entrada),
          annotations: { readOnlyHint: true },
        })),
      });
    case "tools/call": {
      const r = await chamarFerramenta(a, String(m.params?.name ?? ""), m.params?.arguments, via);
      return r ? ok(m.id, r) : erro(m.id, -32602, "Ferramenta desconhecida");
    }
    default:
      if (notificacao) return null; // notifications/initialized e outras: só confirma.
      return erro(m.id, -32601, "Método não suportado");
  }
}

/** Lote JSON-RPC: no máximo isto de mensagens, executadas uma a uma (M4). */
export const MAXIMO_DO_LOTE = 20;
/** Corpo do pedido: no máximo 1 MB. */
const MAXIMO_DO_CORPO = 1024 * 1024;

/** Atende o pedido HTTP do endereço /api/mcp. */
export async function atenderMcp(pedido: Request): Promise<Response> {
  const json = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
  if (pedido.method === "GET" || pedido.method === "DELETE")
    // Sem fluxo de eventos do servidor nem sessões: só POST.
    return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (pedido.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  // Chave de API ou token OAuth (nunca o cookie da sessão das telas). Sem
  // credencial válida: 401 com o endereço dos metadados OAuth (RFC 9728).
  const host = pedido.headers.get("host") ?? "";
  const negar = (mensagem: string, tokenInvalido: boolean) =>
    new Response(JSON.stringify(erro(null, -32001, mensagem)), {
      status: 401,
      headers: { "content-type": "application/json", "www-authenticate": desafioDoMcp(host, tokenInvalido) },
    });
  // Limite de requisições por credencial e por IP (M4), antes de qualquer consulta.
  const limite = await limiteDaApi(pedido.headers, "mcp");
  if (limite.bloqueado)
    return new Response(JSON.stringify(erro(null, -32029, "Muitas requisições: aguarde e tente de novo")), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(limite.esperarS) },
    });
  const autorizacao = pedido.headers.get("authorization");
  let acesso: AcessoTenant;
  let via: { cliente: string } | undefined;
  if (autorizacao?.startsWith(`Bearer ${PREFIXO_DA_CHAVE}`)) {
    const a = await obterAcesso(pedido.headers);
    if (!a || a.area !== "tenant") return negar("Chave inválida, revogada ou de outro endereço", true);
    acesso = a;
  } else if (ehTokenOAuth(autorizacao)) {
    const r = await acessoPorTokenOAuth(pedido.headers);
    if (!r) return negar("Token inválido, vencido, revogado ou de outro endereço", true);
    acesso = r.acesso;
    via = { cliente: r.cliente };
  } else {
    return negar("Conecte pelo OAuth ou use uma chave de API: Authorization: Bearer chv_...", false);
  }
  if (Number(pedido.headers.get("content-length") ?? 0) > MAXIMO_DO_CORPO)
    return json(erro(null, -32600, "Pedido grande demais"), 413);
  let corpo: unknown;
  try {
    const texto = await pedido.text();
    if (texto.length > MAXIMO_DO_CORPO) return json(erro(null, -32600, "Pedido grande demais"), 413);
    corpo = JSON.parse(texto);
  } catch {
    return json(erro(null, -32700, "JSON inválido"), 400);
  }
  if (Array.isArray(corpo)) {
    if (corpo.length === 0 || corpo.length > MAXIMO_DO_LOTE)
      return json(erro(null, -32600, `Lote vazio ou com mais de ${MAXIMO_DO_LOTE} mensagens`), 400);
    // Uma por vez: um lote não dispara consultas em paralelo.
    const respostas = [];
    for (const m of corpo) {
      const r = await responder(acesso, m as Mensagem, via);
      if (r) respostas.push(r);
    }
    return respostas.length ? json(respostas) : new Response(null, { status: 202 });
  }
  const r = await responder(acesso, corpo as Mensagem, via);
  return r ? json(r) : new Response(null, { status: 202 });
}

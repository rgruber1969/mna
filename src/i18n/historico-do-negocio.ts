import { getTranslations } from "next-intl/server";
import type { Andamento } from "@/server/services/negocios-andamento";

/**
 * Texto do histórico do negócio (aba Histórico e gaveta do funil), montado no
 * servidor a partir dos eventos da auditoria:
 * - `texto`: a frase do evento (negocios.historico.tipos.<tipo>);
 * - `dados`: os demais detalhes gravados no evento, legíveis ("Documento:
 *   Contrato social · Versão: 2 · Formato: PDF"), com os mesmos rótulos e
 *   valores da tela de Auditoria; identificadores viram o nome atual do
 *   registro (ou "registro sem acesso");
 * - `detalhe`: quem fez e quando.
 */
export type LinhaDoHistorico = { texto: string; dados: string; detalhe: string };

/** Detalhes que não aparecem na linha de dados (técnicos ou já ditos na frase). */
const OCULTOS = new Set(["simulada", "anonimizacao", "editor", "visualizacao"]);
/** Contagens usadas em plural nas frases. */
const NUMEROS = new Set([
  "itens",
  "signatarios",
  "quantidade",
  "mencoes",
  "conversas",
  "mensagens",
  "prazoDias",
]);

type Tradutor = {
  has(k: string): boolean;
  raw(k: string): unknown;
  (k: string, p?: Record<string, string | number>): string;
};

export async function linhasDoHistorico(historico: Andamento["historico"]): Promise<LinhaDoHistorico[]> {
  // Chaves montadas em tempo de execução (tipo do evento): tradutor sem tipagem estrita.
  const th = (await getTranslations("negocios.historico")) as unknown as Tradutor;
  const ta = (await getTranslations("auditoria")) as unknown as Tradutor;
  const ts = await getTranslations("negocios.situacoes");
  const tf = await getTranslations("negocios.funil");
  const te = (await getTranslations("etapas.situacoes")) as unknown as Tradutor;
  const tt = (await getTranslations("tarefas.situacoes")) as unknown as Tradutor;

  const valor = (k: string, v: string) => {
    if (k === "para" || k === "de") return v;
    return v
      .split(",")
      .map((parte) => {
        const base = parte.split(":")[0];
        return ta.has(`valores.${k}.${base}`) ? ta(`valores.${k}.${base}`) : parte;
      })
      .join(", ");
  };
  const rotulo = (k: string) =>
    ta.has(`referencias.tipos.${k}`)
      ? ta(`referencias.tipos.${k}`)
      : ta.has(`detalhes.${k}`)
        ? ta(`detalhes.${k}`)
        : null;

  return historico.map((h) => {
    const chaveBase = `tipos.${h.tipo.replaceAll(".", "_")}`;
    const p: Record<string, string> = { ...h.parametros };
    if (h.tipo === "negocio.situacao" && p.para) p.para = ts(p.para as never);
    if (h.tipo === "negocio.funil") {
      if (p.para) p.para = tf(p.para as never);
      if (p.de) p.de = tf(p.de as never);
    }
    const situacao =
      h.tipo === "negocio.etapa_situacao" ? te : h.tipo === "negocio.tarefa_situacao" ? tt : null;
    if (situacao)
      for (const k of ["de", "para"]) if (p[k] && situacao.has(p[k])) p[k] = situacao(p[k]).toLowerCase();
    for (const k of ["de", "para", "inicio", "fim"])
      if (p[k] && /^\d{4}-\d{2}-\d{2}$/.test(p[k])) p[k] = p[k].split("-").reverse().join("/");

    const chave = th.has(chaveBase) ? chaveBase : null;
    const bruto = chave ? String(th.raw(chave)) : "";
    const naFrase = new Set([...bruto.matchAll(/\{(\w+)/g)].map((m) => m[1]));
    const parametros: Record<string, string | number> = {};
    for (const k of naFrase) {
      const v = p[k] ?? "—";
      parametros[k] = NUMEROS.has(k) && /^\d+$/.test(v) ? Number(v) : valor(k, v);
    }
    const texto = chave ? th(chave, parametros) : h.tipo;

    const dados = Object.entries(p)
      // Título gravado na frase já diz qual é o documento.
      .filter(([k]) => !(k === "documento" && naFrase.has("titulo")))
      .filter(([k, v]) => !naFrase.has(k) && !OCULTOS.has(k) && !k.endsWith("Id") && v !== "")
      .flatMap(([k, v]) => {
        const r = rotulo(k);
        return r ? [`${r}: ${valor(k, v)}`] : [];
      })
      .join(" · ");

    return {
      texto,
      dados,
      detalhe: [h.ator, h.quando.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]
        .filter(Boolean)
        .join(" · "),
    };
  });
}

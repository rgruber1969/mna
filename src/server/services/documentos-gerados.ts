import { eq } from "drizzle-orm";
import { chaveDoArquivo, gravarArquivo } from "@/server/arquivos/armazenamento";
import { comTenant } from "@/server/db/cliente";
import { documentoVersao } from "@/server/db/esquema";
import type { ErroDeServico } from "@/i18n/servidor";
import { AcessoNegado, type AcessoTenant } from "./acesso";
import { concluirEnvio, dataRoomDoNegocio, iniciarEnvio } from "./documentos";

/**
 * Grava no data room um arquivo produzido ou recebido pelo servidor (documento
 * gerado de template, carta importada como oferta): mesmo fluxo do envio pelo
 * navegador (permissão na etapa, lista de acesso, antivírus, texto para a
 * busca e anonimização), com o arquivo gravado pelo servidor. Sem lista de
 * acesso informada, vale o lado de quem grava.
 */
export async function gravarDocumentoNoDataRoom(
  a: AcessoTenant,
  dealId: string,
  dados: {
    titulo: string;
    nomeArquivo: string;
    conteudo: Uint8Array;
    tipo: string;
    comentario?: string;
    etapaId?: string | null;
    /** Categoria pelo nome (ex.: /oferta|proposta/i), se existir no tenant. */
    categoria?: RegExp;
    perfis?: string[];
    usuarios?: string[];
    /** Documento gerado de template (ADR-0027): guardado na versão, para o selo "Gerado do template". */
    templateOrigem?: { id: string; nome: string };
    /** Gerado com CPF (ADR-0007): acesso restrito a quem grava, sem lista de acesso. */
    restrito?: boolean;
  },
): Promise<{ versaoId: string; anonimizacao: boolean } | ErroDeServico> {
  const dr = await dataRoomDoNegocio(a, dealId).catch(() => null);
  const categoriaId = dados.categoria
    ? dr?.categorias.find((c) => dados.categoria!.test(c.nome))?.id
    : undefined;
  const semLista = !dados.perfis?.length && !dados.usuarios?.length;
  let envio;
  try {
    envio = await iniciarEnvio(
      a,
      dealId,
      {
        titulo: dados.titulo.slice(0, 200),
        etapaId: dados.etapaId ?? null,
        categoriaId,
        nomeArquivo: dados.nomeArquivo,
        tamanho: dados.conteudo.length,
        comentario: dados.comentario,
        perfis: semLista ? [] : (dados.perfis ?? []),
        usuarios: semLista ? (dr?.meuLado ?? []) : (dados.usuarios ?? []),
      },
      { restrito: dados.restrito },
    );
  } catch (e) {
    if (e instanceof AcessoNegado) return { erro: "templates.erros.semPermissaoNoNegocio" };
    throw e;
  }
  if ("erro" in envio) return envio;
  if (dados.templateOrigem) {
    const origem = dados.templateOrigem;
    await comTenant(a.tenant.id, (tx) =>
      tx
        .update(documentoVersao)
        .set({ templateOrigemId: origem.id, templateOrigemNome: origem.nome.slice(0, 200) })
        .where(eq(documentoVersao.id, envio.versaoId)),
    );
  }
  await gravarArquivo(
    chaveDoArquivo(a.tenant.id, "documentos", dealId, envio.versaoId),
    dados.conteudo,
    dados.tipo,
  );
  const fim = await concluirEnvio(a, envio.versaoId);
  if ("erro" in fim) return fim;
  // Cita clientes de uma anonimização: a versão espera a decisão de quem gerou (não baixa ainda).
  return { versaoId: envio.versaoId, anonimizacao: "anonimizacao" in fim && fim.anonimizacao === true };
}

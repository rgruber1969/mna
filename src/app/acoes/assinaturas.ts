"use server";

import { headers } from "next/headers";
import { traduzirErro, type ErroDeServico } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import {
  assinaturasDaVersao,
  atualizarAssinatura,
  cancelarAssinatura,
  enviarParaAssinatura,
  linkDoArquivoAssinado,
  salvarConfiguracaoDaAssinatura,
  testarConexaoDaAssinatura,
} from "@/server/services/assinaturas";

/** Assinatura eletrônica (ADR-0024): só repassa para a camada de serviços. */
const acesso = async () => obterAcesso(new Headers(await headers()));
const simples = async (r: { ok: true } | ErroDeServico) =>
  "erro" in r ? { erro: await traduzirErro(r) } : {};

export async function salvarConfiguracaoDaAssinaturaAcao(dados: {
  plataforma: "zapsign" | "";
  ambiente: "teste" | "producao";
  token: string;
}) {
  return simples(await salvarConfiguracaoDaAssinatura(await acesso(), dados));
}

export async function testarConexaoDaAssinaturaAcao() {
  return simples(await testarConexaoDaAssinatura(await acesso()));
}

export async function assinaturasDaVersaoAcao(versaoId: string) {
  const r = await assinaturasDaVersao(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : { dados: r };
}

export async function enviarParaAssinaturaAcao(
  versaoId: string,
  signatarios: { nome: string; email: string }[],
) {
  const r = await enviarParaAssinatura(await acesso(), versaoId, signatarios);
  return "erro" in r ? { erro: await traduzirErro(r) } : {};
}

export async function atualizarAssinaturaAcao(id: string) {
  return simples(await atualizarAssinatura(await acesso(), id));
}

export async function cancelarAssinaturaAcao(id: string) {
  return simples(await cancelarAssinatura(await acesso(), id));
}

export async function linkDoArquivoAssinadoAcao(id: string) {
  const r = await linkDoArquivoAssinado(await acesso(), id);
  return "erro" in r ? { erro: await traduzirErro(r) } : { url: r.url };
}

export async function candidatosASignatarioAcao(versaoId: string) {
  const { candidatosASignatario } = await import("@/server/services/assinaturas");
  const r = await candidatosASignatario(await acesso(), versaoId);
  return "erro" in r ? { erro: await traduzirErro(r) } : { dados: r };
}

export async function atualizarEmailDaPessoaAcao(pessoaId: string, email: string) {
  const { atualizarEmailDaPessoa } = await import("@/server/services/pessoas");
  return simples(await atualizarEmailDaPessoa(await acesso(), pessoaId, email));
}

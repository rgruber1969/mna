import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { AcessoNegado, obterAcesso } from "@/server/services/acesso";
import { listarValuations } from "@/server/services/valuations";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { Cartao, Titulo, estiloTabela } from "@/components/ui/basicos";
import { br, milhoes } from "@/components/valuation/formato";
import { NovoValuation, RemoverValuation } from "@/components/valuation/edicao";

/** Valuations que a pessoa vê (V2: reais), com acesso ao exemplo fictício. */
async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const lista = await listarValuations(acesso).catch((e) => {
    if (e instanceof AcessoNegado) notFound();
    throw e;
  });
  const t = await getTranslations("valuation");
  const algumRemovivel = lista.valuations.some((v) => v.podeExcluir);
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-6xl">
          <Titulo ajuda={t("ajuda")} backlog="valuation">
            {t("titulo")}
          </Titulo>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <Link href="/valuations/demonstracao" className="text-primary text-sm hover:underline">
              {t("exemplo")}
            </Link>
            {lista.podeCriar && <NovoValuation negocios={lista.negocios} />}
          </div>
          {lista.valuations.length === 0 ? (
            <p className="text-muted text-sm">{t("nenhum")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={estiloTabela.tabela}>
                <thead className={estiloTabela.cabecalho}>
                  <tr>
                    <th className={estiloTabela.th}>{t("colValuation")}</th>
                    <th className={estiloTabela.th}>{t("colEmpresa")}</th>
                    <th className={estiloTabela.th}>{t("colNegocio")}</th>
                    <th className={estiloTabela.th}>{t("colDataBase")}</th>
                    <th className={estiloTabela.th}>{t("colSituacao")}</th>
                    <th className={`${estiloTabela.th} text-right`}>{t("colValor")}</th>
                    <th className={`${estiloTabela.th} text-right`}>{t("colFaixa")}</th>
                    {algumRemovivel && (
                      <th className={estiloTabela.th}>
                        <span className="sr-only">{t("colAcoes")}</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {lista.valuations.map((v) => (
                    <tr key={v.id} className={estiloTabela.linha}>
                      <td className={estiloTabela.td}>
                        <Link href={`/valuations/${v.id}`} className="text-primary font-medium">
                          {v.titulo}
                        </Link>
                      </td>
                      <td className={`${estiloTabela.td} text-xs`}>{v.empresa}</td>
                      <td className={`${estiloTabela.td} text-xs`}>{v.negocio ?? "—"}</td>
                      <td className={`${estiloTabela.td} text-xs`}>{br(v.dataBase)}</td>
                      <td className={`${estiloTabela.td} text-xs`}>
                        {t(`situacoes.${v.situacao}`)} · v{v.versaoAtual}
                      </td>
                      <td className={`${estiloTabela.td} text-right tabular-nums`}>{milhoes(v.ponderado)}</td>
                      <td className={`${estiloTabela.td} text-right text-xs whitespace-nowrap tabular-nums`}>
                        {milhoes(v.faixa.minimo)} – {milhoes(v.faixa.maximo)}
                      </td>
                      {algumRemovivel && (
                        <td className={`${estiloTabela.td} text-right`}>
                          {v.podeExcluir && (
                            <RemoverValuation
                              icone
                              id={v.id}
                              titulo={v.titulo}
                              empresa={v.empresa}
                              versoes={v.versaoAtual}
                              negocio={v.negocio}
                            />
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      </main>
    </EstruturaDoTenant>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<EsqueletoDeTela />}>
      <Painel />
    </Suspense>
  );
}

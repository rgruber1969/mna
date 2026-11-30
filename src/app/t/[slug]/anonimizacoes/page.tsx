import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { AcessoNegado, obterAcesso } from "@/server/services/acesso";
import { listarAnonimizacoes } from "@/server/services/anonimizacoes";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { NovaAnonimizacao } from "@/components/anonimizacao/telas";
import { Cartao, Titulo, estiloTabela } from "@/components/ui/basicos";

/** Anonimizações que a pessoa vê (item 33): criou, recebeu acesso ou é administrador. */
async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const lista = await listarAnonimizacoes(acesso).catch((e) => {
    if (e instanceof AcessoNegado) notFound();
    throw e;
  });
  const t = await getTranslations("anonimizacao");
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-5xl">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <Titulo sobre={t("sobre")} ajuda={t("ajuda")} backlog="anonimizacao">
              {t("titulo")}
            </Titulo>
            {lista.podeCriar && <NovaAnonimizacao />}
          </div>
          {lista.itens.length === 0 ? (
            <p className="text-muted text-sm">{t("nenhuma")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={estiloTabela.tabela}>
                <thead className={estiloTabela.cabecalho}>
                  <tr>
                    <th className={estiloTabela.th}>{t("colunas.nome")}</th>
                    <th className={`${estiloTabela.th} text-right`}>{t("colunas.clientes")}</th>
                    <th className={`${estiloTabela.th} text-right`}>{t("colunas.negocios")}</th>
                    <th className={estiloTabela.th}>{t("colunas.criadoPor")}</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.itens.map((x) => (
                    <tr key={x.id} className={`${estiloTabela.linha} ${estiloTabela.linhaClicavel}`}>
                      <td className={estiloTabela.td}>
                        <Link
                          href={`/anonimizacoes/${x.id}`}
                          className={`text-text font-medium ${estiloTabela.linkDaLinha}`}
                        >
                          {x.nome}
                        </Link>
                      </td>
                      <td className={`${estiloTabela.td} text-right tabular-nums`}>{x.clientes}</td>
                      <td className={`${estiloTabela.td} text-right tabular-nums`}>{x.negocios}</td>
                      <td className={`${estiloTabela.td} text-muted`}>{x.criadoPor ?? "—"}</td>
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

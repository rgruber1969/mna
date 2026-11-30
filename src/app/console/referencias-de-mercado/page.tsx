import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { produto } from "@/config/produto";
import { obterAcesso } from "@/server/services/acesso";
import { listarReferenciasDeMercado } from "@/server/services/dados-de-mercado";
import { Cabecalho } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { FormReferenciaDeMercado, LinhaDeReferencia } from "@/components/console/referencias-de-mercado";
import { Cartao, Carregando, Titulo } from "@/components/ui/basicos";

/**
 * Tabela de referência de beta e prêmios (backlog, "Decisões tomadas", WACC):
 * mantida pela RGRUBER, com data e fonte de cada número; o valuation dos
 * tenants sugere esses valores e quem monta pode mudar.
 */
async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const referencias = await listarReferenciasDeMercado(acesso);
  const t = await getTranslations("referenciasDeMercado");
  const betas = referencias.filter((r) => r.tipo === "beta");
  const premios = referencias.filter((r) => r.tipo !== "beta");

  return (
    <>
      <Cabecalho area={`${produto.nome} · Console`} usuario={acesso.usuario} console />
      <main className="bg-surface flex flex-1 flex-wrap items-start justify-center gap-6 px-4 py-10">
        <div className="flex w-full max-w-2xl flex-col gap-6">
          <Cartao largura="max-w-2xl">
            <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
            {referencias.some((r) => r.exemplo) && (
              <p className="text-warning mb-3 text-sm">{t("avisoExemplo")}</p>
            )}
            <h3 className="text-text mt-2 text-sm font-semibold">{t("betas")}</h3>
            {betas.length === 0 ? (
              <p className="text-muted py-2 text-sm">{t("nenhum")}</p>
            ) : (
              <ul className="divide-border divide-y">
                {betas.map((r) => (
                  <LinhaDeReferencia key={r.id} r={r} />
                ))}
              </ul>
            )}
            <h3 className="text-text mt-6 text-sm font-semibold">{t("premios")}</h3>
            {premios.length === 0 ? (
              <p className="text-muted py-2 text-sm">{t("nenhum")}</p>
            ) : (
              <ul className="divide-border divide-y">
                {premios.map((r) => (
                  <LinhaDeReferencia key={r.id} r={r} />
                ))}
              </ul>
            )}
          </Cartao>
        </div>
        <Cartao largura="max-w-sm">
          <Titulo sobre={t("novoSobre")}>{t("novo")}</Titulo>
          <FormReferenciaDeMercado />
        </Cartao>
      </main>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Carregando />}>
      <Painel />
    </Suspense>
  );
}

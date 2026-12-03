import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { produto } from "@/config/produto";
import { obterAcesso } from "@/server/services/acesso";
import { obterIaNoConsole } from "@/server/services/ia-no-console";
import { Cabecalho } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { FormPadraoDaIa, LinhaDeTenantNaIa } from "@/components/console/ia-no-console";
import { Aviso, Cartao, Carregando, Titulo } from "@/components/ui/basicos";

/**
 * Inteligência artificial no console (decisão menor "Modelo e limite da IA",
 * 2026-12-03; ADR-0030): modelo e limite padrão, exceção por escritório e a
 * chave do contrato de tratamento de dados com o provedor.
 */
/** Painel do provedor de IA (a conta da plataforma, não a dos escritórios). */
const PAINEL_DO_PROVEDOR = {
  uso: "https://platform.claude.com/usage",
  chaves: "https://platform.claude.com/keys/api-keys",
};

async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const dados = await obterIaNoConsole(acesso);
  const t = await getTranslations("consoleIa");

  return (
    <>
      <Cabecalho area={`${produto.nome} · Console`} usuario={acesso.usuario} console />
      <main className="bg-surface flex flex-1 flex-wrap items-start justify-center gap-6 px-4 py-10">
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
            {!dados.chaveConfigurada && <Aviso>{t("semChave")}</Aviso>}
            <h3 className="text-text mt-2 mb-3 text-sm font-semibold">{t("padrao.titulo")}</h3>
            <FormPadraoDaIa dados={dados} />
          </Cartao>
          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("consumo.sobre")}>{t("consumo.titulo")}</Titulo>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted text-left text-xs">
                    <th className="py-2 pr-3 font-medium">{t("consumo.escritorio")}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t("consumo.hoje")}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t("consumo.mes")}</th>
                    <th className="py-2 pr-3 text-right font-medium">{t("consumo.tokensMes")}</th>
                    <th className="py-2 text-right font-medium">{t("consumo.custoMes")}</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {dados.tenants.map((x) => (
                    <tr key={x.id} className="text-text">
                      <td className="py-2 pr-3">{x.nome}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{x.consumo.hoje.usos}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{x.consumo.mes.usos}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {(x.consumo.mes.tokens.entrada + x.consumo.mes.tokens.saida).toLocaleString("pt-BR")}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {x.consumo.mes.custo === null ? "—" : `US$ ${x.consumo.mes.custo.toFixed(2)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-muted mt-3 text-xs">{t("consumo.estimado")}</p>
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              <a
                href={PAINEL_DO_PROVEDOR.uso}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                {t("consumo.linkUso")}
              </a>
              <a
                href={PAINEL_DO_PROVEDOR.chaves}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                {t("consumo.linkChaves")}
              </a>
            </div>
          </Cartao>
          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("tenant.sobre")}>{t("tenant.titulo")}</Titulo>
            {dados.tenants.length === 0 ? (
              <p className="text-muted py-2 text-sm">{t("nenhumTenant")}</p>
            ) : (
              <ul className="divide-border divide-y">
                {dados.tenants.map((x) => (
                  <LinhaDeTenantNaIa key={x.id} tenant={x} dados={dados} />
                ))}
              </ul>
            )}
          </Cartao>
        </div>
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

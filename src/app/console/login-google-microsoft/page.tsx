import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { produto } from "@/config/produto";
import { obterAcesso } from "@/server/services/acesso";
import { situacaoDoLoginSocialNoConsole } from "@/server/services/login-social";
import { EstruturaDoConsole } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { TextoDoVencimento } from "@/components/console/vencimento-do-segredo";
import { Cartao, Carregando, Etiqueta, Titulo } from "@/components/ui/basicos";

const texto = "text-muted mb-4 text-sm leading-relaxed";
const subtitulo = "text-text mt-6 mb-2 text-base font-semibold";
const marcadores = "text-muted mb-4 list-disc space-y-2 pl-5 text-sm leading-relaxed";
const numerados = "text-muted mb-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed";
const codigo = "bg-surface text-text block rounded-md px-3 py-2 font-mono text-xs break-all select-all";

/**
 * Login com Google e Microsoft no console (autenticacao-e-sessao.md): situação
 * neste ambiente (sem segredos), quando fazer cada tarefa, passo a passo do
 * Google Cloud e do Microsoft Entra com as variáveis e os endereços de retorno
 * de todos os tenants ativos. Só a equipe da RGRUBER (os tenants veem só a
 * situação e o que cabe ao escritório).
 */
async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const s = await situacaoDoLoginSocialNoConsole(acesso);
  const t = await getTranslations("console.loginSocial");
  const forte = (c: ReactNode) => <strong className="text-text">{c}</strong>;
  const nome = { produto: produto.nome };

  return (
    <EstruturaDoConsole usuario={acesso.usuario}>
      <main className="bg-surface flex flex-1 flex-wrap items-start justify-start gap-6 px-4 py-10">
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
            <p className={texto}>{t("intro")}</p>
            <h2 className={subtitulo}>{t("frequenciaTitulo")}</h2>
            <ul className={marcadores}>
              {(["ambiente", "tenant", "segredo", "local"] as const).map((k) => (
                <li key={k}>{t.rich(`frequencia.${k}`, { forte })}</li>
              ))}
            </ul>

            <h2 className={subtitulo}>{t("googleTitulo")}</h2>
            <ol className={numerados}>
              {(["p1", "p2", "p3", "p4", "p5"] as const).map((p) => (
                <li key={p}>{t(`google.${p}`, nome)}</li>
              ))}
            </ol>

            <h2 className={subtitulo}>{t("microsoftTitulo")}</h2>
            <ol className={numerados}>
              {(["p1", "p2", "p3", "p4", "p5", "p6"] as const).map((p) => (
                <li key={p}>{t(`microsoft.${p}`, nome)}</li>
              ))}
            </ol>
          </Cartao>

          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("situacaoSobre")}>{t("retornosTitulo")}</Titulo>
            <p className={texto}>{t("retornosTexto")}</p>
            {s.tenants.length === 0 ? (
              <p className="text-muted text-sm">{t("nenhumTenant")}</p>
            ) : (
              <ul className="divide-border divide-y">
                {s.tenants.map((ten) => (
                  <li key={ten.slug} className="py-4">
                    <p className="text-text mb-2 text-sm font-semibold">{ten.nome}</p>
                    {(["google", "microsoft"] as const).map((p) => (
                      <div key={p} className="mb-2">
                        <p className="text-muted text-xs font-medium">{t(`provedores.${p}`)}</p>
                        <code className={codigo}>{ten.retornos[p]}</code>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </Cartao>
        </div>

        <div className="flex w-full max-w-sm flex-col gap-6">
          <Cartao largura="max-w-sm">
            <Titulo sobre={t("situacaoSobre")}>{t("situacaoTitulo")}</Titulo>
            <p className={texto}>{t(s.modo)}</p>
            <ul className="divide-border mb-4 divide-y text-sm">
              {s.provedores.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="text-text font-medium">{t(`provedores.${p.id}`)}</span>
                  {p.configurado ? (
                    <Etiqueta tom="sucesso">{t("configurado")}</Etiqueta>
                  ) : (
                    <Etiqueta tom="neutra">{t("naoConfigurado")}</Etiqueta>
                  )}
                </li>
              ))}
            </ul>
            {s.provedores.some((p) => p.id === "microsoft" && p.configurado) && (
              <p className={texto}>{t(s.microsoftRestrito ? "microsoftRestrito" : "microsoftQualquer")}</p>
            )}
            {s.microsoftVencimento && (
              <p
                className={`mb-4 text-sm leading-relaxed ${s.microsoftVencimento.situacao === "em-dia" ? "text-muted" : "text-danger"}`}
              >
                <TextoDoVencimento vencimento={s.microsoftVencimento} />
              </p>
            )}
            <p className="text-muted text-xs">{t("semSegredos")}</p>
          </Cartao>
        </div>
      </main>
    </EstruturaDoConsole>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Carregando />}>
      <Painel />
    </Suspense>
  );
}

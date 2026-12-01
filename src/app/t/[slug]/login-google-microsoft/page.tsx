import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { AbasDeAcesso } from "@/components/acesso/abas-de-acesso";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { produto } from "@/config/produto";
import { obterAcesso } from "@/server/services/acesso";
import { situacaoDoLoginSocial } from "@/server/services/login-social";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { Cartao, Etiqueta, Titulo } from "@/components/ui/basicos";

const texto = "text-muted mb-4 text-sm leading-relaxed";
const subtitulo = "text-text mt-6 mb-2 text-base font-semibold first:mt-0";
const marcadores = "text-muted mb-4 list-disc space-y-2 pl-5 text-sm leading-relaxed";
const numerados = "text-muted mb-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed";
const codigo = "bg-surface text-text mt-2 block rounded-md px-3 py-2 font-mono text-xs break-all";

/**
 * Guia do login com Google e Microsoft (aba de "Usuários e acesso", só
 * administradores; autenticacao-e-sessao.md): regras para as pessoas do
 * escritório, o que o escritório faz e o que pede à RGRUBER (os aplicativos
 * e as credenciais são do servidor, comuns a todos os tenants), a situação
 * neste endereço (sem revelar segredos) e os endereços de retorno do tenant.
 */
async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  if (!acesso.administrador) notFound();
  const situacao = situacaoDoLoginSocial(acesso);
  const retorno = Object.fromEntries(situacao.provedores.map((p) => [p.id, p.retorno]));
  const t = await getTranslations("administracao.loginSocial");
  const forte = (c: ReactNode) => <strong className="text-text">{c}</strong>;
  const nome = { produto: produto.nome };

  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 flex-wrap items-start justify-start gap-6 px-4 py-6 sm:px-6">
        <AbasDeAcesso atual="login-google-microsoft" administrador={true} />
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
            <p className={texto}>{t("intro", nome)}</p>

            <h2 className={subtitulo}>{t("comoFuncionaTitulo")}</h2>
            <ul className={marcadores}>
              {(["quem", "email", "recusa", "doisFatores", "convite", "auditoria"] as const).map((r) => (
                <li key={r}>{t.rich(`regras.${r}`, { forte })}</li>
              ))}
            </ul>

            <h2 className={subtitulo}>{t("orientarTitulo")}</h2>
            <ol className={numerados}>
              {(["p1", "p2", "p3"] as const).map((p) => (
                <li key={p}>{t(`orientar.${p}`)}</li>
              ))}
            </ol>
            <p className="text-muted text-xs">{t("orientarNota")}</p>
          </Cartao>

          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("sobre")}>{t("quemFazTitulo")}</Titulo>
            <p className={texto}>{t("quemFazTexto", nome)}</p>
            <div className="grid gap-x-8 sm:grid-cols-2">
              <div>
                <h2 className={subtitulo}>{t("escritorioTitulo")}</h2>
                <ol className={numerados}>
                  {(["p1", "p2", "p3", "p4"] as const).map((p) => (
                    <li key={p}>{t(`escritorio.${p}`, nome)}</li>
                  ))}
                </ol>
              </div>
              <div>
                <h2 className={subtitulo}>{t("rgruberTitulo")}</h2>
                <ol className={numerados}>
                  {(["p1", "p2", "p3", "p4"] as const).map((p) => (
                    <li key={p}>{t(`rgruber.${p}`)}</li>
                  ))}
                </ol>
              </div>
            </div>
          </Cartao>

          <Cartao largura="max-w-3xl">
            <Titulo sobre={t("sobre")}>{t("passoAPassoTitulo")}</Titulo>
            <p className={texto}>{t("passoAPassoTexto")}</p>

            <h2 className={subtitulo}>{t("googleTitulo")}</h2>
            <ol className={numerados}>
              {(["p1", "p2", "p3", "p4", "p5"] as const).map((p) => (
                <li key={p}>
                  {t(`google.${p}`, nome)}
                  {p === "p4" && <code className={codigo}>{retorno.google}</code>}
                </li>
              ))}
            </ol>

            <h2 className={subtitulo}>{t("microsoftTitulo")}</h2>
            <ol className={numerados}>
              {(["p1", "p2", "p3", "p4", "p5", "p6", "p7"] as const).map((p) => (
                <li key={p}>
                  {t(`microsoft.${p}`, nome)}
                  {p === "p3" && <code className={codigo}>{retorno.microsoft}</code>}
                </li>
              ))}
            </ol>
          </Cartao>
        </div>

        <div className="flex w-full max-w-sm flex-col gap-6">
          <Cartao largura="max-w-sm">
            <Titulo sobre={t("situacaoSobre")}>{t("situacaoTitulo")}</Titulo>
            {situacao.modo !== "real" && <p className={texto}>{t(situacao.modo)}</p>}
            <ul className="divide-border mb-4 divide-y text-sm">
              {situacao.provedores.map((p) => (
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
            {situacao.modo === "real" && situacao.provedores.some((p) => !p.configurado) && (
              <p className={texto}>{t("naoConfiguradoTexto")}</p>
            )}
            <p className="text-muted mb-6 text-xs">{t("semSegredos")}</p>

            <h2 className={subtitulo}>{t("retornoTitulo")}</h2>
            <p className={texto}>{t("retornoTexto")}</p>
            {situacao.provedores.map((p) => (
              <div key={p.id} className="mb-3">
                <p className="text-text text-xs font-semibold">{t(`provedores.${p.id}`)}</p>
                <code className={codigo}>{p.retorno}</code>
              </div>
            ))}
          </Cartao>
        </div>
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

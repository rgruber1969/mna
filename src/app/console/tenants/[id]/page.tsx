import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { BotaoLimparRede } from "@/components/cadastros/rede-do-escritorio";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { obterAcesso } from "@/server/services/acesso";
import { obterTenant } from "@/server/services/console";
import { enderecoDeRetorno, PROVEDORES_SOCIAIS } from "@/server/services/login-social";
import { EstruturaDoConsole } from "@/components/acesso/cabecalho";
import { ExigeSegundoFator } from "@/components/acesso/telas";
import { FormConvidarAdministrador } from "@/components/acesso/formularios";
import { suspenderTenantAcao } from "@/app/acoes/usuarios";
import { BotaoDeAcao, FormRenomearTenant, FormRetencaoDaAuditoria } from "@/components/usuarios/formularios";
import { Cartao, Carregando, Titulo } from "@/components/ui/basicos";

const DATA_E_HORA = { dateStyle: "short", timeStyle: "medium" } as const;

const codigo = "bg-surface text-text block rounded-md px-3 py-2 font-mono text-xs break-all select-all";

/**
 * Logo depois de criar o tenant (?novo=1): o que falta fora do sistema para o
 * endereço funcionar (DNS sem curinga, HTTPS da máquina e endereços de retorno
 * do login social, que os provedores não aceitam com curinga).
 */
async function ProximosPassos({ slug, endereco }: { slug: string; endereco: string }) {
  const t = await getTranslations("console.tenant.proximos");
  const tl = await getTranslations("console.loginSocial");
  const subtitulo = "text-text mt-4 mb-1 text-sm font-semibold";
  const texto = "text-muted mb-2 text-sm leading-relaxed";
  return (
    <Cartao largura="max-w-3xl">
      <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
      <p className={texto}>{t("intro", { endereco })}</p>
      <h2 className={subtitulo}>{t("dnsTitulo")}</h2>
      <p className={texto}>{t("dnsTexto", { endereco })}</p>
      <h2 className={subtitulo}>{t("httpsTitulo")}</h2>
      <p className={texto}>{t("httpsTexto", { endereco })}</p>
      <h2 className={subtitulo}>{t("loginTitulo")}</h2>
      <p className={texto}>{t("loginTexto")}</p>
      {PROVEDORES_SOCIAIS.map((p) => (
        <div key={p} className="mb-2">
          <p className="text-muted text-xs font-medium">{tl(`provedores.${p}`)}</p>
          <code className={codigo}>{enderecoDeRetorno(slug, p)}</code>
        </div>
      ))}
      <Link href="/login-google-microsoft" className="text-primary text-sm">
        {t("verTodos")}
      </Link>
    </Cartao>
  );
}

async function Detalhe({ id, novo }: { id: Promise<string>; novo: Promise<boolean> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  if (!acesso.usuario.doisFatoresAtivo) redirect("/configurar-2fa");
  if (!acesso.segundoFatorNaSessao) return <ExigeSegundoFator />;
  const ten = await obterTenant(acesso, await id);
  if (!ten) notFound();
  const dominio = process.env.APP_DOMINIO ?? "localhost:3000";
  const t = await getTranslations("console.tenant");
  const formatar = await getFormatter();
  const tt = await getTranslations("termos.console");

  return (
    <EstruturaDoConsole usuario={acesso.usuario}>
      <main className="bg-surface flex flex-1 flex-wrap items-start justify-start gap-6 px-4 py-10">
        {(await novo) && <ProximosPassos slug={ten.slug} endereco={`${ten.slug}.${dominio}`} />}
        <Cartao largura="max-w-xl">
          <Link href="/" className="text-primary text-sm">
            {t("voltar")}
          </Link>
          <Titulo sobre={t("sobre")}>{ten.nome}</Titulo>
          <dl className="text-sm">
            <dt className="text-muted">{t("endereco")}</dt>
            <dd className="text-text mb-4">
              {ten.slug}.{dominio}
            </dd>
            <dt className="text-muted">{t("administradores")}</dt>
            <dd className="text-text mb-4">
              {ten.administradores}
              <Link href={`/tenants/${ten.id}/usuarios`} className="text-primary ml-3">
                {tt("ver")}
              </Link>
            </dd>
            <dt className="text-muted">{t("situacao")}</dt>
            <dd className="mb-4">
              {ten.suspensoEm ? (
                <span className="text-danger">
                  {t("suspensoDesde", { data: formatar.dateTime(ten.suspensoEm, DATA_E_HORA) })}
                </span>
              ) : (
                <span className="text-success">{t("ativo")}</span>
              )}
            </dd>
          </dl>
          <BotaoDeAcao
            acao={suspenderTenantAcao}
            campos={{ id: ten.id, valor: ten.suspensoEm ? "nao" : "sim" }}
            rotulo={ten.suspensoEm ? t("reativar") : t("suspender")}
            confirmar={ten.suspensoEm ? t("confirmarReativar") : t("confirmarSuspender")}
            perigo={!ten.suspensoEm}
          />
          {ten.convitesPendentes.length > 0 && (
            <>
              <h2 className="text-text mt-4 mb-2 text-sm font-semibold">{t("convitesPendentes")}</h2>
              <ul className="text-muted text-sm">
                {ten.convitesPendentes.map((c) => (
                  <li key={c.email + c.expiraEm.toISOString()}>
                    {t("conviteVence", {
                      nome: c.nome,
                      email: c.email,
                      data: formatar.dateTime(c.expiraEm, DATA_E_HORA),
                    })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Cartao>
        <div className="flex w-full max-w-sm flex-col gap-6">
          <Cartao largura="max-w-sm">
            <Titulo sobre={t("convidarSobre")}>{t("convidarTitulo")}</Titulo>
            <FormConvidarAdministrador tenantId={ten.id} />
          </Cartao>
          <Cartao largura="max-w-sm">
            <Titulo sobre={t("edicaoSobre")}>{t("nomeTitulo")}</Titulo>
            <p className="text-muted mb-4 text-sm">{t("enderecoFixo")}</p>
            <FormRenomearTenant id={ten.id} nome={ten.nome} />
          </Cartao>
          <Cartao largura="max-w-sm">
            <Titulo sobre={t("redeSobre")}>{t("redeTitulo")}</Titulo>
            <BotaoLimparRede tenantId={ten.id} itens={ten.itensDaRede} />
          </Cartao>
          <Cartao largura="max-w-sm">
            <Titulo sobre={t("edicaoSobre")}>{t("retencaoTitulo")}</Titulo>
            <FormRetencaoDaAuditoria id={ten.id} meses={ten.retencaoAuditoriaMeses} />
          </Cartao>
        </div>
      </main>
    </EstruturaDoConsole>
  );
}

export default function Page({ params, searchParams }: PageProps<"/console/tenants/[id]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Detalhe id={params.then((p) => p.id)} novo={searchParams.then((q) => q.novo === "1")} />
    </Suspense>
  );
}

import { connection } from "next/server";
import { headers } from "next/headers";
import { registrarBloqueioPorRede } from "@/server/services/rede-do-escritorio";
import { notFound, redirect } from "next/navigation";
import Image from "next/image";
import { Suspense, type ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { useTranslations } from "next-intl";
import { produto } from "@/config/produto";
import { textoDosTermos, VERSAO_DOS_TERMOS } from "@/config/termos";
import { FormAceitarTermos } from "./aceite-dos-termos";
import { obterAcesso, pendenciaDeDoisFatores, type Acesso } from "@/server/services/acesso";
import { obterConvite } from "@/server/services/convites";
import { Cartao, Carregando, Moldura, Titulo } from "@/components/ui/basicos";
import { FundoDeLinhas } from "@/components/ui/fundo-de-linhas";
import { EstruturaDoConsole, EstruturaDoTenant } from "./cabecalho";
import { FormFoto } from "@/components/conta/formulario-foto";
import { TabelaDeConexoes } from "@/components/conta/conexoes-mcp";
import { minhasConexoes } from "@/server/services/oauth-mcp";
import { dadosDoTour } from "@/server/services/tour-guiado";
import { idsDosPassosDoTour } from "@/config/tour-guiado";
import Link from "next/link";
import { botoesDeLoginSocial, type BotaoSocial } from "@/server/services/login-social";
import { AvisoDaEntrada, AvisoDoConvite } from "./aviso-da-entrada";
import { FormAutenticador, FormSair } from "./formularios";
import { BotoesDeLoginSocial } from "./login-social";
import {
  BotaoEntrarComPasskey,
  FormCriarPasskey,
  FormEsqueciSenha,
  FormPedirLink,
  FormRedefinirSenha,
  FormUsarLink,
} from "./passkey-e-link";
import { FormConvite, FormEntrar, FormEntrarSoComEmail, FormSegundoFator } from "./formularios";

/** Telas de acesso compartilhadas pelo console e pelos tenants. */

/** Logotipo da RGRUBER para fundo escuro (docs/marca/rgruber; mínimo de 120 px de largura). */
export function LogoRgruber() {
  const t = useTranslations("comum.basicos");
  return (
    <Image
      src="/marca/rgruber-horizontal-negativa.svg"
      alt={t("logoAlt")}
      width={200}
      height={57}
      priority
      unoptimized
    />
  );
}

/**
 * Tela de entrada. Com `marca` (console), fundo escuro, logotipo acima do
 * cartão, título próprio em destaque e sem rodapé.
 */
export function TelaEntrar({
  titulo,
  marca,
  linhas = false,
  soComEmail = false,
  logoDoTenant,
  loginSocial = [],
}: {
  titulo: string;
  marca?: ReactNode;
  /** Logo do tenant (white label), acima do nome do produto. */
  logoDoTenant?: ReactNode;
  /** Fundo escuro com linhas animadas (entrada do tenant). */
  linhas?: boolean;
  /** Entrada de desenvolvimento (só e-mail) disponível neste endereço. */
  soComEmail?: boolean;
  /** Botões de Google e Microsoft (item 3): reais se configurados; senão, simulados fora da produção. */
  loginSocial?: BotaoSocial[];
}) {
  const t = useTranslations("acesso.entrada");
  const tSenha = useTranslations("acesso.senha");
  return (
    <Moldura
      destaque={Boolean(marca) || linhas}
      logo={marca ?? logoDoTenant}
      rodape={!marca}
      fundo={linhas ? <FundoDeLinhas /> : undefined}
    >
      <Cartao>
        <header className="mb-6">
          <h1 className="text-primary text-4xl font-bold tracking-tight">{produto.nome}</h1>
          <h2 className="text-text mt-1 text-xl font-medium">{titulo}</h2>
        </header>
        <Suspense>
          <AvisoDaEntrada />
        </Suspense>
        <FormEntrar />
        <details className="mt-4">
          <summary className="text-primary cursor-pointer text-sm font-medium">{tSenha("esqueci")}</summary>
          <div className="mt-4">
            <FormEsqueciSenha />
          </div>
        </details>
        <div className="border-border my-6 border-t" />
        <BotaoEntrarComPasskey />
        {loginSocial.length > 0 && <BotoesDeLoginSocial botoes={loginSocial} />}
        <details className="mt-4">
          <summary className="text-primary cursor-pointer text-sm font-medium">{t("receberLink")}</summary>
          <div className="mt-4">
            <FormPedirLink />
          </div>
        </details>
        {soComEmail && <FormEntrarSoComEmail emailPadrao={process.env.DEV_EMAIL_PADRAO || undefined} />}
      </Cartao>
    </Moldura>
  );
}

export function TelaSegundoFator() {
  const t = useTranslations("acesso");
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("geral.verificacaoEmDuasEtapas")}>{t("segundoFator.titulo")}</Titulo>
        <FormSegundoFator />
      </Cartao>
    </Moldura>
  );
}

async function ConteudoConvite({ token }: { token: Promise<string> }) {
  await connection();
  const t = await getTranslations("acesso.convite");
  const tokenDoConvite = await token;
  const c = await obterConvite((await headers()).get("host"), tokenDoConvite);
  if (!c) notFound();
  // Aceitar com Google ou Microsoft: só convites de tenant (o console não tem login social).
  const botoes = c.onde !== null ? botoesDeLoginSocial() : [];
  return (
    <>
      <Titulo sobre={t("sobre")}>{t("ola", { nome: c.nome })}</Titulo>
      <Suspense>
        <AvisoDoConvite />
      </Suspense>
      <p className="text-muted mb-6 text-sm">
        {t.rich("intro", {
          onde: c.onde ?? t("ondeConsole"),
          email: c.email,
          destaque: (partes) => <strong className="text-text">{partes}</strong>,
        })}{" "}
        {c.contaExiste ? t("contaExiste") : t("contaNova")}
      </p>
      <FormConvite token={tokenDoConvite} contaExiste={c.contaExiste} nome={c.nome} />
      {botoes.length > 0 && (
        <>
          <div className="border-border my-6 border-t" />
          <p className="text-muted text-sm">{t("social.texto")}</p>
          <BotoesDeLoginSocial botoes={botoes} convite={tokenDoConvite} />
        </>
      )}
    </>
  );
}

export function TelaConvite({ token }: { token: Promise<string> }) {
  return (
    <Moldura>
      <Cartao>
        <Suspense fallback={<Carregando />}>
          <ConteudoConvite token={token} />
        </Suspense>
      </Cartao>
    </Moldura>
  );
}

export function TelaLink({ token }: { token: Promise<string> }) {
  const t = useTranslations("acesso");
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("link.sobre")}>{t("geral.entrar")}</Titulo>
        <p className="text-muted mb-6 text-sm">{t("link.texto")}</p>
        <Suspense fallback={<Carregando />}>
          <TokenDoLink token={token} />
        </Suspense>
      </Cartao>
    </Moldura>
  );
}

/** Tela do link de "Esqueci minha senha" (vale 15 min, uma vez, só neste endereço). */
export function TelaRedefinirSenha({ token }: { token: Promise<string> }) {
  const t = useTranslations("acesso.senha");
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
        <p className="text-muted mb-6 text-sm">{t("texto")}</p>
        <Suspense fallback={<Carregando />}>
          <TokenDaSenha token={token} />
        </Suspense>
      </Cartao>
    </Moldura>
  );
}

async function TokenDaSenha({ token }: { token: Promise<string> }) {
  return <FormRedefinirSenha token={decodeURIComponent(await token)} />;
}

async function TokenDoLink({ token }: { token: Promise<string> }) {
  return <FormUsarLink token={decodeURIComponent(await token)} />;
}

/**
 * Portão do 2FA (autenticacao-e-sessao.md, "Exigência no tenant"): sem fator
 * configurado, vai para a configuração; com fator, mas sessão aberta só com
 * senha ou link, pede para entrar de novo. Devolve null quando está tudo em dia.
 */
export function portaoDeDoisFatores(acesso: Acesso) {
  if (acesso.area === "tenant" && acesso.foraDaRede) return <ForaDaRede acesso={acesso} />;
  const pendencia = pendenciaDeDoisFatores(acesso);
  if (pendencia === "configurar") redirect("/configurar-2fa");
  if (pendencia === "reentrar") return <ExigeSegundoFator />;
  // Termos de uso: depois do 2FA em dia (o aceite já sai de uma sessão segura).
  if (acesso.area === "tenant" && acesso.termosPendentes) return <AceiteDosTermos acesso={acesso} />;
  return null;
}

/** Primeiro acesso: os termos de uso por inteiro, a caixa "Li e aceito" e Sair. */
async function AceiteDosTermos({ acesso }: { acesso: Extract<Acesso, { area: "tenant" }> }) {
  const t = await getTranslations("termos.tela");
  const texto = textoDosTermos(acesso.tenant.nomeExibido);
  const versao = VERSAO_DOS_TERMOS.split("-").reverse().join("/");
  return (
    <Moldura>
      <Cartao largura="max-w-2xl">
        <Titulo sobre={t("sobre")}>{texto.titulo}</Titulo>
        <p className="text-muted mb-4 text-sm">{t("intro", { tenant: acesso.tenant.nomeExibido, versao })}</p>
        <div
          className="border-border bg-surface mb-6 max-h-[50vh] overflow-y-auto rounded-md border p-4 text-sm"
          tabIndex={0}
          aria-label={texto.titulo}
        >
          {texto.secoes.map((secao) => (
            <section key={secao.titulo} className="mb-4 last:mb-0">
              <h2 className="text-text mb-1 font-semibold">{secao.titulo}</h2>
              {secao.paragrafos.map((paragrafo) => (
                <p key={paragrafo} className="text-text mb-2 leading-relaxed last:mb-0">
                  {paragrafo}
                </p>
              ))}
            </section>
          ))}
        </div>
        <FormAceitarTermos />
        <div className="mt-4 text-sm">
          <FormSair />
        </div>
      </Cartao>
    </Moldura>
  );
}

async function ConteudoConfigurar2fa() {
  await connection();
  const t = await getTranslations("acesso.configurar2fa");
  const acesso = await obterAcesso(new Headers(await headers()));
  if (!acesso) redirect("/entrar");
  if (pendenciaDeDoisFatores(acesso) !== "configurar") redirect("/");
  return (
    <>
      <p className="text-muted mb-6 text-sm">
        {acesso.area === "console"
          ? t("exigeConsole")
          : t("exigeTenant", { tenant: acesso.tenant.nomeExibido })}{" "}
        {t("escolha")}
      </p>
      <h2 className="text-text mb-2 text-sm font-semibold">{t("opcaoPasskey")}</h2>
      <FormCriarPasskey reentrar />
      <div className="border-border my-6 border-t" />
      <h2 className="text-text mb-2 text-sm font-semibold">{t("opcaoAutenticador")}</h2>
      <FormAutenticador />
    </>
  );
}

/** Configuração obrigatória do 2FA: quando exigido e sem fator, só esta tela fica disponível. */
export function TelaConfigurar2fa() {
  const t = useTranslations("acesso.geral");
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("seguranca")}>{t("verificacaoEmDuasEtapas")}</Titulo>
        <Suspense fallback={<Carregando />}>
          <ConteudoConfigurar2fa />
        </Suspense>
      </Cartao>
    </Moldura>
  );
}

/** Aviso para quem precisa entrar de novo com dois fatores (ex.: só usou a senha). */
/** Fora da rede do escritório (ADR-0033): aviso com o endereço da própria pessoa e "Sair". */
async function ForaDaRede({ acesso }: { acesso: Extract<Acesso, { area: "tenant" }> }) {
  await registrarBloqueioPorRede(acesso).catch(() => undefined);
  const t = await getTranslations("acesso");
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("geral.seguranca")}>{t("foraDaRede.titulo")}</Titulo>
        <p className="text-muted mb-3 text-sm">
          {t("foraDaRede.texto", { tenant: acesso.tenant.nomeExibido })}
        </p>
        <p className="text-text mb-6 text-sm">
          {t("foraDaRede.seuIp")} <strong>{acesso.foraDaRede?.ip ?? t("foraDaRede.desconhecido")}</strong>
        </p>
        <FormSair />
      </Cartao>
    </Moldura>
  );
}

export function ExigeSegundoFator() {
  const t = useTranslations("acesso");
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("geral.seguranca")}>{t("exigeSegundoFator.titulo")}</Titulo>
        <p className="text-muted mb-6 text-sm">{t("exigeSegundoFator.texto")}</p>
        <FormSair />
      </Cartao>
    </Moldura>
  );
}

/** Tour guiado (protótipo de 2026-12-07): situação do último tour e "Ver o tour de novo". */
async function CartaoDoTour({ acesso }: { acesso: Acesso }) {
  const t = await getTranslations("tour.minhaConta");
  const ta = await getTranslations("acesso");
  const d = await dadosDoTour(acesso);
  const data = d.em ? d.em.split("-").reverse().join("/") : "";
  return (
    <Cartao>
      <Titulo sobre={ta("seguranca.minhaConta")}>{t("titulo")}</Titulo>
      <p className="text-muted mb-4 text-sm">
        {t("texto", { n: idsDosPassosDoTour(d).length })} {d.situacao ? t(d.situacao, { data }) : t("nunca")}
      </p>
      <Link
        href="/?tour=1"
        className="border-primary text-primary inline-flex h-9 items-center rounded-lg border-[1.5px] px-4 text-sm font-bold"
      >
        {t("rever")}
      </Link>
    </Cartao>
  );
}

async function ConteudoSeguranca() {
  await connection();
  const t = await getTranslations("acesso");
  const acesso = await obterAcesso(new Headers(await headers()));
  if (!acesso) redirect("/entrar");
  const conteudo = (
    <main className="bg-surface flex flex-1 flex-wrap items-start justify-center gap-6 px-4 py-10">
      <Cartao>
        <Titulo sobre={t("seguranca.minhaConta")}>{t("seguranca.foto")}</Titulo>
        <FormFoto nome={acesso.usuario.nome} foto={acesso.usuario.foto} />
      </Cartao>
      <Cartao>
        <Titulo sobre={t("geral.seguranca")}>{t("seguranca.passkey")}</Titulo>
        {acesso.usuario.temPasskey && (
          <p className="text-success mb-4 text-sm">{t("seguranca.jaTemPasskey")}</p>
        )}
        <FormCriarPasskey />
      </Cartao>
      <Cartao>
        <Titulo sobre={t("geral.seguranca")}>{t("seguranca.autenticador")}</Titulo>
        {acesso.usuario.temAutenticador ? (
          <p className="text-success text-sm">{t("seguranca.autenticadorAtivo")}</p>
        ) : (
          <FormAutenticador />
        )}
      </Cartao>
      {acesso.area === "console" && (
        <Cartao largura="max-w-xl">
          <Titulo sobre={t("geral.seguranca")}>{t("politicaDeSenhas.titulo")}</Titulo>
          <div className="text-text space-y-3 text-sm">
            {t("politicaDeSenhas.texto")
              .split("\n\n")
              .map((p) => (
                <p key={p} className="whitespace-pre-line">
                  {p}
                </p>
              ))}
          </div>
        </Cartao>
      )}
      {acesso.area === "tenant" && !pendenciaDeDoisFatores(acesso) && <CartaoDoTour acesso={acesso} />}
      {acesso.area === "tenant" && !pendenciaDeDoisFatores(acesso) && (
        <Cartao largura="max-w-3xl">
          <TabelaDeConexoes conexoes={await minhasConexoes(acesso)} />
        </Cartao>
      )}
    </main>
  );
  // No tenant, o menu do escritório; no console, o menu lateral do console.
  if (acesso.area === "tenant") return <EstruturaDoTenant acesso={acesso}>{conteudo}</EstruturaDoTenant>;
  return <EstruturaDoConsole usuario={acesso.usuario}>{conteudo}</EstruturaDoConsole>;
}

export function TelaSeguranca() {
  return (
    <Suspense fallback={<Carregando />}>
      <ConteudoSeguranca />
    </Suspense>
  );
}

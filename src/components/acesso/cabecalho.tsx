import Link from "next/link";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { AssinaturaRgruber, Avatar } from "@/components/ui/basicos";
import { produto } from "@/config/produto";
import { FormSair } from "./formularios";
import { CascaDoTenant } from "./casca-do-tenant";
import { MenuDoConsole } from "./menu-do-console";
import type { AcessoTenant } from "@/server/services/acesso";
import { marcaPorSlug } from "@/server/services/marca";
import { menuDoUsuario } from "@/server/services/menu";
import { minhasNotificacoes } from "@/server/services/notificacoes";
import type { DadosDoTour } from "@/server/services/tour-guiado";

/** Usuário (com foto), "Minha conta" e sair, na barra do console. */
async function Usuario({ usuario }: { usuario: { nome: string; foto?: string | null } }) {
  const t = await getTranslations("cabecalho");
  return (
    <div className="flex items-center gap-4 text-sm">
      <Link href="/seguranca" className="text-muted flex items-center gap-2" title={t("minhaConta")}>
        <Avatar nome={usuario.nome} foto={usuario.foto} />
        <span className="hidden sm:inline">{usuario.nome}</span>
      </Link>
      <Link href="/seguranca" className="text-primary font-medium">
        {t("minhaConta")}
      </Link>
      <FormSair />
    </div>
  );
}

/** Barra superior: nome da área e usuário (no console, os links ficam no menu lateral). */
export async function Cabecalho({
  area,
  usuario,
}: {
  area: string;
  usuario: { nome: string; foto?: string | null };
}) {
  return (
    <header className="border-border bg-background flex items-center justify-between border-b px-6 py-4">
      <Link href="/" className="text-primary font-semibold">
        {area}
      </Link>
      <Usuario usuario={usuario} />
    </header>
  );
}

/**
 * Estrutura das telas do console da plataforma: menu lateral com as áreas do
 * console (tenants, referências de mercado, IA, login social, equipe, sobre)
 * e barra superior com o nome e o usuário.
 */
export async function EstruturaDoConsole({
  usuario,
  children,
}: {
  usuario: { nome: string; foto?: string | null };
  children: ReactNode;
}) {
  const t = await getTranslations("cabecalho");
  const tr = await getTranslations("referenciasDeMercado");
  const itens = [
    { href: "/", nome: t("tenants") },
    { href: "/referencias-de-mercado", nome: tr("link") },
    { href: "/inteligencia-artificial", nome: t("ia") },
    { href: "/login-google-microsoft", nome: t("loginSocial") },
    { href: "/equipe", nome: t("equipe") },
    { href: "/documentacao", nome: t("documentacao") },
    { href: "/sobre", nome: t("sobre") },
  ];
  return (
    <>
      <Cabecalho area={`${produto.nome} · Console`} usuario={usuario} />
      <div className="flex flex-1 flex-col md:flex-row">
        <aside className="border-border bg-background border-b p-3 md:w-60 md:shrink-0 md:border-r md:border-b-0">
          <MenuDoConsole itens={itens} rotulo={t("menuDoConsole")} />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </>
  );
}

/**
 * Estrutura das telas do tenant: menu lateral com os itens que a pessoa pode
 * ver (grupos, favoritos, recolher), cabeçalho (busca, notificações, usuário
 * com tema) e rodapé.
 */
export async function EstruturaDoTenant({
  acesso,
  tour,
  children,
}: {
  acesso: AcessoTenant;
  /** Só na tela inicial (tour guiado do primeiro acesso). */
  tour?: DadosDoTour;
  children: ReactNode;
}) {
  const [menu, notificacoes, marca, t] = await Promise.all([
    menuDoUsuario(acesso),
    minhasNotificacoes(acesso),
    marcaPorSlug(acesso.tenant.slug),
    getTranslations("rodape"),
  ]);
  return (
    <CascaDoTenant
      grupos={menu.grupos}
      favoritosIniciais={menu.favoritos}
      recolhidoInicial={menu.recolhido}
      marca={{
        nome: acesso.tenant.nomeExibido,
        logoClaro: marca?.logoClaro ?? null,
        logoEscuro: marca?.logoEscuro ?? null,
        icone: marca?.icone ?? null,
      }}
      usuario={{
        nome: acesso.usuario.nome,
        foto: acesso.usuario.foto,
        papel: acesso.administrador ? "administrador" : "usuario",
      }}
      tema={acesso.usuario.tema ?? "claro"}
      menuInvertido={acesso.usuario.menuInvertido ?? false}
      notificacoes={notificacoes}
      tour={tour}
      rodape={
        <>
          <span>{t("direitos", { ano: new Date().getFullYear(), produto: produto.nome })}</span>
          <AssinaturaRgruber className="" escuro="auto" />
        </>
      }
    >
      {children}
    </CascaDoTenant>
  );
}

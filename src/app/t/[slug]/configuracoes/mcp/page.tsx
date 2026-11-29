import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { obterAcesso } from "@/server/services/acesso";
import { dominio, protocolo } from "@/server/enderecos";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { Cartao, Titulo } from "@/components/ui/basicos";
import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { GuiaDoMcp } from "@/components/chaves/guia-mcp";

/** Guia completo do MCP (Configurações › APIs e IA), só para administradores, como a aba. */
async function Painel() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  if (!acesso.administrador) notFound();
  const t = await getTranslations("chaves.mcp");
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-4xl">
          <Link href="/configuracoes?aba=chaves&secao=ia" className="text-primary text-sm">
            {t("voltar")}
          </Link>
          <Titulo>{t("titulo")}</Titulo>
          <GuiaDoMcp origem={`${protocolo()}://${acesso.tenant.slug}.${dominio()}`} completo />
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

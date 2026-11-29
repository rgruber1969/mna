import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { AcessoNegado, obterAcesso } from "@/server/services/acesso";
import { detalheDaAnonimizacao } from "@/server/services/anonimizacoes";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { DetalheDaAnonimizacao } from "@/components/anonimizacao/telas";
import { Cartao } from "@/components/ui/basicos";

/** Uma anonimização: clientes e códigos, importação, negócios e acesso (item 33). */
async function Painel({ id, aba }: { id: Promise<string>; aba: Promise<string | undefined> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const detalhe = await detalheDaAnonimizacao(acesso, await id).catch((e) => {
    if (e instanceof AcessoNegado) notFound();
    throw e;
  });
  if (!detalhe) notFound();
  const t = await getTranslations("anonimizacao");
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-6xl">
          <Link href="/anonimizacoes" className="text-primary mb-2 inline-block text-sm">
            ← {t("voltar")}
          </Link>
          <DetalheDaAnonimizacao detalhe={detalhe} aba={await aba} />
        </Cartao>
      </main>
    </EstruturaDoTenant>
  );
}

export default function Page({ params, searchParams }: PageProps<"/t/[slug]/anonimizacoes/[id]">) {
  return (
    <Suspense fallback={<EsqueletoDeTela />}>
      <Painel
        id={params.then((p) => p.id)}
        aba={searchParams.then((q) => (typeof q.aba === "string" ? q.aba : undefined))}
      />
    </Suspense>
  );
}

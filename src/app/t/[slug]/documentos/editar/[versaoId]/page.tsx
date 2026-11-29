import type { Metadata } from "next";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { abrirNoEditor } from "@/server/services/editor-docx";
import { EditorDocx } from "@/components/negocios/editor-docx";
import { Carregando } from "@/components/ui/basicos";

/** Edição de DOCX no navegador (ADR-0026): página inteira com o editor. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

async function Conteudo({ versaoId, modo }: { versaoId: Promise<string>; modo: Promise<"editar" | "ver"> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const t = await getTranslations("documentos.editor");
  const somenteLeitura = (await modo) === "ver";
  const r = await abrirNoEditor(acesso, await versaoId, somenteLeitura ? "ver" : "editar");
  if ("erro" in r)
    return (
      <main className="bg-surface flex min-h-screen items-center justify-center px-4">
        <p className="text-text max-w-md text-center text-sm">{await traduzirErro(r)}</p>
      </main>
    );
  return (
    <EditorDocx
      servidor={r.servidor}
      config={r.config}
      textos={{
        carregando: t("carregando"),
        explica: somenteLeitura ? t("somenteLeitura") : t("salvarExplica"),
        foraDoAr: t("foraDoAr"),
      }}
    />
  );
}

export default function Page({ params, searchParams }: PageProps<"/t/[slug]/documentos/editar/[versaoId]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo
        versaoId={params.then((p) => p.versaoId)}
        modo={searchParams.then((q) => (q.modo === "ver" ? "ver" : "editar"))}
      />
    </Suspense>
  );
}

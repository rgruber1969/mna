import type { Metadata } from "next";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { traduzirErro } from "@/i18n/servidor";
import { obterAcesso } from "@/server/services/acesso";
import { abrirTemplateNoEditor } from "@/server/services/editor-docx";
import { EditorDocx } from "@/components/negocios/editor-docx";
import { Carregando } from "@/components/ui/basicos";

/** Edição do template no navegador (ADR-0026 e ADR-0027): salvar substitui o arquivo do template. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

async function Conteudo({ id }: { id: Promise<string> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const t = await getTranslations("documentos.editor");
  const tt = await getTranslations("templates.editor");
  const r = await abrirTemplateNoEditor(acesso, await id);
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
      textos={{ carregando: t("carregando"), explica: tt("salvarExplica"), foraDoAr: t("foraDoAr") }}
    />
  );
}

export default function Page({ params }: PageProps<"/t/[slug]/configuracoes/templates/editar/[id]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo id={params.then((p) => p.id)} />
    </Suspense>
  );
}

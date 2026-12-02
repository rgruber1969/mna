import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PaginaDoEnvio } from "@/components/envios/pagina-publica";
import { Carregando } from "@/components/ui/basicos";
import { nomeDoCookieDoEnvio } from "@/server/envio-cookie";
import { situacaoDoLink } from "@/server/services/envios-externos";

/** Página pública do envio para fora (sem login; não indexar; sem cache). */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function Conteudo({ slug, token }: { slug: Promise<string>; token: Promise<string> }) {
  await connection();
  const t = await getTranslations("envios.publico");
  const tk = await token;
  const sessao = (await cookies()).get(nomeDoCookieDoEnvio(tk))?.value;
  const s = await situacaoDoLink(await slug, tk, sessao);
  if (s.estado === "invalido")
    return (
      <main className="bg-surface flex min-h-screen items-center justify-center px-4">
        <p className="text-muted max-w-md text-center text-sm">{t("invalido")}</p>
      </main>
    );
  return <PaginaDoEnvio token={tk} situacao={s} />;
}

export default function Page({ params }: { params: Promise<{ slug: string; token: string }> }) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo slug={params.then((p) => p.slug)} token={params.then((p) => p.token)} />
    </Suspense>
  );
}

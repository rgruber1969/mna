import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { materialPorLink } from "@/server/services/ebook-formatos";
import { Carregando } from "@/components/ui/basicos";

/** Página pública do material por link privado (sem login; não indexar). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

async function Conteudo({ slug, token }: { slug: Promise<string>; token: Promise<string> }) {
  await connection();
  const t = await getTranslations("ebook");
  const m = await materialPorLink(await slug, await token);
  if (!m)
    return (
      <main className="bg-surface flex min-h-screen items-center justify-center px-4">
        <p className="text-muted max-w-md text-center text-sm">{t("publico.invalido")}</p>
      </main>
    );
  const material = t(`materiais.${m.material}` as never);
  return (
    <main className="bg-surface min-h-screen px-4 py-8 sm:py-12">
      <article className="bg-background border-border shadow-cartao mx-auto max-w-3xl rounded-2xl border">
        <header className="bg-primary text-primary-foreground rounded-t-2xl px-6 py-8 sm:px-10">
          <p className="text-sm font-semibold tracking-widest uppercase opacity-80">{material}</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">{m.codinome}</h1>
          <p className="mt-2 text-sm opacity-80">{m.escritorio}</p>
        </header>
        <div className="space-y-8 px-6 py-8 sm:px-10">
          {m.secoes.map((s, i) => (
            <section key={i}>
              <h2 className="text-text mb-2 text-lg font-semibold">{s.titulo}</h2>
              <p className="text-text text-sm leading-relaxed whitespace-pre-line">{s.texto}</p>
            </section>
          ))}
        </div>
        <footer className="border-border text-muted border-t px-6 py-4 text-xs sm:px-10">
          {t("publico.rodape", {
            escritorio: m.escritorio,
            data: new Date(m.expiraEm).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
          })}
        </footer>
      </article>
    </main>
  );
}

export default function Page({ params }: PageProps<"/t/[slug]/m/[token]">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo slug={params.then((p) => p.slug)} token={params.then((p) => p.token)} />
    </Suspense>
  );
}

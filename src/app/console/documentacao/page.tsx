import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { obterAcesso } from "@/server/services/acesso";
import { documentacaoDoConsole } from "@/server/services/documentacao";
import { EstruturaDoConsole } from "@/components/acesso/cabecalho";
import { ExigeSegundoFator } from "@/components/acesso/telas";
import { Carregando, Titulo } from "@/components/ui/basicos";
import { PaginaDaDocumentacao } from "@/components/documentacao/pagina";

/** Console: documentação do projeto em abas, só leitura (protótipo v2 aprovado em 2026-12-08). */
async function Conteudo() {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  if (!acesso.usuario.doisFatoresAtivo) redirect("/configurar-2fa");
  if (!acesso.segundoFatorNaSessao) return <ExigeSegundoFator />;
  const dados = await documentacaoDoConsole(acesso);
  const t = await getTranslations("documentacao");
  return (
    <EstruturaDoConsole usuario={acesso.usuario}>
      <main className="bg-surface flex flex-1 flex-col items-start px-4 py-8">
        <Titulo sobre={t("sobre")} ajuda={t("ajuda")}>
          {t("titulo")}
        </Titulo>
        <PaginaDaDocumentacao dados={dados} />
      </main>
    </EstruturaDoConsole>
  );
}

export default function Pagina() {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo />
    </Suspense>
  );
}

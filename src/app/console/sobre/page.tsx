import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { obterAcesso } from "@/server/services/acesso";
import { Cabecalho } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { ComponentesDeCodigoAberto } from "@/components/sobre/componentes-de-codigo-aberto";
import { TermosEPrivacidade } from "@/components/sobre/termos";
import { Abas, PainelDeAba } from "@/components/ui/abas";
import { AssinaturaRgruber, Cartao, Carregando, Titulo } from "@/components/ui/basicos";
import componentes from "@/config/componentes-de-codigo-aberto.json";
import { produto } from "@/config/produto";
import { ambienteDaVersao, VERSAO } from "@/config/versao";

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="border-border grid gap-1 border-b py-4 sm:grid-cols-[200px_1fr]">
      <dt className="text-muted text-sm">{rotulo}</dt>
      <dd className="text-text text-sm">{children}</dd>
    </div>
  );
}

/** "Sobre" no console da plataforma (pedido de 2026-11-30): versão, termos e componentes. */
async function Painel({ aba }: { aba: Promise<string | undefined> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const [t, tRodape] = await Promise.all([getTranslations("sobre"), getTranslations("rodape")]);
  return (
    <>
      <Cabecalho area={`${produto.nome} · Console`} usuario={acesso.usuario} console />
      <main className="bg-surface flex flex-1 items-start justify-center px-4 py-10">
        <Cartao largura="max-w-[1100px]">
          <Titulo sobre={t("subtituloConsole", { produto: produto.nome })}>{t("titulo")}</Titulo>
          <Abas
            inicial={await aba}
            abas={[
              { id: "versao", rotulo: t("abas.versao") },
              { id: "termos", rotulo: t("abas.termos") },
              { id: "componentes", rotulo: t("abas.componentes") },
            ]}
          >
            <PainelDeAba id="versao">
              <dl>
                <Linha rotulo={t("versao.produto")}>{produto.nome}</Linha>
                <Linha rotulo={t("versao.numero")}>{VERSAO.numero}</Linha>
                <Linha rotulo={t("versao.data")}>
                  {new Date(`${VERSAO.data}T12:00:00`).toLocaleDateString("pt-BR")}
                </Linha>
                <Linha rotulo={t("versao.ambiente")}>{t(`versao.ambientes.${ambienteDaVersao()}`)}</Linha>
                <Linha rotulo={t("versao.direitos")}>
                  <span className="flex flex-wrap items-center gap-4">
                    {tRodape("direitos", { ano: new Date().getFullYear(), produto: produto.nome })}
                    <AssinaturaRgruber className="" escuro="auto" />
                  </span>
                </Linha>
              </dl>
            </PainelDeAba>
            <PainelDeAba id="termos">
              <TermosEPrivacidade />
            </PainelDeAba>
            <PainelDeAba id="componentes">
              <ComponentesDeCodigoAberto itens={componentes} />
            </PainelDeAba>
          </Abas>
        </Cartao>
      </main>
    </>
  );
}

export default function Page({ searchParams }: PageProps<"/console/sobre">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Painel aba={searchParams.then((q) => (typeof q.aba === "string" ? q.aba : undefined))} />
    </Suspense>
  );
}

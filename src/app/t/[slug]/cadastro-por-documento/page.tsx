import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { obterAcesso } from "@/server/services/acesso";
import { leituraPorIaDisponivel } from "@/server/services/leitura-por-ia";
import { leituraDeImagemPorIaDisponivel } from "@/server/services/leitura-de-imagem-por-ia";
import { pode } from "@/server/services/permissoes/verificador";
import { obterEmpresa } from "@/server/services/empresas";
import { obterPessoa } from "@/server/services/pessoas";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { CadastroPorDocumento, type AlvoDoDocumento } from "@/components/cadastros/cadastro-por-documento";
import { Cartao, Titulo } from "@/components/ui/basicos";

/** Cadastro de empresas, pessoas e vínculos a partir de documento (ADR-0021). */
async function Painel({
  de,
  pessoaId,
  empresaId,
}: {
  de: Promise<string | undefined>;
  pessoaId: Promise<string | undefined>;
  empresaId: Promise<string | undefined>;
}) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  if (!(await pode(acesso, "empresas", "criar"))) notFound();
  const t = await getTranslations("cadastros.porDocumento");
  // "Completar dados com documento": aberto de uma pessoa ou empresa (precisa poder editá-la).
  const [idPessoa, idEmpresa] = await Promise.all([pessoaId, empresaId]);
  let alvo: AlvoDoDocumento | undefined;
  if (idPessoa || idEmpresa) {
    if (!(await pode(acesso, "empresas", "editar"))) notFound();
    if (idPessoa) {
      const p = await obterPessoa(acesso, idPessoa);
      if (!p) notFound();
      alvo = { tipo: "pessoa", id: p.id, nome: p.nome };
    } else {
      const e = await obterEmpresa(acesso, idEmpresa!);
      if (!e) notFound();
      alvo = { tipo: "empresa", id: e.id, nome: e.razaoSocial };
    }
  }
  const [comIa, comImagemIa] = await Promise.all([
    leituraPorIaDisponivel(acesso),
    leituraDeImagemPorIaDisponivel(acesso),
  ]);
  const voltar = alvo
    ? `/${alvo.tipo === "pessoa" ? "pessoas" : "empresas"}/${alvo.id}`
    : (await de) === "pessoas"
      ? "/pessoas"
      : "/empresas";
  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-2xl">
          <Link href={voltar} className="text-primary text-sm">
            {alvo
              ? t("voltarCadastro", { nome: alvo.nome })
              : voltar === "/pessoas"
                ? t("voltarPessoas")
                : t("voltarEmpresas")}
          </Link>
          <Titulo sobre={t("sobre")}>{alvo ? t("tituloCompletar", { nome: alvo.nome }) : t("titulo")}</Titulo>
          {alvo && (
            <p className="text-text mb-4 text-sm">
              {t(alvo.tipo === "pessoa" ? "completarPessoa" : "completarEmpresa")}
            </p>
          )}
          <CadastroPorDocumento iaDisponivel={comIa} imagemIaDisponivel={comImagemIa} alvo={alvo} />
        </Cartao>
      </main>
    </EstruturaDoTenant>
  );
}

export default function Page({ searchParams }: PageProps<"/t/[slug]/cadastro-por-documento">) {
  return (
    <Suspense fallback={<EsqueletoDeTela />}>
      <Painel
        de={searchParams.then((s) => (typeof s.de === "string" ? s.de : undefined))}
        pessoaId={searchParams.then((s) => (typeof s.pessoa === "string" ? s.pessoa : undefined))}
        empresaId={searchParams.then((s) => (typeof s.empresa === "string" ? s.empresa : undefined))}
      />
    </Suspense>
  );
}

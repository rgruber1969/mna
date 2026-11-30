import { EsqueletoDeTela } from "@/components/ui/esqueletos";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { obterAcesso } from "@/server/services/acesso";
import { listarPerfis } from "@/server/services/perfis";
import { ORDENS_DE_PESSOAS, paginaDePessoas } from "@/server/services/pessoas";
import { lerPedido } from "@/config/paginacao";
import { Paginacao, TituloOrdenavel } from "@/components/ui/lista";
import { pode } from "@/server/services/permissoes/verificador";
import { AcessoDaPessoa } from "@/components/cadastros/acesso-da-pessoa";
import { EstruturaDoTenant } from "@/components/acesso/cabecalho";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { Avatar, Cartao, Etiqueta, Titulo, estiloTabela } from "@/components/ui/basicos";

/** Pessoas do tenant, com ou sem acesso ao sistema (dominio.md, "Pessoa e usuário"). */
async function Painel({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  if (!(await pode(acesso, "empresas", "ver"))) notFound();
  const t = await getTranslations("cadastros.pessoas");
  const tDoc = await getTranslations("cadastros.porDocumento");
  const parametros = await busca;
  const filtro = {
    busca: typeof parametros.busca === "string" ? parametros.busca : "",
    inativas: typeof parametros.inativas === "string" ? parametros.inativas : "",
  };
  const pedido = lerPedido(parametros, ORDENS_DE_PESSOAS, "nome");
  const [pagina, podeCriar, perfisDoConvite] = await Promise.all([
    paginaDePessoas(acesso, { busca: filtro.busca, inativas: filtro.inativas === "sim" }, pedido),
    pode(acesso, "empresas", "criar"),
    // Perfis do tenant oferecidos no convite (só administradores convidam).
    acesso.administrador
      ? listarPerfis(acesso).then((r) => r.perfis.filter((x) => x.camada === "tenant"))
      : Promise.resolve([]),
  ]);

  return (
    <EstruturaDoTenant acesso={acesso}>
      <main className="flex flex-1 items-start justify-start px-4 py-6 sm:px-6">
        <Cartao largura="max-w-3xl">
          <div className="flex items-start justify-between gap-4">
            <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
            {podeCriar && (
              <span className="flex shrink-0 flex-wrap justify-end gap-2">
                <Link
                  href="/cadastro-por-documento?de=pessoas"
                  className="border-primary text-primary shrink-0 rounded-md border px-3 py-2 text-sm font-medium"
                >
                  {tDoc("botao")}
                </Link>
                <Link
                  href="/pessoas/nova"
                  className="bg-primary text-primary-foreground shrink-0 rounded-md px-3 py-2 text-sm font-medium"
                >
                  {t("nova")}
                </Link>
              </span>
            )}
          </div>
          <form className="mb-4 flex flex-wrap items-center gap-4">
            <input
              name="busca"
              defaultValue={filtro.busca}
              aria-label={t("buscarAria")}
              placeholder={t("buscarPlaceholder")}
              className="border-border bg-background text-text w-full max-w-xs rounded-md border px-3 py-2 text-sm"
            />
            <label className="text-muted flex items-center gap-1 text-sm">
              <input type="checkbox" name="inativas" value="sim" defaultChecked={filtro.inativas === "sim"} />{" "}
              {t("mostrarInativas")}
            </label>
            <button className="text-primary text-sm font-medium">{t("buscar")}</button>
          </form>
          {pagina.total === 0 ? (
            <p className="text-muted text-sm">{t("nenhuma")}</p>
          ) : (
            <div className="-mx-2 overflow-x-auto">
              <table className={estiloTabela.tabela}>
                <thead className={estiloTabela.cabecalho}>
                  <tr>
                    <TituloOrdenavel
                      rotulo={t("colNome")}
                      campo="nome"
                      pedido={pedido}
                      caminho="/pessoas"
                      parametros={parametros}
                      className={estiloTabela.th}
                    />
                    <th className={estiloTabela.th}>{t("colEmpresas")}</th>
                    <th className={`${estiloTabela.th} text-right`}>{t("colAcesso")}</th>
                  </tr>
                </thead>
                <tbody>
                  {pagina.itens.map((p) => (
                    <tr key={p.id} className={`${estiloTabela.linha} ${estiloTabela.linhaClicavel}`}>
                      <td className={estiloTabela.td}>
                        <span className="flex items-center gap-4">
                          <Avatar nome={p.nome} foto={p.foto} tamanho={40} />
                          <span className="min-w-0">
                            <Link
                              href={`/pessoas/${p.id}`}
                              className={`text-text block font-semibold ${estiloTabela.linkDaLinha}`}
                            >
                              {p.nome}
                              {p.inativa && (
                                <span className="text-muted ml-2 text-xs font-normal">{t("inativa")}</span>
                              )}
                            </Link>
                            {p.email && <span className="text-muted block truncate text-xs">{p.email}</span>}
                          </span>
                        </span>
                      </td>
                      <td className={estiloTabela.td}>
                        <span className="flex flex-wrap gap-1">
                          {p.empresas.length === 0 ? (
                            <span className="text-muted text-xs">—</span>
                          ) : (
                            p.empresas.map((e) => <Etiqueta key={e}>{e}</Etiqueta>)
                          )}
                        </span>
                      </td>
                      <td className={`${estiloTabela.td} text-right`}>
                        <AcessoDaPessoa
                          acesso={p.acesso}
                          nome={p.nome}
                          email={p.email}
                          podeConvidar={acesso.administrador}
                          perfis={perfisDoConvite}
                          soIcone
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Paginacao pagina={pagina} caminho="/pessoas" parametros={parametros} />
            </div>
          )}
        </Cartao>
      </main>
    </EstruturaDoTenant>
  );
}

export default function Page({ searchParams }: PageProps<"/t/[slug]/pessoas">) {
  return (
    <Suspense fallback={<EsqueletoDeTela />}>
      <Painel busca={searchParams as Promise<Record<string, string | string[] | undefined>>} />
    </Suspense>
  );
}

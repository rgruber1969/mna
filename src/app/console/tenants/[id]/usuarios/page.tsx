import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { obterAcesso } from "@/server/services/acesso";
import { usuariosDoTenantComAceite } from "@/server/services/termos";
import { EstruturaDoConsole } from "@/components/acesso/cabecalho";
import { ExigeSegundoFator } from "@/components/acesso/telas";
import { Cartao, Carregando, Etiqueta, Titulo, estiloTabela } from "@/components/ui/basicos";

const DATA_E_HORA = { dateStyle: "short", timeStyle: "medium" } as const;

/** Console: usuários ativos de um tenant e o aceite dos termos de uso (consulta auditada). */
async function Lista({ id }: { id: Promise<string> }) {
  await connection();
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "console") redirect("/entrar");
  if (!acesso.usuario.doisFatoresAtivo) redirect("/configurar-2fa");
  if (!acesso.segundoFatorNaSessao) return <ExigeSegundoFator />;
  const dados = await usuariosDoTenantComAceite(acesso, await id);
  if (!dados) notFound();
  const t = await getTranslations("termos.console");
  const ts = await getTranslations("termos.situacao");
  const formatar = await getFormatter();
  const versao = dados.versao.split("-").reverse().join("/");

  return (
    <EstruturaDoConsole usuario={acesso.usuario}>
      <main className="bg-surface flex flex-1 items-start justify-center px-4 py-10">
        <Cartao largura="max-w-5xl">
          <Link href={`/tenants/${dados.tenant.id}`} className="text-primary text-sm">
            {t("voltar")}
          </Link>
          <Titulo sobre={t("sobre")} ajuda={t("ajuda")}>{`${t("titulo")}: ${dados.tenant.nome}`}</Titulo>
          <p className="text-muted mb-4 text-sm">{t("intro", { versao })}</p>
          {dados.usuarios.length === 0 ? (
            <p className="text-muted text-sm">{t("nenhum")}</p>
          ) : (
            <div className="-mx-2 overflow-x-auto">
              <table className={estiloTabela.tabela}>
                <thead className={estiloTabela.cabecalho}>
                  <tr>
                    <th className={estiloTabela.th}>{t("colunaNome")}</th>
                    <th className={estiloTabela.th}>{t("colunaAceite")}</th>
                    <th className={estiloTabela.th}>{t("colunaOrigem")}</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.usuarios.map((u) => (
                    <tr key={u.id} className={estiloTabela.linha}>
                      <td className={estiloTabela.td}>
                        <span className="text-text block font-semibold">
                          {u.nome} {u.administrador && <Etiqueta>{t("administrador")}</Etiqueta>}
                        </span>
                        <span className="text-muted block text-xs">{u.email}</span>
                      </td>
                      <td className={estiloTabela.td}>
                        {u.aceite ? (
                          <Etiqueta tom="sucesso">
                            {ts("aceito", { data: formatar.dateTime(u.aceite.aceitoEm, DATA_E_HORA) })}
                          </Etiqueta>
                        ) : dados.exigido ? (
                          <Etiqueta tom="perigo">{ts("pendente")}</Etiqueta>
                        ) : (
                          <Etiqueta tom="neutra">{ts("naoExigido")}</Etiqueta>
                        )}
                      </td>
                      <td className={`${estiloTabela.td} max-w-xs`}>
                        {u.aceite && (
                          <>
                            <span className="text-text block text-xs">{u.aceite.ip ?? "—"}</span>
                            <span
                              className="text-muted block truncate text-xs"
                              title={u.aceite.navegador ?? ""}
                            >
                              {u.aceite.navegador ?? "—"}
                            </span>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      </main>
    </EstruturaDoConsole>
  );
}

export default function Page({ params }: PageProps<"/console/tenants/[id]/usuarios">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Lista id={params.then((p) => p.id)} />
    </Suspense>
  );
}

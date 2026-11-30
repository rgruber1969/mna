import { connection } from "next/server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { obterAcesso } from "@/server/services/acesso";
import { consultaDosParametros, pedidoDeAutorizacao } from "@/server/services/oauth-mcp";
import { portaoDeDoisFatores } from "@/components/acesso/telas";
import { FormAutorizacao } from "@/components/acesso/autorizar";
import { Cartao, Carregando, Moldura, Titulo } from "@/components/ui/basicos";

/**
 * Consentimento do OAuth do MCP (ADR-0028): quem pede, só leitura, em nome de
 * quem e em qual escritório. Exige login no tenant e 2FA quando exigido.
 */
async function Conteudo({
  parametros,
}: {
  parametros: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const t = await getTranslations("acesso.autorizar");
  const acesso = await obterAcesso(new Headers(await headers()));
  if (acesso?.area !== "tenant") redirect("/entrar?oauth=1");
  const portao = portaoDeDoisFatores(acesso);
  if (portao) return portao;
  const consulta = consultaDosParametros(await parametros);
  const pedido = await pedidoDeAutorizacao(acesso, consulta);
  if (!pedido)
    return (
      <Moldura>
        <Cartao>
          <Titulo sobre={t("sobre")}>{t("invalidoTitulo")}</Titulo>
          <p className="text-muted text-sm">{t("invalidoTexto")}</p>
        </Cartao>
      </Moldura>
    );
  const linha = "grid gap-1 sm:grid-cols-[130px_1fr]";
  return (
    <Moldura>
      <Cartao>
        <Titulo sobre={t("sobre")}>{t("titulo")}</Titulo>
        <p className="text-text mb-4 text-sm font-medium">{t("pedido", { cliente: pedido.cliente.nome })}</p>
        <dl className="mb-4 space-y-2 text-sm">
          <div className={linha}>
            <dt className="text-muted">{t("aplicativo")}</dt>
            <dd className="text-text break-words">{pedido.cliente.nome}</dd>
          </div>
          <div className={linha}>
            <dt className="text-muted">{t("enderecoDeRetorno")}</dt>
            <dd className="text-text font-mono text-xs break-all">{pedido.cliente.destino}</dd>
          </div>
          <div className={linha}>
            <dt className="text-muted">{t("emNomeDe")}</dt>
            <dd className="text-text">
              {pedido.usuario.nome} <span className="text-muted">({pedido.usuario.email})</span>
            </dd>
          </div>
          <div className={linha}>
            <dt className="text-muted">{t("tenant")}</dt>
            <dd className="text-text">{pedido.tenant}</dd>
          </div>
          <div className={linha}>
            <dt className="text-muted">{t("acesso")}</dt>
            <dd className="text-text">{t("somenteLeitura")}</dd>
          </div>
        </dl>
        <p className="text-muted mb-2 text-xs">{t("avisoNome")}</p>
        <p className="text-muted mb-6 text-xs">{t("avisoAuditoria")}</p>
        <FormAutorizacao consulta={consulta} />
      </Cartao>
    </Moldura>
  );
}

export default function Page({ searchParams }: PageProps<"/t/[slug]/autorizar">) {
  return (
    <Suspense fallback={<Carregando />}>
      <Conteudo parametros={searchParams} />
    </Suspense>
  );
}

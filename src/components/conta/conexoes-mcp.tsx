import { getTranslations } from "next-intl/server";
import { revogarConexaoAcao } from "@/app/acoes/conexoes-mcp";
import type { ConexaoMcp } from "@/server/services/oauth-mcp";
import { BotaoDeAcao } from "@/components/usuarios/formularios";
import { estiloTabela } from "@/components/ui/basicos";

const quando = (d: Date | null) =>
  d
    ? d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })
    : null;

/**
 * Conexões de assistentes de IA autorizadas por OAuth (ADR-0028): em Minha
 * conta, as da própria pessoa; em Configurações › APIs e IA › IA e MCP, todas
 * as do tenant (administrador), com a pessoa que autorizou.
 */
export async function TabelaDeConexoes({
  conexoes,
  administrador = false,
}: {
  conexoes: ConexaoMcp[];
  administrador?: boolean;
}) {
  const t = await getTranslations("acesso.conexoes");
  return (
    <div>
      <p className="text-text text-sm font-medium">{t("titulo")}</p>
      <p className="text-muted mb-3 max-w-2xl text-xs">
        {administrador ? t("textoAdministrador") : t("texto")}
      </p>
      {conexoes.length === 0 ? (
        <p className="text-muted text-sm">{t("nenhuma")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={estiloTabela.tabela}>
            <thead className={estiloTabela.cabecalho}>
              <tr>
                <th className={estiloTabela.th}>{t("aplicativo")}</th>
                {administrador && <th className={estiloTabela.th}>{t("pessoa")}</th>}
                <th className={estiloTabela.th}>{t("autorizadaEm")}</th>
                <th className={estiloTabela.th}>{t("ultimoAcesso")}</th>
                <th className={estiloTabela.th} />
              </tr>
            </thead>
            <tbody>
              {conexoes.map((c) => (
                <tr key={c.id} className={estiloTabela.linha}>
                  <td className={estiloTabela.td}>
                    <span className="font-medium">{c.cliente}</span>
                    {c.destino && <code className="text-muted block text-xs">{c.destino}</code>}
                  </td>
                  {administrador && (
                    <td className={`${estiloTabela.td} text-xs`}>
                      {c.usuario?.nome ?? "—"}
                      {c.usuario && <span className="text-muted block">{c.usuario.email}</span>}
                    </td>
                  )}
                  <td className={`${estiloTabela.td} text-muted text-xs`}>
                    {quando(c.autorizadaEm) ?? t("nunca")}
                  </td>
                  <td className={`${estiloTabela.td} text-muted text-xs`}>
                    {quando(c.ultimoAcesso) ?? t("nunca")}
                  </td>
                  <td className={estiloTabela.td}>
                    <BotaoDeAcao
                      acao={revogarConexaoAcao}
                      campos={{ id: c.id }}
                      rotulo={t("revogar")}
                      confirmar={t("confirmarRevogar", { cliente: c.cliente })}
                      perigo
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

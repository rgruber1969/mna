import { getTranslations } from "next-intl/server";
import { produto } from "@/config/produto";
import { FERRAMENTAS } from "@/server/mcp/servidor";

const codigo =
  "bg-surface text-text block overflow-x-auto rounded-md px-3 py-2 font-mono text-xs whitespace-pre";
const passo = "text-text mb-2 text-sm font-semibold";
const texto = "text-muted mb-3 text-sm leading-relaxed";

/**
 * Guia "Como conectar o Claude ou o ChatGPT (MCP)" (item 8 da V2): endereço
 * do MCP deste escritório, chave, Claude Code, Claude Desktop, ChatGPT e
 * claude.ai (dependem de OAuth, a decidir), exemplos de perguntas e cuidados.
 * Usado no resumo da janela e na página completa.
 */
export async function GuiaDoMcp({ origem, completo = false }: { origem: string; completo?: boolean }) {
  const t = await getTranslations("chaves.mcp");
  const url = `${origem}/api/mcp`;
  const nome = produto.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const desktop = JSON.stringify(
    {
      mcpServers: {
        [nome]: {
          command: "npx",
          args: ["-y", "mcp-remote", url, "--header", "Authorization: Bearer ${CHAVE}"],
          env: { CHAVE: "chv_..." },
        },
      },
    },
    null,
    2,
  );
  return (
    <div className="max-w-3xl">
      <p className={texto}>{t("intro", { produto: produto.nome })}</p>
      <p className={passo}>{t("endereco")}</p>
      <code className={`${codigo} mb-4`}>{url}</code>

      <p className={passo}>{t("passo1")}</p>
      <p className={texto}>{t("passo1Texto")}</p>

      <p className={passo}>{t("claudeCode")}</p>
      <code
        className={`${codigo} mb-4`}
      >{`claude mcp add --transport http ${nome} ${url} --header "Authorization: Bearer chv_..."`}</code>

      <p className={passo}>{t("claudeDesktop")}</p>
      <p className={texto}>{t("claudeDesktopTexto")}</p>
      <code className={`${codigo} mb-4`}>{desktop}</code>

      <p className={passo}>{t("webEChatgpt")}</p>
      <p className={texto}>{t("webEChatgptTexto")}</p>

      <p className={passo}>{t("perguntas")}</p>
      <ul className="text-muted mb-4 list-disc space-y-1 pl-5 text-sm">
        {(["p1", "p2", "p3", "p4"] as const).map((p) => (
          <li key={p}>{t(`exemplos.${p}`)}</li>
        ))}
      </ul>

      <p className={passo}>{t("cuidados")}</p>
      <ul className="text-muted mb-4 list-disc space-y-1 pl-5 text-sm">
        {(["c1", "c2", "c3", "c4"] as const).map((c) => (
          <li key={c}>{t(`listaCuidados.${c}`)}</li>
        ))}
      </ul>

      {completo && (
        <>
          <p className={passo}>{t("ferramentas", { n: FERRAMENTAS.length })}</p>
          <ul className="divide-border mb-4 divide-y text-sm">
            {FERRAMENTAS.map((f) => (
              <li key={f.nome} className="py-2">
                <code className="text-text font-mono text-xs">{f.nome}</code>
                <p className="text-muted text-xs">{f.descricao}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

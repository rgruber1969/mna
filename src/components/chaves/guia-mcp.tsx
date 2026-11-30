import { getTranslations } from "next-intl/server";
import { produto } from "@/config/produto";
import { FERRAMENTAS } from "@/server/mcp/servidor";

const codigo =
  "bg-surface text-text block overflow-x-auto rounded-md px-3 py-2 font-mono text-xs whitespace-pre";
const passo = "text-text mb-2 text-sm font-semibold";
const texto = "text-muted mb-3 text-sm leading-relaxed";
const titulo = "text-text mt-6 mb-2 text-base font-semibold";
const lista = "text-muted mb-4 list-decimal space-y-1 pl-5 text-sm leading-relaxed";

/**
 * Guia "Como conectar o Claude ou o ChatGPT (MCP)" (item 8 da V2; ADR-0028):
 * endereço do MCP deste escritório; pelo login da pessoa (OAuth) no
 * claude.ai, no modo de voz do Claude e no ChatGPT; por chave de API no
 * Claude Code e no Claude Desktop; exemplos de perguntas e cuidados.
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

      <p className={texto}>{t("formas")}</p>

      <p className={titulo}>{t("oauthTitulo")}</p>
      <p className={texto}>{t("oauthTexto")}</p>

      <p className={passo}>{t("claudeWeb")}</p>
      <ol className={lista}>
        {(["p1", "p2", "p3", "p4"] as const).map((p) => (
          <li key={p}>{t(`claudeWebPassos.${p}`)}</li>
        ))}
      </ol>

      <p className={passo}>{t("voz")}</p>
      <p className={texto}>{t("vozTexto")}</p>

      <p className={passo}>{t("chatgpt")}</p>
      <ol className={lista}>
        {(["p1", "p2", "p3", "p4"] as const).map((p) => (
          <li key={p}>{t(`chatgptPassos.${p}`)}</li>
        ))}
      </ol>

      <p className={titulo}>{t("chaveTitulo")}</p>
      <p className={passo}>{t("passo1")}</p>
      <p className={texto}>{t("passo1Texto")}</p>

      <p className={passo}>{t("claudeCode")}</p>
      <code
        className={`${codigo} mb-2`}
      >{`claude mcp add --transport http ${nome} ${url} --header "Authorization: Bearer chv_..."`}</code>
      <p className={texto}>{t("claudeCodeOAuth")}</p>

      <p className={passo}>{t("claudeDesktop")}</p>
      <p className={texto}>{t("claudeDesktopTexto")}</p>
      <code className={`${codigo} mb-4`}>{desktop}</code>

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

import { betterAuth } from "better-auth";
import { CATALOGO_DE_EMAILS } from "@/server/email/catalogo";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins/magic-link";
import { twoFactor } from "better-auth/plugins/two-factor";
import { passkey } from "@better-auth/passkey";
import { oauthProvider } from "@better-auth/oauth-provider";
import { addOAuthServerContext, APIError, createAuthMiddleware, getOAuthState } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import { and, eq } from "drizzle-orm";
import { produto } from "@/config/produto";
import { tradutor } from "@/i18n/servidor";
import { banco, comTenant } from "@/server/db/cliente";
import {
  conta,
  chaveDeAcesso,
  doisFatores,
  eventoAuditoria,
  limiteTentativas,
  oauthAssercaoCliente,
  oauthCliente,
  oauthClienteRecurso,
  oauthConsentimento,
  oauthRecurso,
  oauthTokenAcesso,
  oauthTokenRenovacao,
  sessao,
  tenant,
  usuario,
  verificacao,
  vinculoTenant,
} from "@/server/db/esquema";
import { enviarEmail } from "@/server/email/enviar";
import { montarEmail } from "@/server/email/modelo";
import { marcaParaEmailPorSlug } from "@/server/services/marca";
import { dominio, hostsPermitidos, protocolo, resolverArea } from "@/server/enderecos";
import {
  CAMINHO_ENTRADA_DE_DESENVOLVIMENTO,
  conferirEntradaDeDesenvolvimento,
  entradaDeDesenvolvimento,
} from "./entrada-de-desenvolvimento";

conferirEntradaDeDesenvolvimento();

/**
 * Autenticação (ADR-0005, ADR-0019): o Better Auth cuida só de identidade e
 * sessão. Vínculos, convites e permissões ficam na camada de serviços.
 * Políticas: docs/projeto/autenticacao-e-sessao.md.
 */

export const SESSAO_INATIVIDADE_S = 60 * 60; // saída após 1 h sem uso
export const SESSAO_DURACAO_MAXIMA_S = 8 * 60 * 60; // novo login após 8 h
export const SENHA_TAMANHO_MINIMO = 12;
export const LINK_MAGICO_VALIDADE_S = 10 * 60; // 10 min, uso único

/** Caminhos que concluem um login com dois fatores (política: autenticacao-e-sessao.md). */
const CAMINHOS_COM_DOIS_FATORES = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/passkey/verify-authentication",
  CAMINHO_ENTRADA_DE_DESENVOLVIMENTO, // só existe com as três travas (entrada-de-desenvolvimento.ts)
]);

type ContextoHook =
  { headers?: Headers; request?: Request; path?: string; params?: Record<string, string> } | null | undefined;

function hostDoContexto(ctx: ContextoHook): string | null {
  return ctx?.headers?.get("host") ?? ctx?.request?.headers.get("host") ?? null;
}

/**
 * Área gravada na sessão (ADR-0019, regra 7), ou null se a conta não pode
 * entrar neste endereço: console exige papel de plataforma; tenant exige
 * vínculo ativo.
 */
export async function areaPermitida(host: string | null, usuarioId: string): Promise<string | null> {
  const area = resolverArea(host);
  const db = banco();
  if (area.tipo === "console") {
    const [u] = await db
      .select({ papel: usuario.papelPlataforma })
      .from(usuario)
      .where(eq(usuario.id, usuarioId));
    return u?.papel === "admin" ? "console" : null;
  }
  if (area.tipo === "tenant") {
    const [t] = await db
      .select({ id: tenant.id, suspensoEm: tenant.suspensoEm })
      .from(tenant)
      .where(eq(tenant.slug, area.slug));
    if (!t || t.suspensoEm) return null; // tenant suspenso: ninguém entra
    const [v] = await comTenant(t.id, (tx) =>
      tx
        .select({ id: vinculoTenant.id })
        .from(vinculoTenant)
        .where(and(eq(vinculoTenant.usuarioId, usuarioId), eq(vinculoTenant.situacao, "ativo"))),
    );
    return v ? `tenant:${t.id}` : null;
  }
  return null;
}

const doisFatoresPlugin = twoFactor({ issuer: produto.nome, backupCodeOptions: { amount: 10 } });

/**
 * O plugin de 2FA só intercepta o login com senha. Este plugin aplica a mesma
 * etapa ao link mágico: quem tem autenticador precisa do código depois do
 * link (política 1A). Teste: acesso.test.ts ("link mágico exige 2FA").
 */
const doisFatoresNoLinkMagico = {
  id: "dois-fatores-no-link-magico",
  hooks: {
    after: [
      {
        matcher: (c: { path?: string }) => c.path === "/magic-link/verify",
        handler: doisFatoresPlugin.hooks.after[0].handler,
      },
    ],
  },
} satisfies BetterAuthPlugin;

/** Escopo único do MCP (só leitura, ADR-0028); offline_access permite renovar sem novo login. */
export const ESCOPO_MCP = "mcp:leitura";
export const ESCOPOS_OAUTH = [ESCOPO_MCP, "offline_access"];
/** Prefixos dos tokens OAuth (identificam o tipo, como chv_ nas chaves de API). */
export const PREFIXO_TOKEN_OAUTH = "oat_";
export const PREFIXO_RENOVACAO_OAUTH = "ort_";

/** Tenant da sessão ("tenant:<id>"), ou null no console. */
export function tenantDaArea(area: unknown): string | null {
  return typeof area === "string" && area.startsWith("tenant:") ? area.slice("tenant:".length) : null;
}

/**
 * Servidor OAuth do MCP (ADR-0028). O consentimento e os tokens ficam
 * presos ao tenant da sessão (referenceId = id do tenant); o endereço
 * protegido de cada tenant é criado no primeiro pedido (servicos/oauth-mcp.ts),
 * que também confere login, vínculo e 2FA antes de chegar aqui.
 */
const servidorOAuth = oauthProvider({
  loginPage: "/entrar",
  consentPage: "/autorizar",
  scopes: ESCOPOS_OAUTH,
  grantTypes: ["authorization_code", "refresh_token"],
  // Tokens opacos (só hash no banco): dispensa o plugin JWT e a tabela de chaves.
  disableJwtPlugin: true,
  // Registro dinâmico aberto, como o MCP pede (claude.ai, ChatGPT, Claude Code).
  allowDynamicClientRegistration: true,
  allowUnauthenticatedClientRegistration: true,
  clientRegistrationDefaultApplicationType: "infer",
  // Os recursos são os endereços do MCP de cada tenant; o tenant é conferido em oauth-mcp.ts.
  enforcePerClientResources: false,
  prefix: { opaqueAccessToken: PREFIXO_TOKEN_OAUTH, refreshToken: PREFIXO_RENOVACAO_OAUTH },
  postLogin: {
    page: "/entrar",
    shouldRedirect: async () => false,
    consentReferenceId: async ({ session }) => {
      const tenantId = tenantDaArea((session as { area?: unknown }).area);
      if (!tenantId) throw new APIError("FORBIDDEN", { message: "Autorização só no endereço de um tenant." });
      return tenantId;
    },
  },
});

/**
 * Login com Google e Microsoft (item 3; autenticacao-e-sessao.md): cada
 * provedor só existe com as suas variáveis no .env. Fora do convite nunca
 * cria conta (disableImplicitSignUp): só entra quem já tem conta com vínculo
 * ativo no tenant do endereço (databaseHooks abaixo); a conta é ligada ao
 * provedor pelo e-mail só quando o provedor confirma o e-mail (padrão do
 * Better Auth). A única exceção é aceitar um convite pelo provedor
 * (aceiteDeConvitePeloProvedor, abaixo).
 */
const google =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        clientId: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        disableImplicitSignUp: true, // só cria conta no aceite do convite (aceiteDeConvitePeloProvedor)
        // A foto do Google não é usada (como na Microsoft, disableProfilePhoto): o campo
        // image guarda só a chave da foto enviada em "Minha conta", que passa pelo antivírus.
        mapProfileToUser: () => ({ image: undefined }),
        prompt: "select_account" as const,
      }
    : undefined;
const microsoft =
  process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET
    ? {
        clientId: process.env.MICROSOFT_CLIENT_ID,
        clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
        tenantId: process.env.MICROSOFT_TENANT_ID || "common",
        disableImplicitSignUp: true, // só cria conta no aceite do convite (aceiteDeConvitePeloProvedor)
        disableProfilePhoto: true,
        prompt: "select_account" as const,
      }
    : undefined;

export type ProvedorSocial = "google" | "microsoft";
/** Provedores com variáveis configuradas (os demais ficam simulados fora da produção ou somem). */
export const PROVEDORES_SOCIAIS_CONFIGURADOS: ProvedorSocial[] = [
  ...(google ? (["google"] as const) : []),
  ...(microsoft ? (["microsoft"] as const) : []),
];

/**
 * Depois do login social: quem tem aplicativo autenticador segue para o
 * código (como no login com senha; o 2FA exigido continua exigido) e a
 * entrada vai para a auditoria do tenant.
 */
const aposLoginSocial = {
  id: "apos-login-social",
  hooks: {
    after: [
      {
        matcher: (c: { path?: string }) => c.path === "/callback/:id",
        handler: createAuthMiddleware(async (ctx) => {
          const nova = ctx.context.newSession;
          if (!nova) return;
          await doisFatoresPlugin.hooks.after[0].handler(ctx);
          if (!ctx.context.newSession) throw ctx.redirect("/dois-fatores");
          const tenantId = tenantDaArea((nova.session as { area?: unknown }).area);
          if (tenantId)
            await comTenant(tenantId, (tx) =>
              tx.insert(eventoAuditoria).values({
                tenantId,
                tipo: "sessao.entrada",
                atorId: nova.user.id,
                detalhes: { metodo: String(ctx.params?.id ?? "social") },
              }),
            );
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

/**
 * Aceitar o convite entrando com Google ou Microsoft (autenticacao-e-sessao.md;
 * regras em src/server/services/convites.ts). O início (login-social.ts) manda
 * o token do convite; este gancho confere o convite no endereço e guarda só o
 * id dele no estado do provedor, como dado do servidor (o navegador não altera).
 * Pedido de cadastro sem convite válido é recusado: fora do convite, o login
 * social nunca cria conta.
 */
export const CAMPO_DO_CONVITE = "convite";

const aceiteDeConvitePeloProvedor = {
  id: "aceite-de-convite-pelo-provedor",
  hooks: {
    before: [
      {
        matcher: (c: { path?: string }) => c.path === "/sign-in/social",
        handler: createAuthMiddleware(async (ctx) => {
          const corpo = ctx.body as
            | { requestSignUp?: boolean; idToken?: unknown; additionalData?: Record<string, unknown> }
            | undefined;
          const token = corpo?.additionalData?.[CAMPO_DO_CONVITE];
          const recusa = () =>
            new APIError("FORBIDDEN", { code: "convite_invalido", message: "convite_invalido" });
          if (token === undefined) {
            if (corpo?.requestSignUp) throw recusa();
            return;
          }
          if (typeof token !== "string" || corpo?.idToken) throw recusa();
          const { conviteParaAceiteSocial } = await import("@/server/services/convites");
          const conviteId = await conviteParaAceiteSocial(hostDoContexto(ctx as ContextoHook), token);
          if (!conviteId) throw recusa();
          await addOAuthServerContext({ [CAMPO_DO_CONVITE]: conviteId });
          return { context: { body: { ...corpo, requestSignUp: true } } };
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

/** Id do convite guardado no estado do provedor (só na volta de um aceite pelo provedor). */
async function conviteDoEstado(): Promise<string | null> {
  try {
    const v = (await getOAuthState())?.serverContext?.[CAMPO_DO_CONVITE];
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

function provedorDoContexto(ctx: ContextoHook): ProvedorSocial | null {
  const id = ctx?.params?.id;
  return id === "google" || id === "microsoft" ? id : null;
}

const recusaDoConvite = (codigo: string) => new APIError("FORBIDDEN", { code: codigo, message: codigo });

/** Passkeys: no localhost, presas ao subdomínio; fora dele, valem em todo o domínio (ADR-0011). */
const hostBase = dominio().split(":")[0];
const rpID = hostBase === "localhost" ? undefined : hostBase;

export const auth = betterAuth({
  appName: produto.nome,
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: { allowedHosts: hostsPermitidos(), protocol: protocolo() },
  // Só o próprio endereço da requisição é origem confiável (sem cruzar tenants).
  trustedOrigins: async (request) => {
    const host = request?.headers.get("host");
    return host && resolverArea(host).tipo !== "invalido" ? [`${protocolo()}://${host}`] : [];
  },
  database: drizzleAdapter(banco(), {
    provider: "pg",
    schema: {
      user: usuario,
      session: sessao,
      account: conta,
      verification: verificacao,
      twoFactor: doisFatores,
      passkey: chaveDeAcesso,
      rateLimit: limiteTentativas,
      oauthClient: oauthCliente,
      oauthResource: oauthRecurso,
      oauthClientResource: oauthClienteRecurso,
      oauthRefreshToken: oauthTokenRenovacao,
      oauthAccessToken: oauthTokenAcesso,
      oauthConsent: oauthConsentimento,
      oauthClientAssertion: oauthAssercaoCliente,
    },
  }),
  socialProviders: { ...(google ? { google } : {}), ...(microsoft ? { microsoft } : {}) },
  account: { encryptOAuthTokens: true },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true, // cadastro só por convite
    minPasswordLength: SENHA_TAMANHO_MINIMO,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
  },
  user: {
    additionalFields: { papelPlataforma: { type: "string", required: false, input: false } },
  },
  session: {
    expiresIn: SESSAO_INATIVIDADE_S,
    updateAge: 5 * 60, // renova a validade a cada 5 min de uso
    freshAge: 10 * 60,
    additionalFields: {
      area: { type: "string", required: true, input: false },
      segundoFator: { type: "boolean", required: false, defaultValue: false, input: false },
    },
  },
  rateLimit: { enabled: true, storage: "database", window: 60, max: 100 },
  advanced: {
    database: { generateId: "uuid" },
    cookiePrefix: "app",
    useSecureCookies: protocolo() === "https",
    // Cookies restritos ao host (sem Domain): ADR-0011, regra 3.
  },
  telemetry: { enabled: false },
  databaseHooks: {
    user: {
      create: {
        // Na volta do Google ou da Microsoft, conta nova só no aceite de convite
        // com o mesmo e-mail, confirmado pelo provedor.
        before: async (dados, ctx) => {
          const c = ctx as ContextoHook;
          if (c?.path !== "/callback/:id" && c?.path !== "/sign-in/social") return;
          const conviteId = c.path === "/callback/:id" ? await conviteDoEstado() : null;
          const provedor = provedorDoContexto(c);
          if (!conviteId || !provedor) return false;
          const convites = await import("@/server/services/convites");
          const r = await convites.podeCriarContaPeloConvite(hostDoContexto(c), conviteId, {
            email: dados.email,
            emailVerificado: dados.emailVerified === true,
          });
          if (r === "ok") return;
          await convites.registrarRecusaPorId(hostDoContexto(c), conviteId, provedor, r);
          throw recusaDoConvite(r);
        },
      },
    },
    session: {
      create: {
        before: async (dados, ctx) => {
          const c = ctx as ContextoHook;
          // Aceite de convite pelo provedor: o vínculo é ativado antes de conferir a área.
          const conviteId = c?.path === "/callback/:id" ? await conviteDoEstado() : null;
          const provedor = provedorDoContexto(c);
          if (conviteId && provedor) {
            const { concluirAceiteSocial } = await import("@/server/services/convites");
            const r = await concluirAceiteSocial(hostDoContexto(c), conviteId, dados.userId, provedor);
            if (r !== "ok") throw recusaDoConvite(r);
          }
          const area = await areaPermitida(hostDoContexto(ctx as ContextoHook), dados.userId);
          if (!area) return false;
          const segundoFator = CAMINHOS_COM_DOIS_FATORES.has((ctx as ContextoHook)?.path ?? "");
          return { data: { ...dados, area, segundoFator } };
        },
      },
    },
  },
  plugins: [
    doisFatoresPlugin,
    magicLink({
      expiresIn: LINK_MAGICO_VALIDADE_S,
      disableSignUp: true, // cadastro só por convite
      storeToken: "hashed",
      // Só envia se a conta pode entrar neste endereço; a resposta é sempre a mesma.
      sendMagicLink: async ({ email, token }, ctx) => {
        const host = hostDoContexto(ctx as ContextoHook);
        const [u] = await banco()
          .select({ id: usuario.id, nome: usuario.name })
          .from(usuario)
          .where(eq(usuario.email, email));
        if (!u || !(await areaPermitida(host, u.id))) return;
        const area = resolverArea(host);
        const marca = area.tipo === "tenant" ? await marcaParaEmailPorSlug(area.slug) : null;
        const t = await tradutor();
        await enviarEmail(
          montarEmail({
            para: email,
            ...CATALOGO_DE_EMAILS.linkDeAcesso.montar(t, {
              nome: u.nome,
              url: `${protocolo()}://${host}/link/${encodeURIComponent(token)}`,
            }),
            marca,
          }),
        );
      },
    }),
    doisFatoresNoLinkMagico,
    aposLoginSocial,
    aceiteDeConvitePeloProvedor,
    entradaDeDesenvolvimento,
    passkey({
      rpID,
      rpName: produto.nome,
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    }),
    servidorOAuth,
    nextCookies(), // precisa ser o último plugin
  ],
});

export type SessaoAuth = typeof auth.$Infer.Session;

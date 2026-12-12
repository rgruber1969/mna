import { sql } from "drizzle-orm";
import {
  bigint,
  date,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/**
 * Esquema do banco (ADR-0009, ADR-0018).
 *
 * Regras:
 * - Toda tabela de negócio tem `tenant_id` + RLS ativado e forçado, com a
 *   política `isolamento_tenant`. O teste `rls.test.ts` falha se alguma
 *   tabela com `tenant_id` ficar sem RLS.
 * - A aplicação conecta com o papel `mna_app` (sem privilégio de contornar
 *   RLS). O tenant da transação vem de `set_config('app.tenant_id', ...)`.
 * - Tabelas globais (sem `tenant_id`) são exceções documentadas aqui.
 */

/** Condição de isolamento: a linha pertence ao tenant da transação atual. */
const doTenantAtual = sql`tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;

// ---------------------------------------------------------------------------
// Tabelas globais (exceções sem tenant_id)
// ---------------------------------------------------------------------------

/** Tenants (contratantes). Global: administrado pelo console da RGRUBER. */
export const tenant = pgTable("tenant", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  nome: text("nome").notNull(),
  /** 2FA exigido de todos os usuários do tenant (autenticacao-e-sessao.md). */
  exigeDoisFatoresDeTodos: boolean("exige_2fa_de_todos").notNull().default(false),
  /** Suspenso pela RGRUBER: ninguém entra; dados preservados (perfis-e-permissoes.md). */
  suspensoEm: timestamp("suspenso_em", { withTimezone: true }),
  /** Retenção da auditoria, em meses, definida pela RGRUBER no console (padrão 60 = 5 anos). */
  retencaoAuditoriaMeses: integer("retencao_auditoria_meses").notNull().default(60),
  /** Modo de permissões do tenant (ADR-0013, elemento 5). */
  modoPermissoes: text("modo_permissoes").$type<"perfil" | "usuario">().notNull().default("perfil"),
  /** Lista de IPs e faixas da rede do escritório (ADR-0033); vazia = sem restrição. */
  redeDoEscritorio: jsonb("rede_do_escritorio")
    .$type<{ endereco: string; descricao: string }[]>()
    .notNull()
    .default([]),
  // Identidade visual (white label, ADR-0010), editada pelo administrador do
  // tenant. Vazio = padrão RGRUBER. Imagens: chaves no armazenamento (PNG).
  nomeExibicao: text("nome_exibicao"),
  corPrimaria: text("cor_primaria"),
  /** Cor secundária (tom da mesma família da primária; nome antigo da coluna: "destaque"). */
  corDestaque: text("cor_destaque"),
  /** Cor de destaque (acento do 2 + 1): só o botão principal de cada tela; matiz oposto à primária. */
  corAcento: text("cor_acento"),
  fonte: text("fonte"),
  /** Tamanho base do texto em px (14 a 18); vazio = 16, o padrão. Escala toda a interface. */
  tamanhoFonte: integer("tamanho_fonte"),
  logoClaro: text("logo_claro"),
  logoEscuro: text("logo_escuro"),
  icone: text("icone"),
  /** Editor completo de tema (ADR-0025): tokens de cor por modo (claro/escuro), só #RRGGBB. */
  temaAvancado: jsonb("tema_avancado").$type<{
    claro: Record<string, string>;
    escuro: Record<string, string>;
  }>(),
  /** Configurações gerais do tenant: dias de antecedência dos avisos de fim da exclusividade. */
  diasAvisoExclusividade: jsonb("dias_aviso_exclusividade").$type<number[]>().notNull().default([15, 5]),
  /** Dias antes do prazo para lembrar os responsáveis por uma tarefa (0 = no dia). */
  diasLembreteTarefa: jsonb("dias_lembrete_tarefa").$type<number[]>().notNull().default([2, 0]),
  /** Painel principal: dias antes do vencimento em que um prazo fica amarelo (semáforo). */
  diasAvisoPrazo: integer("dias_aviso_prazo").notNull().default(7),
  /** Intervalo, em horas, do resumo de mensagens novas por e-mail (M2). */
  horasResumoMensagens: integer("horas_resumo_mensagens").notNull().default(1),
  /** "Confirme que é você": minutos em que a confirmação vale na sessão (1 a 15; padrão 5). */
  minutosConfirmacao: integer("minutos_confirmacao").notNull().default(5),
  /** Funil de compradoras: dias parada na mesma situação para o cartão ficar amarelo. */
  diasCompradoraParada: integer("dias_compradora_parada").notNull().default(30),
  /** Escala de prioridade dos itens de pedido de documentos (da mais urgente à menos). */
  prioridadesPedido: jsonb("prioridades_pedido")
    .$type<string[]>()
    .notNull()
    .default(["Imediata", "Alta", "Média", "Baixa"]),
  /** IA externa no "Pergunte ao sistema" (ADR-0023, etapa 1): desligada por padrão; só o administrador liga. */
  iaExterna: boolean("ia_externa").notNull().default(false),
  /** Exceção do console: modelo da IA deste tenant (vazio = padrão do console). */
  iaModelo: text("ia_modelo"),
  /** Exceção do console: limite diário de usos da IA deste tenant (vazio = padrão do console). */
  iaLimiteDiario: integer("ia_limite_diario"),
  /** Console: contrato de tratamento de dados com o provedor de IA assinado (ADR-0030, regra 5); padrão desligado. */
  iaContratoAssinado: boolean("ia_contrato_assinado").notNull().default(false),
  /** Leitura por IA no cadastro por documento (ADR-0030): o administrador liga, só com o contrato assinado. */
  iaLeituraCadastro: boolean("ia_leitura_cadastro").notNull().default(false),
  /**
   * Leitura da imagem do documento de identidade por IA (adendo de 2026-12-12 ao ADR-0030): chave
   * própria, desligada por padrão; o administrador liga, só com o contrato assinado.
   */
  iaLeituraImagem: boolean("ia_leitura_imagem").notNull().default(false),
  /** Data room: horas depois do envio em que quem enviou ainda pode excluir a versão (padrão 24). */
  horasExclusaoVersao: integer("horas_exclusao_versao").notNull().default(24),
  /** Assinatura eletrônica (ADR-0024): plataforma, ambiente e token (criptografado com a chave do tenant). */
  assinaturaPlataforma: text("assinatura_plataforma").$type<"zapsign">(),
  assinaturaAmbiente: text("assinatura_ambiente").$type<"teste" | "producao">(),
  assinaturaToken: text("assinatura_token"),
  criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
});

// --- Identidade (ADR-0005, ADR-0019) ---------------------------------------
// Tabelas do Better Auth: globais porque a conta é única na plataforma. As
// chaves das propriedades seguem os nomes exigidos pelo Better Auth; o
// acesso fica restrito a src/server/auth e à camada de serviços.

const criadoEm = () => timestamp("criado_em", { withTimezone: true }).notNull().defaultNow();
const atualizadoEm = () => timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow();

/** Conta (Better Auth "user"). Dados pessoais: nome e e-mail. */
export const usuario = pgTable("usuario", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("nome").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verificado").notNull().default(false),
  image: text("imagem"),
  twoFactorEnabled: boolean("dois_fatores_ativo").notNull().default(false),
  /** Papel na plataforma (console). Só vale no endereço do console. */
  papelPlataforma: text("papel_plataforma"),
  /** Tema da interface escolhido pela pessoa: claro, escuro ou igual ao sistema. */
  tema: text("tema").$type<"claro" | "escuro" | "sistema">().notNull().default("claro"),
  /** Menu lateral no tema oposto ao da tela. */
  menuInvertido: boolean("menu_invertido").notNull().default(false),
  createdAt: criadoEm(),
  updatedAt: atualizadoEm(),
});

/** Sessão (Better Auth "session"), ligada à área onde foi criada. */
export const sessao = pgTable(
  "sessao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull().unique(),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    /** "console" ou "tenant:<id>" (ADR-0019, regra 7). */
    area: text("area").notNull(),
    /** Entrou com dois fatores (senha/link + código, ou passkey). */
    segundoFator: boolean("segundo_fator").notNull().default(false),
    /** Última confirmação recente de operação sensível (confirmacao-recente.ts); vale na sessão, não no navegador. */
    confirmadoEm: timestamp("confirmado_em", { withTimezone: true }),
    /** Desafio da passkey da confirmação (uso único, curto), guardado só aqui. */
    desafioDeConfirmacao: text("desafio_confirmacao"),
    desafioDeConfirmacaoExpiraEm: timestamp("desafio_confirmacao_expira_em", { withTimezone: true }),
    expiresAt: timestamp("expira_em", { withTimezone: true }).notNull(),
    ipAddress: text("endereco_ip"),
    userAgent: text("navegador"),
    createdAt: criadoEm(),
    updatedAt: atualizadoEm(),
  },
  (t) => [index("sessao_usuario_area_idx").on(t.userId, t.area)],
);

/** Credenciais e logins sociais (Better Auth "account"). */
export const conta = pgTable(
  "conta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    accountId: text("id_no_provedor").notNull(),
    providerId: text("provedor").notNull(),
    accessToken: text("token_acesso"),
    refreshToken: text("token_renovacao"),
    idToken: text("token_id"),
    accessTokenExpiresAt: timestamp("token_acesso_expira_em", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("token_renovacao_expira_em", { withTimezone: true }),
    scope: text("escopo"),
    password: text("senha_hash"),
    createdAt: criadoEm(),
    updatedAt: atualizadoEm(),
  },
  (t) => [index("conta_usuario_idx").on(t.userId)],
);

/** Tokens temporários do Better Auth (ex.: link mágico, redefinição). */
export const verificacao = pgTable(
  "verificacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identificador").notNull(),
    value: text("valor").notNull(),
    expiresAt: timestamp("expira_em", { withTimezone: true }).notNull(),
    createdAt: criadoEm(),
    updatedAt: atualizadoEm(),
  },
  (t) => [index("verificacao_identificador_idx").on(t.identifier)],
);

/** Segredo do aplicativo autenticador e códigos de recuperação. */
export const doisFatores = pgTable(
  "dois_fatores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    secret: text("segredo").notNull(),
    backupCodes: text("codigos_recuperacao").notNull(),
    verified: boolean("verificado").notNull().default(true),
    failedVerificationCount: integer("tentativas_falhas").notNull().default(0),
    lockedUntil: timestamp("bloqueado_ate", { withTimezone: true }),
  },
  (t) => [index("dois_fatores_usuario_idx").on(t.userId), index("dois_fatores_segredo_idx").on(t.secret)],
);

/** Passkeys (chaves de acesso) da conta. Só a chave pública fica no servidor. */
export const chaveDeAcesso = pgTable(
  "chave_de_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    name: text("nome"),
    publicKey: text("chave_publica").notNull(),
    credentialID: text("id_credencial").notNull(),
    counter: integer("contador").notNull(),
    deviceType: text("tipo_dispositivo").notNull(),
    backedUp: boolean("com_copia").notNull(),
    transports: text("transportes"),
    aaguid: text("aaguid"),
    createdAt: timestamp("criado_em", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("chave_de_acesso_usuario_idx").on(t.userId),
    index("chave_de_acesso_credencial_idx").on(t.credentialID),
  ],
);

/** Limite de tentativas (Better Auth "rateLimit"), compartilhado entre instâncias. */
export const limiteTentativas = pgTable("limite_tentativas", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("chave").notNull().unique(),
  count: integer("contagem").notNull(),
  lastRequest: bigint("ultima_requisicao", { mode: "number" }).notNull(),
});

/**
 * Limite de uso próprio (revisão de segurança 2026-12, A1 e M4): tentativas de
 * entrar, pedidos de link e de senha, e requisições da API v1 e do MCP, com
 * janela deslizante (contador da janela atual + anterior, ponderado). Fica no
 * Postgres para valer entre as várias instâncias da Vercel. A chave é um hash
 * (SHA-256) de tipo + tenant + IP/e-mail/credencial: nenhum dado pessoal em
 * claro. `tenant_id` nulo = chave global (ex.: a conta, que é única entre
 * tenants, ADR-0019) ou do console; o RLS só mostra as linhas do tenant da
 * transação, ou as globais quando a transação não tem tenant.
 */
export const limiteDeUso = pgTable(
  "limite_de_uso",
  {
    tenantId: uuid("tenant_id").references(() => tenant.id, { onDelete: "cascade" }),
    chave: text("chave").notNull(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    contagem: integer("contagem").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.chave, t.inicio] }),
    index("limite_de_uso_inicio_idx").on(t.inicio),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: sql`tenant_id is not distinct from nullif(current_setting('app.tenant_id', true), '')::uuid`,
      withCheck: sql`tenant_id is not distinct from nullif(current_setting('app.tenant_id', true), '')::uuid`,
    }),
  ],
).enableRLS();

// Servidor OAuth do MCP (ADR-0028; plugin @better-auth/oauth-provider). Tabelas
// globais como as demais do Better Auth: clientes registrados pelo próprio
// assistente (registro dinâmico) servem a qualquer tenant, mas consentimentos
// e tokens levam o tenant em `referenceId` (id do tenant) e só valem nele.
// Tokens e segredos guardados só como hash.

/** Aplicativo cliente OAuth (ex.: claude.ai, ChatGPT), registrado dinamicamente. */
export const oauthCliente = pgTable("oauth_cliente", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: text("id_cliente").notNull().unique(),
  clientSecret: text("segredo_hash"),
  clientDiscoveryId: text("id_descoberta"),
  disabled: boolean("desativado").default(false),
  skipConsent: boolean("dispensa_consentimento"),
  enableEndSession: boolean("encerra_sessao"),
  subjectType: text("tipo_sujeito"),
  scopes: text("escopos").array(),
  clientCredentialsScopes: text("escopos_credenciais")
    .array()
    .default(sql`'{}'::text[]`),
  userId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
  createdAt: timestamp("criado_em", { withTimezone: true }),
  updatedAt: timestamp("atualizado_em", { withTimezone: true }),
  name: text("nome"),
  uri: text("endereco"),
  icon: text("icone"),
  contacts: text("contatos").array(),
  tos: text("termos"),
  policy: text("politica"),
  softwareId: text("id_software"),
  softwareVersion: text("versao_software"),
  softwareStatement: text("declaracao_software"),
  redirectUris: text("uris_retorno").array().notNull(),
  postLogoutRedirectUris: text("uris_retorno_saida").array(),
  backchannelLogoutUri: text("uri_saida_servidor"),
  backchannelLogoutSessionRequired: boolean("saida_servidor_exige_sessao"),
  tokenEndpointAuthMethod: text("metodo_autenticacao_token"),
  applicationType: text("tipo_aplicativo"),
  jwks: text("jwks"),
  jwksUri: text("uri_jwks"),
  grantTypes: text("tipos_concessao").array(),
  responseTypes: text("tipos_resposta").array(),
  requirePKCE: boolean("exige_pkce"),
  dpopBoundAccessTokens: boolean("tokens_dpop").default(false),
  referenceId: text("referencia"),
  metadata: jsonb("metadados"),
});

/** Recurso protegido (o endereço do MCP de cada tenant), criado no primeiro pedido. */
export const oauthRecurso = pgTable("oauth_recurso", {
  id: uuid("id").primaryKey().defaultRandom(),
  identifier: text("identificador").notNull().unique(),
  name: text("nome").notNull(),
  accessTokenTtl: integer("validade_token_acesso"),
  refreshTokenTtl: integer("validade_token_renovacao"),
  signingAlgorithm: text("algoritmo_assinatura"),
  signingKeyId: text("id_chave_assinatura"),
  allowedScopes: text("escopos_permitidos").array(),
  customClaims: jsonb("declaracoes"),
  dpopBoundAccessTokensRequired: boolean("exige_dpop").default(false),
  disabled: boolean("desativado").default(false),
  createdAt: timestamp("criado_em", { withTimezone: true }),
  updatedAt: timestamp("atualizado_em", { withTimezone: true }),
  policyVersion: integer("versao_politica").default(1),
  metadata: jsonb("metadados"),
});

export const oauthClienteRecurso = pgTable(
  "oauth_cliente_recurso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: text("id_cliente")
      .notNull()
      .references(() => oauthCliente.clientId, { onDelete: "cascade" }),
    resourceId: text("id_recurso")
      .notNull()
      .references(() => oauthRecurso.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadados"),
    createdAt: timestamp("criado_em", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("oauth_cliente_recurso_unico").on(t.clientId, t.resourceId),
    index("oauth_cliente_recurso_recurso_idx").on(t.resourceId),
  ],
);

/** Token de renovação (hash). `referenceId` = id do tenant. */
export const oauthTokenRenovacao = pgTable(
  "oauth_token_renovacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token_hash").notNull().unique(),
    clientId: text("id_cliente")
      .notNull()
      .references(() => oauthCliente.clientId, { onDelete: "cascade" }),
    sessionId: uuid("sessao_id").references(() => sessao.id, { onDelete: "set null" }),
    userId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    referenceId: text("referencia"),
    authorizationCodeId: text("id_codigo_autorizacao"),
    resources: text("recursos").array(),
    requestedUserInfoClaims: text("declaracoes_pedidas").array(),
    expiresAt: timestamp("expira_em", { withTimezone: true }),
    createdAt: timestamp("criado_em", { withTimezone: true }),
    revoked: timestamp("revogado_em", { withTimezone: true }),
    rotatedAt: timestamp("renovado_em", { withTimezone: true }),
    rotationReplayResponse: text("resposta_reenvio"),
    rotationReplayExpiresAt: timestamp("resposta_reenvio_expira_em", { withTimezone: true }),
    authTime: timestamp("autenticado_em", { withTimezone: true }),
    confirmation: jsonb("confirmacao"),
    scopes: text("escopos").array().notNull(),
  },
  (t) => [
    index("oauth_token_renovacao_cliente_idx").on(t.clientId),
    index("oauth_token_renovacao_usuario_idx").on(t.userId),
    index("oauth_token_renovacao_sessao_idx").on(t.sessionId),
    index("oauth_token_renovacao_codigo_idx").on(t.authorizationCodeId),
  ],
);

/** Token de acesso opaco (hash). `referenceId` = id do tenant em que vale. */
export const oauthTokenAcesso = pgTable(
  "oauth_token_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token_hash").unique(),
    clientId: text("id_cliente")
      .notNull()
      .references(() => oauthCliente.clientId, { onDelete: "cascade" }),
    sessionId: uuid("sessao_id").references(() => sessao.id, { onDelete: "set null" }),
    userId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
    referenceId: text("referencia"),
    authorizationCodeId: text("id_codigo_autorizacao"),
    resources: text("recursos").array(),
    requestedUserInfoClaims: text("declaracoes_pedidas").array(),
    refreshId: uuid("token_renovacao_id").references(() => oauthTokenRenovacao.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expira_em", { withTimezone: true }),
    createdAt: timestamp("criado_em", { withTimezone: true }),
    revoked: timestamp("revogado_em", { withTimezone: true }),
    confirmation: jsonb("confirmacao"),
    scopes: text("escopos").array().notNull(),
  },
  (t) => [
    index("oauth_token_acesso_cliente_idx").on(t.clientId),
    index("oauth_token_acesso_usuario_idx").on(t.userId),
    index("oauth_token_acesso_sessao_idx").on(t.sessionId),
    index("oauth_token_acesso_codigo_idx").on(t.authorizationCodeId),
    index("oauth_token_acesso_renovacao_idx").on(t.refreshId),
  ],
);

/** Consentimento ("conexão autorizada"): um por cliente, pessoa e tenant (`referenceId`). */
export const oauthConsentimento = pgTable(
  "oauth_consentimento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: text("id_cliente")
      .notNull()
      .references(() => oauthCliente.clientId, { onDelete: "cascade" }),
    userId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
    referenceId: text("referencia"),
    resources: text("recursos").array(),
    requestedUserInfoClaims: text("declaracoes_pedidas").array(),
    scopes: text("escopos").array().notNull(),
    createdAt: timestamp("criado_em", { withTimezone: true }),
    updatedAt: timestamp("atualizado_em", { withTimezone: true }),
  },
  (t) => [
    index("oauth_consentimento_cliente_idx").on(t.clientId),
    index("oauth_consentimento_usuario_idx").on(t.userId),
    index("oauth_consentimento_referencia_idx").on(t.referenceId),
  ],
);

/** Asserções de cliente já usadas (private_key_jwt; uso único). */
export const oauthAssercaoCliente = pgTable("oauth_assercao_cliente", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expira_em", { withTimezone: true }).notNull(),
});

/** Convites para o console (usuários da plataforma). Token só como hash. */
export const convitePlataforma = pgTable("convite_plataforma", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  nome: text("nome").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
  aceitoEm: timestamp("aceito_em", { withTimezone: true }),
  criadoEm: criadoEm(),
});

/** Auditoria das ações da plataforma (console). Imutável; só identificadores. */
export const eventoPlataforma = pgTable(
  "evento_plataforma",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tipo: text("tipo").notNull(),
    atorId: uuid("ator_id"),
    alvoTipo: text("alvo_tipo"),
    alvoId: uuid("alvo_id"),
    detalhes: jsonb("detalhes").$type<Record<string, string | number | boolean | null>>(),
    ocorridoEm: timestamp("ocorrido_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("evento_plataforma_ocorrido_idx").on(t.ocorridoEm)],
);

/**
 * Configuração da IA da plataforma (decisão menor "Modelo e limite da IA",
 * 2026-12-03): linha única com o modelo e o limite diário padrão de todos os
 * tenants, editada no console. Global (sem tenant_id). Vazio = variável de
 * ambiente / padrão do código.
 */
export const configuracaoDaIaPlataforma = pgTable(
  "configuracao_da_ia",
  {
    id: integer("id").primaryKey().default(1),
    modelo: text("modelo"),
    limiteDiario: integer("limite_diario"),
    atualizadoPor: uuid("atualizado_por").references(() => usuario.id, { onDelete: "set null" }),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [check("configuracao_da_ia_linha_unica", sql`${t.id} = 1`)],
);

/**
 * Referências de mercado para o WACC (backlog, "Decisões tomadas", WACC):
 * beta desalavancado por setor e prêmios (de mercado, risco país, tamanho/
 * específico), cada número com data e fonte. Global (sem tenant_id): só o
 * console da RGRUBER escreve; os tenants só leem, pela camada de serviços
 * (dados-de-mercado.ts), como sugestão no valuation.
 */
export const referenciaDeMercado = pgTable(
  "referencia_de_mercado",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tipo: text("tipo").$type<"beta" | "premioDeMercado" | "riscoPais" | "premioEspecifico">().notNull(),
    /** Setor (só no beta); vazio nos prêmios. */
    setor: text("setor"),
    /** Beta (número) ou prêmio (% a.a.). */
    valor: numeric("valor", { precision: 10, scale: 4 }).notNull(),
    /** Data a que o número se refere. */
    dataReferencia: date("data_referencia").notNull(),
    fonte: text("fonte").notNull(),
    /** Valor de exemplo (ainda não preenchido pela RGRUBER com fonte real). */
    exemplo: boolean("exemplo").notNull().default(false),
    atualizadoPor: uuid("atualizado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    unique("referencia_de_mercado_item_unico").on(t.tipo, t.setor).nullsNotDistinct(),
    check("referencia_de_mercado_setor_do_beta", sql`(${t.tipo} = 'beta') = (${t.setor} is not null)`),
  ],
);

// ---------------------------------------------------------------------------
// Tabelas de negócio (sempre com tenant_id + RLS)
// ---------------------------------------------------------------------------

/** Vínculo da conta com o tenant (ADR-0019, regra 3). */
export const vinculoTenant = pgTable(
  "vinculo_tenant",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    situacao: text("situacao").$type<"ativo" | "revogado">().notNull(),
    administrador: boolean("administrador").notNull().default(false),
    /** 2FA exigido individualmente (soma-se às demais regras). */
    exigeDoisFatores: boolean("exige_2fa").notNull().default(false),
    /**
     * Alçada na liberação de documentos do lado vendedor ao lado comprador
     * (marcação individual, além do perfil; 2026-12-07, adendo ao ADR-0013):
     * "dupla" aprova pedidos de outras pessoas; "simples" também libera os
     * próprios pedidos sozinha. Null: não aprova.
     */
    alcadaLiberacao: text("alcada_liberacao").$type<"dupla" | "simples">(),
    /**
     * Tour guiado do primeiro acesso (2026-12-08): concluído ou pulado, por
     * vínculo (a pessoa pode estar em mais de um tenant). Null: ainda não viu,
     * e o tour abre sozinho no painel.
     */
    tour: text("tour").$type<"concluido" | "pulado">(),
    tourEm: timestamp("tour_em", { withTimezone: true }),
    /** Recebe o resumo de mensagens novas por e-mail (cada pessoa pode desligar; M2). */
    resumoMensagens: boolean("resumo_mensagens").notNull().default(true),
    /** Quando saiu o último resumo (as mensagens depois disso entram no próximo). */
    resumoMensagensEm: timestamp("resumo_mensagens_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex("vinculo_tenant_usuario_uq").on(t.tenantId, t.usuarioId),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

/** Convite para o tenant (ADR-0019, regra 4). Token só como hash. */
export const convite = pgTable(
  "convite",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    nome: text("nome").notNull(),
    administrador: boolean("administrador").notNull().default(false),
    /** Perfis do tenant atribuídos ao aceitar (identificadores de `perfil`). */
    perfis: jsonb("perfis").$type<string[]>().notNull().default([]),
    /** Marcação individual de 2FA ao aceitar (o convite vem marcado por padrão). */
    exigeDoisFatores: boolean("exige_2fa").notNull().default(true),
    tokenHash: text("token_hash").notNull().unique(),
    expiraEm: timestamp("expira_em", { withTimezone: true }).notNull(),
    aceitoEm: timestamp("aceito_em", { withTimezone: true }),
    criadoPor: uuid("criado_por"),
    criadoEm: criadoEm(),
  },
  (t) => [
    index("convite_tenant_idx").on(t.tenantId),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

/**
 * Trilha de auditoria (ADR-0007, docs/projeto/dados-pessoais.md).
 * Sem dados pessoais: só identificadores. Imutável: a aplicação só insere e lê.
 */
export const eventoAuditoria = pgTable(
  "evento_auditoria",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    atorId: uuid("ator_id"),
    alvoTipo: text("alvo_tipo"),
    alvoId: uuid("alvo_id"),
    detalhes: jsonb("detalhes").$type<Record<string, string | number | boolean | null>>(),
    ocorridoEm: timestamp("ocorrido_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("evento_auditoria_tenant_ocorrido_idx").on(t.tenantId, t.ocorridoEm),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

// --- Permissões (ADR-0013; docs/projeto/perfis-e-permissoes.md) -------------

/** Matriz recurso × ações (catálogo em src/server/services/permissoes/catalogo.ts). */
type MatrizGravada = Record<string, string[]>;

/** Perfil do tenant ou de deal, sempre cadastrado no tenant. */
export const perfil = pgTable(
  "perfil",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    camada: text("camada").$type<"tenant" | "deal">().notNull(),
    nome: text("nome").notNull(),
    /** Para que serve o perfil, em linguagem simples (mostrado ao atribuir). */
    descricao: text("descricao").notNull().default(""),
    matriz: jsonb("matriz").$type<MatrizGravada>().notNull().default({}),
    /** Perfil do tenant que exige 2FA de quem o tem (soma-se às demais regras). */
    exigeDoisFatores: boolean("exige_2fa").notNull().default(false),
    /** Perfil do tenant que só entra pela rede do escritório (ADR-0033). */
    soRedeDoEscritorio: boolean("so_rede_do_escritorio").notNull().default(false),
    /** Código do perfil padrão de origem (só informativo; o perfil é do tenant). */
    padrao: text("padrao"),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex("perfil_nome_uq").on(t.tenantId, t.camada, t.nome),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

/** Perfil do tenant atribuído a cada usuário (um por pessoa; os de deal ficam nas participações). */
export const perfilUsuario = pgTable(
  "perfil_usuario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    /** Perfil em uso não pode ser excluído ("no action": apagar o tenant inteiro continua possível). */
    perfilId: uuid("perfil_id")
      .notNull()
      .references(() => perfil.id, { onDelete: "no action" }),
    criadoEm: criadoEm(),
  },
  (t) => [
    // Um único perfil do tenant por pessoa (decisão de 2026-11-18).
    uniqueIndex("perfil_usuario_uq").on(t.tenantId, t.usuarioId),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

/**
 * Matriz individual (modo "por usuário"): usuário × perfil. Guardada mesmo
 * quando o tenant volta ao modo "por perfil" (ADR-0013, adendo de 2026-11-18).
 */
export const matrizUsuario = pgTable(
  "matriz_usuario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id")
      .notNull()
      .references(() => perfil.id, { onDelete: "cascade" }),
    matriz: jsonb("matriz").$type<MatrizGravada>().notNull().default({}),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex("matriz_usuario_uq").on(t.tenantId, t.usuarioId, t.perfilId),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

// --- Criptografia (ADR-0007, ADR-0017) --------------------------------------

/**
 * Chave de dados de cada tenant, guardada TRANCADA pela chave mestra (cofre:
 * `.env` fora da produção, AWS KMS na produção). Nunca legível no banco.
 * Excluir o tenant apaga as chaves (destruição criptográfica).
 */
export const chaveTenant = pgTable(
  "chave_tenant",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id, { onDelete: "cascade" }),
    /** Versão da chave (rotação): gravada em cada dado criptografado. */
    versao: integer("versao").notNull(),
    /** Chave de dados trancada pela chave mestra, com a etiqueta do cofre. */
    chaveTrancada: text("chave_trancada").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex("chave_tenant_uq").on(t.tenantId, t.versao),
    pgPolicy("isolamento_tenant", {
      for: "all",
      to: "mna_app",
      using: doTenantAtual,
      withCheck: doTenantAtual,
    }),
  ],
).enableRLS();

// --- Empresas, papéis e pessoas (dominio.md; item 7 da V1) -----------------------

const isolamento = () =>
  pgPolicy("isolamento_tenant", {
    for: "all",
    to: "mna_app",
    using: doTenantAtual,
    withCheck: doTenantAtual,
  });

const doTenant = () =>
  uuid("tenant_id")
    .notNull()
    .references(() => tenant.id, { onDelete: "cascade" });

/** Endereço completo (empresas e pessoas); preenchível pelo CEP. */
const endereco = () => ({
  cep: text("cep"),
  logradouro: text("logradouro"),
  numero: text("numero"),
  complemento: text("complemento"),
  bairro: text("bairro"),
  cidade: text("cidade"),
  uf: text("uf"),
  pais: text("pais").notNull().default("Brasil"),
});

/** Grupo econômico: cadastro simples, sem hierarquia na V1. */
export const grupoEconomico = pgTable(
  "grupo_economico",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("grupo_economico_nome_uq").on(t.tenantId, t.nome), isolamento()],
).enableRLS();

/** Empresa (pessoa jurídica) do tenant. Nome e CNPJ de empresa não são dados pessoais. */
export const empresa = pgTable(
  "empresa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    /** Só dígitos; vazio em empresa estrangeira. */
    cnpj: text("cnpj"),
    /** Empresa estrangeira: identificador do país de origem. */
    identificadorEstrangeiro: text("identificador_estrangeiro"),
    razaoSocial: text("razao_social").notNull(),
    nomeFantasia: text("nome_fantasia"),
    cnae: text("cnae"),
    ...endereco(),
    site: text("site"),
    telefone: text("telefone"),
    email: text("email"),
    /** E-mail do setor financeiro (dados para nota fiscal e cobrança dos contratos, C3). */
    emailFinanceiro: text("email_financeiro"),
    observacoes: text("observacoes"),
    grupoId: uuid("grupo_id").references(() => grupoEconomico.id, { onDelete: "set null" }),
    /** Empresa do próprio contratante: criada com o tenant, não pode ser excluída. */
    doContratante: boolean("do_contratante").notNull().default(false),
    inativaEm: timestamp("inativa_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex("empresa_cnpj_uq")
      .on(t.tenantId, t.cnpj)
      .where(sql`cnpj is not null`),
    isolamento(),
  ],
).enableRLS();

/** Papel que uma empresa assume num deal (cadastro extensível do tenant). */
export const papelEmpresa = pgTable(
  "papel_empresa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    /** Perfil de deal sugerido às pessoas da empresa com este papel. */
    perfilSugeridoId: uuid("perfil_sugerido_id").references(() => perfil.id, { onDelete: "set null" }),
    /** Lado no negócio de quem tem este papel; vazio = papel sem lado. */
    lado: text("lado").$type<"vendedor" | "comprador">(),
    padrao: text("padrao"),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("papel_empresa_nome_uq").on(t.tenantId, t.nome), isolamento()],
).enableRLS();

/** Tipo de vínculo entre pessoa e empresa (cadastro extensível do tenant). */
export const tipoVinculo = pgTable(
  "tipo_vinculo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    /** Pede percentual de participação (ex.: sócio). */
    comPercentual: boolean("com_percentual").notNull().default(false),
    padrao: text("padrao"),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("tipo_vinculo_nome_uq").on(t.tenantId, t.nome), isolamento()],
).enableRLS();

/**
 * Pessoa física do tenant, com ou sem conta (dados-pessoais.md). Campos
 * terminados em "Cifrado" são sensíveis: criptografados com a chave do tenant
 * (services/cripto); o CPF tem índice cego para achar duplicidade.
 */
export const pessoa = pgTable(
  "pessoa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    /** Minúsculo; único no tenant quando preenchido. */
    email: text("email"),
    telefone: text("telefone"),
    nacionalidade: text("nacionalidade"),
    estadoCivil: text("estado_civil"),
    profissao: text("profissao"),
    dataNascimento: date("data_nascimento"),
    ...endereco(),
    cpfCifrado: text("cpf_cifrado"),
    cpfIndice: text("cpf_indice"),
    /** Tipo do documento de identidade guardado em rg_* (2026-12-12): RG ou CNH. */
    documentoIdentidadeTipo: text("documento_identidade_tipo").$type<"rg" | "cnh">().notNull().default("rg"),
    rgCifrado: text("rg_cifrado"),
    rgOrgao: text("rg_orgao"),
    rgUf: text("rg_uf"),
    documentoEstrangeiroCifrado: text("documento_estrangeiro_cifrado"),
    conjugeNome: text("conjuge_nome"),
    conjugeEmail: text("conjuge_email"),
    conjugeCpfCifrado: text("conjuge_cpf_cifrado"),
    conjugeRgCifrado: text("conjuge_rg_cifrado"),
    conjugeRegimeCifrado: text("conjuge_regime_cifrado"),
    /** Conta ligada (pessoa que é usuária do tenant). */
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    inativaEm: timestamp("inativa_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex("pessoa_cpf_uq")
      .on(t.tenantId, t.cpfIndice)
      .where(sql`cpf_indice is not null`),
    uniqueIndex("pessoa_email_uq")
      .on(t.tenantId, t.email)
      .where(sql`email is not null`),
    uniqueIndex("pessoa_usuario_uq")
      .on(t.tenantId, t.usuarioId)
      .where(sql`usuario_id is not null`),
    isolamento(),
  ],
).enableRLS();

/** Vínculo de uma pessoa com uma empresa (pode haver vários, até com a mesma empresa). */
export const vinculoPessoaEmpresa = pgTable(
  "vinculo_pessoa_empresa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    pessoaId: uuid("pessoa_id")
      .notNull()
      .references(() => pessoa.id, { onDelete: "cascade" }),
    empresaId: uuid("empresa_id")
      .notNull()
      .references(() => empresa.id, { onDelete: "cascade" }),
    tipoId: uuid("tipo_id")
      .notNull()
      .references(() => tipoVinculo.id),
    cargo: text("cargo"),
    percentual: numeric("percentual", { precision: 7, scale: 4 }),
    criadoEm: criadoEm(),
  },
  (t) => [index("vinculo_pessoa_empresa_empresa_idx").on(t.tenantId, t.empresaId), isolamento()],
).enableRLS();

/**
 * Participação de uma empresa no capital de outra (empresa sócia; dominio.md).
 * `empresaId` é a empresa que tem a sócia; `sociaId`, a empresa sócia.
 */
export const participacaoEmpresa = pgTable(
  "participacao_empresa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    empresaId: uuid("empresa_id")
      .notNull()
      .references(() => empresa.id, { onDelete: "cascade" }),
    sociaId: uuid("socia_id")
      .notNull()
      .references(() => empresa.id, { onDelete: "cascade" }),
    qualificacao: text("qualificacao"),
    percentual: numeric("percentual", { precision: 7, scale: 4 }),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex("participacao_empresa_uq").on(t.tenantId, t.empresaId, t.sociaId),
    index("participacao_empresa_socia_idx").on(t.tenantId, t.sociaId),
    check("participacao_empresa_diferentes_ck", sql`empresa_id <> socia_id`),
    isolamento(),
  ],
).enableRLS();

/**
 * Anexo do cadastro de uma empresa ou de uma pessoa (ex.: comprovante de CNPJ,
 * contrato social, RG). O arquivo vai para o armazenamento já criptografado
 * com a chave do tenant (ADR-0017, adendo de 2026-11-19) e só é baixado pelo
 * servidor, com permissão e auditoria. O nome do arquivo pode conter dado
 * pessoal: fica criptografado também.
 */
export const anexoCadastro = pgTable(
  "anexo_cadastro",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    empresaId: uuid("empresa_id").references(() => empresa.id, { onDelete: "cascade" }),
    pessoaId: uuid("pessoa_id").references(() => pessoa.id, { onDelete: "cascade" }),
    /** Categoria fixa (ex.: "contrato-social", "rg"); o texto vem das mensagens. */
    categoria: text("categoria").notNull(),
    descricao: text("descricao"),
    nomeArquivoCifrado: text("nome_arquivo_cifrado").notNull(),
    tipoDeConteudo: text("tipo_de_conteudo").notNull(),
    tamanho: integer("tamanho").notNull(),
    /** Índice cego (HMAC do tenant) do conteúdo: impede anexar o mesmo arquivo duas vezes ao mesmo cadastro. */
    indiceConteudo: text("indice_conteudo"),
    chave: text("chave").notNull(),
    /** Verificação de antivírus (ADR-0016): verificando, disponivel ou bloqueado. */
    situacao: text("situacao").notNull().default("verificando"),
    enviadoPor: uuid("enviado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [
    check("anexo_cadastro_alvo_ck", sql`(empresa_id is null) <> (pessoa_id is null)`),
    index("anexo_cadastro_empresa_idx").on(t.tenantId, t.empresaId),
    index("anexo_cadastro_pessoa_idx").on(t.tenantId, t.pessoaId),
    isolamento(),
  ],
).enableRLS();

/** Preferências do menu lateral de cada usuário no tenant: favoritos e recolhido. */
export const preferenciaMenu = pgTable(
  "preferencia_menu",
  {
    tenantId: doTenant(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    /** Identificadores dos itens favoritos, na ordem em que foram marcados. */
    favoritos: jsonb("favoritos").$type<string[]>().notNull().default([]),
    recolhido: boolean("recolhido").notNull().default(false),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex("preferencia_menu_uq").on(t.tenantId, t.usuarioId), isolamento()],
).enableRLS();

/**
 * Notificação para um usuário no tenant (sino do cabeçalho). Guarda o tipo e
 * os parâmetros, não a frase: o texto vem dos arquivos de mensagens, no idioma
 * de quem lê (ADR-0020). Parâmetros sem dados pessoais sensíveis.
 */
export const notificacao = pgTable(
  "notificacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    parametros: jsonb("parametros").$type<Record<string, string>>().notNull().default({}),
    /** Endereço aberto ao clicar (dentro do tenant). */
    link: text("link"),
    lidaEm: timestamp("lida_em", { withTimezone: true }),
    /** Quando o aviso também foi por e-mail (avisos agrupados, como documentos novos). */
    emailEm: timestamp("email_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [index("notificacao_usuario_idx").on(t.tenantId, t.usuarioId, t.criadoEm), isolamento()],
).enableRLS();

// --- Negócios (deals; dominio.md, "Deal (Negócio)") --------------------------

/** Tipo de operação do negócio (cadastro auxiliar do tenant). */
export const tipoOperacao = pgTable(
  "tipo_operacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    /** Pede percentual (ex.: aquisição parcial). */
    comPercentual: boolean("com_percentual").notNull().default(false),
    padrao: text("padrao"),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("tipo_operacao_nome_uq").on(t.tenantId, t.nome), isolamento()],
).enableRLS();

/** Negócio (deal). Número sequencial por tenant; nas telas, "número + codinome". */
export const deal = pgTable(
  "deal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    numero: integer("numero").notNull(),
    nomeInterno: text("nome_interno").notNull(),
    codinome: text("codinome").notNull(),
    tipoOperacaoId: uuid("tipo_operacao_id").references(() => tipoOperacao.id, { onDelete: "no action" }),
    /** Percentual da operação (ex.: aquisição parcial). */
    percentual: numeric("percentual", { precision: 7, scale: 4 }),
    /** "empresas": empresas específicas; "grupo": o grupo econômico inteiro. */
    objeto: text("objeto").$type<"empresas" | "grupo">().notNull().default("empresas"),
    grupoId: uuid("grupo_id").references(() => grupoEconomico.id, { onDelete: "set null" }),
    dataInicio: date("data_inicio").notNull(),
    previsaoFechamento: date("previsao_fechamento"),
    /** Critério do rateio do preço entre as vendedoras (ex.: faturamento), O4. */
    criterioRateio: text("criterio_rateio"),
    valorEstimado: numeric("valor_estimado", { precision: 18, scale: 2 }),
    descricao: text("descricao"),
    situacao: text("situacao")
      .$type<"andamento" | "suspenso" | "concluido" | "encerrado">()
      .notNull()
      .default("andamento"),
    motivoEncerramento: text("motivo_encerramento"),
    encerradoEm: timestamp("encerrado_em", { withTimezone: true }),
    /** Exclusividade com a compradora escolhida (dominio.md). */
    exclusividadeEmpresaId: uuid("exclusividade_empresa_id").references(() => empresa.id, {
      onDelete: "no action",
    }),
    exclusividadeInicio: date("exclusividade_inicio"),
    exclusividadeFim: date("exclusividade_fim"),
    /** Avisos de prazo já enviados (chave "tipo:data"), para não repetir. */
    avisosEnviados: jsonb("avisos_enviados").$type<string[]>().notNull().default([]),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex("deal_numero_uq").on(t.tenantId, t.numero), isolamento()],
).enableRLS();

/** Empresa num negócio, com um papel (a mesma empresa pode ter vários papéis do mesmo lado). */
export const dealEmpresa = pgTable(
  "deal_empresa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    empresaId: uuid("empresa_id")
      .notNull()
      .references(() => empresa.id, { onDelete: "no action" }),
    papelId: uuid("papel_id")
      .notNull()
      .references(() => papelEmpresa.id, { onDelete: "no action" }),
    /** Situação no funil (só compradoras potenciais). */
    situacaoFunil: text("situacao_funil").$type<
      "prospectada" | "teaser" | "nda" | "proposta" | "escolhida" | "descartada"
    >(),
    /**
     * Empresa do lado comprador que não é a compradora (escritório, advisor
     * etc.): a compradora para quem trabalha. Vê o negócio como ela.
     */
    atuaParaId: uuid("atua_para_id").references(() => empresa.id, { onDelete: "no action" }),
    /** Observações sobre a compradora no funil (cartão do kanban; lado vendedor). */
    observacoes: text("observacoes"),
    /** Vendedora: percentual no rateio do preço entre as vendedoras (O4). */
    percentualRateio: numeric("percentual_rateio", { precision: 7, scale: 4 }),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex("deal_empresa_uq").on(t.tenantId, t.dealId, t.empresaId, t.papelId),
    index("deal_empresa_empresa_idx").on(t.tenantId, t.empresaId),
    isolamento(),
  ],
).enableRLS();

/**
 * Participação de uma pessoa num negócio (ADR-0013): perfil de deal (vazio =
 * contato sem acesso), empresa que representa (o lado vem do papel dela) ou
 * lado escolhido (pessoa sem empresa), alcance e prazo opcional.
 */
export const participacaoDeal = pgTable(
  "participacao_deal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    pessoaId: uuid("pessoa_id")
      .notNull()
      .references(() => pessoa.id, { onDelete: "no action" }),
    empresaId: uuid("empresa_id").references(() => empresa.id, { onDelete: "no action" }),
    lado: text("lado").$type<"vendedor" | "comprador">(),
    perfilId: uuid("perfil_id").references(() => perfil.id, { onDelete: "no action" }),
    /** "deal": o negócio inteiro (por etapas chega com o item 9). */
    alcance: text("alcance").$type<"deal" | "etapas">().notNull().default("deal"),
    /** Alcance "etapas": as etapas ou subetapas a que a participação dá acesso. */
    etapaIds: jsonb("etapa_ids").$type<string[]>().notNull().default([]),
    /** Último dia de acesso (opcional). */
    prazo: date("prazo"),
    /**
     * Acesso cortado (compradora descartada ou acessos externos encerrados):
     * quando e o prazo de antes, para devolver se a compradora voltar.
     */
    cortadaEm: timestamp("cortada_em", { withTimezone: true }),
    prazoAntesDoCorte: date("prazo_antes_do_corte"),
    motivoDoCorte: text("motivo_do_corte").$type<"descarte" | "externos">(),
    /** O coordenador já foi avisado do vencimento do prazo. */
    vencimentoAvisado: boolean("vencimento_avisado").notNull().default(false),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [
    index("participacao_deal_deal_idx").on(t.tenantId, t.dealId),
    index("participacao_deal_pessoa_idx").on(t.tenantId, t.pessoaId),
    isolamento(),
  ],
).enableRLS();

/**
 * Conta bancária e chave Pix de uma empresa ou pessoa (ex.: para pagamento de
 * honorários de assessores). Agência, conta e chave Pix são criptografadas com
 * a chave do tenant (dados-pessoais.md): na pessoa são dados pessoais; na
 * empresa, a mesma regra, por simplicidade. Banco (código e nome) fica legível.
 */
export const contaBancaria = pgTable(
  "conta_bancaria",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    empresaId: uuid("empresa_id").references(() => empresa.id, { onDelete: "cascade" }),
    pessoaId: uuid("pessoa_id").references(() => pessoa.id, { onDelete: "cascade" }),
    /** Código de compensação do banco (3 dígitos, ex.: "237"). */
    bancoCodigo: text("banco_codigo"),
    bancoNome: text("banco_nome"),
    agenciaCifrada: text("agencia_cifrada"),
    contaCifrada: text("conta_cifrada"),
    /** corrente, poupanca ou pagamento. */
    tipoConta: text("tipo_conta").$type<"corrente" | "poupanca" | "pagamento">(),
    chavePixCifrada: text("chave_pix_cifrada"),
    tipoChavePix: text("tipo_chave_pix").$type<"cnpj" | "cpf" | "email" | "telefone" | "aleatoria">(),
    /** Conta usada por padrão (ex.: no anexo de contas de um contrato). */
    principal: boolean("principal").notNull().default(false),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    check("conta_bancaria_alvo_ck", sql`(empresa_id is null) <> (pessoa_id is null)`),
    index("conta_bancaria_empresa_idx").on(t.tenantId, t.empresaId),
    index("conta_bancaria_pessoa_idx").on(t.tenantId, t.pessoaId),
    isolamento(),
  ],
).enableRLS();

/** Prorrogações do período de exclusividade (histórico). */
export const prorrogacaoExclusividade = pgTable(
  "prorrogacao_exclusividade",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    fimAnterior: date("fim_anterior").notNull(),
    novoFim: date("novo_fim").notNull(),
    motivo: text("motivo"),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [index("prorrogacao_exclusividade_deal_idx").on(t.tenantId, t.dealId), isolamento()],
).enableRLS();

// --- Etapas (itens 9 e 10; dominio.md, "Etapas"; respostas E1–E7) -----------

/**
 * Etapa padrão do tenant (cadastro auxiliar), copiada para cada negócio novo.
 * `paiId` preenchido = subetapa padrão (um nível só).
 */
export const etapaPadrao = pgTable(
  "etapa_padrao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    paiId: uuid("pai_id"),
    nome: text("nome").notNull(),
    ordem: integer("ordem").notNull(),
    ativa: boolean("ativa").notNull().default(true),
    /** Escala da etapa na linha do tempo (100 = tamanho real; ex.: 20 para o pós-closing, que dura anos). */
    escala: integer("escala").notNull().default(100),
    padrao: text("padrao"),
    criadoEm: criadoEm(),
  },
  (t) => [index("etapa_padrao_tenant_idx").on(t.tenantId, t.paiId, t.ordem), isolamento()],
).enableRLS();

/** Etapa (ou subetapa, com `paiId`) de um negócio, adaptável por negócio. */
export const dealEtapa = pgTable(
  "deal_etapa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    paiId: uuid("pai_id"),
    /** Etapa padrão de origem (para agrupar negócios por etapa no kanban). */
    etapaPadraoId: uuid("etapa_padrao_id"),
    nome: text("nome").notNull(),
    ordem: integer("ordem").notNull(),
    /** Escala na linha do tempo (copiada da etapa padrão; 100 = real). */
    escala: integer("escala").notNull().default(100),
    situacao: text("situacao")
      .$type<"nao_iniciada" | "andamento" | "concluida" | "pulada">()
      .notNull()
      .default("nao_iniciada"),
    inicioPrevisto: date("inicio_previsto"),
    fimPrevisto: date("fim_previsto"),
    inicioReal: date("inicio_real"),
    fimReal: date("fim_real"),
    /** Etapa que deveria terminar antes (só avisa; não bloqueia). */
    dependeDeId: uuid("depende_de_id"),
    /** Responsáveis (pessoas) da subetapa. */
    responsaveis: jsonb("responsaveis").$type<string[]>().notNull().default([]),
    observacoes: text("observacoes"),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("deal_etapa_deal_idx").on(t.tenantId, t.dealId, t.paiId, t.ordem), isolamento()],
).enableRLS();

/**
 * Documento padrão de uma etapa (ou subetapa) padrão: a lista de documentos
 * esperados na etapa. Com `templateId`, a etapa do negócio oferece "Gerar do
 * template" (destino Negócio, ADR-0027). Template excluído desfaz a ligação.
 */
export const etapaPadraoDocumento = pgTable(
  "etapa_padrao_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    etapaPadraoId: uuid("etapa_padrao_id")
      .notNull()
      .references(() => etapaPadrao.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    ordem: integer("ordem").notNull().default(0),
    templateId: uuid("template_id").references(() => templateDocumento.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [index("etapa_padrao_documento_idx").on(t.tenantId, t.etapaPadraoId, t.ordem), isolamento()],
).enableRLS();

// --- Data room (item 11; dominio.md, "Documentos"; respostas D1–D8) --------

/** Categoria de documento (cadastro auxiliar do tenant). */
export const categoriaDocumento = pgTable(
  "categoria_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    padrao: text("padrao"),
    /** Pode ir a compradora que ainda não assinou o NDA, em pedidos de documentos (2026-11-26). */
    semNda: boolean("sem_nda").notNull().default(false),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("categoria_documento_nome_uq").on(t.tenantId, t.nome), isolamento()],
).enableRLS();

/** Documento do negócio (entidade com versões); `etapaId` vazio = geral (vale para o negócio todo). */
export const documento = pgTable(
  "documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    etapaId: uuid("etapa_id").references(() => dealEtapa.id, { onDelete: "set null" }),
    categoriaId: uuid("categoria_id").references(() => categoriaDocumento.id, { onDelete: "set null" }),
    titulo: text("titulo").notNull(),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("documento_deal_idx").on(t.tenantId, t.dealId, t.etapaId), isolamento()],
).enableRLS();

/**
 * Versão de um documento: o arquivo vai direto do navegador ao armazenamento
 * (link temporário) e só fica "disponível" depois da verificação (ADR-0016).
 */
export const documentoVersao = pgTable(
  "documento_versao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    documentoId: uuid("documento_id")
      .notNull()
      .references(() => documento.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    nomeArquivo: text("nome_arquivo").notNull(),
    tipoDeConteudo: text("tipo_de_conteudo"),
    tamanho: bigint("tamanho", { mode: "number" }).notNull(),
    chave: text("chave").notNull(),
    /**
     * enviando, disponivel, bloqueado ou anonimizacao (cita clientes de uma
     * anonimização do negócio e espera a decisão de quem enviou).
     */
    situacao: text("situacao")
      .$type<"enviando" | "disponivel" | "bloqueado" | "anonimizacao">()
      .notNull()
      .default("enviando"),
    /** Arquivo original, guardado quando a versão foi anonimizada (acesso restrito). */
    chaveOriginal: text("chave_original"),
    /** Nomes de clientes trocados pelos códigos (anonimização de clientes). */
    anonimizada: boolean("anonimizada").notNull().default(false),
    comentario: text("comentario"),
    /** Visível a todos os participantes do negócio (os dois lados, inclusive quem entrar depois). */
    todos: boolean("todos").notNull().default(false),
    enviadoPor: uuid("enviado_por").references(() => usuario.id, { onDelete: "set null" }),
    /**
     * Origem "gerado de template" (ADR-0027): o template usado e o nome dele na
     * hora de gerar (fica legível se o template for excluído). Gravada só pelo
     * servidor ao gerar; nunca vem do navegador.
     */
    templateOrigemId: uuid("template_origem_id").references((): AnyPgColumn => templateDocumento.id, {
      onDelete: "set null",
    }),
    templateOrigemNome: text("template_origem_nome"),
    /**
     * Acesso restrito a quem enviou (ADR-0007, adendos de 2026-12-02 e
     * 2026-12-12): documento de negócio ou oferta gerado de template com CPF.
     * Nem a lista de acesso nem administradores abrem; as versões feitas a
     * partir dela (edição no navegador, conversão em PDF) herdam a restrição.
     * Gravado só pelo servidor ao gerar.
     */
    acessoRestrito: boolean("acesso_restrito").notNull().default(false),
    /** Alguém além de quem enviou já baixou (depois disso a versão não pode ser excluída). */
    baixadaPorOutros: boolean("baixada_por_outros").notNull().default(false),
    /**
     * Liberação ao lado comprador (dupla checagem, 2026-12-07): a lista que um
     * aprovador já aprovou. Versão do lado vendedor só aparece para alguém do
     * lado comprador se a lista atual E a aprovada o incluírem (remoção vale
     * na hora; inclusão espera a aprovação). null = nada aprovado ainda.
     */
    liberacao: jsonb("liberacao").$type<{ todos: boolean; usuarios: string[] }>(),
    /** pendente (espera um aprovador), aprovada ou recusada; null = nada a aprovar. */
    liberacaoSituacao: text("liberacao_situacao").$type<"pendente" | "aprovada" | "recusada">(),
    liberacaoPedidaPor: uuid("liberacao_pedida_por").references(() => usuario.id, { onDelete: "set null" }),
    liberacaoPedidaEm: timestamp("liberacao_pedida_em", { withTimezone: true }),
    liberacaoDecididaPor: uuid("liberacao_decidida_por").references(() => usuario.id, {
      onDelete: "set null",
    }),
    liberacaoDecididaEm: timestamp("liberacao_decidida_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("documento_versao_uq").on(t.tenantId, t.documentoId, t.numero), isolamento()],
).enableRLS();

/** Lista de acesso de uma versão: por perfil e/ou usuário (quem enviou e administradores sempre veem). */
export const versaoAcesso = pgTable(
  "versao_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    versaoId: uuid("versao_id")
      .notNull()
      .references(() => documentoVersao.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id").references(() => perfil.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
  },
  (t) => [
    check("versao_acesso_alvo_ck", sql`(perfil_id is null) <> (usuario_id is null)`),
    index("versao_acesso_versao_idx").on(t.tenantId, t.versaoId),
    isolamento(),
  ],
).enableRLS();

// --- Anonimização de clientes (item 33; dominio.md, "Anonimização de clientes") ---

/** Anonimização: lista de clientes com códigos, aplicada aos negócios escolhidos por quem a criou. */
export const anonimizacao = pgTable(
  "anonimizacao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    /** Próximo número de código (C00001, C00002...), único dentro da anonimização. */
    proximoNumero: integer("proximo_numero").notNull().default(1),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("anonimizacao_idx").on(t.tenantId), isolamento()],
).enableRLS();

/** Negócios em que a anonimização vale. */
export const anonimizacaoDeal = pgTable(
  "anonimizacao_deal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    anonimizacaoId: uuid("anonimizacao_id")
      .notNull()
      .references(() => anonimizacao.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("anonimizacao_deal_uq").on(t.tenantId, t.anonimizacaoId, t.dealId),
    index("anonimizacao_deal_deal_idx").on(t.tenantId, t.dealId),
    isolamento(),
  ],
).enableRLS();

/**
 * Cliente da anonimização. Nomes, variações e grupo ficam criptografados
 * (tabela de correspondência sigilosa); o código e o índice cego do grupo,
 * legíveis. Grupo econômico: mesma raiz, sufixo .001, .002...
 */
export const anonimizacaoCliente = pgTable(
  "anonimizacao_cliente",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    anonimizacaoId: uuid("anonimizacao_id")
      .notNull()
      .references(() => anonimizacao.id, { onDelete: "cascade" }),
    codigo: text("codigo").notNull(),
    raiz: integer("raiz").notNull(),
    sufixo: integer("sufixo"),
    /** Índice cego do nome do grupo (acha o grupo sem descriptografar). */
    grupoIndice: text("grupo_indice"),
    /** JSON criptografado: razão social, nome fantasia, variações e grupo. */
    dados: text("dados").notNull(),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex("anonimizacao_cliente_codigo_uq").on(t.tenantId, t.anonimizacaoId, t.codigo),
    isolamento(),
  ],
).enableRLS();

/** Quem vê a tabela de correspondência (além de quem criou e dos administradores). */
export const anonimizacaoAcesso = pgTable(
  "anonimizacao_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    anonimizacaoId: uuid("anonimizacao_id")
      .notNull()
      .references(() => anonimizacao.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("anonimizacao_acesso_uq").on(t.tenantId, t.anonimizacaoId, t.usuarioId), isolamento()],
).enableRLS();

// --- Tarefas (item 27; dominio.md, "Tarefas e pendências"; respostas T1–T5) ---

/** Tarefa de um negócio (opcionalmente de uma etapa ou subetapa). */
export const tarefa = pgTable(
  "tarefa",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    etapaId: uuid("etapa_id").references(() => dealEtapa.id, { onDelete: "set null" }),
    titulo: text("titulo").notNull(),
    descricao: text("descricao"),
    /** baixa, normal, alta ou urgente (só para ordenar e filtrar). */
    prioridade: text("prioridade")
      .$type<"baixa" | "normal" | "alta" | "urgente">()
      .notNull()
      .default("normal"),
    prazo: date("prazo"),
    situacao: text("situacao")
      .$type<"a_fazer" | "andamento" | "aguardando" | "concluida" | "cancelada">()
      .notNull()
      .default("a_fazer"),
    /** Lado de quem criou: a tarefa é vista por esse lado, pelos responsáveis e pelos administradores. */
    lado: text("lado").$type<"vendedor" | "comprador">(),
    /** Lado comprador: a compradora de quem criou (as outras compradoras nunca veem a tarefa). */
    compradoraId: uuid("compradora_id").references(() => empresa.id, { onDelete: "set null" }),
    concluidaPor: uuid("concluida_por").references(() => usuario.id, { onDelete: "set null" }),
    concluidaEm: timestamp("concluida_em", { withTimezone: true }),
    /** Gerada por gatilho automático (simulado na V1). */
    automatica: boolean("automatica").notNull().default(false),
    lembretesEnviados: jsonb("lembretes_enviados").$type<string[]>().notNull().default([]),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("tarefa_deal_idx").on(t.tenantId, t.dealId, t.situacao), isolamento()],
).enableRLS();

/**
 * Tarefa geral, fora de negócio (kanban de tarefas gerais, 2026-11-27): vista
 * por quem criou, pelo responsável e pelos administradores do tenant.
 */
export const tarefaGeral = pgTable(
  "tarefa_geral",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    titulo: text("titulo").notNull(),
    descricao: text("descricao"),
    prioridade: text("prioridade")
      .$type<"baixa" | "normal" | "alta" | "urgente">()
      .notNull()
      .default("normal"),
    prazo: date("prazo"),
    situacao: text("situacao")
      .$type<"a_fazer" | "andamento" | "aguardando" | "concluida">()
      .notNull()
      .default("a_fazer"),
    responsavelId: uuid("responsavel_id").references(() => usuario.id, { onDelete: "set null" }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    concluidaEm: timestamp("concluida_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("tarefa_geral_idx").on(t.tenantId, t.situacao), isolamento()],
).enableRLS();

/** Responsável pela tarefa: um usuário ou um perfil (todos com aquele perfil no negócio). */
export const tarefaResponsavel = pgTable(
  "tarefa_responsavel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    tarefaId: uuid("tarefa_id")
      .notNull()
      .references(() => tarefa.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id").references(() => perfil.id, { onDelete: "cascade" }),
  },
  (t) => [
    check("tarefa_responsavel_alvo_ck", sql`(usuario_id is null) <> (perfil_id is null)`),
    index("tarefa_responsavel_tarefa_idx").on(t.tenantId, t.tarefaId),
    isolamento(),
  ],
).enableRLS();

/** Item do checklist da tarefa. */
export const tarefaItem = pgTable(
  "tarefa_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    tarefaId: uuid("tarefa_id")
      .notNull()
      .references(() => tarefa.id, { onDelete: "cascade" }),
    texto: text("texto").notNull(),
    feito: boolean("feito").notNull().default(false),
    ordem: integer("ordem").notNull(),
  },
  (t) => [index("tarefa_item_tarefa_idx").on(t.tenantId, t.tarefaId), isolamento()],
).enableRLS();

/** Documento do data room ligado à tarefa. */
export const tarefaDocumento = pgTable(
  "tarefa_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    tarefaId: uuid("tarefa_id")
      .notNull()
      .references(() => tarefa.id, { onDelete: "cascade" }),
    documentoId: uuid("documento_id")
      .notNull()
      .references(() => documento.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex("tarefa_documento_uq").on(t.tenantId, t.tarefaId, t.documentoId), isolamento()],
).enableRLS();

/**
 * Mensagem de uma conversa (item 16; dominio.md, "Mensageria e avisos").
 * Conversa = negócio (geral), etapa, versão de documento ou tarefa, em um
 * canal: "vendedor" (equipe do lado vendedor), "equipe:<compradora>" (equipe
 * de uma compradora) ou "entre:<compradora>" (lado vendedor e aquela
 * compradora, depois do NDA). Imutável: o banco só permite incluir e ligar
 * a uma tarefa (GRANT por coluna na migração).
 */
export const mensagem = pgTable(
  "mensagem",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    alvoTipo: text("alvo_tipo").$type<"deal" | "etapa" | "versao" | "tarefa" | "pedidoItem">().notNull(),
    /** Etapa, versão ou tarefa (vazio na conversa geral do negócio). */
    alvoId: uuid("alvo_id"),
    canal: text("canal").notNull(),
    autorId: uuid("autor_id").references(() => usuario.id, { onDelete: "set null" }),
    texto: text("texto").notNull(),
    /** Usuários mencionados (@pessoa). */
    mencoes: jsonb("mencoes").$type<string[]>().notNull().default([]),
    /** Tarefa criada a partir da mensagem ("marcar como tarefa"). */
    tarefaId: uuid("tarefa_id").references(() => tarefa.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [
    index("mensagem_conversa_idx").on(t.tenantId, t.dealId, t.alvoTipo, t.alvoId, t.canal, t.criadoEm),
    index("mensagem_recentes_idx").on(t.tenantId, t.criadoEm),
    isolamento(),
  ],
).enableRLS();

/** Até quando a pessoa leu cada conversa (para as não lidas). */
export const mensagemLeitura = pgTable(
  "mensagem_leitura",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    /** "<alvoTipo>:<alvoId ou ->:<canal>". */
    chave: text("chave").notNull(),
    lidaEm: timestamp("lida_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mensagem_leitura_uq").on(t.tenantId, t.usuarioId, t.chave), isolamento()],
).enableRLS();

/** Vetor da busca textual do PostgreSQL (ADR-0022). */
const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

/**
 * Texto extraído de uma versão do data room para a busca por conteúdo
 * (ADR-0022). Mesma proteção dos arquivos; nunca vai para logs.
 */
export const documentoTexto = pgTable(
  "documento_texto",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    versaoId: uuid("versao_id")
      .notNull()
      .references(() => documentoVersao.id, { onDelete: "cascade" }),
    texto: text("texto").notNull(),
    /** to_tsvector('portuguese', unaccent(texto)), gravado junto com o texto. */
    busca: tsvector("busca").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex("documento_texto_versao_uq").on(t.tenantId, t.versaoId),
    index("documento_texto_busca_idx").using("gin", t.busca),
    isolamento(),
  ],
).enableRLS();

/**
 * Leitura por OCR de uma versão de arquivo (ADR-0029): feita uma vez por
 * versão, em segundo plano. O texto lido vai para `documento_texto`; aqui
 * fica só a situação, para não repetir o trabalho.
 */
export const documentoOcr = pgTable(
  "documento_ocr",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    versaoId: uuid("versao_id")
      .notNull()
      .references(() => documentoVersao.id, { onDelete: "cascade" }),
    /** pendente, processando, concluido, sem_texto (nada legível) ou falhou. */
    situacao: text("situacao")
      .$type<"pendente" | "processando" | "concluido" | "sem_texto" | "falhou">()
      .notNull()
      .default("pendente"),
    /** grande, nada_para_ler ou falhou (só códigos, nunca conteúdo). */
    motivo: text("motivo"),
    paginasLidas: integer("paginas_lidas"),
    paginasTotal: integer("paginas_total"),
    /**
     * Anonimização de imagens (ADR-0029, adendo de 2026-12-08): na leitura da
     * versão que espera a revisão, as tarjas propostas (posições, códigos e
     * os trechos parecidos). Mesma proteção do texto lido (RLS); nunca em log.
     */
    proposta: jsonb("proposta").$type<import("@/server/anonimizacao/imagem").PropostaDeImagens>(),
    /** Avisar quem enviou se o texto lido citar clientes (falso quando a pessoa decidiu manter o original). */
    avisarClientes: boolean("avisar_clientes").notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("documento_ocr_versao_uq").on(t.tenantId, t.versaoId), isolamento()],
).enableRLS();

const vetor768 = customType<{ data: number[]; driverData: string }>({
  dataType: () => "vector(768)",
  toDriver: (v) => `[${v.join(",")}]`,
  fromDriver: (v) => JSON.parse(v) as number[],
});

/**
 * Trechos do texto de uma versão com o vetor de significado, para a busca por
 * assunto (ADR-0031). O texto do trecho é o mesmo de `documento_texto`
 * (ADR-0022): mesma proteção, nunca em logs. Vetor de 768 dimensões do
 * modelo multilíngue local (e5-base desde 2026-12-08); índice HNSW por
 * cosseno (pgvector).
 */
export const documentoTrecho = pgTable(
  "documento_trecho",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    versaoId: uuid("versao_id")
      .notNull()
      .references(() => documentoVersao.id, { onDelete: "cascade" }),
    /** Posição do trecho dentro do texto da versão (0, 1, 2...). */
    posicao: integer("posicao").notNull(),
    texto: text("texto").notNull(),
    vetor: vetor768("vetor").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex("documento_trecho_versao_pos_uq").on(t.tenantId, t.versaoId, t.posicao),
    index("documento_trecho_vetor_idx").using("hnsw", t.vetor.op("vector_cosine_ops")),
    isolamento(),
  ],
).enableRLS();

/**
 * Chave de API (ADR-0013, regra 11; autenticacao-e-sessao.md): gerada só por
 * administradores; age como um usuário de serviço do tenant, com perfil
 * próprio. O segredo é mostrado uma vez; aqui fica só o hash.
 */
export const chaveApi = pgTable(
  "chave_api",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    /** Começo visível do segredo, para reconhecer a chave na lista. */
    prefixo: text("prefixo").notNull(),
    hash: text("hash").notNull(),
    /** Usuário de serviço da chave (com vínculo, perfil e pessoa no tenant). */
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    expiraEm: date("expira_em"),
    ultimoUsoEm: timestamp("ultimo_uso_em", { withTimezone: true }),
    revogadaEm: timestamp("revogada_em", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("chave_api_hash_uq").on(t.hash),
    index("chave_api_tenant_idx").on(t.tenantId),
    isolamento(),
  ],
).enableRLS();

/**
 * Anexo de mensagem (item 16): enviado antes da mensagem (direto ao
 * armazenamento, com antivírus) e ligado a ela no envio; depois disso não
 * muda (a mensagem é imutável). Pode virar documento do negócio.
 */
export const mensagemAnexo = pgTable(
  "mensagem_anexo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    mensagemId: uuid("mensagem_id").references(() => mensagem.id, { onDelete: "cascade" }),
    nomeArquivo: text("nome_arquivo").notNull(),
    tamanho: bigint("tamanho", { mode: "number" }).notNull(),
    tipoDeConteudo: text("tipo_de_conteudo"),
    chave: text("chave").notNull(),
    situacao: text("situacao").$type<"enviando" | "disponivel" | "bloqueado">().notNull().default("enviando"),
    enviadoPor: uuid("enviado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [index("mensagem_anexo_mensagem_idx").on(t.tenantId, t.mensagemId), isolamento()],
).enableRLS();

// --- Contratos de serviço (item 17; dominio.md, "Contrato de serviço"; C1–C4) ---

/**
 * Contrato de prestação de serviço (mandato do advisor, honorários
 * advocatícios, outros). Pode nascer avulso (sem negócio) e ser ligado a um
 * negócio depois (C2).
 */
export const contrato = pgTable(
  "contrato",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    /** mandato, honorarios ou outro. */
    tipo: text("tipo").$type<"mandato" | "honorarios" | "outro">().notNull(),
    titulo: text("titulo").notNull(),
    objeto: text("objeto"),
    dataAssinatura: date("data_assinatura"),
    inicio: date("inicio"),
    fim: date("fim"),
    exclusivo: boolean("exclusivo").notNull().default(false),
    exclusividadeAte: date("exclusividade_ate"),
    /** Honorários fixos (retainer): valor por período. */
    honorarioFixo: numeric("honorario_fixo", { precision: 18, scale: 2 }),
    periodicidade: text("periodicidade").$type<"unico" | "mensal" | "trimestral" | "semestral" | "anual">(),
    /** Os honorários fixos pagos são descontados do success fee (C1). */
    retainerDescontado: boolean("retainer_descontado").notNull().default(false),
    /**
     * Honorários variáveis apurados mês a mês (combináveis com os fixos): por horas
     * trabalhadas (valor-hora), por percentual sobre uma base ou outro critério descrito.
     */
    honorarioVariavel: boolean("honorario_variavel").notNull().default(false),
    variavelCriterio: text("variavel_criterio").$type<"horas" | "percentual" | "outro">(),
    variavelValorHora: numeric("variavel_valor_hora", { precision: 18, scale: 2 }),
    variavelPercentual: numeric("variavel_percentual", { precision: 7, scale: 4 }),
    /** Base do percentual ou descrição do critério ("outro"). */
    variavelBase: text("variavel_base"),
    /** Limite mensal opcional dos variáveis. */
    variavelTeto: numeric("variavel_teto", { precision: 18, scale: 2 }),
    /** Dia do mês do fechamento da apuração (1 a 28). */
    variavelDiaApuracao: integer("variavel_dia_apuracao"),
    successFeePercentual: numeric("success_fee_percentual", { precision: 7, scale: 4 }),
    successFeeMinimo: numeric("success_fee_minimo", { precision: 18, scale: 2 }),
    formaPagamento: text("forma_pagamento"),
    /** Conta da contratada para o pagamento (cadastro de contas da empresa). */
    contaBancariaId: uuid("conta_bancaria_id").references(() => contaBancaria.id, { onDelete: "set null" }),
    /** Como a contratada recebe: na conta (agência e conta) ou pela chave PIX da mesma conta. */
    meioRecebimento: text("meio_recebimento").$type<"conta" | "pix">().notNull().default("conta"),
    observacoes: text("observacoes"),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    financeiroAvisadoEm: timestamp("financeiro_avisado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("contrato_deal_idx").on(t.tenantId, t.dealId), isolamento()],
).enableRLS();

/** Partes do contrato: uma ou mais contratantes e contratadas (C1). */
export const contratoParte = pgTable(
  "contrato_parte",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    contratoId: uuid("contrato_id")
      .notNull()
      .references(() => contrato.id, { onDelete: "cascade" }),
    empresaId: uuid("empresa_id")
      .notNull()
      .references(() => empresa.id),
    papel: text("papel").$type<"contratante" | "contratada">().notNull(),
  },
  (t) => [uniqueIndex("contrato_parte_uq").on(t.tenantId, t.contratoId, t.empresaId, t.papel), isolamento()],
).enableRLS();

/** Quem vê o contrato: perfis (do negócio) e/ou usuários; quem criou e administradores sempre veem. */
export const contratoAcesso = pgTable(
  "contrato_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    contratoId: uuid("contrato_id")
      .notNull()
      .references(() => contrato.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id").references(() => perfil.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
  },
  (t) => [
    check("contrato_acesso_alvo_ck", sql`(perfil_id is null) <> (usuario_id is null)`),
    index("contrato_acesso_contrato_idx").on(t.tenantId, t.contratoId),
    isolamento(),
  ],
).enableRLS();

/** Arquivos do contrato, em versões (como os documentos): conferidos e só então disponíveis. */
export const contratoArquivo = pgTable(
  "contrato_arquivo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    contratoId: uuid("contrato_id")
      .notNull()
      .references(() => contrato.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    nomeArquivo: text("nome_arquivo").notNull(),
    tamanho: bigint("tamanho", { mode: "number" }).notNull(),
    tipoDeConteudo: text("tipo_de_conteudo"),
    chave: text("chave").notNull(),
    situacao: text("situacao").$type<"enviando" | "disponivel" | "bloqueado">().notNull().default("enviando"),
    comentario: text("comentario"),
    enviadoPor: uuid("enviado_por").references(() => usuario.id, { onDelete: "set null" }),
    /** Origem "gerado de template" (ver documentoVersao). */
    templateOrigemId: uuid("template_origem_id").references((): AnyPgColumn => templateDocumento.id, {
      onDelete: "set null",
    }),
    templateOrigemNome: text("template_origem_nome"),
    /**
     * Acesso restrito a quem enviou (ADR-0007, adendo de 2026-12-02): documento
     * gerado de template com CPF não herda o acesso amplo do contrato; as
     * versões feitas a partir dele herdam a restrição.
     */
    acessoRestrito: boolean("acesso_restrito").notNull().default(false),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("contrato_arquivo_uq").on(t.tenantId, t.contratoId, t.numero), isolamento()],
).enableRLS();

/**
 * Apuração mensal dos honorários variáveis do contrato: uma por competência
 * (AAAA-MM). Guarda o que foi lançado (horas ou base do mês), o valor pela
 * regra do contrato e o valor final depois do limite mensal.
 */
export const contratoApuracao = pgTable(
  "contrato_apuracao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    contratoId: uuid("contrato_id")
      .notNull()
      .references(() => contrato.id, { onDelete: "cascade" }),
    competencia: text("competencia").notNull(),
    /** Horas trabalhadas (critério "horas"). */
    horas: numeric("horas", { precision: 10, scale: 2 }),
    /** Base do mês (critério "percentual") ou valor apurado direto (critério "outro"). */
    base: numeric("base", { precision: 18, scale: 2 }),
    valorCalculado: numeric("valor_calculado", { precision: 18, scale: 2 }).notNull(),
    valorFinal: numeric("valor_final", { precision: 18, scale: 2 }).notNull(),
    tetoAplicado: boolean("teto_aplicado").notNull().default(false),
    observacao: text("observacao"),
    lancadoPor: uuid("lancado_por").references(() => usuario.id, { onDelete: "set null" }),
    financeiroAvisadoEm: timestamp("financeiro_avisado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex("contrato_apuracao_uq").on(t.tenantId, t.contratoId, t.competencia), isolamento()],
).enableRLS();

// --- Ofertas recebidas (item 32; dominio.md, "Ofertas"; O1–O4) ---

/** Parcela a prazo de uma oferta. */
/**
 * Parcela a prazo: vencimento em data fixa (`data`) ou em meses após o
 * closing (`meses`, com `data` vazia), o mais comum (pedido de 2026-11-23).
 */
export type ParcelaDaOferta = { valor: string; data: string; meses?: number | null };
/** Percentual de cada vendedora no rateio de uma oferta (O4). */
export type RateioDaOferta = { empresaId: string; percentual: string };
/**
 * Termos da carta de intenções (LOI) além dos valores (2026-11-30): prazos,
 * multas, confidencialidade, validade, apelidos e testemunhas. Valores em
 * reais e percentuais em texto decimal ("500000.00", "10.00"). Testemunhas:
 * nome e e-mail (dados-pessoais.md).
 */
export type TermosDaOferta = {
  exclusividadeDias?: number | null;
  exclusividadeMulta?: string | null;
  exclusividadeMultaPercentual?: string | null;
  naoConcorrenciaPrazo?: string | null;
  naoConcorrenciaLimite?: string | null;
  naoConcorrenciaMulta?: string | null;
  naoConcorrenciaMultaPercentual?: string | null;
  confidencialidadeAnos?: number | null;
  negociacaoDias?: number | null;
  renovacaoDias?: number | null;
  dataAlvo?: string | null;
  validadeDias?: number | null;
  prazoClosing?: string | null;
  retencaoPrazo?: string | null;
  retencaoMeses?: number | null;
  earnoutMeses?: number | null;
  earnoutApuracao?: string | null;
  apelidoVendedoras?: string | null;
  apelidoCompradora?: string | null;
  testemunhas?: { nome: string; email: string | null }[];
};

/**
 * Oferta de uma compradora; uma contraproposta é outra oferta ligada à
 * anterior (O2, rodadas).
 */
export const oferta = pgTable(
  "oferta",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    compradoraId: uuid("compradora_id")
      .notNull()
      .references(() => empresa.id),
    anteriorId: uuid("anterior_id").references((): AnyPgColumn => oferta.id, { onDelete: "set null" }),
    rodada: integer("rodada").notNull().default(1),
    data: date("data").notNull(),
    /** informal, term_sheet, loi ou mou. */
    instrumento: text("instrumento").$type<"informal" | "term_sheet" | "loi" | "mou">().notNull(),
    enterpriseValue: numeric("enterprise_value", { precision: 18, scale: 2 }),
    equityValue: numeric("equity_value", { precision: 18, scale: 2 }),
    parcelaVista: numeric("parcela_vista", { precision: 18, scale: 2 }),
    parcelas: jsonb("parcelas").$type<ParcelaDaOferta[]>().notNull().default([]),
    earnout: text("earnout"),
    earnoutValor: numeric("earnout_valor", { precision: 18, scale: 2 }),
    retencao: text("retencao"),
    retencaoValor: numeric("retencao_valor", { precision: 18, scale: 2 }),
    condicoesPrecedentes: text("condicoes_precedentes"),
    validade: date("validade"),
    garantiasCompradora: text("garantias_compradora"),
    garantiasVendedora: text("garantias_vendedora"),
    correcaoParcelas: text("correcao_parcelas"),
    condicoesTransicao: text("condicoes_transicao"),
    exclusividade: text("exclusividade"),
    naoConcorrencia: text("nao_concorrencia"),
    observacoes: text("observacoes"),
    /** Rateio próprio desta oferta (vazio: o do negócio), com o critério. */
    rateio: jsonb("rateio").$type<RateioDaOferta[]>().notNull().default([]),
    criterioRateio: text("criterio_rateio"),
    /** Termos da carta (prazos, multas, validade, apelidos, testemunhas), 2026-11-30. */
    termos: jsonb("termos").$type<TermosDaOferta>().notNull().default({}),
    /** Oferta escolhida pelo lado vendedor (uma por negócio): vira as Condições da oferta do negócio. */
    aceitaEm: timestamp("aceita_em", { withTimezone: true }),
    aceitaPor: uuid("aceita_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("oferta_deal_idx").on(t.tenantId, t.dealId, t.compradoraId), isolamento()],
).enableRLS();

/** Quem vê a oferta: perfis do negócio e/ou usuários; quem registrou e administradores sempre veem. */
export const ofertaAcesso = pgTable(
  "oferta_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    ofertaId: uuid("oferta_id")
      .notNull()
      .references(() => oferta.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id").references(() => perfil.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
  },
  (t) => [
    check("oferta_acesso_alvo_ck", sql`(perfil_id is null) <> (usuario_id is null)`),
    index("oferta_acesso_oferta_idx").on(t.tenantId, t.ofertaId),
    isolamento(),
  ],
).enableRLS();

/** Arquivos da oferta (Term Sheet, LOI etc.), conferidos antes de liberar. */
export const ofertaArquivo = pgTable(
  "oferta_arquivo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    ofertaId: uuid("oferta_id")
      .notNull()
      .references(() => oferta.id, { onDelete: "cascade" }),
    nomeArquivo: text("nome_arquivo").notNull(),
    tamanho: bigint("tamanho", { mode: "number" }).notNull(),
    tipoDeConteudo: text("tipo_de_conteudo"),
    chave: text("chave").notNull(),
    situacao: text("situacao").$type<"enviando" | "disponivel" | "bloqueado">().notNull().default("enviando"),
    enviadoPor: uuid("enviado_por").references(() => usuario.id, { onDelete: "set null" }),
    /** Documento do data room ligado à oferta (carta importada ou gerada): o arquivo é o da versão. */
    documentoVersaoId: uuid("documento_versao_id").references(() => documentoVersao.id, {
      onDelete: "cascade",
    }),
    criadoEm: criadoEm(),
  },
  (t) => [index("oferta_arquivo_oferta_idx").on(t.tenantId, t.ofertaId), isolamento()],
).enableRLS();

// --- Pedidos de documentos (D4; dominio.md, "Pedido de documentos") ----------------

/** Situação de um item (por período, quando o pedido cobre vários exercícios). */
export type SituacaoDoItem =
  "pendente" | "parcial" | "entregue" | "em_analise" | "aprovado" | "nao_aplicavel";

/** Colunas originais de cada aba da planilha importada, para devolver no mesmo formato. */
export type ColunasDoPedido = Record<string, string[]>;

/** Catálogo "onde obter": documentos comuns em M&A e a fonte de cada um. */
export const fonteDeDocumento = pgTable(
  "fonte_de_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    orgao: text("orgao").notNull(),
    link: text("link"),
    abrangencia: text("abrangencia").$type<"federal" | "estadual" | "municipal">().notNull(),
    gratuito: boolean("gratuito").notNull().default(true),
    observacao: text("observacao"),
    criadoEm: criadoEm(),
  },
  (t) => [index("fonte_de_documento_nome_idx").on(t.tenantId, t.nome), isolamento()],
).enableRLS();

/**
 * Pedido de documentos (a lista de um solicitante, ex.: auditoria contábil ou
 * advogados da compradora). Do lado comprador, só quem é daquela compradora vê.
 */
export const pedidoDocumentos = pgTable(
  "pedido_documentos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    titulo: text("titulo").notNull(),
    descricao: text("descricao"),
    /** Compradora a que o pedido pertence (vazio: pedido interno do lado vendedor). */
    compradoraId: uuid("compradora_id").references(() => empresa.id, { onDelete: "set null" }),
    /** Empresa solicitante (ex.: a auditoria ou o escritório da compradora). */
    solicitanteId: uuid("solicitante_id").references(() => empresa.id, { onDelete: "set null" }),
    /** Pessoas do solicitante (texto livre, como vêm na lista). */
    solicitantePessoas: text("solicitante_pessoas"),
    data: date("data").notNull(),
    dataBase: date("data_base"),
    /** Períodos de revisão (ex.: 2020, 2021… e "Data-base"); vazio = sem períodos. */
    periodos: jsonb("periodos").$type<string[]>().notNull().default([]),
    amostragem: text("amostragem"),
    colunas: jsonb("colunas").$type<ColunasDoPedido>().notNull().default({}),
    /** Rediligência: o pedido de origem (de outro negócio da mesma vendedora). */
    origemId: uuid("origem_id").references((): AnyPgColumn => pedidoDocumentos.id, { onDelete: "set null" }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex("pedido_documentos_numero_uq").on(t.tenantId, t.dealId, t.numero), isolamento()],
).enableRLS();

/** Rodadas do pedido: lista inicial, complementar 1, 2… */
export const pedidoRodada = pgTable(
  "pedido_rodada",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedidoDocumentos.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    nome: text("nome").notNull(),
    data: date("data").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("pedido_rodada_numero_uq").on(t.tenantId, t.pedidoId, t.numero), isolamento()],
).enableRLS();

/** Item do pedido: um documento ou uma pergunta, com situação por período. */
export const pedidoItem = pgTable(
  "pedido_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedidoDocumentos.id, { onDelete: "cascade" }),
    rodadaId: uuid("rodada_id")
      .notNull()
      .references(() => pedidoRodada.id, { onDelete: "cascade" }),
    /** Assunto (a aba da planilha: Societário, Contábil, Fiscal…). */
    assunto: text("assunto").notNull(),
    codigo: text("codigo"),
    grupo: text("grupo"),
    subgrupo: text("subgrupo"),
    prioridade: text("prioridade"),
    descricao: text("descricao").notNull(),
    formato: text("formato"),
    tipo: text("tipo").$type<"documento" | "pergunta">().notNull().default("documento"),
    dataPedido: date("data_pedido").notNull(),
    dataEntrega: date("data_entrega"),
    departamento: text("departamento"),
    /** Responsável do lado vendedor. */
    responsavelId: uuid("responsavel_id").references(() => usuario.id, { onDelete: "set null" }),
    observacaoSolicitante: text("observacao_solicitante"),
    resposta: text("resposta"),
    ondeObter: text("onde_obter"),
    fonteId: uuid("fonte_id").references(() => fonteDeDocumento.id, { onDelete: "set null" }),
    /** Situação por período ("" quando o pedido não tem períodos). */
    situacoes: jsonb("situacoes").$type<Record<string, SituacaoDoItem>>().notNull().default({}),
    /** Situação geral, derivada das situações por período (para filtros e o painel). */
    situacao: text("situacao").$type<SituacaoDoItem>().notNull().default("pendente"),
    /** Valores originais da linha da planilha (coluna → valor), para exportar no mesmo formato. */
    original: jsonb("original").$type<Record<string, string>>().notNull().default({}),
    ordem: integer("ordem").notNull().default(0),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("pedido_item_pedido_idx").on(t.tenantId, t.pedidoId, t.assunto, t.ordem), isolamento()],
).enableRLS();

/** Documentos do data room que atendem o item (um documento pode atender vários itens). */
export const pedidoItemDocumento = pgTable(
  "pedido_item_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => pedidoItem.id, { onDelete: "cascade" }),
    documentoId: uuid("documento_id")
      .notNull()
      .references(() => documento.id, { onDelete: "cascade" }),
    /** Envio a compradora sem NDA aguardando o Coordenador do negócio (null = liberado). */
    aguardandoAprovacao: boolean("aguardando_aprovacao").notNull().default(false),
    aprovadoPor: uuid("aprovado_por").references(() => usuario.id, { onDelete: "set null" }),
    aprovadoEm: timestamp("aprovado_em", { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("pedido_item_documento_uq").on(t.tenantId, t.itemId, t.documentoId), isolamento()],
).enableRLS();

// --- Condições da oferta escolhida (pedido de 2026-11-23) --------------------------------------

/** Atributos da oferta levados ao negócio quando ela é escolhida. */
export type CondicoesDaOferta = {
  compradoraId: string;
  compradora: string;
  instrumento: string;
  data: string;
  enterpriseValue: string | null;
  equityValue: string | null;
  parcelaVista: string | null;
  parcelas: ParcelaDaOferta[];
  earnout: string | null;
  earnoutValor: string | null;
  retencao: string | null;
  retencaoValor: string | null;
  condicoesPrecedentes: string | null;
  garantiasCompradora: string | null;
  garantiasVendedora: string | null;
  correcaoParcelas: string | null;
  condicoesTransicao: string | null;
  exclusividade: string | null;
  naoConcorrencia: string | null;
  observacoes: string | null;
  rateio: RateioDaOferta[];
  criterioRateio: string | null;
  termos?: TermosDaOferta;
};

/**
 * Condições do negócio a partir da oferta escolhida: `condicoes` é a cópia
 * que quem tem permissão ajusta; `original` fica congelada como estava no
 * momento da escolha ("Oferta original", só consulta).
 */
export const condicoesDoNegocio = pgTable(
  "condicoes_do_negocio",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    ofertaId: uuid("oferta_id").references(() => oferta.id, { onDelete: "set null" }),
    condicoes: jsonb("condicoes").$type<CondicoesDaOferta>().notNull(),
    original: jsonb("original").$type<CondicoesDaOferta>().notNull(),
    escolhidaPor: uuid("escolhida_por").references(() => usuario.id, { onDelete: "set null" }),
    escolhidaEm: timestamp("escolhida_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoPor: uuid("atualizado_por").references(() => usuario.id, { onDelete: "set null" }),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex("condicoes_do_negocio_deal_uq").on(t.tenantId, t.dealId), isolamento()],
).enableRLS();

// --- E-book e OnePager (item 19, simulado: fluxo real, PDF de exemplo) -----------------------

export type MaterialDoEbook = "ebook_teaser" | "ebook_completo" | "onepager_teaser" | "onepager_completo";
export type SituacaoDoEbook = "em_revisao" | "aprovada" | "disponivel";
export type IdentidadeDoEbook = "tenant" | "vendedora" | "advisor" | "combinada";

/**
 * Versão de um material de apresentação do negócio: o advisor monta, a
 * vendedora comenta e aprova, e quem tem "liberar" a deixa disponível ao
 * lado comprador (dominio.md, "E-book e OnePager").
 */
export const ebookVersao = pgTable(
  "ebook_versao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    material: text("material").$type<MaterialDoEbook>().notNull(),
    numero: integer("numero").notNull(),
    situacao: text("situacao").$type<SituacaoDoEbook>().notNull().default("em_revisao"),
    identidade: text("identidade").$type<IdentidadeDoEbook>().notNull().default("tenant"),
    incluiValuation: boolean("inclui_valuation").notNull().default(false),
    observacoes: text("observacoes"),
    /** Conteúdo montado no sistema (seções editáveis e valuation usado); vazio quando veio de um PDF. */
    conteudo: jsonb("conteudo").$type<{
      secoes: { titulo: string; texto: string }[];
      valuationId?: string | null;
    }>(),
    /** Link privado da página web do material (só o hash do token) e validade. */
    linkHash: text("link_hash"),
    linkExpiraEm: timestamp("link_expira_em", { withTimezone: true }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    aprovadoPor: uuid("aprovado_por").references(() => usuario.id, { onDelete: "set null" }),
    aprovadoEm: timestamp("aprovado_em", { withTimezone: true }),
    liberadoPor: uuid("liberado_por").references(() => usuario.id, { onDelete: "set null" }),
    liberadoEm: timestamp("liberado_em", { withTimezone: true }),
    /**
     * Liberação com alçada (2026-12-08, igual à dos documentos): quem libera sem alçada simples
     * abre um pedido; um aprovador decide. "pendente" guarda as compradoras pedidas.
     */
    liberacaoSituacao: text("liberacao_situacao").$type<"pendente" | "recusada">(),
    liberacaoPedida: uuid("liberacao_pedida").array(),
    liberacaoPedidaPor: uuid("liberacao_pedida_por").references(() => usuario.id, { onDelete: "set null" }),
    liberacaoPedidaEm: timestamp("liberacao_pedida_em", { withTimezone: true }),
    liberacaoDecididaPor: uuid("liberacao_decidida_por").references(() => usuario.id, {
      onDelete: "set null",
    }),
    liberacaoDecididaEm: timestamp("liberacao_decidida_em", { withTimezone: true }),
    /**
     * Compradoras a quem a versão foi liberada (2026-12-01): o lado comprador só vê a versão se a
     * sua compradora está aqui; compradora que entra depois não vê até ser liberada.
     */
    compradoras: uuid("compradoras")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** Arquivo da versão no data room (categoria do material); vazio = versões antigas de demonstração. */
    documentoVersaoId: uuid("documento_versao_id").references(() => documentoVersao.id, {
      onDelete: "set null",
    }),
    /** Word gerado de template (2026-11-30), para editar no navegador e gerar o PDF de novo. */
    docxChave: text("docx_chave"),
  },
  (t) => [uniqueIndex("ebook_versao_numero_uq").on(t.tenantId, t.dealId, t.material, t.numero), isolamento()],
).enableRLS();

/** Comentários de uma versão (em geral da vendedora, antes da próxima versão). */
export const ebookComentario = pgTable(
  "ebook_comentario",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    versaoId: uuid("versao_id")
      .notNull()
      .references(() => ebookVersao.id, { onDelete: "cascade" }),
    autorId: uuid("autor_id").references(() => usuario.id, { onDelete: "set null" }),
    texto: text("texto").notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [index("ebook_comentario_versao_idx").on(t.tenantId, t.versaoId), isolamento()],
).enableRLS();

// --- Valuations reais (V2, 2026-11-29; dominio.md, "Valuation") --------------------------------

/**
 * Valuation: avulso ou ligado a um negócio; os números ficam em `dados`
 * (mesmo formato de src/config/valuation.ts). Visibilidade definida por quem
 * criou (valuation_acesso); administradores veem todos, com auditoria.
 */
export const valuation = pgTable(
  "valuation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    titulo: text("titulo").notNull(),
    dealId: uuid("deal_id").references(() => deal.id, { onDelete: "set null" }),
    dados: jsonb("dados").$type<Record<string, unknown>>().notNull(),
    /** Última versão gravada (0 = ainda nenhuma). */
    versaoAtual: integer("versao_atual").notNull().default(0),
    situacao: text("situacao").$type<"rascunho" | "aprovado">().notNull().default("rascunho"),
    aprovadoPor: uuid("aprovado_por").references(() => usuario.id, { onDelete: "set null" }),
    aprovadoEm: timestamp("aprovado_em", { withTimezone: true }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("valuation_deal_idx").on(t.tenantId, t.dealId), isolamento()],
).enableRLS();

/** Versão gravada do valuation (fotografia dos números), com comentário. */
export const valuationVersao = pgTable(
  "valuation_versao",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    valuationId: uuid("valuation_id")
      .notNull()
      .references(() => valuation.id, { onDelete: "cascade" }),
    numero: integer("numero").notNull(),
    dados: jsonb("dados").$type<Record<string, unknown>>().notNull(),
    comentario: text("comentario"),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex("valuation_versao_uq").on(t.tenantId, t.valuationId, t.numero), isolamento()],
).enableRLS();

/** Quem vê o valuation além de quem criou: um usuário ou um perfil do tenant. */
export const valuationAcesso = pgTable(
  "valuation_acesso",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    valuationId: uuid("valuation_id")
      .notNull()
      .references(() => valuation.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
    perfilId: uuid("perfil_id").references(() => perfil.id, { onDelete: "cascade" }),
  },
  (t) => [index("valuation_acesso_idx").on(t.tenantId, t.valuationId), isolamento()],
).enableRLS();

// --- Notas internas do negócio (V2, 2026-11-29: "áreas restritas") ------------------------------

/**
 * Nota interna: vista só pelo lado de quem criou (vendedor, ou a equipe de uma
 * compradora) e, se restrita, só pelas pessoas escolhidas desse lado; quem
 * criou e os administradores sempre veem. Texto livre (pode ter dado pessoal:
 * inventário em dados-pessoais.md); nada do texto na auditoria.
 */
export const notaInterna = pgTable(
  "nota_interna",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    titulo: text("titulo").notNull(),
    texto: text("texto").notNull(),
    lado: text("lado").$type<"vendedor" | "comprador">().notNull(),
    compradoraId: uuid("compradora_id").references(() => empresa.id, { onDelete: "set null" }),
    restrita: boolean("restrita").notNull().default(false),
    pessoas: jsonb("pessoas").$type<string[]>().notNull().default([]),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("nota_interna_deal_idx").on(t.tenantId, t.dealId), isolamento()],
).enableRLS();

/**
 * Documento enviado para assinatura eletrônica (ADR-0024). A situação vem
 * sempre da consulta à plataforma; o aviso automático só dispara a consulta.
 * Dados pessoais: nome e e-mail dos signatários (dados-pessoais.md).
 */
export const assinatura = pgTable(
  "assinatura",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    versaoId: uuid("versao_id")
      .notNull()
      .references(() => documentoVersao.id, { onDelete: "cascade" }),
    plataforma: text("plataforma").$type<"zapsign">().notNull(),
    ambiente: text("ambiente").$type<"teste" | "producao">().notNull(),
    /** Identificador do documento na plataforma. */
    externoId: text("externo_id").notNull(),
    situacao: text("situacao")
      .$type<"pendente" | "assinado" | "recusado" | "cancelado" | "expirado">()
      .notNull(),
    signatarios: jsonb("signatarios")
      .$type<
        { nome: string; email: string; situacao: string; assinadoEm: string | null; link: string | null }[]
      >()
      .notNull()
      .default([]),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    index("assinatura_versao_idx").on(t.tenantId, t.versaoId),
    index("assinatura_externo_idx").on(t.tenantId, t.externoId),
    isolamento(),
  ],
).enableRLS();

// --- Templates de documentos (ADR-0027) -------------------------------------------------------

/**
 * Modelo DOCX do tenant com tags `{{grupo.campo}}` (catálogo fechado por
 * destino). PDF enviado é convertido em DOCX antes de gravar (`origem`).
 * O arquivo fica no armazenamento (`chave`); salvar no editor substitui.
 */
export const templateDocumento = pgTable(
  "template_documento",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    nome: text("nome").notNull(),
    alvo: text("alvo")
      .$type<
        | "negocio"
        | "oferta"
        | "contrato"
        | "ebook_teaser"
        | "onepager_teaser"
        | "ebook_completo"
        | "onepager_completo"
      >()
      .notNull(),
    chave: text("chave").notNull(),
    nomeArquivo: text("nome_arquivo").notNull(),
    tamanho: bigint("tamanho", { mode: "number" }).notNull(),
    origem: text("origem").$type<"docx" | "pdf">().notNull().default("docx"),
    /** Campos livres do modelo (`{{livre.nome}}`), pedidos ao gerar (adendo de 2026-11-29 ao ADR-0027). */
    camposLivres: jsonb("campos_livres")
      .$type<
        {
          nome: string;
          rotulo: string;
          exemplo: string;
          tipo: "texto" | "valor" | "percentual" | "data" | "prazo";
        }[]
      >()
      .notNull()
      .default([]),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index("template_documento_alvo_idx").on(t.tenantId, t.alvo), isolamento()],
).enableRLS();

/**
 * Consumo da IA externa (decisão menor "Consumo da IA", 2026-12-01): uma
 * linha por uso (pergunta ao sistema ou proposta de OnePager), com os tokens
 * devolvidos pela API somados entre as rodadas. Sem conteúdo: só números,
 * funcionalidade, modelo e quem usou (dados-pessoais.md). Também é a base
 * do limite diário do tenant.
 */
export const usoDaIa = pgTable(
  "uso_da_ia",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    funcionalidade: text("funcionalidade")
      .$type<"assistente" | "onepager" | "leitura_cadastro" | "leitura_imagem">()
      .notNull(),
    modelo: text("modelo").notNull(),
    chamadas: integer("chamadas").notNull().default(1),
    tokensEntrada: integer("tokens_entrada").notNull().default(0),
    tokensSaida: integer("tokens_saida").notNull().default(0),
    tokensCacheLeitura: integer("tokens_cache_leitura").notNull().default(0),
    tokensCacheEscrita: integer("tokens_cache_escrita").notNull().default(0),
    /** A IA respondeu (false: falhou ou recusou; os tokens gastos contam igual). */
    ok: boolean("ok").notNull().default(true),
    criadoEm: criadoEm(),
  },
  (t) => [index("uso_da_ia_tenant_data_idx").on(t.tenantId, t.criadoEm), isolamento()],
).enableRLS();

// --- Envio de materiais para fora do sistema (2026-12-02; dominio.md, "Envio para fora") ------------

export type SituacaoDoEnvioExterno = "aguardando_aprovacao" | "enviado" | "recusado" | "revogado";

/**
 * Envio de documentos a quem não usa o sistema: link com prazo para uma página pública de download,
 * liberada por código de 6 dígitos enviado ao mesmo e-mail. Nenhum arquivo vai anexado. Nome e e-mail
 * do destinatário são dados pessoais (dados-pessoais.md); o token do link, o código e a sessão do
 * destinatário ficam só como hash. "Expirado" não é gravado: vem de `expira_em`.
 */
export const envioExterno = pgTable(
  "envio_externo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dealId: uuid("deal_id")
      .notNull()
      .references(() => deal.id, { onDelete: "cascade" }),
    criadoPor: uuid("criado_por").references(() => usuario.id, { onDelete: "set null" }),
    destinatarioNome: text("destinatario_nome").notNull(),
    destinatarioEmail: text("destinatario_email").notNull(),
    mensagem: text("mensagem"),
    /** Dias de validade do link, contados da aprovação (1 a 30). */
    prazoDias: integer("prazo_dias").notNull().default(7),
    situacao: text("situacao").$type<SituacaoDoEnvioExterno>().notNull().default("aguardando_aprovacao"),
    criadoEm: criadoEm(),
    /** Quem aprovou ou recusou, e quando. */
    decididoPor: uuid("decidido_por").references(() => usuario.id, { onDelete: "set null" }),
    decididoEm: timestamp("decidido_em", { withTimezone: true }),
    expiraEm: timestamp("expira_em", { withTimezone: true }),
    /** SHA-256 do token do link (o token em si só vai no e-mail). */
    tokenHash: text("token_hash"),
    revogadoPor: uuid("revogado_por").references(() => usuario.id, { onDelete: "set null" }),
    revogadoEm: timestamp("revogado_em", { withTimezone: true }),
    /** Código de 6 dígitos pedido na página pública (hash, validade curta, uso único). */
    codigoHash: text("codigo_hash"),
    codigoExpiraEm: timestamp("codigo_expira_em", { withTimezone: true }),
    /** Sessão aberta depois do código certo (hash do valor do cookie, validade curta). */
    sessaoHash: text("sessao_hash"),
    sessaoExpiraEm: timestamp("sessao_expira_em", { withTimezone: true }),
  },
  (t) => [
    index("envio_externo_deal_idx").on(t.tenantId, t.dealId),
    uniqueIndex("envio_externo_token_uq").on(t.tenantId, t.tokenHash),
    isolamento(),
  ],
).enableRLS();

/**
 * Item do envio: uma versão do data room (e-book e OnePager também são versões do data room) ou,
 * desde 2026-12-08, um pedido de documentos: a planilha respondida, gerada ao montar o envio e
 * guardada (o coordenador aprova exatamente o arquivo que sai).
 */
export const envioExternoItem = pgTable(
  "envio_externo_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    envioId: uuid("envio_id")
      .notNull()
      .references(() => envioExterno.id, { onDelete: "cascade" }),
    versaoId: uuid("versao_id").references(() => documentoVersao.id, { onDelete: "cascade" }),
    pedidoId: uuid("pedido_id").references(() => pedidoDocumentos.id, { onDelete: "cascade" }),
    /** Planilha respondida do pedido (só nos itens de pedido). */
    titulo: text("titulo"),
    nomeArquivo: text("nome_arquivo"),
    chave: text("chave"),
    tamanho: integer("tamanho"),
  },
  (t) => [
    uniqueIndex("envio_externo_item_uq").on(t.tenantId, t.envioId, t.versaoId),
    index("envio_externo_item_envio_idx").on(t.tenantId, t.envioId),
    isolamento(),
  ],
).enableRLS();

/** Cada download feito pela página pública (data e item; nada de IP nem de dado de quem baixou). */
export const envioExternoDownload = pgTable(
  "envio_externo_download",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    envioId: uuid("envio_id")
      .notNull()
      .references(() => envioExterno.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => envioExternoItem.id, { onDelete: "cascade" }),
    em: timestamp("em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("envio_externo_download_envio_idx").on(t.tenantId, t.envioId), isolamento()],
).enableRLS();

// --- Pedido do titular de dados (LGPD art. 18 e 19; dados-pessoais.md, "Pedido do titular") ---

export type CanalDoPedidoDoTitular = "email" | "telefone" | "carta" | "presencial" | "formulario" | "outro";
export type SituacaoDoPedidoDoTitular = "recebido" | "atendido" | "atendido_com_excecoes" | "recusado";
/** Exceção por obrigação legal: o tipo (texto nas mensagens) e quantos itens foram mantidos. */
export type ExcecaoDoPedidoDoTitular = { tipo: string; quantidade: number };

/**
 * Pedido de um titular (pessoa do cadastro) para anonimizar os seus dados. O prazo legal é de 15 dias
 * (`prazo_em`, LGPD art. 19, II). Atender = anonimizar no lugar: `numero_titular` é o sequencial por
 * tenant do "Titular anonimizado nº X". Não guarda nome nem outro dado pessoal: só a ligação com a
 * pessoa (que passa a anônima) e o motivo da recusa, que deve ser escrito sem dados pessoais.
 */
export const pedidoTitular = pgTable(
  "pedido_titular",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    pessoaId: uuid("pessoa_id").references(() => pessoa.id, { onDelete: "set null" }),
    recebidoEm: date("recebido_em").notNull(),
    canal: text("canal").$type<CanalDoPedidoDoTitular>().notNull(),
    registradoPor: uuid("registrado_por").references(() => usuario.id, { onDelete: "set null" }),
    situacao: text("situacao").$type<SituacaoDoPedidoDoTitular>().notNull().default("recebido"),
    /** recebido_em + 15 dias. */
    prazoEm: date("prazo_em").notNull(),
    motivoRecusa: text("motivo_recusa"),
    decididoPor: uuid("decidido_por").references(() => usuario.id, { onDelete: "set null" }),
    decididoEm: timestamp("decidido_em", { withTimezone: true }),
    numeroTitular: integer("numero_titular"),
    excecoes: jsonb("excecoes").$type<ExcecaoDoPedidoDoTitular[]>().notNull().default([]),
    /** Avisos do atendimento (ex.: "conta_de_usuario"), traduzidos onde são exibidos. */
    avisos: jsonb("avisos").$type<string[]>().notNull().default([]),
    criadoEm: criadoEm(),
  },
  (t) => [
    index("pedido_titular_pessoa_idx").on(t.tenantId, t.pessoaId),
    uniqueIndex("pedido_titular_numero_uq")
      .on(t.tenantId, t.numeroTitular)
      .where(sql`numero_titular is not null`),
    isolamento(),
  ],
).enableRLS();

// --- Personalização dos e-mails (ADR-0032) ---

/** Introdução e assinatura de um e-mail do catálogo, gravadas pelo tenant (texto puro). */
export const emailPersonalizado = pgTable(
  "email_personalizado",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    /** Tipo do catálogo de e-mails (src/server/email/catalogo.ts). */
    tipo: text("tipo").notNull(),
    introducao: text("introducao"),
    assinatura: text("assinatura"),
    atualizadoPor: uuid("atualizado_por").references(() => usuario.id, { onDelete: "set null" }),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("email_personalizado_uq").on(t.tenantId, t.tipo), isolamento()],
).enableRLS();

/**
 * Remetente com o domínio do tenant (um por tenant). Os e-mails só saem com
 * ele depois que o provedor confirma os registros DNS (situação "verificado").
 */
export const remetenteDoTenant = pgTable(
  "remetente_do_tenant",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    dominio: text("dominio").notNull(),
    /** Parte antes do @ (ex.: nao-responda). */
    endereco: text("endereco").notNull(),
    /** Nome de exibição; vazio = nome do escritório na marca. */
    nome: text("nome"),
    situacao: text("situacao").$type<"pendente" | "verificado">().notNull().default("pendente"),
    /** Registros a publicar no DNS (src/server/email/dominios.ts). */
    registros: jsonb("registros")
      .$type<{ tipo: "CNAME" | "TXT"; nome: string; valor: string; finalidade: "dkim" | "dmarc" }[]>()
      .notNull()
      .default([]),
    verificadoEm: timestamp("verificado_em", { withTimezone: true }),
    atualizadoPor: uuid("atualizado_por").references(() => usuario.id, { onDelete: "set null" }),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("remetente_do_tenant_uq").on(t.tenantId), isolamento()],
).enableRLS();

/**
 * Aceite dos termos de uso (v0, 2026-12-08): um registro por pessoa, tenant e
 * versão dos termos, com o máximo de contexto para servir de prova (quando,
 * de onde, com qual navegador, qual texto). Imutável: a aplicação só insere
 * e lê. IP, navegador e e-mail são dados pessoais (inventário em
 * docs/projeto/dados-pessoais.md); nunca em log.
 */
export const aceiteDeTermos = pgTable(
  "aceite_de_termos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: doTenant(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuario.id, { onDelete: "cascade" }),
    /** Versão dos termos aceita (src/config/termos.ts). */
    versao: text("versao").notNull(),
    /** SHA-256 do texto exibido, para provar qual texto foi aceito. */
    hashDoTexto: text("hash_do_texto").notNull(),
    /** E-mail da conta no momento do aceite (a conta pode mudar depois). */
    email: text("email").notNull(),
    nome: text("nome").notNull(),
    ip: text("ip"),
    /** Navegador (user agent), limitado a 500 caracteres. */
    navegador: text("navegador"),
    idioma: text("idioma"),
    /** Endereço em que aceitou (ex.: drw.mna.rgruber.com.br). */
    endereco: text("endereco"),
    sessaoId: text("sessao_id"),
    aceitoEm: timestamp("aceito_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("aceite_de_termos_uq").on(t.tenantId, t.usuarioId, t.versao), isolamento()],
).enableRLS();

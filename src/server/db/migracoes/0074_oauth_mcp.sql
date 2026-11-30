CREATE TABLE "oauth_assercao_cliente" (
	"id" text PRIMARY KEY NOT NULL,
	"expira_em" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_cliente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"id_cliente" text NOT NULL,
	"segredo_hash" text,
	"id_descoberta" text,
	"desativado" boolean DEFAULT false,
	"dispensa_consentimento" boolean,
	"encerra_sessao" boolean,
	"tipo_sujeito" text,
	"escopos" text[],
	"escopos_credenciais" text[] DEFAULT '{}'::text[],
	"usuario_id" uuid,
	"criado_em" timestamp with time zone,
	"atualizado_em" timestamp with time zone,
	"nome" text,
	"endereco" text,
	"icone" text,
	"contatos" text[],
	"termos" text,
	"politica" text,
	"id_software" text,
	"versao_software" text,
	"declaracao_software" text,
	"uris_retorno" text[] NOT NULL,
	"uris_retorno_saida" text[],
	"uri_saida_servidor" text,
	"saida_servidor_exige_sessao" boolean,
	"metodo_autenticacao_token" text,
	"tipo_aplicativo" text,
	"jwks" text,
	"uri_jwks" text,
	"tipos_concessao" text[],
	"tipos_resposta" text[],
	"exige_pkce" boolean,
	"tokens_dpop" boolean DEFAULT false,
	"referencia" text,
	"metadados" jsonb,
	CONSTRAINT "oauth_cliente_id_cliente_unique" UNIQUE("id_cliente")
);
--> statement-breakpoint
CREATE TABLE "oauth_cliente_recurso" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"id_cliente" text NOT NULL,
	"id_recurso" text NOT NULL,
	"metadados" jsonb,
	"criado_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "oauth_consentimento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"id_cliente" text NOT NULL,
	"usuario_id" uuid,
	"referencia" text,
	"recursos" text[],
	"declaracoes_pedidas" text[],
	"escopos" text[] NOT NULL,
	"criado_em" timestamp with time zone,
	"atualizado_em" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "oauth_recurso" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identificador" text NOT NULL,
	"nome" text NOT NULL,
	"validade_token_acesso" integer,
	"validade_token_renovacao" integer,
	"algoritmo_assinatura" text,
	"id_chave_assinatura" text,
	"escopos_permitidos" text[],
	"declaracoes" jsonb,
	"exige_dpop" boolean DEFAULT false,
	"desativado" boolean DEFAULT false,
	"criado_em" timestamp with time zone,
	"atualizado_em" timestamp with time zone,
	"versao_politica" integer DEFAULT 1,
	"metadados" jsonb,
	CONSTRAINT "oauth_recurso_identificador_unique" UNIQUE("identificador")
);
--> statement-breakpoint
CREATE TABLE "oauth_token_acesso" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text,
	"id_cliente" text NOT NULL,
	"sessao_id" uuid,
	"usuario_id" uuid,
	"referencia" text,
	"id_codigo_autorizacao" text,
	"recursos" text[],
	"declaracoes_pedidas" text[],
	"token_renovacao_id" uuid,
	"expira_em" timestamp with time zone,
	"criado_em" timestamp with time zone,
	"revogado_em" timestamp with time zone,
	"confirmacao" jsonb,
	"escopos" text[] NOT NULL,
	CONSTRAINT "oauth_token_acesso_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "oauth_token_renovacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"id_cliente" text NOT NULL,
	"sessao_id" uuid,
	"usuario_id" uuid NOT NULL,
	"referencia" text,
	"id_codigo_autorizacao" text,
	"recursos" text[],
	"declaracoes_pedidas" text[],
	"expira_em" timestamp with time zone,
	"criado_em" timestamp with time zone,
	"revogado_em" timestamp with time zone,
	"renovado_em" timestamp with time zone,
	"resposta_reenvio" text,
	"resposta_reenvio_expira_em" timestamp with time zone,
	"autenticado_em" timestamp with time zone,
	"confirmacao" jsonb,
	"escopos" text[] NOT NULL,
	CONSTRAINT "oauth_token_renovacao_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "oauth_cliente" ADD CONSTRAINT "oauth_cliente_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_cliente_recurso" ADD CONSTRAINT "oauth_cliente_recurso_id_cliente_oauth_cliente_id_cliente_fk" FOREIGN KEY ("id_cliente") REFERENCES "public"."oauth_cliente"("id_cliente") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_cliente_recurso" ADD CONSTRAINT "oauth_cliente_recurso_id_recurso_oauth_recurso_identificador_fk" FOREIGN KEY ("id_recurso") REFERENCES "public"."oauth_recurso"("identificador") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_consentimento" ADD CONSTRAINT "oauth_consentimento_id_cliente_oauth_cliente_id_cliente_fk" FOREIGN KEY ("id_cliente") REFERENCES "public"."oauth_cliente"("id_cliente") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_consentimento" ADD CONSTRAINT "oauth_consentimento_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_acesso" ADD CONSTRAINT "oauth_token_acesso_id_cliente_oauth_cliente_id_cliente_fk" FOREIGN KEY ("id_cliente") REFERENCES "public"."oauth_cliente"("id_cliente") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_acesso" ADD CONSTRAINT "oauth_token_acesso_sessao_id_sessao_id_fk" FOREIGN KEY ("sessao_id") REFERENCES "public"."sessao"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_acesso" ADD CONSTRAINT "oauth_token_acesso_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_acesso" ADD CONSTRAINT "oauth_token_acesso_token_renovacao_id_oauth_token_renovacao_id_fk" FOREIGN KEY ("token_renovacao_id") REFERENCES "public"."oauth_token_renovacao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_renovacao" ADD CONSTRAINT "oauth_token_renovacao_id_cliente_oauth_cliente_id_cliente_fk" FOREIGN KEY ("id_cliente") REFERENCES "public"."oauth_cliente"("id_cliente") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_renovacao" ADD CONSTRAINT "oauth_token_renovacao_sessao_id_sessao_id_fk" FOREIGN KEY ("sessao_id") REFERENCES "public"."sessao"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_token_renovacao" ADD CONSTRAINT "oauth_token_renovacao_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_cliente_recurso_unico" ON "oauth_cliente_recurso" USING btree ("id_cliente","id_recurso");--> statement-breakpoint
CREATE INDEX "oauth_cliente_recurso_recurso_idx" ON "oauth_cliente_recurso" USING btree ("id_recurso");--> statement-breakpoint
CREATE INDEX "oauth_consentimento_cliente_idx" ON "oauth_consentimento" USING btree ("id_cliente");--> statement-breakpoint
CREATE INDEX "oauth_consentimento_usuario_idx" ON "oauth_consentimento" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "oauth_consentimento_referencia_idx" ON "oauth_consentimento" USING btree ("referencia");--> statement-breakpoint
CREATE INDEX "oauth_token_acesso_cliente_idx" ON "oauth_token_acesso" USING btree ("id_cliente");--> statement-breakpoint
CREATE INDEX "oauth_token_acesso_usuario_idx" ON "oauth_token_acesso" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "oauth_token_acesso_sessao_idx" ON "oauth_token_acesso" USING btree ("sessao_id");--> statement-breakpoint
CREATE INDEX "oauth_token_acesso_codigo_idx" ON "oauth_token_acesso" USING btree ("id_codigo_autorizacao");--> statement-breakpoint
CREATE INDEX "oauth_token_acesso_renovacao_idx" ON "oauth_token_acesso" USING btree ("token_renovacao_id");--> statement-breakpoint
CREATE INDEX "oauth_token_renovacao_cliente_idx" ON "oauth_token_renovacao" USING btree ("id_cliente");--> statement-breakpoint
CREATE INDEX "oauth_token_renovacao_usuario_idx" ON "oauth_token_renovacao" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "oauth_token_renovacao_sessao_idx" ON "oauth_token_renovacao" USING btree ("sessao_id");--> statement-breakpoint
CREATE INDEX "oauth_token_renovacao_codigo_idx" ON "oauth_token_renovacao" USING btree ("id_codigo_autorizacao");--> statement-breakpoint
-- Tabelas globais do servidor OAuth do MCP (ADR-0028), como as demais do Better Auth.
GRANT SELECT, INSERT, UPDATE, DELETE ON "oauth_cliente", "oauth_recurso", "oauth_cliente_recurso", "oauth_token_renovacao", "oauth_token_acesso", "oauth_consentimento", "oauth_assercao_cliente" TO mna_app;

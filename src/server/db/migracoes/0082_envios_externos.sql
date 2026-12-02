CREATE TABLE "envio_externo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"criado_por" uuid,
	"destinatario_nome" text NOT NULL,
	"destinatario_email" text NOT NULL,
	"mensagem" text,
	"prazo_dias" integer DEFAULT 7 NOT NULL,
	"situacao" text DEFAULT 'aguardando_aprovacao' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"decidido_por" uuid,
	"decidido_em" timestamp with time zone,
	"expira_em" timestamp with time zone,
	"token_hash" text,
	"revogado_por" uuid,
	"revogado_em" timestamp with time zone,
	"codigo_hash" text,
	"codigo_expira_em" timestamp with time zone,
	"sessao_hash" text,
	"sessao_expira_em" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "envio_externo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "envio_externo_download" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"envio_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "envio_externo_download" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "envio_externo_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"envio_id" uuid NOT NULL,
	"versao_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "envio_externo_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "envio_externo" ADD CONSTRAINT "envio_externo_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo" ADD CONSTRAINT "envio_externo_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo" ADD CONSTRAINT "envio_externo_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo" ADD CONSTRAINT "envio_externo_decidido_por_usuario_id_fk" FOREIGN KEY ("decidido_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo" ADD CONSTRAINT "envio_externo_revogado_por_usuario_id_fk" FOREIGN KEY ("revogado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_download" ADD CONSTRAINT "envio_externo_download_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_download" ADD CONSTRAINT "envio_externo_download_envio_id_envio_externo_id_fk" FOREIGN KEY ("envio_id") REFERENCES "public"."envio_externo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_download" ADD CONSTRAINT "envio_externo_download_item_id_envio_externo_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."envio_externo_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD CONSTRAINT "envio_externo_item_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD CONSTRAINT "envio_externo_item_envio_id_envio_externo_id_fk" FOREIGN KEY ("envio_id") REFERENCES "public"."envio_externo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD CONSTRAINT "envio_externo_item_versao_id_documento_versao_id_fk" FOREIGN KEY ("versao_id") REFERENCES "public"."documento_versao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "envio_externo_deal_idx" ON "envio_externo" USING btree ("tenant_id","deal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "envio_externo_token_uq" ON "envio_externo" USING btree ("tenant_id","token_hash");--> statement-breakpoint
CREATE INDEX "envio_externo_download_envio_idx" ON "envio_externo_download" USING btree ("tenant_id","envio_id");--> statement-breakpoint
CREATE UNIQUE INDEX "envio_externo_item_uq" ON "envio_externo_item" USING btree ("tenant_id","envio_id","versao_id");--> statement-breakpoint
CREATE INDEX "envio_externo_item_envio_idx" ON "envio_externo_item" USING btree ("tenant_id","envio_id");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "envio_externo" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "envio_externo_download" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "envio_externo_item" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "envio_externo" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "envio_externo" TO mna_app;
--> statement-breakpoint
ALTER TABLE "envio_externo_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "envio_externo_item" TO mna_app;
--> statement-breakpoint
ALTER TABLE "envio_externo_download" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "envio_externo_download" TO mna_app;
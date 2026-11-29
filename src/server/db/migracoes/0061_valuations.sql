CREATE TABLE "valuation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"titulo" text NOT NULL,
	"deal_id" uuid,
	"dados" jsonb NOT NULL,
	"versao_atual" integer DEFAULT 0 NOT NULL,
	"situacao" text DEFAULT 'rascunho' NOT NULL,
	"aprovado_por" uuid,
	"aprovado_em" timestamp with time zone,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "valuation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "valuation_acesso" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"valuation_id" uuid NOT NULL,
	"usuario_id" uuid,
	"perfil_id" uuid
);
--> statement-breakpoint
ALTER TABLE "valuation_acesso" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "valuation_versao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"valuation_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"dados" jsonb NOT NULL,
	"comentario" text,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "valuation_versao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "valuation" ADD CONSTRAINT "valuation_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation" ADD CONSTRAINT "valuation_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation" ADD CONSTRAINT "valuation_aprovado_por_usuario_id_fk" FOREIGN KEY ("aprovado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation" ADD CONSTRAINT "valuation_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_acesso" ADD CONSTRAINT "valuation_acesso_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_acesso" ADD CONSTRAINT "valuation_acesso_valuation_id_valuation_id_fk" FOREIGN KEY ("valuation_id") REFERENCES "public"."valuation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_acesso" ADD CONSTRAINT "valuation_acesso_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_acesso" ADD CONSTRAINT "valuation_acesso_perfil_id_perfil_id_fk" FOREIGN KEY ("perfil_id") REFERENCES "public"."perfil"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_versao" ADD CONSTRAINT "valuation_versao_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_versao" ADD CONSTRAINT "valuation_versao_valuation_id_valuation_id_fk" FOREIGN KEY ("valuation_id") REFERENCES "public"."valuation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuation_versao" ADD CONSTRAINT "valuation_versao_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "valuation_deal_idx" ON "valuation" USING btree ("tenant_id","deal_id");--> statement-breakpoint
CREATE INDEX "valuation_acesso_idx" ON "valuation_acesso" USING btree ("tenant_id","valuation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "valuation_versao_uq" ON "valuation_versao" USING btree ("tenant_id","valuation_id","numero");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "valuation" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "valuation_acesso" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "valuation_versao" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "valuation" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "valuation_versao" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "valuation_acesso" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "valuation", "valuation_versao", "valuation_acesso" TO mna_app;

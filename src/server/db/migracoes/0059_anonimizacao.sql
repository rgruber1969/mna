CREATE TABLE "anonimizacao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"proximo_numero" integer DEFAULT 1 NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "anonimizacao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "anonimizacao_acesso" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"anonimizacao_id" uuid NOT NULL,
	"usuario_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "anonimizacao_acesso" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "anonimizacao_cliente" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"anonimizacao_id" uuid NOT NULL,
	"codigo" text NOT NULL,
	"raiz" integer NOT NULL,
	"sufixo" integer,
	"grupo_indice" text,
	"dados" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "anonimizacao_cliente" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "anonimizacao_deal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"anonimizacao_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "anonimizacao_deal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "chave_original" text;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "anonimizada" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "anonimizacao" ADD CONSTRAINT "anonimizacao_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao" ADD CONSTRAINT "anonimizacao_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_acesso" ADD CONSTRAINT "anonimizacao_acesso_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_acesso" ADD CONSTRAINT "anonimizacao_acesso_anonimizacao_id_anonimizacao_id_fk" FOREIGN KEY ("anonimizacao_id") REFERENCES "public"."anonimizacao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_acesso" ADD CONSTRAINT "anonimizacao_acesso_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_cliente" ADD CONSTRAINT "anonimizacao_cliente_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_cliente" ADD CONSTRAINT "anonimizacao_cliente_anonimizacao_id_anonimizacao_id_fk" FOREIGN KEY ("anonimizacao_id") REFERENCES "public"."anonimizacao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_deal" ADD CONSTRAINT "anonimizacao_deal_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_deal" ADD CONSTRAINT "anonimizacao_deal_anonimizacao_id_anonimizacao_id_fk" FOREIGN KEY ("anonimizacao_id") REFERENCES "public"."anonimizacao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anonimizacao_deal" ADD CONSTRAINT "anonimizacao_deal_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "anonimizacao_idx" ON "anonimizacao" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "anonimizacao_acesso_uq" ON "anonimizacao_acesso" USING btree ("tenant_id","anonimizacao_id","usuario_id");--> statement-breakpoint
CREATE UNIQUE INDEX "anonimizacao_cliente_codigo_uq" ON "anonimizacao_cliente" USING btree ("tenant_id","anonimizacao_id","codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "anonimizacao_deal_uq" ON "anonimizacao_deal" USING btree ("tenant_id","anonimizacao_id","deal_id");--> statement-breakpoint
CREATE INDEX "anonimizacao_deal_deal_idx" ON "anonimizacao_deal" USING btree ("tenant_id","deal_id");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "anonimizacao" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "anonimizacao_acesso" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "anonimizacao_cliente" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "anonimizacao_deal" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "anonimizacao" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "anonimizacao_deal" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "anonimizacao_cliente" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "anonimizacao_acesso" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "anonimizacao", "anonimizacao_deal", "anonimizacao_cliente", "anonimizacao_acesso" TO mna_app;

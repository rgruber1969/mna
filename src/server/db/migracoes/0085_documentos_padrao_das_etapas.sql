CREATE TABLE "etapa_padrao_documento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"etapa_padrao_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"ordem" integer DEFAULT 0 NOT NULL,
	"template_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "etapa_padrao_documento" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "etapa_padrao_documento" ADD CONSTRAINT "etapa_padrao_documento_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "etapa_padrao_documento" ADD CONSTRAINT "etapa_padrao_documento_etapa_padrao_id_etapa_padrao_id_fk" FOREIGN KEY ("etapa_padrao_id") REFERENCES "public"."etapa_padrao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "etapa_padrao_documento" ADD CONSTRAINT "etapa_padrao_documento_template_id_template_documento_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template_documento"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "etapa_padrao_documento_idx" ON "etapa_padrao_documento" USING btree ("tenant_id","etapa_padrao_id","ordem");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "etapa_padrao_documento" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "etapa_padrao_documento" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "etapa_padrao_documento" TO mna_app;

CREATE TABLE "assinatura" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"versao_id" uuid NOT NULL,
	"plataforma" text NOT NULL,
	"ambiente" text NOT NULL,
	"externo_id" text NOT NULL,
	"situacao" text NOT NULL,
	"signatarios" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assinatura" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "assinatura_plataforma" text;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "assinatura_ambiente" text;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "assinatura_token" text;--> statement-breakpoint
ALTER TABLE "assinatura" ADD CONSTRAINT "assinatura_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assinatura" ADD CONSTRAINT "assinatura_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assinatura" ADD CONSTRAINT "assinatura_versao_id_documento_versao_id_fk" FOREIGN KEY ("versao_id") REFERENCES "public"."documento_versao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assinatura" ADD CONSTRAINT "assinatura_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assinatura_versao_idx" ON "assinatura" USING btree ("tenant_id","versao_id");--> statement-breakpoint
CREATE INDEX "assinatura_externo_idx" ON "assinatura" USING btree ("tenant_id","externo_id");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "assinatura" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "assinatura" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "assinatura" TO mna_app;

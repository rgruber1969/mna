CREATE TABLE "nota_interna" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"deal_id" uuid NOT NULL,
	"titulo" text NOT NULL,
	"texto" text NOT NULL,
	"lado" text NOT NULL,
	"compradora_id" uuid,
	"restrita" boolean DEFAULT false NOT NULL,
	"pessoas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "nota_interna" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "nota_interna" ADD CONSTRAINT "nota_interna_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nota_interna" ADD CONSTRAINT "nota_interna_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nota_interna" ADD CONSTRAINT "nota_interna_compradora_id_empresa_id_fk" FOREIGN KEY ("compradora_id") REFERENCES "public"."empresa"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nota_interna" ADD CONSTRAINT "nota_interna_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "nota_interna_deal_idx" ON "nota_interna" USING btree ("tenant_id","deal_id");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "nota_interna" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "nota_interna" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "nota_interna" TO mna_app;

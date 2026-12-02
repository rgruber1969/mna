CREATE TABLE "contrato_apuracao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"contrato_id" uuid NOT NULL,
	"competencia" text NOT NULL,
	"horas" numeric(10, 2),
	"base" numeric(18, 2),
	"valor_calculado" numeric(18, 2) NOT NULL,
	"valor_final" numeric(18, 2) NOT NULL,
	"teto_aplicado" boolean DEFAULT false NOT NULL,
	"observacao" text,
	"lancado_por" uuid,
	"financeiro_avisado_em" timestamp with time zone,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contrato_apuracao" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "contrato_apuracao" ADD CONSTRAINT "contrato_apuracao_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_apuracao" ADD CONSTRAINT "contrato_apuracao_contrato_id_contrato_id_fk" FOREIGN KEY ("contrato_id") REFERENCES "public"."contrato"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contrato_apuracao" ADD CONSTRAINT "contrato_apuracao_lancado_por_usuario_id_fk" FOREIGN KEY ("lancado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contrato_apuracao_uq" ON "contrato_apuracao" USING btree ("tenant_id","contrato_id","competencia");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "contrato_apuracao" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "contrato_apuracao" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "contrato_apuracao" TO mna_app;

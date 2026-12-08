CREATE TABLE "email_personalizado" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"introducao" text,
	"assinatura" text,
	"atualizado_por" uuid,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "email_personalizado" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "remetente_do_tenant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"dominio" text NOT NULL,
	"endereco" text NOT NULL,
	"nome" text,
	"situacao" text DEFAULT 'pendente' NOT NULL,
	"registros" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"verificado_em" timestamp with time zone,
	"atualizado_por" uuid,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "remetente_do_tenant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "email_personalizado" ADD CONSTRAINT "email_personalizado_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_personalizado" ADD CONSTRAINT "email_personalizado_atualizado_por_usuario_id_fk" FOREIGN KEY ("atualizado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remetente_do_tenant" ADD CONSTRAINT "remetente_do_tenant_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "remetente_do_tenant" ADD CONSTRAINT "remetente_do_tenant_atualizado_por_usuario_id_fk" FOREIGN KEY ("atualizado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_personalizado_uq" ON "email_personalizado" USING btree ("tenant_id","tipo");--> statement-breakpoint
CREATE UNIQUE INDEX "remetente_do_tenant_uq" ON "remetente_do_tenant" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "email_personalizado" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "remetente_do_tenant" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
CREATE TABLE "template_documento" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"alvo" text NOT NULL,
	"chave" text NOT NULL,
	"nome_arquivo" text NOT NULL,
	"tamanho" bigint NOT NULL,
	"origem" text DEFAULT 'docx' NOT NULL,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "template_documento" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "template_documento" ADD CONSTRAINT "template_documento_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_documento" ADD CONSTRAINT "template_documento_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "template_documento_alvo_idx" ON "template_documento" USING btree ("tenant_id","alvo");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "template_documento" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "template_documento" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "template_documento" TO mna_app;

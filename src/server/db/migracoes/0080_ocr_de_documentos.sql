CREATE TABLE "documento_ocr" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"versao_id" uuid NOT NULL,
	"situacao" text DEFAULT 'pendente' NOT NULL,
	"motivo" text,
	"paginas_lidas" integer,
	"paginas_total" integer,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documento_ocr" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documento_ocr" ADD CONSTRAINT "documento_ocr_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_ocr" ADD CONSTRAINT "documento_ocr_versao_id_documento_versao_id_fk" FOREIGN KEY ("versao_id") REFERENCES "public"."documento_versao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documento_ocr_versao_uq" ON "documento_ocr" USING btree ("tenant_id","versao_id");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "documento_ocr" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "documento_ocr" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "documento_ocr" TO mna_app;
CREATE TABLE "limite_de_uso" (
	"tenant_id" uuid,
	"chave" text NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"contagem" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "limite_de_uso_chave_inicio_pk" PRIMARY KEY("chave","inicio")
);
--> statement-breakpoint
ALTER TABLE "limite_de_uso" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "limite_de_uso" ADD CONSTRAINT "limite_de_uso_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "limite_de_uso_inicio_idx" ON "limite_de_uso" USING btree ("inicio");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "limite_de_uso" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id is not distinct from nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id is not distinct from nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "limite_de_uso" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "limite_de_uso" TO mna_app;

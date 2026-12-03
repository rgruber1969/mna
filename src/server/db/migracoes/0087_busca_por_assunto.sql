CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "documento_trecho" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"versao_id" uuid NOT NULL,
	"posicao" integer NOT NULL,
	"texto" text NOT NULL,
	"vetor" vector(384) NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documento_trecho" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documento_trecho" ADD CONSTRAINT "documento_trecho_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_trecho" ADD CONSTRAINT "documento_trecho_versao_id_documento_versao_id_fk" FOREIGN KEY ("versao_id") REFERENCES "public"."documento_versao"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documento_trecho_versao_pos_uq" ON "documento_trecho" USING btree ("tenant_id","versao_id","posicao");--> statement-breakpoint
CREATE INDEX "documento_trecho_vetor_idx" ON "documento_trecho" USING hnsw ("vetor" vector_cosine_ops);--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "documento_trecho" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "documento_trecho" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "documento_trecho" TO mna_app;

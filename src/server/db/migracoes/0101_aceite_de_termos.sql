CREATE TABLE "aceite_de_termos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"usuario_id" uuid NOT NULL,
	"versao" text NOT NULL,
	"hash_do_texto" text NOT NULL,
	"email" text NOT NULL,
	"nome" text NOT NULL,
	"ip" text,
	"navegador" text,
	"idioma" text,
	"endereco" text,
	"sessao_id" text,
	"aceito_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "aceite_de_termos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "aceite_de_termos" ADD CONSTRAINT "aceite_de_termos_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aceite_de_termos" ADD CONSTRAINT "aceite_de_termos_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aceite_de_termos_uq" ON "aceite_de_termos" USING btree ("tenant_id","usuario_id","versao");--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "aceite_de_termos" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "aceite_de_termos" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Prova do aceite: a aplicação só insere e lê; nunca altera nem apaga.
GRANT SELECT, INSERT ON "aceite_de_termos" TO mna_app;

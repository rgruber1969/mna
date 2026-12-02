CREATE TABLE "pedido_titular" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"pessoa_id" uuid,
	"recebido_em" date NOT NULL,
	"canal" text NOT NULL,
	"registrado_por" uuid,
	"situacao" text DEFAULT 'recebido' NOT NULL,
	"prazo_em" date NOT NULL,
	"motivo_recusa" text,
	"decidido_por" uuid,
	"decidido_em" timestamp with time zone,
	"numero_titular" integer,
	"excecoes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"avisos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pedido_titular" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pedido_titular" ADD CONSTRAINT "pedido_titular_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_titular" ADD CONSTRAINT "pedido_titular_pessoa_id_pessoa_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "public"."pessoa"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_titular" ADD CONSTRAINT "pedido_titular_registrado_por_usuario_id_fk" FOREIGN KEY ("registrado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedido_titular" ADD CONSTRAINT "pedido_titular_decidido_por_usuario_id_fk" FOREIGN KEY ("decidido_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pedido_titular_pessoa_idx" ON "pedido_titular" USING btree ("tenant_id","pessoa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pedido_titular_numero_uq" ON "pedido_titular" USING btree ("tenant_id","numero_titular") WHERE numero_titular is not null;--> statement-breakpoint
CREATE POLICY "isolamento_tenant" ON "pedido_titular" AS PERMISSIVE FOR ALL TO "mna_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "pedido_titular" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "pedido_titular" TO mna_app;

CREATE TABLE "configuracao_da_ia" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"modelo" text,
	"limite_diario" integer,
	"atualizado_por" uuid,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "configuracao_da_ia_linha_unica" CHECK ("configuracao_da_ia"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "ia_modelo" text;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "ia_limite_diario" integer;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "ia_contrato_assinado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "ia_leitura_cadastro" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "configuracao_da_ia" ADD CONSTRAINT "configuracao_da_ia_atualizado_por_usuario_id_fk" FOREIGN KEY ("atualizado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Tabela global (sem tenant_id): só o console da RGRUBER escreve, pela camada
-- de serviços; os tenants leem o padrão por ela. Linha única de partida.
GRANT SELECT, INSERT, UPDATE ON "configuracao_da_ia" TO mna_app;
--> statement-breakpoint
INSERT INTO "configuracao_da_ia" ("id") VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE "referencia_de_mercado" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" text NOT NULL,
	"setor" text,
	"valor" numeric(10, 4) NOT NULL,
	"data_referencia" date NOT NULL,
	"fonte" text NOT NULL,
	"exemplo" boolean DEFAULT false NOT NULL,
	"atualizado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referencia_de_mercado_item_unico" UNIQUE NULLS NOT DISTINCT("tipo","setor"),
	CONSTRAINT "referencia_de_mercado_setor_do_beta" CHECK (("referencia_de_mercado"."tipo" = 'beta') = ("referencia_de_mercado"."setor" is not null))
);
--> statement-breakpoint
ALTER TABLE "referencia_de_mercado" ADD CONSTRAINT "referencia_de_mercado_atualizado_por_usuario_id_fk" FOREIGN KEY ("atualizado_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Tabela global (sem tenant_id): o console da RGRUBER cadastra, altera e
-- exclui; os tenants só leem, pela camada de serviços (dados-de-mercado.ts).
GRANT SELECT, INSERT, UPDATE, DELETE ON "referencia_de_mercado" TO mna_app;
--> statement-breakpoint
-- Valores iniciais de EXEMPLO (números redondos, sem valor oficial), para a
-- RGRUBER substituir pelos de fontes reais no console.
INSERT INTO "referencia_de_mercado" ("tipo", "setor", "valor", "data_referencia", "fonte", "exemplo") VALUES
  ('beta', 'Software e serviços de TI (exemplo)', 1, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true),
  ('beta', 'Saúde (exemplo)', 1, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true),
  ('beta', 'Varejo (exemplo)', 1, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true),
  ('beta', 'Indústria (exemplo)', 1, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true),
  ('premioDeMercado', NULL, 5, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true),
  ('riscoPais', NULL, 3, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true),
  ('premioEspecifico', NULL, 2, '2026-11-30', 'Exemplo - a preencher pela RGRUBER', true);

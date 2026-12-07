ALTER TABLE "documento_versao" ADD COLUMN "liberacao" jsonb;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "liberacao_situacao" text;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "liberacao_pedida_por" uuid;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "liberacao_pedida_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "liberacao_decidida_por" uuid;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "liberacao_decidida_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vinculo_tenant" ADD COLUMN "aprova_liberacao" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD CONSTRAINT "documento_versao_liberacao_pedida_por_usuario_id_fk" FOREIGN KEY ("liberacao_pedida_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD CONSTRAINT "documento_versao_liberacao_decidida_por_usuario_id_fk" FOREIGN KEY ("liberacao_decidida_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Versões que já existiam: a lista atual conta como aprovada (ninguém perde acesso).
UPDATE "documento_versao" v SET "liberacao" = jsonb_build_object(
  'todos', v."todos",
  'usuarios', coalesce((SELECT jsonb_agg(a."usuario_id") FROM "versao_acesso" a WHERE a."versao_id" = v."id" AND a."usuario_id" IS NOT NULL), '[]'::jsonb)
);

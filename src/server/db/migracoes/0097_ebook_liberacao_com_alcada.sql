ALTER TABLE "ebook_versao" ADD COLUMN "liberacao_situacao" text;--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD COLUMN "liberacao_pedida" uuid[];--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD COLUMN "liberacao_pedida_por" uuid;--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD COLUMN "liberacao_pedida_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD COLUMN "liberacao_decidida_por" uuid;--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD COLUMN "liberacao_decidida_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD CONSTRAINT "ebook_versao_liberacao_pedida_por_usuario_id_fk" FOREIGN KEY ("liberacao_pedida_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ebook_versao" ADD CONSTRAINT "ebook_versao_liberacao_decidida_por_usuario_id_fk" FOREIGN KEY ("liberacao_decidida_por") REFERENCES "public"."usuario"("id") ON DELETE set null ON UPDATE no action;
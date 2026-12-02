ALTER TABLE "contrato_arquivo" ADD COLUMN "template_origem_id" uuid;--> statement-breakpoint
ALTER TABLE "contrato_arquivo" ADD COLUMN "template_origem_nome" text;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "template_origem_id" uuid;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD COLUMN "template_origem_nome" text;--> statement-breakpoint
ALTER TABLE "contrato_arquivo" ADD CONSTRAINT "contrato_arquivo_template_origem_id_template_documento_id_fk" FOREIGN KEY ("template_origem_id") REFERENCES "public"."template_documento"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documento_versao" ADD CONSTRAINT "documento_versao_template_origem_id_template_documento_id_fk" FOREIGN KEY ("template_origem_id") REFERENCES "public"."template_documento"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "documento_ocr" ADD COLUMN "proposta" jsonb;--> statement-breakpoint
ALTER TABLE "documento_ocr" ADD COLUMN "avisar_clientes" boolean DEFAULT true NOT NULL;
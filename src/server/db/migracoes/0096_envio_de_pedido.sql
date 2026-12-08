ALTER TABLE "envio_externo_item" ALTER COLUMN "versao_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD COLUMN "pedido_id" uuid;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD COLUMN "titulo" text;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD COLUMN "nome_arquivo" text;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD COLUMN "chave" text;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD COLUMN "tamanho" integer;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD CONSTRAINT "envio_externo_item_pedido_id_pedido_documentos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedido_documentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "envio_externo_item" ADD CONSTRAINT "envio_externo_item_versao_ou_pedido" CHECK (("versao_id" IS NOT NULL) <> ("pedido_id" IS NOT NULL));

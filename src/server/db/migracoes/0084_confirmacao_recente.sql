ALTER TABLE "sessao" ADD COLUMN "confirmado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessao" ADD COLUMN "desafio_confirmacao" text;--> statement-breakpoint
ALTER TABLE "sessao" ADD COLUMN "desafio_confirmacao_expira_em" timestamp with time zone;
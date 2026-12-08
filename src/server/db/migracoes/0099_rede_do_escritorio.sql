ALTER TABLE "perfil" ADD COLUMN "so_rede_do_escritorio" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant" ADD COLUMN "rede_do_escritorio" jsonb DEFAULT '[]'::jsonb NOT NULL;
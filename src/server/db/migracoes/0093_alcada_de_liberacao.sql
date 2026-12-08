ALTER TABLE "vinculo_tenant" ADD COLUMN "alcada_liberacao" text;--> statement-breakpoint
UPDATE "vinculo_tenant" SET "alcada_liberacao" = 'dupla' WHERE "aprova_liberacao" = true;

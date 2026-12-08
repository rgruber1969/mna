-- Personalização dos e-mails (ADR-0032): RLS forçado e acesso da aplicação.
ALTER TABLE "email_personalizado" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "remetente_do_tenant" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "email_personalizado" TO mna_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "remetente_do_tenant" TO mna_app;

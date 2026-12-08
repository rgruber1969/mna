-- Busca por assunto (ADR-0031, adendo de 2026-12-08): modelo trocado do
-- multilingual-e5-small (384 dimensões) para o e5-base (768). Os vetores
-- antigos não servem ao novo modelo: são apagados e recalculados (tarefa
-- periódica ou `pnpm documentos:indexar`). O texto dos documentos continua.
DROP INDEX IF EXISTS "documento_trecho_vetor_idx";--> statement-breakpoint
DELETE FROM "documento_trecho";--> statement-breakpoint
ALTER TABLE "documento_trecho" ALTER COLUMN "vetor" SET DATA TYPE vector(768);--> statement-breakpoint
CREATE INDEX "documento_trecho_vetor_idx" ON "documento_trecho" USING hnsw ("vetor" vector_cosine_ops);

-- Anonimização de clientes (2026-11-29): a permissão nova entra nos perfis padrão já
-- copiados para os tenants (os tenants novos recebem pela cópia dos perfis padrão).
UPDATE "perfil" SET "matriz" = "matriz" || '{"anonimizacoes": ["ver", "criar", "editar", "excluir"]}'::jsonb
WHERE "camada" = 'tenant' AND "padrao" = 'gestor-contratante' AND NOT ("matriz" ? 'anonimizacoes');--> statement-breakpoint
UPDATE "perfil" SET "matriz" = "matriz" || '{"anonimizacoes": ["ver", "criar", "editar"]}'::jsonb
WHERE "camada" = 'tenant' AND "padrao" = 'equipe-contratante' AND NOT ("matriz" ? 'anonimizacoes');

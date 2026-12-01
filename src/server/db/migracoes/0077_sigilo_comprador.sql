ALTER TABLE "ebook_versao" ADD COLUMN "compradoras" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
-- E-book por compradora (2026-12-01): as versões já liberadas passam a valer para as compradoras
-- atuais do negócio; os materiais completos só para quem já passou do NDA.
UPDATE "ebook_versao" v SET "compradoras" = coalesce((
  SELECT array_agg(DISTINCT de."empresa_id")
  FROM "deal_empresa" de
  JOIN "papel_empresa" pe ON pe."id" = de."papel_id"
  WHERE de."deal_id" = v."deal_id"
    AND pe."padrao" = 'compradora'
    AND (v."material" LIKE '%\_teaser' OR de."situacao_funil" IN ('nda', 'proposta', 'escolhida'))
), '{}'::uuid[])
WHERE v."situacao" = 'disponivel';
--> statement-breakpoint
-- Tarefas antigas do lado comprador sem compradora (2026-12-01): a compradora de quem criou,
-- quando ela é uma só; as demais ficam como estão.
UPDATE "tarefa" t SET "compradora_id" = x."compradora"
FROM (
  SELECT t2."id", min(c."compradora"::text)::uuid AS "compradora"
  FROM "tarefa" t2
  JOIN "pessoa" p ON p."usuario_id" = t2."criado_por" AND p."tenant_id" = t2."tenant_id"
  JOIN "participacao_deal" pd ON pd."pessoa_id" = p."id" AND pd."deal_id" = t2."deal_id"
  JOIN "deal_empresa" de ON de."deal_id" = t2."deal_id" AND de."empresa_id" = pd."empresa_id"
  JOIN "papel_empresa" pe ON pe."id" = de."papel_id" AND pe."lado" = 'comprador'
  CROSS JOIN LATERAL (
    SELECT CASE WHEN pe."padrao" = 'compradora' THEN de."empresa_id" ELSE de."atua_para_id" END AS "compradora"
  ) c
  WHERE t2."lado" = 'comprador' AND t2."compradora_id" IS NULL AND c."compradora" IS NOT NULL
  GROUP BY t2."id"
  HAVING count(DISTINCT c."compradora") = 1
) x
WHERE t."id" = x."id";

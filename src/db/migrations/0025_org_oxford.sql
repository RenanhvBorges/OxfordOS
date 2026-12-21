-- As migrações pendentes rodam numa única transação (migrador do Drizzle).
-- Se alguma tabela estiver travada por mais de 10 s, falha o build em vez de
-- deixar o app esperando; a versão anterior continua no ar e o deploy pode ser
-- refeito. statement_timeout limita cada comando (ex.: validação de FK numa
-- tabela grande) a 60 s pelo mesmo motivo. Valem só para esta transação.
SET LOCAL lock_timeout = '10s';
--> statement-breakpoint
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
-- Organização Oxford (id fixo = OXFORD_ORG_ID em schema.ts) e filiação dos
-- usuários existentes, copiando admin/ativo de users. Idempotente: pode rodar
-- de novo sem duplicar (ON CONFLICT DO NOTHING).
INSERT INTO "organizations" ("id", "name", "slug", "status")
VALUES ('00000000-0000-0000-0000-000000000001', 'Oxford Soluções Digitais', 'oxford', 'ativa')
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "organization_members" ("organization_id", "user_id", "is_admin", "is_active")
SELECT '00000000-0000-0000-0000-000000000001', u."id", u."is_admin", u."is_active"
FROM "users" u
ON CONFLICT DO NOTHING;

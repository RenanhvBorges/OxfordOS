-- Fase 2f — parte 1 de 2: a filiação (organization_members) vira a fonte de
-- verdade de admin/ativo. Antes de trocar a leitura, copia uma última vez o
-- que está em `users` (fonte até a 2e).
-- Por quê: a escrita dupla começou na 2b. Quem foi desativado ou perdeu o
-- admin entre os deploys da 2a e da 2b, e não entrou desde então, ainda
-- aparece ativo/admin na filiação; sem esta cópia, voltaria a ter acesso.
-- Durante o deploy, o código da 2e continua gravando nos dois lugares, então
-- nada se perde entre esta migração e a troca de versão.
-- Os limites valem também para a 0033 (mesma transação).
SET LOCAL lock_timeout = '3s';
--> statement-breakpoint
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
-- Usuário sem nenhuma filiação (criado entre a 2a e a 2b): só existia a Oxford.
INSERT INTO "organization_members" ("organization_id", "user_id", "is_admin", "is_active")
SELECT '00000000-0000-0000-0000-000000000001', u."id", u."is_admin", u."is_active"
FROM "users" u
WHERE NOT EXISTS (SELECT 1 FROM "organization_members" m WHERE m."user_id" = u."id");
--> statement-breakpoint
UPDATE "organization_members" m
SET "is_admin" = u."is_admin", "is_active" = u."is_active"
FROM "users" u
WHERE u."id" = m."user_id"
  AND (m."is_admin", m."is_active") IS DISTINCT FROM (u."is_admin", u."is_active");
--> statement-breakpoint
-- Chave antiga de platform_credentials (só `platform`): uma credencial por
-- plataforma no sistema inteiro. O drizzle-kit não gera a retirada de chave
-- primária (deixa comentada na 0033), por isso ela está aqui; a 0033 cria a
-- nova, por organização. Mesma transação: a tabela nunca fica sem chave.
ALTER TABLE "platform_credentials" DROP CONSTRAINT "platform_credentials_pkey";

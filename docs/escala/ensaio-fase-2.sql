-- ENSAIO DAS MIGRAÇÕES DA FASE 2 (0024 a 0033) — NÃO GRAVA NADA
--
-- É um comando só, que aplica as 10 migrações, confere o resultado e termina em
-- ERRO de propósito. No PostgreSQL, um comando que termina em erro é desfeito por
-- inteiro. Por isso a mensagem de sucesso também aparece como erro:
--   "ENSAIO OK - NADA FOI GRAVADO ..."   -> deu certo
--   "ENSAIO FALHOU em <migração> ..."    -> copie a mensagem e pare a publicação
--
-- Rode numa CÓPIA (branch) do banco no Neon: ver publicacao-fases-1-e-2.md.
-- Gerado a partir dos arquivos de src/db/migrations da Fase 2f (commit 0da6577).
-- Se alguma migração mudar, este arquivo precisa ser gerado de novo.

DO $ensaio$
DECLARE
  passo text := 'início';
  t timestamptz;
  tempos text := '';
  dono text;
  linhas bigint;
  usuarios bigint;
  filiacoes bigint;
  divergentes bigint;
  com_rls bigint;
  com_default bigint;
BEGIN
  IF to_regclass('public.organizations') IS NOT NULL THEN
    RAISE EXCEPTION 'ENSAIO NÃO RODOU: este banco já tem a Fase 2a.';
  END IF;
  SELECT string_agg(DISTINCT tableowner, ', ') INTO dono FROM pg_tables WHERE schemaname = 'public';
  SELECT coalesce(sum(n_live_tup), 0) INTO linhas FROM pg_stat_user_tables;

  BEGIN
    t := clock_timestamp();
    passo := '0024_organizacoes';
    EXECUTE $sql$CREATE TABLE "organization_members" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organization_members_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id")
);$sql$;
    EXECUTE $sql$CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'ativa' NOT NULL,
	"trial_ends_at" timestamp,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);$sql$;
    EXECUTE $sql$ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;$sql$;
    EXECUTE $sql$CREATE INDEX "organization_members_user_idx" ON "organization_members" USING btree ("user_id");$sql$;
    passo := '0025_org_oxford';
    EXECUTE $sql$-- As migrações pendentes rodam numa única transação (migrador do Drizzle).
-- Se alguma tabela estiver travada por mais de 10 s, falha o build em vez de
-- deixar o app esperando; a versão anterior continua no ar e o deploy pode ser
-- refeito. statement_timeout limita cada comando (ex.: validação de FK numa
-- tabela grande) a 60 s pelo mesmo motivo. Valem só para esta transação.
SET LOCAL lock_timeout = '10s';$sql$;
    EXECUTE $sql$SET LOCAL statement_timeout = '60s';$sql$;
    EXECUTE $sql$-- Organização Oxford (id fixo = OXFORD_ORG_ID em schema.ts) e filiação dos
-- usuários existentes, copiando admin/ativo de users. Idempotente: pode rodar
-- de novo sem duplicar (ON CONFLICT DO NOTHING).
INSERT INTO "organizations" ("id", "name", "slug", "status")
VALUES ('00000000-0000-0000-0000-000000000001', 'Oxford Soluções Digitais', 'oxford', 'ativa')
ON CONFLICT ("id") DO NOTHING;$sql$;
    EXECUTE $sql$INSERT INTO "organization_members" ("organization_id", "user_id", "is_admin", "is_active")
SELECT '00000000-0000-0000-0000-000000000001', u."id", u."is_admin", u."is_active"
FROM "users" u
ON CONFLICT DO NOTHING;$sql$;
    passo := '0026_organization_id';
    EXECUTE $sql$ALTER TABLE "agent_action_log" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_chat_messages" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_clients" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_memories" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_run_steps" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_runs" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_schedules" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_test_messages" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_agents" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_providers" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "approval_log" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_messages" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_reads" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_document_versions" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_documents" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_integrations" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_magic_links" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_members" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboarding_steps" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboardings" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_sessions" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "client_users" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "clients" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "custom_metrics" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverable_links" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverables" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "invitation_roles" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "invitations" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "metric_snapshots" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "notifications" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "onboarding_template_steps" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "platform_credentials" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "quality_audits" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "role_permissions" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "roles" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "sos_requests" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "support_tickets" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "task_activity" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "task_links" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "tasks" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "ticket_messages" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "user_roles" ADD COLUMN "organization_id" uuid DEFAULT '00000000-0000-0000-0000-000000000001' NOT NULL;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_action_log" ADD CONSTRAINT "agent_action_log_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_chat_messages" ADD CONSTRAINT "agent_chat_messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_clients" ADD CONSTRAINT "agent_clients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_run_steps" ADD CONSTRAINT "agent_run_steps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_schedules" ADD CONSTRAINT "agent_schedules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_test_messages" ADD CONSTRAINT "agent_test_messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_agents" ADD CONSTRAINT "ai_agents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_providers" ADD CONSTRAINT "ai_providers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "approval_log" ADD CONSTRAINT "approval_log_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_document_versions" ADD CONSTRAINT "client_document_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_documents" ADD CONSTRAINT "client_documents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_integrations" ADD CONSTRAINT "client_integrations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_magic_links" ADD CONSTRAINT "client_magic_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_members" ADD CONSTRAINT "client_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboarding_steps" ADD CONSTRAINT "client_onboarding_steps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboardings" ADD CONSTRAINT "client_onboardings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_sessions" ADD CONSTRAINT "client_sessions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "client_users" ADD CONSTRAINT "client_users_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "clients" ADD CONSTRAINT "clients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "custom_metrics" ADD CONSTRAINT "custom_metrics_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverable_links" ADD CONSTRAINT "deliverable_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverables" ADD CONSTRAINT "deliverables_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "invitation_roles" ADD CONSTRAINT "invitation_roles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "onboarding_template_steps" ADD CONSTRAINT "onboarding_template_steps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "platform_credentials" ADD CONSTRAINT "platform_credentials_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "quality_audits" ADD CONSTRAINT "quality_audits_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "roles" ADD CONSTRAINT "roles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "sos_requests" ADD CONSTRAINT "sos_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "task_activity" ADD CONSTRAINT "task_activity_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "task_links" ADD CONSTRAINT "task_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "tasks" ADD CONSTRAINT "tasks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    EXECUTE $sql$ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;$sql$;
    tempos := tempos || format('2a %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
    t := clock_timestamp();
    passo := '0027_unicos_por_org';
    EXECUTE $sql$CREATE UNIQUE INDEX "platform_credentials_org_platform_idx" ON "platform_credentials" USING btree ("organization_id","platform");$sql$;
    EXECUTE $sql$CREATE UNIQUE INDEX "roles_org_key_idx" ON "roles" USING btree ("organization_id","key");$sql$;
    tempos := tempos || format('2b %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
    t := clock_timestamp();
    passo := '0028_rls_papel_app';
    EXECUTE $sql$-- Fase 2c (RLS) — parte 1 de 2: papel do app, permissões e buscas de sistema.
-- A parte 2 (0029, gerada do schema.ts) liga o RLS e cria as políticas.
-- As migrações pendentes rodam numa única transação (migrador do Drizzle):
-- os limites abaixo valem também para a 0029.
SET LOCAL lock_timeout = '10s';$sql$;
    EXECUTE $sql$SET LOCAL statement_timeout = '60s';$sql$;
    EXECUTE $sql$-- Papel que o app vai usar a partir da 2d. Criado SEM login e SEM BYPASSRLS:
-- obedece às políticas de RLS e não é dono das tabelas. O dono ativa login e
-- senha manualmente no Neon (runbook da 2d). Papéis valem para o cluster
-- inteiro: o bloco é idempotente (pode rodar em banco onde ele já existe).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'oxfordos_app') THEN
    CREATE ROLE oxfordos_app NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;$sql$;
    EXECUTE $sql$-- Só leitura e escrita de dados (DML). Nada de DDL: não cria, altera nem
-- apaga tabelas. Vale para as tabelas atuais e, pelos privilégios padrão,
-- para as que o dono (quem roda as migrações) criar depois.
GRANT USAGE ON SCHEMA public TO oxfordos_app;$sql$;
    EXECUTE $sql$GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oxfordos_app;$sql$;
    EXECUTE $sql$GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO oxfordos_app;$sql$;
    EXECUTE $sql$ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO oxfordos_app;$sql$;
    EXECUTE $sql$ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO oxfordos_app;$sql$;
    EXECUTE $sql$-- Logs imutáveis: além dos gatilhos que já barram alteração, o app nem tem o
-- privilégio de alterar ou apagar.
REVOKE UPDATE, DELETE ON "approval_log", "agent_action_log" FROM oxfordos_app;$sql$;
    EXECUTE $sql$-- Buscas de SISTEMA: descobrir de qual organização é um token ou domínio que
-- chega sem organização (link e sessão do portal, convite, loja Shopify).
-- SECURITY DEFINER = rodam com os privilégios do dono das funções (quem roda
-- as migrações, que também é dono das tabelas e, sem FORCE, não é filtrado
-- pelo RLS). Devolvem só a organização (e, na Shopify, ids), nunca listam
-- dados. search_path fixo e nomes qualificados, como a doc do PostgreSQL
-- recomenda para SECURITY DEFINER. Execução só para o papel do app.
CREATE OR REPLACE FUNCTION public.org_of_client_access_token(p_hash text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT cu.organization_id FROM public.client_users cu
  WHERE cu.access_token_hash = p_hash
  LIMIT 1
$$;$sql$;
    EXECUTE $sql$CREATE OR REPLACE FUNCTION public.org_of_client_magic_link(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ml.organization_id FROM public.client_magic_links ml
  WHERE ml.token = p_token
  LIMIT 1
$$;$sql$;
    EXECUTE $sql$CREATE OR REPLACE FUNCTION public.org_of_client_session(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT cs.organization_id FROM public.client_sessions cs
  WHERE cs.token = p_token
  LIMIT 1
$$;$sql$;
    EXECUTE $sql$CREATE OR REPLACE FUNCTION public.org_of_invitation(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.organization_id FROM public.invitations i
  WHERE i.token = p_token
  LIMIT 1
$$;$sql$;
    EXECUTE $sql$CREATE OR REPLACE FUNCTION public.shopify_shop_owners(p_shop text)
RETURNS TABLE (organization_id uuid, client_id uuid, integration_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ci.organization_id, ci.client_id, ci.id FROM public.client_integrations ci
  WHERE ci.platform = 'shopify' AND ci.external_account_id = p_shop
$$;$sql$;
    EXECUTE $sql$REVOKE ALL ON FUNCTION
  public.org_of_client_access_token(text),
  public.org_of_client_magic_link(text),
  public.org_of_client_session(text),
  public.org_of_invitation(text),
  public.shopify_shop_owners(text)
FROM PUBLIC;$sql$;
    EXECUTE $sql$GRANT EXECUTE ON FUNCTION
  public.org_of_client_access_token(text),
  public.org_of_client_magic_link(text),
  public.org_of_client_session(text),
  public.org_of_invitation(text),
  public.shopify_shop_owners(text)
TO oxfordos_app;$sql$;
    passo := '0029_rls_politicas';
    EXECUTE $sql$ALTER TABLE "agent_action_log" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_chat_messages" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_clients" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_memories" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_run_steps" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_runs" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_schedules" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_test_messages" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_agents" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_providers" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "approval_log" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_messages" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_reads" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_document_versions" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_documents" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_integrations" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_magic_links" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_members" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboarding_steps" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboardings" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_sessions" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "client_users" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "clients" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "custom_metrics" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverable_links" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverables" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "invitation_roles" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "metric_snapshots" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "onboarding_template_steps" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "platform_credentials" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "quality_audits" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "role_permissions" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "sos_requests" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "support_tickets" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "task_activity" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "task_links" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "tasks" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "ticket_messages" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$ALTER TABLE "user_roles" ENABLE ROW LEVEL SECURITY;$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_action_log" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_chat_messages" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_clients" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_memories" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_run_steps" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_runs" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_schedules" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "agent_test_messages" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "ai_agents" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "ai_providers" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "approval_log" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "chat_messages" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "chat_reads" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_document_versions" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_documents" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_integrations" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_magic_links" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_members" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_onboarding_steps" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_onboardings" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_sessions" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "client_users" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "clients" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "custom_metrics" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "deliverable_links" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "deliverables" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "invitation_roles" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "invitations" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "metric_snapshots" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "notifications" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "onboarding_template_steps" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "platform_credentials" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "quality_audits" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "role_permissions" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "roles" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "sos_requests" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "support_tickets" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "task_activity" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "task_links" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "tasks" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "ticket_messages" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    EXECUTE $sql$CREATE POLICY "isolamento_por_organizacao" ON "user_roles" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);$sql$;
    tempos := tempos || format('2c %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
    t := clock_timestamp();
    passo := '0030_limites_de_trava';
    EXECUTE $sql$-- Fase 2e (contrair) — parte 1 de 2: limites de espera por trava.
-- A parte 2 (0031, gerada do schema.ts) troca o default de organization_id
-- nas 42 tabelas tenant. Cada ALTER pega uma trava exclusiva na tabela e a
-- mantém até o commit; enquanto espera a trava, o app enfileira atrás dele.
-- Por isso a espera é curta (3s): falhar rápido é barato. As migrações
-- pendentes rodam numa única transação (migrador do Drizzle, conferido em
-- drizzle-orm/pg-core/dialect.js), então estes limites valem também para a
-- 0031. Estourou: a transação desfaz tudo, o build falha e a versão anterior
-- continua no ar — basta refazer o deploy.
SET LOCAL lock_timeout = '3s';$sql$;
    EXECUTE $sql$SET LOCAL statement_timeout = '60s';$sql$;
    passo := '0031_default_org_do_contexto';
    EXECUTE $sql$ALTER TABLE "agent_action_log" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_chat_messages" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_clients" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_memories" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_run_steps" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_runs" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_schedules" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "agent_test_messages" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_agents" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "ai_providers" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "approval_log" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_messages" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "chat_reads" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_document_versions" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_documents" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_integrations" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_magic_links" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_members" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboarding_steps" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_onboardings" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_sessions" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "client_users" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "clients" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "custom_metrics" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverable_links" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "deliverables" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "invitation_roles" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "invitations" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "metric_snapshots" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "notifications" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "onboarding_template_steps" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "platform_credentials" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "quality_audits" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "role_permissions" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "roles" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "sos_requests" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "support_tickets" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "task_activity" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "task_links" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "tasks" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "ticket_messages" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    EXECUTE $sql$ALTER TABLE "user_roles" ALTER COLUMN "organization_id" SET DEFAULT nullif(current_setting('app.org_id', true), '')::uuid;$sql$;
    tempos := tempos || format('2e %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
    t := clock_timestamp();
    passo := '0032_filiacao_e_chave_credencial';
    EXECUTE $sql$-- Fase 2f — parte 1 de 2: a filiação (organization_members) vira a fonte de
-- verdade de admin/ativo. Antes de trocar a leitura, copia uma última vez o
-- que está em `users` (fonte até a 2e).
-- Por quê: a escrita dupla começou na 2b. Quem foi desativado ou perdeu o
-- admin entre os deploys da 2a e da 2b, e não entrou desde então, ainda
-- aparece ativo/admin na filiação; sem esta cópia, voltaria a ter acesso.
-- Durante o deploy, o código da 2e continua gravando nos dois lugares, então
-- nada se perde entre esta migração e a troca de versão.
-- Os limites valem também para a 0033 (mesma transação).
SET LOCAL lock_timeout = '3s';$sql$;
    EXECUTE $sql$SET LOCAL statement_timeout = '60s';$sql$;
    EXECUTE $sql$-- Usuário sem nenhuma filiação (criado entre a 2a e a 2b): só existia a Oxford.
INSERT INTO "organization_members" ("organization_id", "user_id", "is_admin", "is_active")
SELECT '00000000-0000-0000-0000-000000000001', u."id", u."is_admin", u."is_active"
FROM "users" u
WHERE NOT EXISTS (SELECT 1 FROM "organization_members" m WHERE m."user_id" = u."id");$sql$;
    EXECUTE $sql$UPDATE "organization_members" m
SET "is_admin" = u."is_admin", "is_active" = u."is_active"
FROM "users" u
WHERE u."id" = m."user_id"
  AND (m."is_admin", m."is_active") IS DISTINCT FROM (u."is_admin", u."is_active");$sql$;
    EXECUTE $sql$-- Chave antiga de platform_credentials (só `platform`): uma credencial por
-- plataforma no sistema inteiro. O drizzle-kit não gera a retirada de chave
-- primária (deixa comentada na 0033), por isso ela está aqui; a 0033 cria a
-- nova, por organização. Mesma transação: a tabela nunca fica sem chave.
ALTER TABLE "platform_credentials" DROP CONSTRAINT "platform_credentials_pkey";$sql$;
    passo := '0033_contrai_unicos_globais';
    EXECUTE $sql$ALTER TABLE "roles" DROP CONSTRAINT "roles_key_unique";$sql$;
    EXECUTE $sql$DROP INDEX "platform_credentials_org_platform_idx";$sql$;
    EXECUTE $sql$/* 
    Unfortunately in current drizzle-kit version we can't automatically get name for primary key.
    We are working on making it available!

    Meanwhile you can:
        1. Check pk name in your database, by running
            SELECT constraint_name FROM information_schema.table_constraints
            WHERE table_schema = 'public'
                AND table_name = 'platform_credentials'
                AND constraint_type = 'PRIMARY KEY';
        2. Uncomment code below and paste pk name manually
        
    Hope to release this update as soon as possible
*/

-- ALTER TABLE "platform_credentials" DROP CONSTRAINT "<constraint_name>";$sql$;
    EXECUTE $sql$ALTER TABLE "platform_credentials" ADD CONSTRAINT "platform_credentials_organization_id_platform_pk" PRIMARY KEY("organization_id","platform");$sql$;
    tempos := tempos || format('2f %s ms', round(extract(epoch from clock_timestamp() - t) * 1000));
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'ENSAIO FALHOU em %: % (código %). Nada foi gravado.', passo, SQLERRM, SQLSTATE;
  END;

  SELECT count(*) INTO usuarios FROM users;
  SELECT count(*) INTO filiacoes FROM organization_members;
  SELECT count(*) INTO divergentes FROM users u LEFT JOIN organization_members m ON m.user_id = u.id
    WHERE m.user_id IS NULL OR m.is_admin <> u.is_admin OR m.is_active <> u.is_active;
  SELECT count(*) INTO com_rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relrowsecurity;
  SELECT count(*) INTO com_default FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'organization_id' AND column_default LIKE '%app.org_id%';

  RAISE EXCEPTION 'ENSAIO OK - NADA FOI GRAVADO | tempos: % | linhas no banco (estimativa): % | usuários: %, filiações: %, divergentes: % (esperado 0) | tabelas com RLS: % (esperado 42) | default por organização: % (esperado 42) | papel atual: %, dono das tabelas: % (devem ser iguais) | PostgreSQL %',
    tempos, linhas, usuarios, filiacoes, divergentes, com_rls, com_default, current_user, dono, current_setting('server_version');
END
$ensaio$;

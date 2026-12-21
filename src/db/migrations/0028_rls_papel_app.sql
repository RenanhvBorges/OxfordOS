-- Fase 2c (RLS) — parte 1 de 2: papel do app, permissões e buscas de sistema.
-- A parte 2 (0029, gerada do schema.ts) liga o RLS e cria as políticas.
-- As migrações pendentes rodam numa única transação (migrador do Drizzle):
-- os limites abaixo valem também para a 0029.
SET LOCAL lock_timeout = '10s';
--> statement-breakpoint
SET LOCAL statement_timeout = '60s';
--> statement-breakpoint
-- Papel que o app vai usar a partir da 2d. Criado SEM login e SEM BYPASSRLS:
-- obedece às políticas de RLS e não é dono das tabelas. O dono ativa login e
-- senha manualmente no Neon (runbook da 2d). Papéis valem para o cluster
-- inteiro: o bloco é idempotente (pode rodar em banco onde ele já existe).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'oxfordos_app') THEN
    CREATE ROLE oxfordos_app NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
--> statement-breakpoint
-- Só leitura e escrita de dados (DML). Nada de DDL: não cria, altera nem
-- apaga tabelas. Vale para as tabelas atuais e, pelos privilégios padrão,
-- para as que o dono (quem roda as migrações) criar depois.
GRANT USAGE ON SCHEMA public TO oxfordos_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oxfordos_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO oxfordos_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO oxfordos_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO oxfordos_app;
--> statement-breakpoint
-- Logs imutáveis: além dos gatilhos que já barram alteração, o app nem tem o
-- privilégio de alterar ou apagar.
REVOKE UPDATE, DELETE ON "approval_log", "agent_action_log" FROM oxfordos_app;
--> statement-breakpoint
-- Buscas de SISTEMA: descobrir de qual organização é um token ou domínio que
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.org_of_client_magic_link(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ml.organization_id FROM public.client_magic_links ml
  WHERE ml.token = p_token
  LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.org_of_client_session(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT cs.organization_id FROM public.client_sessions cs
  WHERE cs.token = p_token
  LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.org_of_invitation(p_token text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.organization_id FROM public.invitations i
  WHERE i.token = p_token
  LIMIT 1
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.shopify_shop_owners(p_shop text)
RETURNS TABLE (organization_id uuid, client_id uuid, integration_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT ci.organization_id, ci.client_id, ci.id FROM public.client_integrations ci
  WHERE ci.platform = 'shopify' AND ci.external_account_id = p_shop
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION
  public.org_of_client_access_token(text),
  public.org_of_client_magic_link(text),
  public.org_of_client_session(text),
  public.org_of_invitation(text),
  public.shopify_shop_owners(text)
FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  public.org_of_client_access_token(text),
  public.org_of_client_magic_link(text),
  public.org_of_client_session(text),
  public.org_of_invitation(text),
  public.shopify_shop_owners(text)
TO oxfordos_app;

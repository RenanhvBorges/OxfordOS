ALTER TABLE "clients" ADD COLUMN "dashboard_config" jsonb;--> statement-breakpoint
ALTER TABLE "roles" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
-- Foco em Operações: desativa (sem apagar) os cargos de outros setores.
UPDATE "roles" SET "is_active" = false WHERE "key" IN ('cfo', 'cmo', 'cso', 'closer', 'sdr');
--> statement-breakpoint
-- Novas permissões do PM (idempotente; bancos novos recebem pelo seed).
INSERT INTO "permissions" ("key", "module", "description") VALUES
  ('clientes.excluir', 'clientes', 'Excluir clientes definitivamente (com tarefas, entregáveis e integrações)'),
  ('clientes.definir_kpis', 'clientes', 'Definir os KPIs e gráficos do dashboard interno do cliente')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE r."key" = 'pm' AND p."key" IN ('clientes.excluir', 'clientes.definir_kpis')
ON CONFLICT DO NOTHING;

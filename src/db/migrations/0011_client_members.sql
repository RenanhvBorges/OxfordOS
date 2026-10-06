CREATE TABLE IF NOT EXISTS "client_members" (
	"client_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"added_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "client_members_client_id_user_id_pk" PRIMARY KEY("client_id","user_id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "client_members" ADD CONSTRAINT "client_members_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "client_members" ADD CONSTRAINT "client_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "client_members" ADD CONSTRAINT "client_members_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_members_user_idx" ON "client_members" USING btree ("user_id");
--> statement-breakpoint
-- (Migração idempotente: um preview anterior desta mudança já pode ter criado a tabela.)
-- Preserva o acesso atual: gestores de tráfego já com tarefas em um cliente
-- passam a constar na equipe dele (depois a equipe é gerida pela UI).
INSERT INTO "client_members" ("client_id", "user_id")
SELECT DISTINCT t."client_id", t."assignee_id"
FROM "tasks" t
JOIN "user_roles" ur ON ur."user_id" = t."assignee_id"
JOIN "roles" r ON r."id" = ur."role_id" AND r."key" = 'gestor_trafego'
WHERE t."client_id" IS NOT NULL AND t."assignee_id" IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Gestor de Tráfego precisa abrir a página dos clientes em que está elencado.
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r, "permissions" p
WHERE r."key" = 'gestor_trafego' AND p."key" = 'clientes.ver'
ON CONFLICT DO NOTHING;

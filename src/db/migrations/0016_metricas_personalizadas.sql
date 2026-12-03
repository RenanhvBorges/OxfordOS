CREATE TABLE IF NOT EXISTS "custom_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"formula" text NOT NULL,
	"format" text DEFAULT 'number' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "custom_metrics" ADD CONSTRAINT "custom_metrics_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
-- Exemplo pronto: Connect Rate = visitas à página de destino ÷ cliques.
INSERT INTO "custom_metrics" ("id","name","formula","format") VALUES
('0c0a0000-0000-4000-8000-000000000001', 'Connect Rate', '{ev:std.landing_page_view} / {clicks}', 'percent')
ON CONFLICT ("id") DO NOTHING;

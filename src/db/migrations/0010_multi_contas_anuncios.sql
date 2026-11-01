DROP INDEX "client_integration_uniq";--> statement-breakpoint
ALTER TABLE "metric_snapshots" ADD COLUMN "integration_id" uuid;--> statement-breakpoint
ALTER TABLE "metric_snapshots" ADD CONSTRAINT "metric_snapshots_integration_id_client_integrations_id_fk" FOREIGN KEY ("integration_id") REFERENCES "public"."client_integrations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "metric_snapshots_integration_idx" ON "metric_snapshots" USING btree ("integration_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "client_integration_uniq" ON "client_integrations" USING btree ("client_id","platform","external_account_id");--> statement-breakpoint
-- Snapshots anteriores: havia uma única conta por (cliente, plataforma), então vinculam a ela.
UPDATE "metric_snapshots" ms SET "integration_id" = ci."id" FROM "client_integrations" ci WHERE ci."client_id" = ms."client_id" AND ci."platform" = ms."platform" AND ms."integration_id" IS NULL;

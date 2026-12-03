CREATE TABLE "agent_action_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"agent_id" uuid NOT NULL,
	"agent_name" text NOT NULL,
	"run_id" uuid,
	"origin" text NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"triggered_by_user_id" uuid,
	"triggered_by_name" text,
	"client_id" uuid NOT NULL,
	"client_name" text NOT NULL,
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"object_type" text NOT NULL,
	"object_id" text NOT NULL,
	"object_name" text,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"status" text NOT NULL,
	"error" text,
	"undo_of_id" uuid
);
--> statement-breakpoint
CREATE INDEX "agent_action_log_agent_idx" ON "agent_action_log" USING btree ("agent_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_action_log_client_idx" ON "agent_action_log" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_action_log_undo_idx" ON "agent_action_log" USING btree ("undo_of_id");--> statement-breakpoint
CREATE INDEX "agent_action_log_object_idx" ON "agent_action_log" USING btree ("platform","account_id","object_id","created_at");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prevent_agent_action_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'agent_action_log e imutavel: operacao % nao permitida', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER agent_action_log_no_update BEFORE UPDATE ON "agent_action_log"
  FOR EACH ROW EXECUTE FUNCTION prevent_agent_action_log_mutation();
--> statement-breakpoint
CREATE TRIGGER agent_action_log_no_delete BEFORE DELETE ON "agent_action_log"
  FOR EACH ROW EXECUTE FUNCTION prevent_agent_action_log_mutation();
--> statement-breakpoint
CREATE TRIGGER agent_action_log_no_truncate BEFORE TRUNCATE ON "agent_action_log"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_agent_action_log_mutation();

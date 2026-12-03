ALTER TABLE "tasks" ADD COLUMN "assignee_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "agent_started_at" timestamp;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_agent_id_ai_agents_id_fk" FOREIGN KEY ("assignee_agent_id") REFERENCES "public"."ai_agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_assignee_agent_idx" ON "tasks" USING btree ("assignee_agent_id");
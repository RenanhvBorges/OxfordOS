ALTER TABLE "ai_agents" ADD COLUMN "avatar_seed" text;--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "agent_id" uuid;
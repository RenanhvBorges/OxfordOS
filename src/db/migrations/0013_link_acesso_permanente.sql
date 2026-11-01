ALTER TABLE "client_users" ADD COLUMN "access_token_hash" text;--> statement-breakpoint
ALTER TABLE "client_users" ADD COLUMN "access_token_cipher" text;--> statement-breakpoint
CREATE UNIQUE INDEX "client_users_access_token_idx" ON "client_users" USING btree ("access_token_hash");
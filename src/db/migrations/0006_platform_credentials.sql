CREATE TABLE "platform_credentials" (
	"platform" text PRIMARY KEY NOT NULL,
	"credential_cipher" text NOT NULL,
	"account_label" text,
	"updated_by" uuid,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_credentials" ADD CONSTRAINT "platform_credentials_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
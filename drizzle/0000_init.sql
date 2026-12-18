-- drizzle-kit already creates the schema for its migrations table, so this must not fail.
CREATE SCHEMA IF NOT EXISTS "copilot";
--> statement-breakpoint
CREATE TABLE "copilot"."runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"ip_hash" text NOT NULL,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "copilot"."threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "copilot"."runs" ADD CONSTRAINT "runs_thread_id_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "copilot"."threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runs_created_idx" ON "copilot"."runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "runs_ip_idx" ON "copilot"."runs" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE INDEX "threads_user_idx" ON "copilot"."threads" USING btree ("user_id","updated_at");--> statement-breakpoint
-- Supabase's REST API roles must never reach Copilot's data.
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		REVOKE ALL ON SCHEMA copilot FROM anon, authenticated;
		REVOKE ALL ON ALL TABLES IN SCHEMA copilot FROM anon, authenticated;
	END IF;
END $$;
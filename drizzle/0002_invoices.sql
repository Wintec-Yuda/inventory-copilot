CREATE TABLE "copilot"."invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier" text NOT NULL,
	"invoice_number" text NOT NULL,
	"purchase_order_id" uuid,
	"status" text NOT NULL,
	"raw_text" text NOT NULL,
	"extracted" jsonb NOT NULL,
	"match" jsonb NOT NULL,
	"gudangku_transaction_id" uuid,
	"gudangku_transaction_number" text,
	"thread_id" uuid,
	"decided_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_status_check" CHECK ("copilot"."invoices"."status" in ('received','rejected'))
);
--> statement-breakpoint
ALTER TABLE "copilot"."invoices" ADD CONSTRAINT "invoices_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "copilot"."purchase_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot"."invoices" ADD CONSTRAINT "invoices_thread_id_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "copilot"."threads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoices_supplier_number_idx" ON "copilot"."invoices" USING btree ("supplier","invoice_number");--> statement-breakpoint
-- Only one receipt per supplier invoice: a second copy of the same invoice is flagged as a duplicate.
CREATE UNIQUE INDEX "invoices_received_once" ON "copilot"."invoices" ("supplier", "invoice_number") WHERE "status" = 'received';
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		REVOKE ALL ON ALL TABLES IN SCHEMA copilot FROM anon, authenticated;
	END IF;
END $$;

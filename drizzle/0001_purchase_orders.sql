CREATE SEQUENCE "copilot"."po_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "copilot"."purchase_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_cost" numeric(14, 2) NOT NULL,
	"received_quantity" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "purchase_order_items_quantity_check" CHECK ("copilot"."purchase_order_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "copilot"."purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"supplier" text NOT NULL,
	"warehouse" text NOT NULL,
	"status" text DEFAULT 'sent' NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"thread_id" uuid,
	"created_by" uuid NOT NULL,
	"draft_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_number_unique" UNIQUE("number"),
	CONSTRAINT "purchase_orders_draft_ref_supplier_key" UNIQUE("draft_ref","supplier"),
	CONSTRAINT "purchase_orders_status_check" CHECK ("copilot"."purchase_orders"."status" in ('sent','partially_received','received','cancelled'))
);
--> statement-breakpoint
ALTER TABLE "copilot"."purchase_order_items" ADD CONSTRAINT "purchase_order_items_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "copilot"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "copilot"."purchase_orders" ADD CONSTRAINT "purchase_orders_thread_id_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "copilot"."threads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_order_items_po_idx" ON "copilot"."purchase_order_items" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "purchase_orders_created_idx" ON "copilot"."purchase_orders" USING btree ("created_at");--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		REVOKE ALL ON ALL TABLES IN SCHEMA copilot FROM anon, authenticated;
		REVOKE ALL ON ALL SEQUENCES IN SCHEMA copilot FROM anon, authenticated;
	END IF;
END $$;

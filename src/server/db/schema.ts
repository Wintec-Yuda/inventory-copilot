import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, numeric, pgSchema, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

/**
 * Copilot keeps its own tables in the `copilot` schema of the same Supabase database as Gudangku.
 * It never touches Gudangku's tables (schema `public`); it goes through Gudangku's agent API.
 * LangGraph's checkpoint tables live in this schema too (created by PostgresSaver.setup()).
 */
export const copilot = pgSchema("copilot");

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** A conversation. Its messages live in the LangGraph checkpoint for thread_id = id. */
export const threads = copilot.table(
	"threads",
	{
		id: id(),
		// Gudangku demo user id (stable across resets)
		userId: uuid("user_id").notNull(),
		title: text("title").notNull(),
		createdAt: createdAt(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [index("threads_user_idx").on(t.userId, t.updatedAt)],
);

/** One user turn: which model answered, tokens, timing and the steps the graph took. */
export const runs = copilot.table(
	"runs",
	{
		id: id(),
		threadId: uuid("thread_id")
			.notNull()
			.references(() => threads.id, { onDelete: "cascade" }),
		userId: uuid("user_id").notNull(),
		// sha256 of the client IP + a salt; only used for rate limiting
		ipHash: text("ip_hash").notNull(),
		model: text("model"),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		latencyMs: integer("latency_ms"),
		steps: jsonb("steps").$type<RunStep[]>().notNull().default([]),
		error: text("error"),
		createdAt: createdAt(),
	},
	(t) => [index("runs_created_idx").on(t.createdAt), index("runs_ip_idx").on(t.ipHash, t.createdAt)],
);

/** One node execution in a run, as the live graph panel shows it. */
export type RunStep = {
	id?: string;
	node: string;
	status?: "running" | "done" | "error" | "interrupted";
	ms?: number;
	/** agent steps: tokens in + out, and the model that answered */
	tokens?: number;
	model?: string;
	/** tool and action steps: the calls the agent made */
	tools?: { id: string; name: string; args: unknown; ok?: boolean }[];
	/** older runs stored one entry per tool call */
	tool?: string;
	args?: unknown;
	ok?: boolean;
};

export const PO_STATUSES = ["sent", "partially_received", "received", "cancelled"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

/** Numbers come from this sequence: PO-<year>-<5 digits>. The demo reset restarts it. */
export const poNumberSeq = copilot.sequence("po_number_seq", { startWith: 1 });

/** Purchase orders the copilot drafted and a user approved. One PO per supplier. */
export const purchaseOrders = copilot.table(
	"purchase_orders",
	{
		id: id(),
		number: text("number").notNull().unique(),
		supplier: text("supplier").notNull(),
		// Gudangku warehouse code the goods are delivered to
		warehouse: text("warehouse").notNull(),
		status: text("status", { enum: PO_STATUSES }).notNull().default("sent"),
		total: numeric("total", { precision: 14, scale: 2, mode: "number" }).notNull(),
		threadId: uuid("thread_id").references(() => threads.id, { onDelete: "set null" }),
		createdBy: uuid("created_by").notNull(),
		// The agent's tool-call id: approving the same draft twice cannot create the same PO twice
		draftRef: text("draft_ref"),
		createdAt: createdAt(),
	},
	(t) => [
		index("purchase_orders_created_idx").on(t.createdAt),
		unique("purchase_orders_draft_ref_supplier_key").on(t.draftRef, t.supplier),
		check("purchase_orders_status_check", sql`${t.status} in ('sent','partially_received','received','cancelled')`),
	],
);

export const purchaseOrderItems = copilot.table(
	"purchase_order_items",
	{
		id: id(),
		purchaseOrderId: uuid("purchase_order_id")
			.notNull()
			.references(() => purchaseOrders.id, { onDelete: "cascade" }),
		sku: text("sku").notNull(),
		name: text("name").notNull(),
		unit: text("unit").notNull(),
		quantity: integer("quantity").notNull(),
		unitCost: numeric("unit_cost", { precision: 14, scale: 2, mode: "number" }).notNull(),
		receivedQuantity: integer("received_quantity").notNull().default(0),
	},
	(t) => [
		index("purchase_order_items_po_idx").on(t.purchaseOrderId),
		check("purchase_order_items_quantity_check", sql`${t.quantity} > 0`),
	],
);

export const INVOICE_STATUSES = ["received", "rejected"] as const;

/** Supplier invoices the user decided on: what was extracted, how it matched the PO, and the Gudangku receipt. */
export const invoices = copilot.table(
	"invoices",
	{
		id: id(),
		supplier: text("supplier").notNull(),
		invoiceNumber: text("invoice_number").notNull(),
		purchaseOrderId: uuid("purchase_order_id").references(() => purchaseOrders.id, { onDelete: "set null" }),
		status: text("status", { enum: INVOICE_STATUSES }).notNull(),
		rawText: text("raw_text").notNull(),
		extracted: jsonb("extracted").notNull(),
		match: jsonb("match").notNull(),
		gudangkuTransactionId: uuid("gudangku_transaction_id"),
		gudangkuTransactionNumber: text("gudangku_transaction_number"),
		threadId: uuid("thread_id").references(() => threads.id, { onDelete: "set null" }),
		decidedBy: uuid("decided_by").notNull(),
		createdAt: createdAt(),
	},
	(t) => [
		index("invoices_supplier_number_idx").on(t.supplier, t.invoiceNumber),
		check("invoices_status_check", sql`${t.status} in ('received','rejected')`),
	],
);

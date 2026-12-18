import "server-only";
import { sql } from "drizzle-orm";
import { db } from "./db";

/**
 * Nightly demo reset, at the same time as Gudangku's: every chat, run, purchase order and invoice,
 * and LangGraph's checkpoints. Sample POs are created again on first use (see samples.ts).
 *
 * The PO number sequence keeps counting on purpose: Gudangku books a receipt once per note
 * ("Copilot · PO-… / INV-…"), and the two resets can run minutes apart, so a reused PO number
 * could match an old transaction that Gudangku has not wiped yet.
 */
export async function resetDemo() {
	const [{ threads, purchaseOrders, invoices }] = await db.execute<{ threads: number; purchaseOrders: number; invoices: number }>(sql`
		select
			(select count(*)::int from copilot.threads) as "threads",
			(select count(*)::int from copilot.purchase_orders) as "purchaseOrders",
			(select count(*)::int from copilot.invoices) as "invoices"
	`);
	await db.execute(sql`
		truncate copilot.invoices, copilot.purchase_order_items, copilot.purchase_orders, copilot.runs, copilot.threads,
			copilot.checkpoint_writes, copilot.checkpoint_blobs, copilot.checkpoints
	`);
	return { deleted: { threads, purchaseOrders, invoices } };
}

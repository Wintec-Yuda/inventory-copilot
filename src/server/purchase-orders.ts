import "server-only";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { poNumberSeq, purchaseOrderItems, purchaseOrders, type PoStatus } from "./db/schema";
import { gudangku, type StockRow } from "./gudangku";
import { MAX_QUANTITY, round2, suggestedQuantity, totals, type PoDraft, type PoGroup } from "./po-draft";

export { applyEdits, type PoDraft } from "./po-draft";

/**
 * Purchase-order drafts are computed by code, not by the model: the model only says which products
 * (or "everything below minimum") and where to deliver. Quantities, suppliers and prices come from
 * Gudangku's data, so a prompt cannot talk the copilot into ordering 9,999 units at a made-up price.
 */

export const DEFAULT_WAREHOUSE = "SBY";
const MAX_LINES = 30;

export type DraftRequest = { items?: { sku: string; quantity?: number }[]; warehouse?: string };


export async function buildDraft(req: DraftRequest): Promise<PoDraft> {
	const warehouse = (req.warehouse || DEFAULT_WAREHOUSE).toUpperCase();
	const catalog = await gudangku.catalog();
	if (!catalog.warehouses.some((w) => w.code === warehouse)) throw new Error(`Unknown warehouse ${warehouse}`);

	let rows: StockRow[];
	const wanted = new Map<string, number | undefined>();
	const skipped: PoDraft["skipped"] = [];

	if (req.items?.length) {
		for (const it of req.items.slice(0, MAX_LINES)) wanted.set(it.sku.trim().toUpperCase(), it.quantity);
		const found = await Promise.all([...wanted.keys()].map((sku) => gudangku.stock({ q: sku, limit: 5 })));
		rows = [];
		for (const [i, sku] of [...wanted.keys()].entries()) {
			const row = found[i].find((r) => r.sku === sku);
			if (row) rows.push(row);
			else skipped.push({ sku, reason: "unknown_sku" });
		}
	} else {
		rows = await gudangku.stock({ belowMin: true, limit: MAX_LINES });
	}

	const history = rows.length ? await gudangku.supplierHistory(rows.map((r) => r.sku)) : [];
	const bySku = new Map(history.map((h) => [h.sku, h]));
	const groups = new Map<string, PoGroup>();

	for (const row of rows) {
		const asked = wanted.get(row.sku);
		const quantity = Math.min(Math.round(asked ?? suggestedQuantity(row)), MAX_QUANTITY);
		if (quantity <= 0) {
			skipped.push({ sku: row.sku, name: row.name, reason: "stock_ok" });
			continue;
		}
		const h = bySku.get(row.sku);
		if (!h?.lastSupplier) {
			skipped.push({ sku: row.sku, name: row.name, reason: "no_supplier" });
			continue;
		}
		const group = groups.get(h.lastSupplier) ?? { supplier: h.lastSupplier, lines: [], total: 0 };
		group.lines.push({
			sku: row.sku,
			name: row.name,
			unit: row.unit,
			stock: row.total,
			minStock: row.minStock,
			quantity,
			unitCost: round2(h.lastUnitCost ?? h.defaultCost),
		});
		groups.set(h.lastSupplier, group);
	}

	const list = [...groups.values()].sort((a, b) => a.supplier.localeCompare(b.supplier));
	return { warehouse, groups: list, skipped, total: totals(list) };
}

export type SavedPo = { id: string; number: string; supplier: string; warehouse: string; total: number; lines: number };

/** Saves one PO per supplier. If this draft was already saved (a repeated approval), returns those POs. */
export async function savePurchaseOrders(draft: PoDraft, userId: string, threadId: string | null, draftRef: string): Promise<SavedPo[]> {
	const existing = await db
		.select({ id: purchaseOrders.id, number: purchaseOrders.number, supplier: purchaseOrders.supplier, warehouse: purchaseOrders.warehouse, total: purchaseOrders.total })
		.from(purchaseOrders)
		.where(eq(purchaseOrders.draftRef, draftRef));
	if (existing.length) return existing.map((p) => ({ ...p, lines: draft.groups.find((g) => g.supplier === p.supplier)?.lines.length ?? 0 }));

	return db.transaction(async (tx) => {
		const saved: SavedPo[] = [];
		for (const g of draft.groups) {
			const [{ n }] = await tx.execute<{ n: string }>(sql`select nextval(${`copilot.${poNumberSeq.seqName}`}::regclass) as n`);
			const number = `PO-${new Date().getFullYear()}-${String(n).padStart(5, "0")}`;
			const [po] = await tx
				.insert(purchaseOrders)
				.values({ number, supplier: g.supplier, warehouse: draft.warehouse, total: g.total, threadId, createdBy: userId, draftRef })
				.returning({ id: purchaseOrders.id });
			await tx.insert(purchaseOrderItems).values(
				g.lines.map((l) => ({ purchaseOrderId: po.id, sku: l.sku, name: l.name, unit: l.unit, quantity: l.quantity, unitCost: l.unitCost })),
			);
			saved.push({ id: po.id, number, supplier: g.supplier, warehouse: draft.warehouse, total: g.total, lines: g.lines.length });
		}
		return saved;
	});
}

export async function listPurchaseOrders(f: { status?: PoStatus; limit?: number } = {}) {
	const pos = await db
		.select()
		.from(purchaseOrders)
		.where(f.status ? eq(purchaseOrders.status, f.status) : undefined)
		.orderBy(desc(purchaseOrders.createdAt))
		.limit(Math.min(f.limit ?? 20, 50));
	const items = pos.length
		? await db.select().from(purchaseOrderItems).where(inArray(purchaseOrderItems.purchaseOrderId, pos.map((p) => p.id)))
		: [];
	return pos.map((p) => ({
		...p,
		items: items
			.filter((i) => i.purchaseOrderId === p.id)
			.map(({ sku, name, unit, quantity, unitCost, receivedQuantity }) => ({ sku, name, unit, quantity, unitCost, receivedQuantity })),
	}));
}

import "server-only";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { gudangku, GudangkuError } from "../gudangku";
import { listPurchaseOrders } from "../purchase-orders";
import { PO_STATUSES } from "../db/schema";

/**
 * Read-only tools. Each one is a fixed query on Gudangku's agent API: the model chooses tools and
 * arguments, it never writes SQL. Results are compact JSON so they fit in the model's context.
 * Note for Gemini: optional fields use .optional(), never .nullable() (Gemini rejects union types).
 */

const warehouse = z.string().optional().describe("Warehouse code: KDR (Kediri), MLG (Malang) or SBY (Surabaya). Leave empty for all warehouses.");

/** Errors go back to the model as text so it can explain or retry with other arguments. */
async function safe(run: () => Promise<unknown>) {
	try {
		return JSON.stringify(await run());
	} catch (err) {
		if (err instanceof GudangkuError) return JSON.stringify({ error: err.message });
		throw err;
	}
}

export const getCatalog = tool(() => safe(() => gudangku.catalog()), {
	name: "get_catalog",
	description: "List warehouses (code and name), suppliers and product categories. Use it to resolve names the user mentions.",
	schema: z.object({}),
});

export const searchProducts = tool(
	({ query, category, warehouse: wh, limit }) =>
		safe(async () =>
			(await gudangku.stock({ q: query, category, warehouse: wh?.toUpperCase(), limit: limit ?? 15 })).map((r) => ({
				sku: r.sku,
				name: r.name,
				category: r.category,
				unit: r.unit,
				total: r.total,
				perWarehouse: r.perWarehouse,
				minStock: r.minStock,
				avgCostIdr: r.avgCost,
			})),
		),
	{
		name: "search_products",
		description: "Find products by name, SKU or category and show their current stock per warehouse, minimum stock and average cost (IDR).",
		schema: z.object({
			query: z.string().optional().describe("Part of a product name or SKU, e.g. 'lampu' or 'ELK-006'"),
			category: z.string().optional().describe("Category name, e.g. Elektronik"),
			warehouse,
			limit: z.number().int().min(1).max(50).optional(),
		}),
	},
);

export const getLowStock = tool(
	({ warehouse: wh, limit }) =>
		safe(async () =>
			(await gudangku.stock({ belowMin: true, warehouse: wh?.toUpperCase(), limit: limit ?? 25 })).map((r) => ({
				sku: r.sku,
				name: r.name,
				unit: r.unit,
				total: r.total,
				minStock: r.minStock,
				shortfall: r.shortfall,
				perWarehouse: r.perWarehouse,
			})),
		),
	{
		name: "get_low_stock",
		description:
			"Products whose total stock across all warehouses is below their minimum stock, most urgent first. The minimum is company-wide; perWarehouse shows where the remaining units are.",
		schema: z.object({ warehouse, limit: z.number().int().min(1).max(50).optional() }),
	},
);

export const getStockValue = tool(({ groupBy }) => safe(() => gudangku.stockValue(groupBy ?? "warehouse")), {
	name: "get_stock_value",
	description: "Total inventory value in IDR (moving-average cost), grouped by warehouse or by category.",
	schema: z.object({ groupBy: z.enum(["warehouse", "category"]).optional() }),
});

export const getMovements = tool(
	({ type, days, warehouse: wh, limit }) => safe(() => gudangku.movements({ type, days: days ?? 30, warehouse: wh?.toUpperCase(), limit: limit ?? 10 })),
	{
		name: "get_movements",
		description: "Posted stock-in or stock-out over the last N days: number of transactions, total units, and the products that moved most.",
		schema: z.object({
			type: z.enum(["in", "out"]).describe("in = goods received, out = goods issued"),
			days: z.number().int().min(1).max(365).optional(),
			warehouse,
			limit: z.number().int().min(1).max(50).optional(),
		}),
	},
);

export const getSupplierHistory = tool(({ skus }) => safe(() => gudangku.supplierHistory(skus.map((s) => s.toUpperCase()))), {
	name: "get_supplier_history",
	description: "For given SKUs: the supplier of the last goods receipt, its unit cost (IDR) and date, and the product's default cost.",
	schema: z.object({ skus: z.array(z.string()).min(1).max(50) }),
});

export const listPurchaseOrdersTool = tool(
	({ status, limit }) =>
		safe(async () =>
			(await listPurchaseOrders({ status, limit: limit ?? 10 })).map((p) => ({
				number: p.number,
				supplier: p.supplier,
				warehouse: p.warehouse,
				status: p.status,
				totalIdr: p.total,
				createdAt: p.createdAt.toISOString().slice(0, 10),
				items: p.items.map((i) => ({ sku: i.sku, name: i.name, quantity: i.quantity, received: i.receivedQuantity, unitCostIdr: i.unitCost })),
			})),
		),
	{
		name: "list_purchase_orders",
		description: "Purchase orders created through the copilot, newest first, with their items and status.",
		schema: z.object({ status: z.enum(PO_STATUSES).optional(), limit: z.number().int().min(1).max(50).optional() }),
	},
);

export const readTools = [getCatalog, searchProducts, getLowStock, getStockValue, getMovements, getSupplierHistory, listPurchaseOrdersTool];

/**
 * Action tool. The model only describes the request; the graph routes this call to the draft_po
 * node, which computes the draft in code and pauses for the user's approval. It never runs here.
 */
export const DRAFT_PO_TOOL = "draft_purchase_orders";
export const draftPurchaseOrders = tool(async () => JSON.stringify({ error: "handled by the draft_po node" }), {
	name: DRAFT_PO_TOOL,
	description:
		"Prepare purchase orders for the user to review. Without items it covers every product below minimum stock. Quantities default to refilling up to twice the minimum stock; suppliers and prices come from the last goods receipt. The user then approves, edits or rejects it on a card; nothing is ordered until they approve.",
	schema: z.object({
		items: z
			.array(z.object({ sku: z.string().describe("Product SKU, e.g. ELK-006"), quantity: z.number().int().min(1).max(10000).optional().describe("Only if the user asked for a specific quantity") }))
			.max(30)
			.optional()
			.describe("Specific products. Leave empty to cover every product below minimum stock."),
		warehouse: z.string().optional().describe("Delivery warehouse code: KDR, MLG or SBY. Defaults to SBY (main warehouse)."),
	}),
});

/**
 * Action tool, routed to the extract_invoice → match_invoice → approve_receipt → post_receipt nodes.
 * It takes no text argument on purpose: the nodes read the invoice from the user's own message, so
 * the model cannot paraphrase or alter it on the way.
 */
export const RECEIVE_INVOICE_TOOL = "receive_invoice";
export const receiveInvoiceTool = tool(async () => JSON.stringify({ error: "handled by the invoice nodes" }), {
	name: RECEIVE_INVOICE_TOOL,
	description:
		"Process the supplier invoice the user pasted in their latest message: extract it, match it to its purchase order, flag differences, and show the user a goods-receipt card. Stock is only booked into Gudangku after the user approves the card.",
	schema: z.object({}),
});

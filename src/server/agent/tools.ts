import "server-only";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { gudangku, GudangkuError } from "../gudangku";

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

export const readTools = [getCatalog, searchProducts, getLowStock, getStockValue, getMovements, getSupplierHistory];

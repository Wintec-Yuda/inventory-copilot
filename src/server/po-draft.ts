/** Pure purchase-order maths, shared by the server and tests. */

export const MAX_QUANTITY = 10_000;

export type PoLine = { sku: string; name: string; unit: string; stock: number; minStock: number; quantity: number; unitCost: number };
export type PoGroup = { supplier: string; lines: PoLine[]; total: number };
export type PoDraft = { warehouse: string; groups: PoGroup[]; skipped: { sku: string; name?: string; reason: "no_supplier" | "stock_ok" | "unknown_sku" }[]; total: number };

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Refill up to twice the company-wide minimum, the rule from DESIGN.md. */
export const suggestedQuantity = (row: { total: number; minStock: number }) => Math.max(2 * row.minStock - row.total, 0);

export function totals(groups: PoGroup[]) {
	for (const g of groups) g.total = round2(g.lines.reduce((s, l) => s + l.quantity * l.unitCost, 0));
	return round2(groups.reduce((s, g) => s + g.total, 0));
}

/**
 * The user's edits from the approval card. Only quantities can change (0 removes a line); prices,
 * suppliers and products always stay as computed.
 */
export function applyEdits(draft: PoDraft, quantities: Record<string, number> | undefined): PoDraft {
	if (!quantities) return draft;
	const groups = draft.groups
		.map((g) => ({
			...g,
			lines: g.lines
				.map((l) => {
					const q = quantities[`${g.supplier}|${l.sku}`];
					if (q === undefined || !Number.isFinite(q)) return l;
					return { ...l, quantity: Math.min(Math.max(Math.round(q), 0), MAX_QUANTITY) };
				})
				.filter((l) => l.quantity > 0),
		}))
		.filter((g) => g.lines.length > 0);
	return { ...draft, groups, total: totals(groups) };
}


/**
 * Matching a supplier invoice to its purchase order. Pure code, no model: the model only extracts
 * the invoice into fields; every comparison and every flag below is computed here.
 */

export type ExtractedInvoice = {
	supplier: string;
	invoiceNumber: string;
	invoiceDate?: string;
	poNumber?: string;
	lines: { description: string; sku?: string; quantity: number; unitPrice: number }[];
	total?: number;
};

export type PoForMatch = {
	id: string;
	number: string;
	supplier: string;
	warehouse: string;
	items: { sku: string; name: string; unit: string; quantity: number; receivedQuantity: number; unitCost: number }[];
};

export type LineFlag = "price_up" | "price_down" | "qty_over" | "qty_short" | "already_received" | "unknown_item";

export type MatchLine = {
	description: string;
	/** null when the line matches nothing on the PO */
	sku: string | null;
	name?: string;
	unit?: string;
	ordered?: number;
	remaining?: number;
	invoiced: number;
	poPrice?: number;
	invoicePrice: number;
	/** Quantity to book into stock; the user can lower it on the card. */
	receive: number;
	flags: LineFlag[];
};

export type InvoiceMatch = {
	po: { id: string; number: string; supplier: string; warehouse: string };
	lines: MatchLine[];
	/** PO items that this invoice does not mention and are still open */
	notInvoiced: { sku: string; name: string; remaining: number }[];
	/** Stated invoice total vs the sum of its lines, when they disagree by more than Rp 1 */
	totalMismatch?: { stated: number; computed: number };
	supplierMismatch: boolean;
};

/** Price differences under half a percent are rounding, not a price change. */
const PRICE_TOLERANCE = 0.005;

export const normalize = (s: string) =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();

/** "PT Nusantara Kemas" and "PT. NUSANTARA KEMAS" are the same supplier; legal forms are ignored. */
export function sameSupplier(a: string, b: string) {
	const strip = (s: string) =>
		normalize(s)
			.split(" ")
			.filter((w) => !["pt", "cv", "ud", "tbk"].includes(w))
			.join(" ");
	return strip(a) === strip(b);
}

export function matchInvoice(inv: ExtractedInvoice, po: PoForMatch): InvoiceMatch {
	const used = new Set<string>();
	const lines: MatchLine[] = inv.lines.map((l) => {
		const sku = l.sku?.trim().toUpperCase();
		const desc = normalize(l.description);
		const item =
			po.items.find((i) => !used.has(i.sku) && sku && i.sku === sku) ??
			po.items.find((i) => !used.has(i.sku) && (desc.includes(normalize(i.name)) || desc.includes(normalize(i.sku))));

		if (!item) return { description: l.description, sku: null, invoiced: l.quantity, invoicePrice: l.unitPrice, receive: 0, flags: ["unknown_item"] };

		used.add(item.sku);
		const remaining = Math.max(item.quantity - item.receivedQuantity, 0);
		const flags: LineFlag[] = [];
		const diff = (l.unitPrice - item.unitCost) / (item.unitCost || 1);
		if (diff > PRICE_TOLERANCE) flags.push("price_up");
		if (diff < -PRICE_TOLERANCE) flags.push("price_down");
		if (remaining === 0) flags.push("already_received");
		else if (l.quantity > remaining) flags.push("qty_over");
		else if (l.quantity < remaining) flags.push("qty_short");

		return {
			description: l.description,
			sku: item.sku,
			name: item.name,
			unit: item.unit,
			ordered: item.quantity,
			remaining,
			invoiced: l.quantity,
			poPrice: item.unitCost,
			invoicePrice: l.unitPrice,
			receive: Math.max(Math.min(l.quantity, remaining), 0),
			flags,
		};
	});

	const computed = Math.round(inv.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0) * 100) / 100;
	return {
		po: { id: po.id, number: po.number, supplier: po.supplier, warehouse: po.warehouse },
		lines,
		notInvoiced: po.items
			.filter((i) => !used.has(i.sku) && i.quantity > i.receivedQuantity)
			.map((i) => ({ sku: i.sku, name: i.name, remaining: i.quantity - i.receivedQuantity })),
		totalMismatch: inv.total !== undefined && Math.abs(inv.total - computed) > 1 ? { stated: inv.total, computed } : undefined,
		supplierMismatch: !sameSupplier(inv.supplier, po.supplier),
	};
}

/** The user's edits from the receipt card: quantities only, never above what is still open on the PO. */
export function applyReceiptEdits(match: InvoiceMatch, quantities: Record<string, number> | undefined): InvoiceMatch {
	if (!quantities) return match;
	return {
		...match,
		lines: match.lines.map((l) => {
			if (!l.sku || quantities[l.sku] === undefined || !Number.isFinite(quantities[l.sku])) return l;
			return { ...l, receive: Math.min(Math.max(Math.round(quantities[l.sku]), 0), l.remaining ?? 0) };
		}),
	};
}

/** Lines that will be booked into stock, at the invoice price (what the company actually pays). */
export const receiptLines = (match: InvoiceMatch) =>
	match.lines.filter((l) => l.sku && l.receive > 0).map((l) => ({ sku: l.sku!, quantity: l.receive, unitCost: l.invoicePrice }));

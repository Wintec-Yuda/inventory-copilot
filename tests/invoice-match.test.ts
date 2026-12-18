import { describe, expect, it } from "vitest";
import { applyReceiptEdits, matchInvoice, receiptLines, sameSupplier, type PoForMatch } from "@/server/invoice-match";

const po: PoForMatch = {
	id: "po1",
	number: "PO-2026-00008",
	supplier: "UD Teknik Mandiri",
	warehouse: "SBY",
	items: [
		{ sku: "SKC-005", name: "Bearing 6203", unit: "pcs", quantity: 40, receivedQuantity: 0, unitCost: 31000 },
		{ sku: "SKC-003", name: "Busi", unit: "pcs", quantity: 30, receivedQuantity: 0, unitCost: 22100 },
		{ sku: "SKC-001", name: "Filter Oli", unit: "pcs", quantity: 10, receivedQuantity: 4, unitCost: 15000 },
	],
};

describe("sameSupplier", () => {
	it("ignores case, punctuation and legal forms", () => {
		expect(sameSupplier("UD TEKNIK MANDIRI", "UD Teknik Mandiri")).toBe(true);
		expect(sameSupplier("PT. Nusantara Kemas", "Nusantara Kemas")).toBe(true);
		expect(sameSupplier("CV Cahaya Elektrik", "UD Teknik Mandiri")).toBe(false);
	});
});

describe("matchInvoice", () => {
	const m = matchInvoice(
		{
			supplier: "UD TEKNIK MANDIRI",
			invoiceNumber: "INV/TM/2026/00008",
			lines: [
				{ description: "Bearing 6203", quantity: 30, unitPrice: 31000 },
				{ description: "BUSI (SKC-003)", sku: "skc-003", quantity: 30, unitPrice: 23900 },
				{ description: "Oli Mesin SAE 40 1L", quantity: 6, unitPrice: 48000 },
			],
			total: 2_000_000,
		},
		po,
	);

	it("matches by SKU or by name and flags every difference in code", () => {
		expect(m.lines.map((l) => [l.sku, l.flags])).toEqual([
			["SKC-005", ["qty_short"]],
			["SKC-003", ["price_up"]],
			[null, ["unknown_item"]],
		]);
		expect(m.supplierMismatch).toBe(false);
	});

	it("lists PO items still open and not on the invoice, and checks the stated total", () => {
		expect(m.notInvoiced).toEqual([{ sku: "SKC-001", name: "Filter Oli", remaining: 6 }]);
		expect(m.totalMismatch).toEqual({ stated: 2_000_000, computed: 30 * 31000 + 30 * 23900 + 6 * 48000 });
	});

	it("never books unknown items, and books at the invoice price", () => {
		expect(receiptLines(m)).toEqual([
			{ sku: "SKC-005", quantity: 30, unitCost: 31000 },
			{ sku: "SKC-003", quantity: 30, unitCost: 23900 },
		]);
	});

	it("caps received quantities at what is still open on the PO", () => {
		const over = matchInvoice({ supplier: "UD Teknik Mandiri", invoiceNumber: "X", lines: [{ description: "Filter Oli", quantity: 9, unitPrice: 15000 }] }, po);
		expect(over.lines[0]).toMatchObject({ remaining: 6, receive: 6, flags: ["qty_over"] });
		expect(applyReceiptEdits(over, { "SKC-001": 50 }).lines[0].receive).toBe(6);
		expect(applyReceiptEdits(over, { "SKC-001": 2 }).lines[0].receive).toBe(2);
	});

	it("flags an invoice from another supplier", () => {
		expect(matchInvoice({ supplier: "CV Cahaya Elektrik", invoiceNumber: "Y", lines: [] }, po).supplierMismatch).toBe(true);
	});
});

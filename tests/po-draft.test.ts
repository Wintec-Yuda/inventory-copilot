import { describe, expect, it } from "vitest";
import { applyEdits, suggestedQuantity, type PoDraft } from "@/server/po-draft";

const draft: PoDraft = {
	warehouse: "SBY",
	groups: [
		{
			supplier: "CV Cahaya Elektrik",
			lines: [
				{ sku: "ELK-004", name: "Flashdisk 32GB", unit: "pcs", stock: 0, minStock: 30, quantity: 60, unitCost: 56000 },
				{ sku: "ELK-006", name: "Lampu LED 12W", unit: "pcs", stock: 10, minStock: 40, quantity: 70, unitCost: 26900 },
			],
			total: 5_243_000,
		},
		{ supplier: "PT Pangan Jaya", lines: [{ sku: "MNM-005", name: "Biskuit Kaleng", unit: "kaleng", stock: 9, minStock: 15, quantity: 21, unitCost: 66100 }], total: 1_388_100 },
	],
	skipped: [],
	total: 6_631_100,
};

describe("suggestedQuantity", () => {
	it("refills up to twice the minimum and never goes negative", () => {
		expect(suggestedQuantity({ total: 0, minStock: 30 })).toBe(60);
		expect(suggestedQuantity({ total: 9, minStock: 15 })).toBe(21);
		expect(suggestedQuantity({ total: 100, minStock: 15 })).toBe(0);
	});
});

describe("applyEdits", () => {
	it("keeps the draft when nothing changed", () => {
		expect(applyEdits(draft, undefined)).toBe(draft);
	});

	it("changes quantities, drops zero lines and empty suppliers, and recomputes totals", () => {
		const out = applyEdits(draft, { "CV Cahaya Elektrik|ELK-004": 50, "PT Pangan Jaya|MNM-005": 0 });
		expect(out.groups).toHaveLength(1);
		expect(out.groups[0].lines.map((l) => [l.sku, l.quantity])).toEqual([
			["ELK-004", 50],
			["ELK-006", 70],
		]);
		expect(out.groups[0].total).toBe(50 * 56000 + 70 * 26900);
		expect(out.total).toBe(out.groups[0].total);
	});

	it("ignores unknown lines and clamps quantities; prices never change", () => {
		const out = applyEdits(draft, { "Evil Corp|ELK-004": 5, "CV Cahaya Elektrik|ELK-006": 999_999, "CV Cahaya Elektrik|ELK-004": -3 });
		const lines = out.groups[0].lines;
		expect(lines.map((l) => [l.sku, l.quantity, l.unitCost])).toEqual([["ELK-006", 10_000, 26900]]);
		expect(out.groups[1].supplier).toBe("PT Pangan Jaya");
	});
});

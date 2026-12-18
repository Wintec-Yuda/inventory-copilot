import "server-only";
import { and, desc, eq, like } from "drizzle-orm";
import { db } from "./db";
import { purchaseOrderItems, purchaseOrders } from "./db/schema";
import { gudangku } from "./gudangku";
import { totals } from "./po-draft";
import { savePurchaseOrders } from "./purchase-orders";

/**
 * Three sample invoices so a visitor can try the receiving flow without writing one:
 * a perfect match, a price increase, and a short delivery with an item that was never ordered.
 * Each needs an open PO; if the last one was already used, a fresh PO is created on the fly.
 */

const MANAGER = "00000000-0000-4000-8000-000000000002";

type Template = {
	supplier: string;
	code: string;
	address: string;
	items: { sku: string; quantity: number }[];
	/** How the invoice differs from the PO */
	invoice: (lines: PoLine[]) => { description: string; quantity: number; unitPrice: number }[];
	withSku: boolean;
};
type PoLine = { sku: string; name: string; unit: string; quantity: number; unitCost: number };

export const SAMPLE_IDS = ["match", "price", "short"] as const;
export type SampleId = (typeof SAMPLE_IDS)[number];

const TEMPLATES: Record<SampleId, Template> = {
	match: {
		supplier: "CV Cahaya Elektrik",
		code: "CE",
		address: "Jl. Genteng Kali No. 18, Surabaya",
		items: [
			{ sku: "ELK-006", quantity: 50 },
			{ sku: "ELK-004", quantity: 30 },
		],
		invoice: (lines) => lines.map((l) => ({ description: `${l.name} (${l.sku})`, quantity: l.quantity, unitPrice: l.unitCost })),
		withSku: true,
	},
	price: {
		supplier: "PT Nusantara Kemas",
		code: "NK",
		address: "Kawasan Industri Rungkut Blok C-7, Surabaya",
		items: [
			{ sku: "KMS-002", quantity: 20 },
			{ sku: "KMS-003", quantity: 40 },
		],
		// Bubble wrap went up about 8% since the order
		invoice: (lines) =>
			lines.map((l, i) => ({ description: `${l.name} (${l.sku})`, quantity: l.quantity, unitPrice: i === 0 ? Math.round((l.unitCost * 1.08) / 100) * 100 : l.unitCost })),
		withSku: true,
	},
	short: {
		supplier: "UD Teknik Mandiri",
		code: "TM",
		address: "Jl. Soekarno-Hatta No. 77, Malang",
		items: [
			{ sku: "SKC-005", quantity: 40 },
			{ sku: "SKC-003", quantity: 30 },
		],
		// Only 30 of 40 bearings, and an oil that was never ordered; no SKU codes on this one
		invoice: (lines) => [
			{ description: lines[0].name, quantity: lines[0].quantity - 10, unitPrice: lines[0].unitCost },
			{ description: lines[1].name, quantity: lines[1].quantity, unitPrice: lines[1].unitCost },
			{ description: "Oli Mesin SAE 40 1L", quantity: 6, unitPrice: 48000 },
		],
		withSku: false,
	},
};

async function openSamplePo(id: SampleId) {
	const [po] = await db
		.select({ id: purchaseOrders.id, number: purchaseOrders.number })
		.from(purchaseOrders)
		.where(and(like(purchaseOrders.draftRef, `sample-${id}-%`), eq(purchaseOrders.status, "sent")))
		.orderBy(desc(purchaseOrders.createdAt))
		.limit(1);
	return po ?? null;
}

async function createSamplePo(id: SampleId) {
	const tpl = TEMPLATES[id];
	const [stock, history] = await Promise.all([
		Promise.all(tpl.items.map((i) => gudangku.stock({ q: i.sku, limit: 5 }))),
		gudangku.supplierHistory(tpl.items.map((i) => i.sku)),
	]);
	const lines = tpl.items.map((it, i) => {
		const row = stock[i].find((r) => r.sku === it.sku);
		const h = history.find((x) => x.sku === it.sku);
		if (!row || !h) throw new Error(`Sample product ${it.sku} not found in Gudangku`);
		return { sku: it.sku, name: row.name, unit: row.unit, stock: row.total, minStock: row.minStock, quantity: it.quantity, unitCost: h.lastUnitCost ?? h.defaultCost };
	});
	const groups = [{ supplier: tpl.supplier, lines, total: 0 }];
	const total = totals(groups);
	const [saved] = await savePurchaseOrders({ warehouse: "SBY", groups, skipped: [], total }, MANAGER, null, `sample-${id}-${Date.now()}`);
	return { id: saved.id, number: saved.number };
}

const idr = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n)}`;

/** The sample invoice as plain text, referring to an open PO (created if needed). */
export async function sampleInvoice(id: SampleId) {
	const tpl = TEMPLATES[id];
	const po = (await openSamplePo(id)) ?? (await createSamplePo(id));
	const items = await db
		.select({ sku: purchaseOrderItems.sku, name: purchaseOrderItems.name, unit: purchaseOrderItems.unit, quantity: purchaseOrderItems.quantity, unitCost: purchaseOrderItems.unitCost })
		.from(purchaseOrderItems)
		.where(eq(purchaseOrderItems.purchaseOrderId, po.id));
	const ordered = tpl.items.map((i) => items.find((x) => x.sku === i.sku)!);
	const lines = tpl.invoice(ordered);
	const total = lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
	const date = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "long" }).format(new Date());
	const seq = po.number.split("-").pop();

	const rows = lines.map((l, i) => {
		const unit = ordered.find((o) => l.description.includes(o.name))?.unit ?? "pcs";
		return `${i + 1}. ${l.description}\n   ${l.quantity} ${unit} x ${idr(l.unitPrice)} = ${idr(l.quantity * l.unitPrice)}`;
	});

	return [
		tpl.supplier.toUpperCase(),
		tpl.address,
		"",
		"FAKTUR / INVOICE",
		`No. Invoice : INV/${tpl.code}/${new Date().getFullYear()}/${seq}`,
		`Tanggal     : ${date}`,
		`Ref. PO     : ${po.number}`,
		"Kepada      : Gudangku — Gudang Utama Surabaya (SBY)",
		"",
		...rows,
		"",
		`TOTAL       : ${idr(total)}`,
		"Pembayaran  : transfer 30 hari setelah tanggal invoice",
	].join("\n");
}

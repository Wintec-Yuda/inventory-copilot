import "server-only";

/** Thin client for Gudangku's /api/agent/* routes. The copilot never talks to Gudangku's tables. */

export class GudangkuError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
	}
}

function config() {
	const base = process.env.GUDANGKU_API_URL;
	const token = process.env.COPILOT_API_TOKEN;
	if (!base || !token) throw new Error("GUDANGKU_API_URL and COPILOT_API_TOKEN must be set");
	return { base: base.replace(/\/$/, ""), token };
}

export const gudangkuUrl = (path: string) => `${(process.env.GUDANGKU_API_URL ?? "").replace(/\/$/, "")}${path}`;

async function call<T>(path: string, init: RequestInit & { actingUser?: string } = {}): Promise<T> {
	const { base, token } = config();
	const res = await fetch(`${base}/api/agent${path}`, {
		...init,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
			...(init.actingUser && { "x-acting-user": init.actingUser }),
		},
		signal: AbortSignal.timeout(15_000),
		cache: "no-store",
	});
	const body = await res.json().catch(() => ({}));
	if (!res.ok) throw new GudangkuError(body.error ?? `Gudangku answered ${res.status}`, res.status);
	return body as T;
}

const qs = (params: Record<string, string | number | boolean | undefined>) => {
	const p = new URLSearchParams();
	for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== false) p.set(k, String(v === true ? 1 : v));
	const s = p.toString();
	return s ? `?${s}` : "";
};

export type StockRow = {
	sku: string;
	name: string;
	category: string;
	unit: string;
	minStock: number;
	total: number;
	inWarehouse?: number;
	perWarehouse: Record<string, number>;
	avgCost: number | null;
	shortfall: number;
};

export const gudangku = {
	catalog: () =>
		call<{ warehouses: { code: string; name: string }[]; suppliers: { name: string; contact: string | null }[]; categories: { name: string; products: number }[] }>(
			"/catalog",
		),
	stock: (f: { q?: string; warehouse?: string; category?: string; belowMin?: boolean; limit?: number }) => call<StockRow[]>(`/stock${qs(f)}`),
	stockValue: (groupBy: "warehouse" | "category") =>
		call<{ total: number; groups: { group: string; value: number; units: number; products: number }[] }>(`/stock-value${qs({ groupBy })}`),
	movements: (f: { type: "in" | "out"; days?: number; warehouse?: string; limit?: number }) =>
		call<{ type: string; days: number; transactions: number; units: number; top: { sku: string; name: string; unit: string; units: number }[] }>(`/movements${qs(f)}`),
	supplierHistory: (skus: string[]) =>
		call<{ sku: string; name: string; unit: string; lastSupplier: string | null; lastUnitCost: number | null; lastReceipt: string | null; lastDate: string | null; defaultCost: number }[]>(
			`/supplier-history${qs({ skus: skus.join(",") })}`,
		),
	receive: (actingUser: string, body: { reference: string; warehouse: string; supplier: string; note?: string; lines: { sku: string; quantity: number; unitCost: number }[] }) =>
		call<{ id: string; number: string; status: string; url: string; duplicate?: boolean }>("/receipts", { method: "POST", body: JSON.stringify(body), actingUser }),
};

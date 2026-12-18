import type { Metadata } from "next";
import { getI18n } from "@/i18n/server";
import { DEMO_USERS } from "@/lib/demo-users";
import { listPurchaseOrders } from "@/server/purchase-orders";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
	const { t } = await getI18n();
	return { title: t.nav.purchaseOrders };
}

const STATUS_STYLE: Record<string, string> = {
	sent: "bg-sky-50 text-sky-700",
	partially_received: "bg-amber-50 text-amber-700",
	received: "bg-emerald-50 text-emerald-700",
	cancelled: "bg-muted text-muted-foreground",
};

export default async function PurchaseOrdersPage() {
	const [{ t, f }, pos] = await Promise.all([getI18n(), listPurchaseOrders({ limit: 50 })]);
	const L = t.poList;

	return (
		<div className="min-h-0 flex-1 overflow-y-auto">
			<div className="mx-auto max-w-4xl px-4 py-6">
				<h1 className="text-xl font-semibold tracking-tight">{t.nav.purchaseOrders}</h1>
				<p className="mt-1 text-sm text-muted-foreground">{L.lead}</p>

				{pos.length === 0 ? (
					<p className="mt-8 rounded-xl border border-dashed bg-background p-8 text-center text-sm text-muted-foreground">{L.empty}</p>
				) : (
					<div className="mt-5 space-y-3">
						{pos.map((po) => (
							<details key={po.id} id={po.number} className="group scroll-mt-4 rounded-xl border bg-background target:ring-2 target:ring-emerald-300">
								<summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
									<span className="font-mono font-medium">{po.number}</span>
									<span className="flex-1">{po.supplier}</span>
									<span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[po.status]}`}>{L.status[po.status]}</span>
									<span className="w-32 text-right font-medium tabular-nums">{f.idr(po.total)}</span>
								</summary>
								<div className="border-t px-4 py-3">
									<p className="mb-2 text-xs text-muted-foreground">
										{L.meta(po.warehouse, DEMO_USERS.find((u) => u.id === po.createdBy)?.name ?? "—", f.dateTime(po.createdAt))}
									</p>
									<table className="w-full text-xs">
										<thead className="text-muted-foreground">
											<tr>
												<th className="py-1 text-left font-normal">{t.chat.po.product}</th>
												<th className="py-1 text-right font-normal">{t.chat.po.qty}</th>
												<th className="py-1 text-right font-normal">{L.received}</th>
												<th className="py-1 text-right font-normal">{t.chat.po.price}</th>
												<th className="py-1 text-right font-normal">{t.chat.po.subtotal}</th>
											</tr>
										</thead>
										<tbody className="tabular-nums">
											{po.items.map((i) => (
												<tr key={i.sku}>
													<td className="py-1">
														{i.name} <span className="font-mono text-muted-foreground">{i.sku}</span>
													</td>
													<td className="py-1 text-right">
														{f.number(i.quantity)} {i.unit}
													</td>
													<td className="py-1 text-right">{f.number(i.receivedQuantity)}</td>
													<td className="py-1 text-right">{f.idr(i.unitCost)}</td>
													<td className="py-1 text-right">{f.idr(i.quantity * i.unitCost)}</td>
												</tr>
											))}
										</tbody>
									</table>
								</div>
							</details>
						))}
					</div>
				)}
			</div>
		</div>
	);
}

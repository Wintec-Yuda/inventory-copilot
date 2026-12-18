"use client";

import { Check, ClipboardList, Loader2, Truck, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import type { UiPoCard } from "@/server/agent/messages";

export type PoDecision = { action: "approve"; quantities?: Record<string, number> } | { action: "reject" };

const key = (supplier: string, sku: string) => `${supplier}|${sku}`;

/**
 * The approval step of the PO flow. Only quantities are editable; the server re-applies them to its
 * own copy of the draft, so nothing else on this card can be tampered with.
 */
export function PoCard({ card, busy, onDecide }: { card: UiPoCard; busy: boolean; onDecide: (d: PoDecision) => void }) {
	const { t, f } = useI18n();
	const P = t.chat.po;
	const pending = card.status === "pending";
	const [qty, setQty] = useState<Record<string, number>>(() =>
		Object.fromEntries(card.draft.groups.flatMap((g) => g.lines.map((l) => [key(g.supplier, l.sku), l.quantity]))),
	);

	const groups = useMemo(
		() =>
			card.draft.groups.map((g) => {
				const lines = g.lines.map((l) => ({ ...l, quantity: pending ? (qty[key(g.supplier, l.sku)] ?? l.quantity) : l.quantity }));
				return { ...g, lines, total: lines.reduce((s, l) => s + l.quantity * l.unitCost, 0) };
			}),
		[card.draft.groups, qty, pending],
	);
	const grandTotal = groups.reduce((s, g) => s + g.total, 0);
	const activeGroups = groups.filter((g) => g.lines.some((l) => l.quantity > 0)).length;
	const savedBySupplier = new Map(card.saved?.map((s) => [s.supplier, s]) ?? []);

	function approve() {
		const changed = Object.fromEntries(
			card.draft.groups.flatMap((g) =>
				g.lines.filter((l) => qty[key(g.supplier, l.sku)] !== l.quantity).map((l) => [key(g.supplier, l.sku), qty[key(g.supplier, l.sku)] ?? 0]),
			),
		);
		onDecide({ action: "approve", quantities: Object.keys(changed).length ? changed : undefined });
	}

	return (
		<div
			className={cn(
				"overflow-hidden rounded-2xl border bg-background",
				pending && "border-emerald-300 shadow-sm ring-4 ring-emerald-50",
				card.status === "rejected" && "opacity-70",
			)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
				<div className="flex items-center gap-2 text-sm font-medium">
					<ClipboardList className="size-4 text-emerald-700" />
					{P.title}
					<span className="font-normal text-muted-foreground">· {P.orders(card.draft.groups.length)}</span>
				</div>
				<div className="flex items-center gap-3 text-xs text-muted-foreground">
					<span className="inline-flex items-center gap-1">
						<Truck className="size-3.5" /> {P.deliverTo} <b className="font-medium text-foreground">{card.draft.warehouse}</b>
					</span>
					{card.status === "approved" && (
						<span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
							<Check className="size-3" /> {P.approved}
						</span>
					)}
					{card.status === "rejected" && (
						<span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium">
							<X className="size-3" /> {P.rejected}
						</span>
					)}
				</div>
			</div>

			<div className="divide-y">
				{groups.map((g) => {
					const saved = savedBySupplier.get(g.supplier);
					return (
						<div key={g.supplier} className="px-4 py-3">
							<div className="mb-2 flex items-center justify-between gap-2 text-sm">
								<span className="font-medium">{g.supplier}</span>
								{saved && (
									<Link href={`/purchase-orders#${saved.number}`} className="font-mono text-xs text-emerald-700 hover:underline">
										{saved.number}
									</Link>
								)}
							</div>
							<div className="overflow-x-auto">
								<table className="w-full min-w-[520px] text-xs">
									<thead className="text-muted-foreground">
										<tr>
											<th className="py-1 text-left font-normal">{P.product}</th>
											<th className="py-1 text-right font-normal">{P.stock}</th>
											<th className="py-1 text-right font-normal">{P.qty}</th>
											<th className="py-1 text-right font-normal">{P.price}</th>
											<th className="py-1 text-right font-normal">{P.subtotal}</th>
										</tr>
									</thead>
									<tbody className="tabular-nums">
										{g.lines.map((l) => (
											<tr key={l.sku} className={cn(l.quantity === 0 && "text-muted-foreground line-through")}>
												<td className="py-1.5 pr-2">
													{l.name} <span className="font-mono text-muted-foreground">{l.sku}</span>
												</td>
												<td className="py-1.5 text-right text-muted-foreground">
													{f.number(l.stock)} / {f.number(l.minStock)}
												</td>
												<td className="py-1.5 text-right">
													{pending ? (
														<input
															type="number"
															min={0}
															max={10000}
															value={l.quantity}
															disabled={busy}
															aria-label={`${P.qty} ${l.sku}`}
															onChange={(e) => {
																const v = Math.min(Math.max(Math.round(Number(e.target.value) || 0), 0), 10000);
																setQty((q) => ({ ...q, [key(g.supplier, l.sku)]: v }));
															}}
															className="w-20 rounded-md border px-2 py-1 text-right outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
														/>
													) : (
														f.number(l.quantity)
													)}{" "}
													<span className="text-muted-foreground">{l.unit}</span>
												</td>
												<td className="py-1.5 text-right">{f.idr(l.unitCost)}</td>
												<td className="py-1.5 text-right">{f.idr(l.quantity * l.unitCost)}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
							{g.lines.length > 1 && (
								<p className="mt-1 text-right text-xs text-muted-foreground">
									{P.total} <span className="font-medium text-foreground tabular-nums">{f.idr(g.total)}</span>
								</p>
							)}
						</div>
					);
				})}
			</div>

			{card.draft.skipped.length > 0 && (
				<p className="border-t px-4 py-2 text-xs text-muted-foreground">
					{P.skipped}:{" "}
					{card.draft.skipped.map((s, i) => (
						<span key={s.sku}>
							{i > 0 && ", "}
							{s.name ?? s.sku} <span className="font-mono">({s.sku})</span> — {P.skipReasons[s.reason]}
						</span>
					))}
				</p>
			)}

			<div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-4 py-3">
				<p className="text-sm">
					{P.grandTotal} <span className="font-semibold tabular-nums">{f.idr(grandTotal)}</span>
				</p>
				{pending ? (
					<div className="flex items-center gap-2">
						<button
							type="button"
							disabled={busy}
							onClick={() => onDecide({ action: "reject" })}
							className="rounded-lg border bg-background px-3 py-1.5 text-sm transition hover:bg-muted disabled:opacity-50"
						>
							{P.reject}
						</button>
						<button
							type="button"
							disabled={busy || activeGroups === 0}
							onClick={approve}
							className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
						>
							{busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
							{busy ? P.submitting : P.approve(activeGroups)}
						</button>
					</div>
				) : (
					card.status === "approved" && (
						<Link href="/purchase-orders" className="text-sm text-emerald-700 hover:underline">
							{P.viewAll} →
						</Link>
					)
				)}
			</div>
			{pending && <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">{P.editHint}</p>}
		</div>
	);
}

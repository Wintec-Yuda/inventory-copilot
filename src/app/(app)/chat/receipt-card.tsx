"use client";

import { ArrowRight, Check, ExternalLink, FileText, Loader2, TriangleAlert, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import type { UiReceiptCard } from "@/server/agent/messages";
import type { LineFlag } from "@/server/invoice-match";
import type { PoDecision } from "./po-card";

const FLAG_STYLE: Record<LineFlag, string> = {
	price_up: "bg-red-50 text-red-700 border-red-200",
	price_down: "bg-sky-50 text-sky-700 border-sky-200",
	qty_over: "bg-amber-50 text-amber-800 border-amber-200",
	qty_short: "bg-amber-50 text-amber-800 border-amber-200",
	already_received: "bg-muted text-muted-foreground",
	unknown_item: "bg-red-50 text-red-700 border-red-200",
};

/**
 * Goods-receipt card for a supplier invoice. Every flag comes from the server's matching code; the
 * only input is the received quantity per line, which the server clamps to what is still open.
 */
export function ReceiptCard({
	card,
	busy,
	gudangkuUrl,
	onDecide,
}: {
	card: UiReceiptCard;
	busy: boolean;
	gudangkuUrl: string;
	onDecide: (d: PoDecision) => void;
}) {
	const { t, f } = useI18n();
	const R = t.chat.receipt;
	const pending = card.status === "pending";
	const { match, invoice } = card;
	const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(match.lines.filter((l) => l.sku).map((l) => [l.sku!, l.receive])));

	const lines = useMemo(() => match.lines.map((l) => (l.sku && pending ? { ...l, receive: qty[l.sku] ?? l.receive } : l)), [match.lines, qty, pending]);
	const value = lines.reduce((s, l) => s + (l.sku ? l.receive * l.invoicePrice : 0), 0);
	const units = lines.reduce((s, l) => s + (l.sku ? l.receive : 0), 0);
	const flagged = lines.some((l) => l.flags.length) || match.notInvoiced.length > 0 || Boolean(match.totalMismatch);

	function approve() {
		const changed = Object.fromEntries(match.lines.filter((l) => l.sku && qty[l.sku] !== l.receive).map((l) => [l.sku!, qty[l.sku!]]));
		onDecide({ action: "approve", quantities: Object.keys(changed).length ? changed : undefined });
	}

	return (
		<div
			className={cn(
				"overflow-hidden rounded-2xl border bg-background",
				pending && (flagged ? "border-amber-300 ring-4 ring-amber-50" : "border-emerald-300 ring-4 ring-emerald-50"),
				card.status === "rejected" && "opacity-70",
			)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
				<div className="flex min-w-0 items-center gap-2 text-sm">
					<FileText className="size-4 shrink-0 text-emerald-700" />
					<span className="font-medium">{R.title}</span>
					<span className="truncate text-muted-foreground">
						· {match.po.supplier} · {R.invoice} <span className="font-mono">{invoice.invoiceNumber}</span> → {R.po}{" "}
						<span className="font-mono">{match.po.number}</span>
					</span>
				</div>
				<div className="flex items-center gap-2 text-xs text-muted-foreground">
					<span>
						{R.deliverTo} <b className="font-medium text-foreground">{match.po.warehouse}</b>
					</span>
					{card.status === "received" && (
						<span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
							<Check className="size-3" /> {R.received}
						</span>
					)}
					{card.status === "rejected" && (
						<span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium">
							<X className="size-3" /> {R.rejected}
						</span>
					)}
					{card.status === "failed" && (
						<span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700">
							<TriangleAlert className="size-3" /> {R.failed}
						</span>
					)}
				</div>
			</div>

			<div className="overflow-x-auto px-4 py-3">
				<table className="w-full min-w-[600px] text-xs">
					<thead className="text-muted-foreground">
						<tr>
							<th className="py-1 text-left font-normal">{R.item}</th>
							<th className="py-1 text-right font-normal">{R.ordered}</th>
							<th className="py-1 text-right font-normal">{R.invoiced}</th>
							<th className="py-1 text-right font-normal">{R.receive}</th>
							<th className="py-1 text-right font-normal">{R.price}</th>
						</tr>
					</thead>
					<tbody className="tabular-nums">
						{lines.map((l, i) => (
							<tr key={`${l.description}-${i}`} className="align-top">
								<td className="py-1.5 pr-2">
									<div>{l.name ?? l.description}</div>
									<div className="text-muted-foreground">{l.sku ? <span className="font-mono">{l.sku}</span> : <span className="italic">“{l.description}”</span>}</div>
									{l.flags.length > 0 && (
										<div className="mt-1 flex flex-wrap gap-1">
											{l.flags.map((fl) => (
												<span key={fl} className={cn("rounded-full border px-1.5 py-px text-[10px] font-medium", FLAG_STYLE[fl])}>
													{R.flags[fl]}
												</span>
											))}
										</div>
									)}
								</td>
								<td className="py-1.5 text-right text-muted-foreground">{l.sku ? `${f.number(l.ordered!)} / ${f.number(l.remaining!)}` : "—"}</td>
								<td className="py-1.5 text-right">{f.number(l.invoiced)}</td>
								<td className="py-1.5 text-right">
									{l.sku && pending ? (
										<input
											type="number"
											min={0}
											max={l.remaining}
											value={l.receive}
											disabled={busy}
											aria-label={`${R.receive} ${l.sku}`}
											onChange={(e) => {
												const v = Math.min(Math.max(Math.round(Number(e.target.value) || 0), 0), l.remaining ?? 0);
												setQty((q) => ({ ...q, [l.sku!]: v }));
											}}
											className="w-16 rounded-md border px-2 py-1 text-right outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
										/>
									) : (
										<span className={cn(!l.sku && "text-muted-foreground")}>{f.number(l.receive)}</span>
									)}{" "}
									{l.unit && <span className="text-muted-foreground">{l.unit}</span>}
								</td>
								<td className="py-1.5 text-right whitespace-nowrap">
									{l.poPrice !== undefined && l.poPrice !== l.invoicePrice ? (
										<>
											<span className="text-muted-foreground line-through">{f.idr(l.poPrice)}</span>
											<ArrowRight className="mx-1 inline size-3 text-muted-foreground" />
											<span className={cn(l.flags.includes("price_up") && "font-medium text-red-700")}>{f.idr(l.invoicePrice)}</span>
										</>
									) : (
										f.idr(l.invoicePrice)
									)}
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>

			{(match.notInvoiced.length > 0 || match.totalMismatch) && (
				<div className="space-y-1 border-t px-4 py-2 text-xs text-amber-800">
					{match.notInvoiced.length > 0 && (
						<p>
							{R.notInvoiced}: {match.notInvoiced.map((n) => `${n.name} (${n.sku}) ×${f.number(n.remaining)}`).join(", ")}
						</p>
					)}
					{match.totalMismatch && <p>{R.totalMismatch(f.idr(match.totalMismatch.stated), f.idr(match.totalMismatch.computed))}</p>}
				</div>
			)}

			<div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-4 py-3">
				<p className="text-sm">
					{R.receiveValue} <span className="font-semibold tabular-nums">{f.idr(value)}</span>
					<span className="text-muted-foreground"> · {f.number(units)} unit</span>
				</p>
				{pending ? (
					<div className="flex items-center gap-2">
						<button
							type="button"
							disabled={busy}
							onClick={() => onDecide({ action: "reject" })}
							className="rounded-lg border bg-background px-3 py-1.5 text-sm transition hover:bg-muted disabled:opacity-50"
						>
							{R.reject}
						</button>
						<button
							type="button"
							disabled={busy || units === 0}
							onClick={approve}
							className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
						>
							{busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
							{busy ? R.submitting : R.approve}
						</button>
					</div>
				) : (
					card.result && (
						<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
							<span>
								{R.bookedAs} <b className="font-mono">{card.result.transaction.number}</b> · {R.poNow[card.result.poStatus]}
							</span>
							{gudangkuUrl && (
								<a
									href={`${gudangkuUrl}${card.result.transaction.url}`}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
								>
									{R.openInGudangku} <ExternalLink className="size-3.5" />
								</a>
							)}
						</p>
					)
				)}
			</div>
			{pending && <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">{R.hint}</p>}
			{card.error && <p className="border-t px-4 py-2 text-xs text-red-700">{card.error}</p>}
		</div>
	);
}

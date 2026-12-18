"use client";

import { ClipboardList, MessageSquare, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";

type Thread = { id: string; title: string; updatedAt: string };

/** Fired by the chat after each answer, so the list updates without re-rendering the server layout. */
export const THREAD_EVENT = "copilot:thread";

export function ThreadList({ threads: initial }: { threads: Thread[] }) {
	const { t, f } = useI18n();
	const path = usePathname();
	const [threads, setThreads] = useState(initial);

	useEffect(() => setThreads(initial), [initial]);
	useEffect(() => {
		const onThread = (e: Event) => {
			const { id, title } = (e as CustomEvent<{ id: string; title: string }>).detail;
			setThreads((list) => {
				const existing = list.find((th) => th.id === id);
				return [{ id, title: existing?.title ?? title, updatedAt: new Date().toISOString() }, ...list.filter((th) => th.id !== id)];
			});
		};
		window.addEventListener(THREAD_EVENT, onThread);
		return () => window.removeEventListener(THREAD_EVENT, onThread);
	}, []);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="p-3">
				<Link
					href="/chat"
					className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
				>
					<Plus className="size-4" /> {t.chat.newChat}
				</Link>
			</div>
			<Link
				href="/purchase-orders"
				className={cn(
					"mx-2 mb-3 flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition",
					path.startsWith("/purchase-orders") ? "bg-emerald-50 text-emerald-900" : "text-foreground/80 hover:bg-muted",
				)}
			>
				<ClipboardList className="size-4 opacity-70" /> {t.nav.purchaseOrders}
			</Link>
			<p className="px-4 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t.chat.history}</p>
			<nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
				{threads.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">{t.chat.empty}</p>}
				{threads.map((th) => {
					const active = path === `/chat/${th.id}`;
					return (
						<Link
							key={th.id}
							href={`/chat/${th.id}`}
							className={cn(
								"flex items-start gap-2 rounded-lg px-2 py-2 text-sm transition",
								active ? "bg-emerald-50 text-emerald-900" : "text-foreground/80 hover:bg-muted",
							)}
						>
							<MessageSquare className="mt-0.5 size-3.5 shrink-0 opacity-60" />
							<span className="min-w-0">
								<span className="block truncate">{th.title}</span>
								<span className="block text-[11px] text-muted-foreground">{f.timeAgo(th.updatedAt)}</span>
							</span>
						</Link>
					);
				})}
			</nav>
		</div>
	);
}

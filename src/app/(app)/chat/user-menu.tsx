"use client";

import { Check, ChevronDown, LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { DEMO_USERS, type DemoUser } from "@/lib/demo-users";
import { signInAs, signOut } from "@/server/actions/session";

/** Switch demo role or sign out. A plain popover keeps it dependency-free. */
export function UserMenu({ user }: { user: DemoUser }) {
	const { t } = useI18n();
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
		document.addEventListener("mousedown", close);
		return () => document.removeEventListener("mousedown", close);
	}, []);

	return (
		<div ref={ref} className="relative">
			<button
				type="button"
				onClick={() => setOpen((o) => !o)}
				className="flex items-center gap-2 rounded-lg border bg-background py-1 pr-2 pl-1 text-left text-xs transition hover:bg-muted"
			>
				<span className="grid size-7 place-items-center rounded-md bg-emerald-50 text-[11px] font-semibold text-emerald-800">
					{user.name.split(" ").map((p) => p[0]).join("")}
				</span>
				<span className="hidden sm:block">
					<span className="block font-medium">{user.name}</span>
					<span className="block text-muted-foreground">{t.common.roles[user.role]}</span>
				</span>
				<ChevronDown className="size-3.5 text-muted-foreground" />
			</button>
			{open && (
				<div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border bg-background p-1 shadow-lg">
					{DEMO_USERS.map((u) => (
						<form key={u.id} action={signInAs.bind(null, u.id)}>
							<button type="submit" className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted">
								<span>
									<span className="block">{t.common.roles[u.role]}</span>
									<span className="block text-xs text-muted-foreground">{u.name}</span>
								</span>
								{u.id === user.id && <Check className="size-4 text-emerald-700" />}
							</button>
						</form>
					))}
					<div className="my-1 border-t" />
					<form action={signOut}>
						<button type="submit" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted-foreground hover:bg-muted">
							<LogOut className="size-4" /> {t.common.signOut}
						</button>
					</form>
				</div>
			)}
		</div>
	);
}

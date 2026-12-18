"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LOCALES } from "@/i18n/config";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { setLocale } from "@/server/actions/session";

/** Compact EN | ID toggle; the choice is stored in a cookie and the page re-renders on the server. */
export function LanguageSwitcher({ className }: { className?: string }) {
	const { locale, t } = useI18n();
	const router = useRouter();
	const [pending, start] = useTransition();

	return (
		<div role="group" aria-label={t.common.language} className={cn("inline-flex rounded-lg border bg-background p-0.5 text-xs font-medium", pending && "opacity-60", className)}>
			{LOCALES.map((l) => (
				<button
					key={l}
					type="button"
					aria-pressed={l === locale}
					disabled={pending}
					onClick={() =>
						l !== locale &&
						start(async () => {
							await setLocale(l);
							router.refresh();
						})
					}
					className={cn(
						"rounded-md px-2 py-1 uppercase transition-colors",
						l === locale ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
					)}
				>
					{l}
				</button>
			))}
		</div>
	);
}

import type { Locale } from "@/i18n/config";

const TZ = "Asia/Jakarta";
const TAG: Record<Locale, { date: string; number: string }> = {
	en: { date: "en-GB", number: "en-US" },
	id: { date: "id-ID", number: "id-ID" },
};

export type Formatters = ReturnType<typeof createFormatters>;

/** Locale-aware formatting for numbers, money and dates (always in WIB). */
export function createFormatters(locale: Locale) {
	const tag = TAG[locale];
	const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
	const num = new Intl.NumberFormat(tag.number);
	const compact = new Intl.NumberFormat(tag.number, { notation: "compact", maximumFractionDigits: 1 });
	const date = new Intl.DateTimeFormat(tag.date, { timeZone: TZ, day: "2-digit", month: "short", year: "numeric" });
	const dateTime = new Intl.DateTimeFormat(tag.date, { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
	const day = new Intl.DateTimeFormat(tag.date, { day: "numeric", month: "short" });
	const rel = new Intl.RelativeTimeFormat(tag.date, { numeric: "auto", style: "short" });

	return {
		idr: (n: number) => idr.format(n),
		/** "Rp 203.6M" / "Rp 203,6 jt" for KPI cards */
		idrCompact: (n: number) => `Rp ${compact.format(n)}`,
		number: (n: number) => num.format(n),
		date: (d: Date | string) => date.format(new Date(d)),
		dateTime: (d: Date | string) => dateTime.format(new Date(d)),
		/** "18 Nov" — for chart axes; the input is a plain YYYY-MM-DD day */
		day: (isoDay: string) => day.format(new Date(`${isoDay}T00:00:00`)),
		timeAgo(d: Date | string, now = Date.now()) {
			const s = Math.round((new Date(d).getTime() - now) / 1000);
			const a = Math.abs(s);
			if (a < 60) return rel.format(0, "second");
			if (a < 3600) return rel.format(Math.round(s / 60), "minute");
			if (a < 86400) return rel.format(Math.round(s / 3600), "hour");
			if (a < 30 * 86400) return rel.format(Math.round(s / 86400), "day");
			return date.format(new Date(d));
		},
	};
}

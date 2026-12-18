export const LOCALES = ["en", "id"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "locale";

export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);

/** Picks the first supported language from an Accept-Language header. */
export function localeFromHeader(header: string | null): Locale {
	for (const part of (header ?? "").split(",")) {
		const tag = part.split(";")[0].trim().toLowerCase().slice(0, 2);
		if (tag === "in") return "id"; // legacy code for Indonesian
		if (isLocale(tag)) return tag;
	}
	return DEFAULT_LOCALE;
}

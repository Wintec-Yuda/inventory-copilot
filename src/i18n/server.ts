import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { createFormatters } from "@/lib/format";
import { isLocale, LOCALE_COOKIE, localeFromHeader, type Locale } from "./config";
import { dictionaries } from "./dictionaries";

/** The visitor's language: their saved choice, otherwise their browser's. */
export const getLocale = cache(async (): Promise<Locale> => {
	const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
	if (isLocale(saved)) return saved;
	return localeFromHeader((await headers()).get("accept-language"));
});

export const getI18n = cache(async () => {
	const locale = await getLocale();
	return { locale, t: dictionaries[locale], f: createFormatters(locale) };
});

/** `export const generateMetadata = pageTitle((t) => t.nav.dashboard);` */
export function pageTitle(pick: (t: Awaited<ReturnType<typeof getI18n>>["t"]) => string) {
	return async () => ({ title: pick((await getI18n()).t) });
}

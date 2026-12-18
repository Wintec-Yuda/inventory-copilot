"use client";

import { createContext, useContext, useMemo } from "react";
import { createFormatters } from "@/lib/format";
import { DEFAULT_LOCALE, type Locale } from "./config";
import { dictionaries } from "./dictionaries";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
	return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useI18n() {
	const locale = useContext(LocaleContext);
	return useMemo(() => ({ locale, t: dictionaries[locale], f: createFormatters(locale) }), [locale]);
}

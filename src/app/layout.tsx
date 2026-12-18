import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/i18n/client";
import { getI18n } from "@/i18n/server";
import "./globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export async function generateMetadata(): Promise<Metadata> {
	const { t } = await getI18n();
	return { title: { default: t.meta.title, template: "%s · Gudangku Copilot" }, description: t.meta.description };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
	const { locale } = await getI18n();
	return (
		<html lang={locale} className={`${sans.variable} ${mono.variable}`}>
			<body className="antialiased">
				<I18nProvider locale={locale}>{children}</I18nProvider>
				<Toaster position="top-center" />
			</body>
		</html>
	);
}

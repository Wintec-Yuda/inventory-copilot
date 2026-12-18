"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { demoUser } from "@/lib/demo-users";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { SESSION_COOKIE } from "../session";

export async function signInAs(userId: string) {
	const user = demoUser(userId);
	if (!user) throw new Error("Unknown demo user");
	(await cookies()).set(SESSION_COOKIE, user.id, {
		httpOnly: true,
		sameSite: "lax",
		secure: process.env.NODE_ENV === "production",
		path: "/",
		maxAge: 60 * 60 * 24 * 7,
	});
	redirect("/chat");
}

export async function signOut() {
	(await cookies()).delete(SESSION_COOKIE);
	redirect("/");
}

export async function setLocale(locale: string) {
	if (!isLocale(locale)) return;
	(await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}

import { NextResponse, type NextRequest } from "next/server";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { DEMO_USERS } from "@/lib/demo-users";

const SESSION_COOKIE = "copilot_user"; // same name as in server/session.ts, which is server-only
const PROTECTED = /^\/(chat|purchase-orders)(\/|$)/;

/**
 * Links from Gudangku carry `?as=staff|manager|admin` (the role the visitor uses there) and `?lang=`.
 * Both are applied as cookies and stripped from the URL. Every demo user is public, so a role in a
 * link grants nothing a visitor couldn't pick on the landing page. Chats need a demo session.
 */
export function middleware(req: NextRequest) {
	const url = req.nextUrl;
	const as = url.searchParams.get("as");
	const lang = url.searchParams.get("lang");
	const user = DEMO_USERS.find((u) => u.role === as);

	if (as !== null || lang !== null) {
		const clean = url.clone();
		clean.searchParams.delete("as");
		clean.searchParams.delete("lang");
		const signedIn = !!user || req.cookies.has(SESSION_COOKIE);
		const res = NextResponse.redirect(PROTECTED.test(url.pathname) && !signedIn ? new URL("/#start", req.url) : clean);
		if (user)
			res.cookies.set(SESSION_COOKIE, user.id, { httpOnly: true, sameSite: "lax", secure: url.protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 7 });
		if (isLocale(lang)) res.cookies.set(LOCALE_COOKIE, lang, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
		return res;
	}

	if (PROTECTED.test(url.pathname) && !req.cookies.has(SESSION_COOKIE)) return NextResponse.redirect(new URL("/#start", req.url));
	return NextResponse.next();
}

export const config = { matcher: ["/", "/chat/:path*", "/purchase-orders/:path*"] };

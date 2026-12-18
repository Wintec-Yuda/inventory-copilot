import { NextResponse, type NextRequest } from "next/server";

/** The landing page (with the role picker) is public; chats need a demo session. */
export function middleware(req: NextRequest) {
	if (!req.cookies.has("copilot_user")) return NextResponse.redirect(new URL("/#start", req.url));
	return NextResponse.next();
}

export const config = { matcher: ["/chat/:path*", "/purchase-orders/:path*"] };

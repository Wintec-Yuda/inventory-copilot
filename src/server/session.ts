import "server-only";
import { cookies } from "next/headers";
import { demoUser } from "@/lib/demo-users";

export const SESSION_COOKIE = "copilot_user";

export async function currentUser() {
	return demoUser((await cookies()).get(SESSION_COOKIE)?.value);
}

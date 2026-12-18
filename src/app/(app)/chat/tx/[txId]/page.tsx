import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { invoices, threads } from "@/server/db/schema";
import { currentUser } from "@/server/session";

/**
 * Opens the conversation that booked a Gudangku transaction (the "via Copilot" badge links here).
 * Chats are private to their demo user, so anyone else lands on a new chat instead.
 */
export default async function FromTransaction({ params }: { params: Promise<{ txId: string }> }) {
	const { txId } = await params;
	const user = (await currentUser())!;
	if (/^[0-9a-f-]{36}$/i.test(txId)) {
		const [row] = await db
			.select({ threadId: invoices.threadId })
			.from(invoices)
			.innerJoin(threads, eq(threads.id, invoices.threadId))
			.where(and(eq(invoices.gudangkuTransactionId, txId), eq(threads.userId, user.id)))
			.limit(1);
		if (row?.threadId) redirect(`/chat/${row.threadId}`);
	}
	redirect("/chat");
}

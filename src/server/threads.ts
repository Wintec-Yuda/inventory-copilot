import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getGraph } from "./agent/graph";
import { toUiMessages } from "./agent/messages";
import type { PoDraft } from "./po-draft";
import type { ExtractedInvoice, InvoiceMatch } from "./invoice-match";
import { db } from "./db";
import { threads } from "./db/schema";

export async function listThreads(userId: string) {
	return db.select({ id: threads.id, title: threads.title, updatedAt: threads.updatedAt }).from(threads).where(eq(threads.userId, userId)).orderBy(desc(threads.updatedAt)).limit(30);
}

/** The thread's messages, read back from the LangGraph checkpoint. Null if it is not this user's. */
export async function loadThread(userId: string, id: string) {
	const [t] = await db.select().from(threads).where(and(eq(threads.id, id), eq(threads.userId, userId)));
	if (!t) return null;
	const state = await getGraph().getState({ configurable: { thread_id: id } });
	const messages = toUiMessages(state.values?.messages ?? []);
	// A run paused at an approval: put the open card back on the last assistant bubble.
	const last = messages.at(-1);
	if (last?.role === "assistant") {
		const po = state.values?.poDraft as { toolCallId: string; draft: PoDraft } | null | undefined;
		const inv = state.values?.invoice as { invoice?: ExtractedInvoice; match?: InvoiceMatch } | null | undefined;
		if (po && state.next.includes("approve_po")) last.po = { ...po, status: "pending" };
		if (inv?.invoice && inv.match && state.next.includes("approve_receipt")) last.receipt = { invoice: inv.invoice, match: inv.match, status: "pending" };
	}
	return { thread: t, messages };
}

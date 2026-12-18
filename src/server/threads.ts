import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getGraph } from "./agent/graph";
import { toUiMessages } from "./agent/messages";
import type { PoDraft } from "./po-draft";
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
	const pending = state.values?.poDraft as { toolCallId: string; draft: PoDraft } | null | undefined;
	const last = messages.at(-1);
	if (pending && state.next.includes("approve_po") && last?.role === "assistant") last.po = { ...pending, status: "pending" };
	return { thread: t, messages, pending: Boolean(pending && state.next.includes("approve_po")) };
}

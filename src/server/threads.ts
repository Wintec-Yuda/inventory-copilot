import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getGraph } from "./agent/graph";
import { toUiMessages } from "./agent/messages";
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
	return { thread: t, messages: toUiMessages(state.values?.messages ?? []) };
}

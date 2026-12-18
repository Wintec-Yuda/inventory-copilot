import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { getGraph } from "./agent/graph";
import { toUiMessages, type UiMessage, type UiRun } from "./agent/messages";
import type { PoDraft } from "./po-draft";
import type { ExtractedInvoice, InvoiceMatch } from "./invoice-match";
import { db } from "./db";
import { runs, threads } from "./db/schema";

export async function listThreads(userId: string) {
  return db
    .select({
      id: threads.id,
      title: threads.title,
      updatedAt: threads.updatedAt,
    })
    .from(threads)
    .where(eq(threads.userId, userId))
    .orderBy(desc(threads.updatedAt))
    .limit(30);
}

/** The thread's messages, read back from the LangGraph checkpoint. Null if it is not this user's. */
export async function loadThread(userId: string, id: string) {
  const [t] = await db
    .select()
    .from(threads)
    .where(and(eq(threads.id, id), eq(threads.userId, userId)));
  if (!t) return null;
  const state = await getGraph().getState({ configurable: { thread_id: id } });
  const messages = toUiMessages(state.values?.messages ?? []);
  // A run paused at an approval: put the open card back on the last assistant bubble.
  const last = messages.at(-1);
  if (last?.role === "assistant") {
    const po = state.values?.poDraft as
      { toolCallId: string; draft: PoDraft } | null | undefined;
    const inv = state.values?.invoice as
      { invoice?: ExtractedInvoice; match?: InvoiceMatch } | null | undefined;
    if (po && state.next.includes("approve_po"))
      last.po = { ...po, status: "pending" };
    if (inv?.invoice && inv.match && state.next.includes("approve_receipt"))
      last.receipt = {
        invoice: inv.invoice,
        match: inv.match,
        status: "pending",
      };
  }
  attachRuns(
    messages,
    await db
      .select()
      .from(runs)
      .where(eq(runs.threadId, id))
      .orderBy(asc(runs.createdAt)),
  );
  return { thread: t, messages };
}

/**
 * Puts each run on the assistant bubble it produced. Every user message starts a run; a run that
 * begins at an approval node is the resume after a card, so it belongs to the same bubble.
 */
function attachRuns(messages: UiMessage[], rows: (typeof runs.$inferSelect)[]) {
  // The assistant bubble that answers each user message (none if that run failed before answering).
  const bubbles = messages.flatMap((m, j) =>
    m.role === "user"
      ? [messages[j + 1]?.role === "assistant" ? messages[j + 1] : undefined]
      : [],
  );
  let i = -1;
  for (const r of rows) {
    const resume = r.steps[0]?.node?.startsWith("approve_");
    if (!resume || i < 0) i++;
    const bubble = bubbles[i];
    if (!bubble) continue;
    const run: UiRun = {
      id: r.id,
      model: r.model,
      ms: r.latencyMs,
      tokens: r.inputTokens + r.outputTokens,
      steps: r.steps,
      error: r.error,
    };
    (bubble.runs ??= []).push(run);
  }
}

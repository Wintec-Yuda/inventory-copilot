import { createHash } from "node:crypto";
import { HumanMessage, type AIMessage, type AIMessageChunk, type ToolMessage } from "@langchain/core/messages";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { getLocale } from "@/i18n/server";
import { Command } from "@langchain/langgraph";
import { APPROVAL_NODES, getGraph, type AgentContext, type Approval, type Artifact, type CustomEvent } from "@/server/agent/graph";
import { textOf } from "@/server/agent/messages";
import { db } from "@/server/db";
import { runs, threads, type RunStep } from "@/server/db/schema";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const decision = z.discriminatedUnion("action", [
	z.object({ action: z.literal("approve"), quantities: z.record(z.string().max(200), z.number().int().min(0).max(10_000)).optional() }),
	z.object({ action: z.literal("reject"), reason: z.string().trim().max(300).optional() }),
]);

/** Either a new message, or the answer to an approval card on an existing thread. */
const body = z.union([
	z.object({ threadId: z.uuid().optional(), message: z.string().trim().min(1).max(8000) }),
	z.object({ threadId: z.uuid(), resume: decision }),
]);

const PER_HOUR = Number(process.env.RATE_LIMIT_PER_HOUR ?? 20);
const PER_DAY = Number(process.env.DAILY_MESSAGE_LIMIT ?? 400);

/** Events sent to the browser as Server-Sent Events. */
export type ChatEvent =
	| { type: "thread"; id: string }
	| { type: "model"; label: string }
	| { type: "fallback"; from: string; reason: string }
	| { type: "node"; node: string }
	| { type: "token"; text: string }
	| { type: "tool_calls"; calls: { id: string; name: string; args: Record<string, unknown> }[] }
	| { type: "tool_results"; results: { id: string; name: string; ok: boolean; ms: number }[] }
	| { type: "answer"; text: string; model?: string }
	| { type: "approval"; approval: Approval }
	| { type: "decided"; toolCallId: string; artifact: Artifact }
	| { type: "done"; runId: string; model: string | null; inputTokens: number; outputTokens: number; ms: number }
	| { type: "error"; message: string };

function ipHash(req: Request) {
	const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
	return createHash("sha256").update(`${process.env.COPILOT_API_TOKEN ?? ""}:${ip}`).digest("hex").slice(0, 32);
}

const jsonError = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(req: Request) {
	const user = await currentUser();
	if (!user) return jsonError(401, "not_signed_in");
	const parsed = body.safeParse(await req.json().catch(() => null));
	if (!parsed.success) return jsonError(400, "invalid_input");
	const input = parsed.data;
	const locale = await getLocale();
	const ip = ipHash(req);

	const [[hour], [day]] = await Promise.all([
		db.select({ n: count() }).from(runs).where(and(eq(runs.ipHash, ip), gte(runs.createdAt, sql`now() - interval '1 hour'`))),
		db.select({ n: count() }).from(runs).where(gte(runs.createdAt, sql`date_trunc('day', now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta'`)),
	]);
	if (hour.n >= PER_HOUR) return jsonError(429, "rate_limited");
	if (day.n >= PER_DAY) return jsonError(429, "daily_quota");

	let threadId: string;
	if ("resume" in input) {
		threadId = input.threadId;
		const [owned] = await db.select({ id: threads.id }).from(threads).where(and(eq(threads.id, input.threadId), eq(threads.userId, user.id)));
		if (!owned) return jsonError(404, "thread_not_found");
		// Only a run that is paused at an approval can be resumed; a second click finds nothing to resume.
		const state = await getGraph().getState({ configurable: { thread_id: input.threadId } });
		if (!state.next.some((n) => APPROVAL_NODES.includes(n))) return jsonError(409, "nothing_to_approve");
		await db.update(threads).set({ updatedAt: new Date() }).where(eq(threads.id, input.threadId));
	} else if (input.threadId) {
		threadId = input.threadId;
		const [owned] = await db.select({ id: threads.id }).from(threads).where(and(eq(threads.id, threadId), eq(threads.userId, user.id)));
		if (!owned) return jsonError(404, "thread_not_found");
		// A paused run must be answered on its card first: its tool call has no result yet.
		const state = await getGraph().getState({ configurable: { thread_id: threadId } });
		if (state.next.some((n) => APPROVAL_NODES.includes(n))) return jsonError(409, "approval_pending");
		await db.update(threads).set({ updatedAt: new Date() }).where(eq(threads.id, threadId));
	} else {
		const [t] = await db
			.insert(threads)
			.values({ userId: user.id, title: input.message.length > 60 ? `${input.message.slice(0, 57)}…` : input.message })
			.returning({ id: threads.id });
		threadId = t.id;
	}
	const [run] = await db.insert(runs).values({ threadId, userId: user.id, ipHash: ip }).returning({ id: runs.id });

	const ctx: AgentContext = { locale, userId: user.id, userName: user.name, role: user.role };
	const encoder = new TextEncoder();
	const started = Date.now();

	const stream = new ReadableStream({
		async start(controller) {
			const send = (e: ChatEvent) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
			const steps: RunStep[] = [];
			let model: string | null = null;
			let inputTokens = 0;
			let outputTokens = 0;
			let toolsStarted = started;
			let error: string | null = null;

			send({ type: "thread", id: threadId! });
			try {
				const graph = getGraph();
				const events = await graph.stream(
					"resume" in input ? new Command({ resume: input.resume }) : { messages: [new HumanMessage(input.message)] },
					{
						configurable: { thread_id: threadId, ...ctx },
						streamMode: ["messages", "updates", "custom"],
						recursionLimit: 12,
						signal: req.signal,
					},
				);

				for await (const [mode, chunk] of events as AsyncIterable<[string, unknown]>) {
					if (mode === "custom") {
						const e = chunk as CustomEvent;
						if (e.type === "model") model = e.label;
						send(e);
					} else if (mode === "messages") {
						const [msg, meta] = chunk as [AIMessageChunk, { langgraph_node?: string }];
						if (meta.langgraph_node !== "agent") continue;
						const text = textOf(msg.content);
						if (text) send({ type: "token", text });
					} else if (mode === "updates") {
						const update = chunk as Record<string, { messages?: unknown[] } | undefined> & { __interrupt__?: { value: Approval }[] };
						if (update.__interrupt__?.length) {
							const node = update.__interrupt__[0].value.kind === "receipt" ? "approve_receipt" : "approve_po";
							steps.push({ node, ok: true });
							send({ type: "node", node });
							send({ type: "approval", approval: update.__interrupt__[0].value });
							continue;
						}
						if (update.agent) {
							const reply = update.agent.messages?.at(-1) as AIMessage;
							inputTokens += reply.usage_metadata?.input_tokens ?? 0;
							outputTokens += reply.usage_metadata?.output_tokens ?? 0;
							steps.push({ node: "agent" });
							send({ type: "node", node: "agent" });
							if (reply.tool_calls?.length) {
								const calls = reply.tool_calls.map((c) => ({ id: c.id ?? c.name, name: c.name, args: c.args }));
								for (const c of calls) steps.push({ node: "tools", tool: c.name, args: c.args });
								toolsStarted = Date.now();
								send({ type: "tool_calls", calls });
							} else {
								send({ type: "answer", text: textOf(reply.content), model: model ?? undefined });
							}
						}
						const toolNode = (["tools", "draft_po", "approve_po", "extract_invoice", "match_invoice", "approve_receipt", "post_receipt"] as const).find((n) => update[n]);
						if (toolNode) {
							const ms = Date.now() - toolsStarted;
							const toolMessages = (update[toolNode]?.messages ?? []) as ToolMessage[];
							if (!toolMessages.length) {
								steps.push({ node: toolNode, ms: Date.now() - toolsStarted, ok: true });
								send({ type: "node", node: toolNode });
								continue;
							}
							for (const m of toolMessages) {
								if ((m.artifact as Artifact | undefined)?.kind) send({ type: "decided", toolCallId: m.tool_call_id, artifact: m.artifact as Artifact });
							}
							const results = toolMessages.map((m) => ({
								id: m.tool_call_id,
								name: m.name ?? "tool",
								ok: m.status !== "error" && !textOf(m.content).startsWith('{"error"'),
								ms,
							}));
							for (const r of results) {
								const step = steps.find((s) => s.tool === r.name && s.ok === undefined);
								if (step) Object.assign(step, { ok: r.ok, ms });
							}
							send({ type: "node", node: toolNode });
							send({ type: "tool_results", results });
						}
					}
				}
			} catch (err) {
				const e = err as Error;
				error = e.name === "GraphRecursionError" ? "too_many_steps" : (e.message ?? "error").slice(0, 300);
				console.error("chat run failed", err);
				send({ type: "error", message: e.name === "GraphRecursionError" ? "too_many_steps" : "model_unavailable" });
			} finally {
				const ms = Date.now() - started;
				await db
					.update(runs)
					.set({ model, inputTokens, outputTokens, latencyMs: ms, steps, error })
					.where(eq(runs.id, run.id))
					.catch((e) => console.error("could not save run", e));
				if (!error) send({ type: "done", runId: run.id, model, inputTokens, outputTokens, ms });
				controller.close();
			}
		},
	});

	return new Response(stream, {
		headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive" },
	});
}

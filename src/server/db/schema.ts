import { index, integer, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Copilot keeps its own tables in the `copilot` schema of the same Supabase database as Gudangku.
 * It never touches Gudangku's tables (schema `public`); it goes through Gudangku's agent API.
 * LangGraph's checkpoint tables live in this schema too (created by PostgresSaver.setup()).
 */
export const copilot = pgSchema("copilot");

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** A conversation. Its messages live in the LangGraph checkpoint for thread_id = id. */
export const threads = copilot.table(
	"threads",
	{
		id: id(),
		// Gudangku demo user id (stable across resets)
		userId: uuid("user_id").notNull(),
		title: text("title").notNull(),
		createdAt: createdAt(),
		updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
	},
	(t) => [index("threads_user_idx").on(t.userId, t.updatedAt)],
);

/** One user turn: which model answered, tokens, timing and the steps the graph took. */
export const runs = copilot.table(
	"runs",
	{
		id: id(),
		threadId: uuid("thread_id")
			.notNull()
			.references(() => threads.id, { onDelete: "cascade" }),
		userId: uuid("user_id").notNull(),
		// sha256 of the client IP + a salt; only used for rate limiting
		ipHash: text("ip_hash").notNull(),
		model: text("model"),
		inputTokens: integer("input_tokens").notNull().default(0),
		outputTokens: integer("output_tokens").notNull().default(0),
		latencyMs: integer("latency_ms"),
		steps: jsonb("steps").$type<RunStep[]>().notNull().default([]),
		error: text("error"),
		createdAt: createdAt(),
	},
	(t) => [index("runs_created_idx").on(t.createdAt), index("runs_ip_idx").on(t.ipHash, t.createdAt)],
);

export type RunStep = { node: string; tool?: string; args?: unknown; ms?: number; ok?: boolean };

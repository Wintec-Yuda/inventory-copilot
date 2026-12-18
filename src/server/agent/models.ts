import "server-only";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";

/**
 * Free tiers come and go, so the model chain lives in env vars: Gemini first, a second Gemini model
 * (free quotas are counted per model), then optionally a free OpenRouter model.
 */
export type ModelEntry = { label: string; model: BaseChatModel };

export function modelChain(): ModelEntry[] {
	const chain: ModelEntry[] = [];
	const google = process.env.GOOGLE_API_KEY;
	for (const name of [process.env.LLM_PRIMARY_MODEL, process.env.LLM_FALLBACK_MODEL]) {
		if (google && name) {
			chain.push({ label: name, model: new ChatGoogleGenerativeAI({ model: name, apiKey: google, temperature: 0.2, maxRetries: 0 }) });
		}
	}
	const orKey = process.env.OPENROUTER_API_KEY;
	const orModel = process.env.OPENROUTER_MODEL;
	if (orKey && orModel) {
		chain.push({
			label: `openrouter/${orModel}`,
			model: new ChatOpenAI({ model: orModel, apiKey: orKey, temperature: 0.2, maxRetries: 0, configuration: { baseURL: "https://openrouter.ai/api/v1" } }),
		});
	}
	if (!chain.length) throw new Error("No LLM configured: set GOOGLE_API_KEY and LLM_PRIMARY_MODEL");
	return chain;
}

export function withTools(entry: ModelEntry, tools: StructuredToolInterface[]) {
	if (!entry.model.bindTools) throw new Error(`${entry.label} does not support tool calling`);
	return entry.model.bindTools(tools);
}

/**
 * A model that just hit its quota or failed is skipped for a while, so the next steps of the same
 * run (and other users) go straight to a working model instead of waiting on it again.
 */
const COOLDOWN_MS = 60_000;
const cooling = new Map<string, number>();

export function markFailed(label: string) {
	cooling.set(label, Date.now() + COOLDOWN_MS);
}

/** The chain without models in cooldown; if every model is cooling down, try them all anyway. */
export function availableModels(): ModelEntry[] {
	const chain = modelChain();
	const now = Date.now();
	const ready = chain.filter((m) => (cooling.get(m.label) ?? 0) <= now);
	return ready.length ? ready : chain;
}

/**
 * Free models fail in many transient ways (429 quota, 5xx, timeouts, "Failed to parse stream"), so any
 * error moves on to the next model. Only a rejected request or key (400/401/403) is not retried
 * elsewhere, since the next model would fail the same way.
 */
export function shouldFallBack(err: unknown) {
	const e = err as { status?: number; message?: string };
	if (typeof e?.status === "number" && [400, 401, 403].includes(e.status)) return false;
	return !/API key not valid|PERMISSION_DENIED/i.test(e?.message ?? "");
}

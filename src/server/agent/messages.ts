import type { BaseMessage } from "@langchain/core/messages";
import type { PoDraft } from "../po-draft";
import type { SavedPo } from "../purchase-orders";
import type { ExtractedInvoice, InvoiceMatch } from "../invoice-match";
import type { ReceiptResult } from "../invoices";
import type { RunStep } from "../db/schema";

/** An approval card: waiting for the user, or already decided. */
export type UiPoCard = { toolCallId: string; draft: PoDraft; status: "pending" | "approved" | "rejected"; saved?: SavedPo[] };

/** A goods-receipt card for a supplier invoice. */
export type UiReceiptCard = {
	invoice: ExtractedInvoice;
	match: InvoiceMatch;
	status: "pending" | "received" | "rejected" | "failed";
	result?: ReceiptResult;
	error?: string;
};

/** One run (a user turn, or the resume after an approval card) for the graph panel. */
export type UiRun = { id: string; model: string | null; ms: number | null; tokens: number; steps: RunStep[]; error?: string | null };

/** A chat bubble as the UI shows it, rebuilt from the LangGraph checkpoint. */
export type UiToolCall = { id: string; name: string; args: Record<string, unknown>; ok?: boolean };
export type UiMessage = { id: string; role: "user" | "assistant"; text: string; tools: UiToolCall[]; model?: string; po?: UiPoCard; receipt?: UiReceiptCard; runs?: UiRun[] };

/** Gemini may return content as an array of parts; only the text parts are shown. */
export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (Array.isArray(content)) {
		return content
			.map((p) => (typeof p === "string" ? p : p && typeof p === "object" && "text" in p && typeof p.text === "string" ? p.text : ""))
			.join("");
	}
	return "";
}

export function toUiMessages(messages: BaseMessage[]): UiMessage[] {
	const out: UiMessage[] = [];
	let bubble: UiMessage | null = null;
	for (const [i, m] of messages.entries()) {
		const type = m.getType();
		if (type === "human") {
			bubble = null;
			out.push({ id: m.id ?? `m${i}`, role: "user", text: textOf(m.content), tools: [] });
		} else if (type === "ai") {
			if (!bubble) {
				bubble = { id: m.id ?? `m${i}`, role: "assistant", text: "", tools: [] };
				out.push(bubble);
			}
			const ai = m as BaseMessage & { tool_calls?: { id?: string; name: string; args: Record<string, unknown> }[] };
			for (const c of ai.tool_calls ?? []) bubble.tools.push({ id: c.id ?? `${c.name}${bubble.tools.length}`, name: c.name, args: c.args });
			const text = textOf(m.content);
			if (text) bubble.text = text;
			const label = (m.response_metadata as { model_label?: string } | undefined)?.model_label;
			if (label) bubble.model = label;
		} else if (type === "tool" && bubble) {
			const tm = m as BaseMessage & { tool_call_id: string; artifact?: Record<string, unknown> };
			const call = bubble.tools.find((c) => c.id === tm.tool_call_id);
			if (call) call.ok = !textOf(m.content).startsWith('{"error"');
			const a = tm.artifact;
			if (a?.kind === "purchase_order") {
				bubble.po = { toolCallId: tm.tool_call_id, draft: a.draft as PoDraft, status: a.decision as "approved" | "rejected", saved: a.saved as SavedPo[] | undefined };
			} else if (a?.kind === "receipt") {
				bubble.receipt = {
					invoice: a.invoice as ExtractedInvoice,
					match: a.match as InvoiceMatch,
					status: a.decision as UiReceiptCard["status"],
					result: a.result as ReceiptResult | undefined,
					error: a.error as string | undefined,
				};
			}
		}
	}
	return out;
}

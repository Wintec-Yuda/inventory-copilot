"use client";

import { ArrowUp, Check, Cpu, Loader2, TriangleAlert, Wrench, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatEvent } from "@/app/api/chat/route";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import type { UiMessage, UiToolCall } from "@/server/agent/messages";
import { PoCard, type PoDecision } from "./po-card";
import { THREAD_EVENT } from "./thread-list";

type LiveTool = UiToolCall & { status: "running" | "ok" | "error"; ms?: number };
type Bubble = Omit<UiMessage, "tools"> & { tools: LiveTool[]; notes?: string[]; error?: string; pending?: boolean; stats?: string };

const fromUi = (m: UiMessage): Bubble => ({ ...m, tools: m.tools.map((c) => ({ ...c, status: c.ok === false ? "error" : "ok" })) });

export function Chat({ userName, threadId: initialThread, initial }: { userName: string; threadId?: string; initial: UiMessage[] }) {
	const { t } = useI18n();
	const C = t.chat;
	const [messages, setMessages] = useState<Bubble[]>(() => initial.map(fromUi));
	const [input, setInput] = useState("");
	const [busy, setBusy] = useState(false);
	const threadRef = useRef(initialThread);
	const bottom = useRef<HTMLDivElement>(null);
	const box = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
	}, [messages]);

	const patchLast = (fn: (b: Bubble) => Bubble) =>
		setMessages((ms) => {
			const copy = [...ms];
			copy[copy.length - 1] = fn(copy[copy.length - 1]);
			return copy;
		});

	function apply(e: ChatEvent) {
		switch (e.type) {
			case "thread":
				if (!threadRef.current) {
					threadRef.current = e.id;
					window.history.replaceState(null, "", `/chat/${e.id}`);
				}
				break;
			case "model":
				patchLast((b) => ({ ...b, model: e.label }));
				break;
			case "fallback":
				patchLast((b) => ({ ...b, text: "", notes: [...(b.notes ?? []), C.switchedModel(e.from)] }));
				break;
			case "token":
				patchLast((b) => ({ ...b, text: b.text + e.text }));
				break;
			case "tool_calls":
				patchLast((b) => ({ ...b, text: "", tools: [...b.tools, ...e.calls.map((c) => ({ ...c, status: "running" as const }))] }));
				break;
			case "tool_results":
				patchLast((b) => ({
					...b,
					tools: b.tools.map((c) => {
						const r = e.results.find((x) => x.id === c.id);
						return r ? { ...c, status: r.ok ? "ok" : "error", ms: r.ms } : c;
					}),
				}));
				break;
			case "approval":
				patchLast((b) => ({
					...b,
					po: { toolCallId: "", draft: e.approval.draft, status: "pending" },
					tools: b.tools.map((c) => (c.status === "running" ? { ...c, status: "ok" as const } : c)),
				}));
				break;
			case "po_decided":
				patchLast((b) => ({ ...b, po: { toolCallId: e.toolCallId, draft: e.artifact.draft, status: e.artifact.decision, saved: e.artifact.saved } }));
				break;
			case "answer":
				patchLast((b) => ({ ...b, text: e.text || b.text, model: e.model ?? b.model }));
				break;
			case "done":
				patchLast((b) => ({ ...b, pending: false, stats: `${(e.ms / 1000).toFixed(1)}s · ${e.inputTokens + e.outputTokens} tokens` }));
				break;
			case "error":
				patchLast((b) => ({ ...b, pending: false, error: C.errors[e.message] ?? C.errors.generic }));
				break;
		}
	}

	const waitingForApproval = messages.at(-1)?.po?.status === "pending";

	function send(text: string) {
		const message = text.trim();
		if (!message || busy || waitingForApproval) return;
		setInput("");
		setMessages((ms) => [
			...ms,
			{ id: `u${Date.now()}`, role: "user", text: message, tools: [] },
			{ id: `a${Date.now()}`, role: "assistant", text: "", tools: [], pending: true },
		]);
		return run({ message, threadId: threadRef.current }, message);
	}

	/** The answer to the approval card continues the same assistant bubble. */
	function decide(decision: PoDecision) {
		if (busy || !threadRef.current) return;
		patchLast((b) => ({ ...b, pending: true, error: undefined, stats: undefined }));
		return run({ threadId: threadRef.current, resume: decision });
	}

	async function run(body: object, title?: string) {
		setBusy(true);
		try {
			const res = await fetch("/api/chat", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(body),
			});
			if (!res.ok || !res.body) {
				const { error } = await res.json().catch(() => ({ error: "generic" }));
				apply({ type: "error", message: error });
				return;
			}
			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const parts = buffer.split("\n\n");
				buffer = parts.pop() ?? "";
				for (const part of parts) {
					const line = part.split("\n").find((l) => l.startsWith("data: "));
					if (line) apply(JSON.parse(line.slice(6)) as ChatEvent);
				}
			}
			patchLast((b) => ({ ...b, pending: false }));
			if (threadRef.current) {
				const short = title && title.length > 60 ? `${title.slice(0, 57)}…` : (title ?? "");
				window.dispatchEvent(new CustomEvent(THREAD_EVENT, { detail: { id: threadRef.current, title: short } }));
			}
		} catch {
			apply({ type: "error", message: "generic" });
		} finally {
			setBusy(false);
			box.current?.focus();
		}
	}

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
					{messages.length === 0 ? (
						<div className="pt-10 sm:pt-20">
							<h1 className="text-2xl font-semibold tracking-tight">{C.greeting(userName)}</h1>
							<p className="mt-1 text-sm text-muted-foreground">{C.hint}</p>
							<div className="mt-6 grid gap-2 sm:grid-cols-2">
								{C.suggestions.map((s) => (
									<button
										key={s}
										type="button"
										onClick={() => send(s)}
										className="rounded-xl border bg-background px-4 py-3 text-left text-sm transition hover:border-emerald-300 hover:bg-emerald-50/40"
									>
										{s}
									</button>
								))}
							</div>
						</div>
					) : (
						messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} text={m.text} /> : <AssistantBubble key={m.id} b={m} busy={busy} onDecide={decide} />))
					)}
					<div ref={bottom} />
				</div>
			</div>

			<form
				onSubmit={(e) => {
					e.preventDefault();
					send(input);
				}}
				className="border-t bg-background"
			>
				<div className="mx-auto flex max-w-3xl items-end gap-2 px-4 py-3">
					<textarea
						ref={box}
						value={input}
						onChange={(e) => setInput(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
								e.preventDefault();
								send(input);
							}
						}}
						rows={1}
						maxLength={2000}
						placeholder={waitingForApproval ? C.placeholderPending : C.placeholder}
						disabled={waitingForApproval}
						className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border bg-background px-3.5 py-2.5 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
					/>
					<button
						type="submit"
						disabled={busy || waitingForApproval || !input.trim()}
						aria-label={C.send}
						className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-40"
					>
						{busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
					</button>
				</div>
			</form>
		</div>
	);
}

function UserBubble({ text }: { text: string }) {
	return (
		<div className="flex justify-end">
			<div className="max-w-[85%] rounded-2xl rounded-br-md bg-emerald-600 px-4 py-2.5 text-sm whitespace-pre-wrap text-white">{text}</div>
		</div>
	);
}

function AssistantBubble({ b, busy, onDecide }: { b: Bubble; busy: boolean; onDecide: (d: PoDecision) => void }) {
	const { t } = useI18n();
	const C = t.chat;
	return (
		<div className="space-y-2">
			{b.tools.length > 0 && (
				<div className="flex flex-wrap gap-1.5">
					{b.tools.map((c) => (
						<span
							key={c.id}
							title={JSON.stringify(c.args)}
							className={cn(
								"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
								c.status === "error" ? "border-red-200 bg-red-50 text-red-700" : "bg-background text-muted-foreground",
							)}
						>
							{c.status === "running" ? (
								<Loader2 className="size-3 animate-spin" />
							) : c.status === "ok" ? (
								<Check className="size-3 text-emerald-600" />
							) : (
								<X className="size-3" />
							)}
							<Wrench className="size-3 opacity-50" />
							{C.tools[c.name] ?? c.name}
							{c.ms != null && <span className="opacity-60">{c.ms}ms</span>}
						</span>
					))}
				</div>
			)}
			{b.po && <PoCard card={b.po} busy={busy && b.po.status === "pending"} onDecide={onDecide} />}
			{b.notes?.map((n) => (
				<p key={n} className="flex items-center gap-1.5 text-xs text-amber-700">
					<TriangleAlert className="size-3.5" /> {n}
				</p>
			))}
			{b.text ? (
				<div className="prose-chat rounded-2xl rounded-bl-md border bg-background px-4 py-3 text-sm">
					<ReactMarkdown remarkPlugins={[remarkGfm]}>{b.text}</ReactMarkdown>
				</div>
			) : (
				b.pending &&
				!b.error && (
					<p className="flex items-center gap-2 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin" /> {C.thinking}
					</p>
				)
			)}
			{b.error && (
				<p className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
					<TriangleAlert className="mt-0.5 size-4 shrink-0" /> {b.error}
				</p>
			)}
			{b.model && !b.pending && !b.error && (
				<p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
					<Cpu className="size-3" /> {C.answeredBy} {b.model}
					{b.stats && <span>· {b.stats}</span>}
				</p>
			)}
		</div>
	);
}

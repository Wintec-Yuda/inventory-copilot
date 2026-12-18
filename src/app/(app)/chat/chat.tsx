"use client";

import {
  ArrowUp,
  Check,
  Cpu,
  FileText,
  Loader2,
  TriangleAlert,
  Workflow,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ChatEvent } from "@/app/api/chat/route";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import type { UiMessage, UiRun, UiToolCall } from "@/server/agent/messages";
import { GraphPanel } from "./graph-panel";
import { PoCard, type PoDecision } from "./po-card";
import { ReceiptCard } from "./receipt-card";
import { THREAD_EVENT } from "./thread-list";

type LiveTool = UiToolCall & {
  status: "running" | "ok" | "error";
  ms?: number;
};
type Bubble = Omit<UiMessage, "tools"> & {
  tools: LiveTool[];
  notes?: string[];
  error?: string;
  pending?: boolean;
  stats?: string;
};

const fromUi = (m: UiMessage): Bubble => ({
  ...m,
  tools: m.tools.map((c) => ({
    ...c,
    status: c.ok === false ? "error" : "ok",
  })),
});

export function Chat({
  userName,
  threadId: initialThread,
  initial,
  gudangkuUrl,
}: {
  userName: string;
  threadId?: string;
  initial: UiMessage[];
  gudangkuUrl: string;
}) {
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
      case "step":
        patchLast((b) => {
          const runs = [...(b.runs ?? [])];
          const r = runs.at(-1);
          if (!r) return b;
          const steps = [...r.steps];
          const i = steps.findIndex((x) => x.id === e.step.id);
          if (i >= 0) steps[i] = e.step;
          else steps.push(e.step);
          runs[runs.length - 1] = { ...r, steps };
          return { ...b, runs };
        });
        break;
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
        patchLast((b) => ({
          ...b,
          text: "",
          notes: [...(b.notes ?? []), C.switchedModel(e.from)],
        }));
        break;
      case "token":
        patchLast((b) => ({ ...b, text: b.text + e.text }));
        break;
      case "tool_calls":
        patchLast((b) => ({
          ...b,
          text: "",
          tools: [
            ...b.tools,
            ...e.calls.map((c) => ({ ...c, status: "running" as const })),
          ],
        }));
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
          ...(e.approval.kind === "purchase_order"
            ? {
                po: {
                  toolCallId: "",
                  draft: e.approval.draft,
                  status: "pending" as const,
                },
              }
            : {
                receipt: {
                  invoice: e.approval.invoice,
                  match: e.approval.match,
                  status: "pending" as const,
                },
              }),
          tools: b.tools.map((c) =>
            c.status === "running" ? { ...c, status: "ok" as const } : c,
          ),
        }));
        break;
      case "decided": {
        const a = e.artifact;
        patchLast((b) =>
          a.kind === "purchase_order"
            ? {
                ...b,
                po: {
                  toolCallId: e.toolCallId,
                  draft: a.draft,
                  status: a.decision,
                  saved: a.saved,
                },
              }
            : {
                ...b,
                receipt: {
                  invoice: a.invoice,
                  match: a.match,
                  status: a.decision,
                  result: a.result,
                  error: a.error,
                },
              },
        );
        break;
      }
      case "answer":
        patchLast((b) => ({
          ...b,
          text: e.text || b.text,
          model: e.model ?? b.model,
        }));
        break;
      case "done":
        patchLast((b) => ({
          ...b,
          pending: false,
          stats: `${(e.ms / 1000).toFixed(1)}s · ${e.inputTokens + e.outputTokens} tokens`,
          runs: (b.runs ?? []).map((r, i, all) =>
            i === all.length - 1
              ? {
                  ...r,
                  id: e.runId,
                  model: e.model,
                  ms: e.ms,
                  tokens: e.inputTokens + e.outputTokens,
                }
              : r,
          ),
        }));
        break;
      case "error":
        patchLast((b) => ({
          ...b,
          pending: false,
          error: C.errors[e.message] ?? C.errors.generic,
          runs: (b.runs ?? []).map((r, i, all) =>
            i === all.length - 1
              ? {
                  ...r,
                  error: e.message,
                  steps: r.steps.map((x) =>
                    x.status === "running"
                      ? { ...x, status: "error" as const }
                      : x,
                  ),
                }
              : r,
          ),
        }));
        break;
    }
  }

  const last = messages.at(-1);
  const waitingForApproval =
    last?.po?.status === "pending" || last?.receipt?.status === "pending";
  const [picker, setPicker] = useState<"closed" | "open" | "loading">("closed");
  // Graph panel: follows the latest answer unless the user picked an older one
  const [selected, setSelected] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const shown =
    messages.find((m) => m.id === selected) ??
    [...messages].reverse().find((m) => m.role === "assistant");
  const newRun = (): UiRun => ({
    id: `live${Date.now()}`,
    model: null,
    ms: null,
    tokens: 0,
    steps: [],
  });

  async function pickSample(id: string) {
    setPicker("loading");
    try {
      const res = await fetch(`/api/samples/invoice?id=${id}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setInput(`${C.invoicePicker.prefix}\n\n${body.text}`);
      setPicker("closed");
      box.current?.focus();
    } catch {
      setPicker("open");
      alert(C.invoicePicker.failed);
    }
  }

  function send(text: string) {
    const message = text.trim();
    if (!message || busy || waitingForApproval) return;
    setInput("");
    setMessages((ms) => [
      ...ms,
      { id: `u${Date.now()}`, role: "user", text: message, tools: [] },
      {
        id: `a${Date.now()}`,
        role: "assistant",
        text: "",
        tools: [],
        pending: true,
        runs: [newRun()],
      },
    ]);
    setSelected(null);
    return run({ message, threadId: threadRef.current }, message);
  }

  /** The answer to the approval card continues the same assistant bubble. */
  function decide(decision: PoDecision) {
    if (busy || !threadRef.current) return;
    patchLast((b) => ({
      ...b,
      pending: true,
      error: undefined,
      stats: undefined,
      runs: [...(b.runs ?? []), newRun()],
    }));
    setSelected(null);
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
        const short =
          title && title.length > 60 ? `${title.slice(0, 57)}…` : (title ?? "");
        window.dispatchEvent(
          new CustomEvent(THREAD_EVENT, {
            detail: { id: threadRef.current, title: short },
          }),
        );
      }
    } catch {
      apply({ type: "error", message: "generic" });
    } finally {
      setBusy(false);
      box.current?.focus();
    }
  }

  const panel = (onClose?: () => void) => (
    <GraphPanel
      runs={shown?.runs ?? []}
      live={busy && shown === last}
      onClose={onClose}
    />
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
            {messages.length === 0 ? (
              <div className="pt-10 sm:pt-20">
                <h1 className="text-2xl font-semibold tracking-tight">
                  {C.greeting(userName)}
                </h1>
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
              messages.map((m) =>
                m.role === "user" ? (
                  <UserBubble key={m.id} text={m.text} />
                ) : (
                  <AssistantBubble
                    key={m.id}
                    b={m}
                    busy={busy}
                    gudangkuUrl={gudangkuUrl}
                    onDecide={decide}
                    selected={m === shown}
                    onShowSteps={() => {
                      setSelected(m.id);
                      setPanelOpen(true);
                    }}
                  />
                ),
              )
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
          <div className="relative mx-auto flex max-w-3xl items-end gap-2 px-4 py-3">
            {picker !== "closed" && (
              <div className="absolute right-4 bottom-full left-4 z-10 mb-2 rounded-2xl border bg-background p-3 shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">
                      {C.invoicePicker.title}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {C.invoicePicker.hint}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPicker("closed")}
                    aria-label="Close"
                    className="rounded-md p-1 text-muted-foreground hover:bg-muted"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {Object.entries(C.invoicePicker.samples).map(
                    ([id, sample]) => (
                      <button
                        key={id}
                        type="button"
                        disabled={picker === "loading"}
                        onClick={() => pickSample(id)}
                        className="rounded-xl border px-3 py-2.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40 disabled:opacity-50"
                      >
                        <span className="block text-sm font-medium">
                          {sample.title}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {sample.body}
                        </span>
                      </button>
                    ),
                  )}
                </div>
                {picker === "loading" && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" />{" "}
                    {C.invoicePicker.loading}
                  </p>
                )}
              </div>
            )}
            <button
              type="button"
              disabled={busy || waitingForApproval}
              onClick={() =>
                setPicker((p) => (p === "closed" ? "open" : "closed"))
              }
              className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border bg-background px-3 text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
            >
              <FileText className="size-4" />{" "}
              <span className="hidden sm:inline">{C.invoicePicker.button}</span>
            </button>
            <textarea
              ref={box}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send(input);
                }
              }}
              rows={Math.min(Math.max(input.split("\n").length, 1), 8)}
              maxLength={8000}
              placeholder={
                waitingForApproval ? C.placeholderPending : C.placeholder
              }
              disabled={waitingForApproval}
              className="max-h-40 min-h-11 flex-1 resize-none rounded-xl border bg-background px-3.5 py-2.5 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
            />
            <button
              type="submit"
              disabled={busy || waitingForApproval || !input.trim()}
              aria-label={C.send}
              className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:opacity-40"
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ArrowUp className="size-4" />
              )}
            </button>
          </div>
        </form>
      </div>
      <aside className="hidden w-80 shrink-0 border-l bg-background xl:block">
        {panel()}
      </aside>
      {panelOpen && (
        <div className="fixed inset-0 z-40 xl:hidden">
          <button
            type="button"
            aria-label={t.graph.close}
            className="absolute inset-0 bg-black/30"
            onClick={() => setPanelOpen(false)}
          />
          <div className="absolute inset-y-0 right-0 w-[min(22rem,92vw)] bg-background shadow-xl">
            {panel(() => setPanelOpen(false))}
          </div>
        </div>
      )}
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-h-80 max-w-[85%] overflow-y-auto rounded-2xl rounded-br-md bg-emerald-600 px-4 py-2.5 text-sm whitespace-pre-wrap text-white">
        {text}
      </div>
    </div>
  );
}

function AssistantBubble({
  b,
  busy,
  gudangkuUrl,
  onDecide,
  selected,
  onShowSteps,
}: {
  b: Bubble;
  busy: boolean;
  gudangkuUrl: string;
  onDecide: (d: PoDecision) => void;
  selected: boolean;
  onShowSteps: () => void;
}) {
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
                c.status === "error"
                  ? "border-red-200 bg-red-50 text-red-700"
                  : "bg-background text-muted-foreground",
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
      {b.po && (
        <PoCard
          card={b.po}
          busy={busy && b.po.status === "pending"}
          onDecide={onDecide}
        />
      )}
      {b.receipt && (
        <ReceiptCard
          card={b.receipt}
          busy={busy && b.receipt.status === "pending"}
          gudangkuUrl={gudangkuUrl}
          onDecide={onDecide}
        />
      )}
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
      {((b.model && !b.pending && !b.error) || (b.runs?.length ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          {b.model && !b.pending && !b.error && (
            <span className="flex items-center gap-1.5">
              <Cpu className="size-3" /> {C.answeredBy} {b.model}
              {b.stats && <span>· {b.stats}</span>}
            </span>
          )}
          {(b.runs?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={onShowSteps}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition hover:bg-muted hover:text-foreground",
                selected && "xl:bg-emerald-50 xl:text-emerald-700",
              )}
            >
              <Workflow className="size-3" /> {t.graph.showSteps}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

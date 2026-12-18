"use client";

import {
  Check,
  ChevronRight,
  CircleDashed,
  Hand,
  Loader2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import type { UiRun } from "@/server/agent/messages";
import type { RunStep } from "@/server/db/schema";

/* Fixed layout of the agent graph (same nodes and edges as src/server/agent/graph.ts). */
const W = 360;
const NODE_W = 90;
const NODE_H = 24;
const POS: Record<string, [number, number]> = {
  __start__: [175, 16],
  __end__: [50, 66],
  agent: [175, 66],
  tools: [60, 134],
  draft_po: [175, 134],
  extract_invoice: [290, 134],
  approve_po: [175, 196],
  match_invoice: [290, 196],
  approve_receipt: [290, 258],
  post_receipt: [290, 320],
};
const L = 175 - NODE_W / 2; // agent left edge
const R = 175 + NODE_W / 2; // agent right edge
/** [from, to, path]; dashed paths return to the agent */
const EDGES: [string, string, string, boolean?][] = [
  ["__start__", "agent", "M175,28 V54"],
  ["agent", "__end__", `M${L},66 H76`],
  ["agent", "tools", "M160,78 L72,122"],
  ["agent", "draft_po", "M175,78 V122"],
  ["agent", "extract_invoice", "M190,78 L278,122"],
  ["draft_po", "approve_po", "M175,146 V184"],
  ["extract_invoice", "match_invoice", "M290,146 V184"],
  ["match_invoice", "approve_receipt", "M290,208 V246"],
  ["approve_receipt", "post_receipt", "M290,270 V308"],
  ["tools", "agent", "M88,122 L148,78", true],
  [
    "approve_po",
    "agent",
    `M${R},196 H226 Q232,196 232,190 V78 Q232,72 226,72 H${R}`,
    true,
  ],
  [
    "post_receipt",
    "agent",
    `M335,320 H346 Q352,320 352,314 V66 Q352,60 346,60 H${R}`,
    true,
  ],
];
const PAUSE_NODES = new Set(["approve_po", "approve_receipt"]);

function nodeState(node: string, steps: RunStep[]) {
  const mine = steps.filter((s) => s.node === node);
  const last = mine.at(-1);
  if (!last) return "idle" as const;
  return (last.status ?? "done") as NonNullable<RunStep["status"]>;
}

/** Edges actually taken in these steps, including START and END. */
function takenEdges(steps: RunStep[], finished: boolean) {
  const path = ["__start__", ...steps.map((s) => s.node)];
  if (
    finished &&
    steps.at(-1)?.node === "agent" &&
    steps.at(-1)?.status === "done"
  )
    path.push("__end__");
  const taken = new Set<string>();
  for (let i = 1; i < path.length; i++) taken.add(`${path[i - 1]}>${path[i]}`);
  return taken;
}

export function GraphDiagram({
  steps,
  finished,
}: {
  steps: RunStep[];
  finished: boolean;
}) {
  const taken = takenEdges(steps, finished);
  const states = Object.fromEntries(
    Object.keys(POS).map((n) => [n, nodeState(n, steps)]),
  );
  if (steps.length) states.__start__ = "done";
  if (taken.has("agent>__end__")) states.__end__ = "done";

  return (
    <svg
      viewBox={`0 0 ${W} 345`}
      className="w-full"
      role="img"
      aria-label="Agent graph"
    >
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
        </marker>
      </defs>
      {EDGES.map(([a, b, d, back]) => {
        const on = taken.has(`${a}>${b}`);
        return (
          <path
            key={`${a}-${b}`}
            d={d}
            fill="none"
            markerEnd="url(#arrow)"
            strokeWidth={on ? 1.75 : 1}
            strokeDasharray={back ? "3 3" : undefined}
            className={cn(
              "transition-colors duration-300",
              on ? "text-emerald-500" : "text-border",
            )}
            stroke="currentColor"
          />
        );
      })}
      {Object.entries(POS).map(([node, [x, y]]) => {
        const st = states[node];
        const terminal = node.startsWith("__");
        const w = terminal ? 52 : NODE_W;
        return (
          <g key={node} transform={`translate(${x - w / 2},${y - NODE_H / 2})`}>
            <rect
              width={w}
              height={NODE_H}
              rx={terminal ? NODE_H / 2 : 7}
              className={cn(
                "transition-all duration-300",
                st === "running" &&
                  "animate-pulse fill-emerald-100 stroke-emerald-500",
                st === "done" && "fill-emerald-50 stroke-emerald-400",
                st === "interrupted" && "fill-amber-50 stroke-amber-400",
                st === "error" && "fill-red-50 stroke-red-400",
                st === "idle" && "fill-background stroke-border",
              )}
              strokeWidth={st === "running" ? 2 : 1}
            />
            <text
              x={w / 2}
              y={NODE_H / 2 + 3.5}
              textAnchor="middle"
              className={cn(
                "font-mono",
                node.length + (PAUSE_NODES.has(node) ? 2 : 0) > 14
                  ? "text-[8.5px]"
                  : "text-[10px]",
                st === "idle"
                  ? "fill-muted-foreground"
                  : st === "interrupted"
                    ? "fill-amber-800"
                    : st === "error"
                      ? "fill-red-700"
                      : "fill-emerald-900",
              )}
            >
              {terminal ? node.replaceAll("_", "").toUpperCase() : node}
              {PAUSE_NODES.has(node) ? " ⏸" : ""}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const fmtArgs = (args: unknown) => {
  const s = JSON.stringify(args ?? {});
  return s === "{}" ? "" : s;
};

function StepRow({ step }: { step: RunStep }) {
  const { t, f } = useI18n();
  const G = t.graph;
  const [open, setOpen] = useState(false);
  const tools =
    step.tools ??
    (step.tool
      ? [{ id: step.tool, name: step.tool, args: step.args, ok: step.ok }]
      : []);
  const status = step.status ?? (step.ok === false ? "error" : "done");

  return (
    <li className="py-2">
      <div className="flex items-center gap-2 text-xs">
        {status === "running" ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-emerald-600" />
        ) : status === "interrupted" ? (
          <Hand className="size-3.5 shrink-0 text-amber-600" />
        ) : status === "error" ? (
          <X className="size-3.5 shrink-0 text-red-600" />
        ) : (
          <Check className="size-3.5 shrink-0 text-emerald-600" />
        )}
        <span className="font-mono font-medium">{step.node}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {status === "interrupted" ? G.waiting : G.nodes[step.node]}
        </span>
        {step.ms != null && (
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {f.number(step.ms)} ms
          </span>
        )}
      </div>
      {(step.model || step.tokens) && (
        <p className="mt-0.5 pl-5.5 text-[11px] text-muted-foreground">
          {step.model}
          {step.tokens ? ` · ${f.number(step.tokens)} tokens` : ""}
        </p>
      )}
      {tools.length > 0 && (
        <ul className="mt-1 space-y-1 pl-5.5">
          {tools.map((c) => {
            const args = fmtArgs(c.args);
            return (
              <li key={c.id} className="text-[11px]">
                <button
                  type="button"
                  onClick={() => setOpen((o) => !o)}
                  className={cn(
                    "flex w-full items-center gap-1 text-left",
                    !args && "cursor-default",
                  )}
                >
                  {args ? (
                    <ChevronRight
                      className={cn(
                        "size-3 transition-transform",
                        open && "rotate-90",
                      )}
                    />
                  ) : (
                    <span className="w-3" />
                  )}
                  <span
                    className={cn(
                      "font-mono",
                      c.ok === false ? "text-red-700" : "text-foreground",
                    )}
                  >
                    {c.name}
                  </span>
                  {c.ok === false && (
                    <span className="text-red-700">· {G.failed}</span>
                  )}
                </button>
                {args && (
                  <pre
                    className={cn(
                      "mt-0.5 ml-4 overflow-x-auto rounded-md bg-muted px-2 py-1 font-mono text-[10px] leading-relaxed",
                      open ? "whitespace-pre-wrap" : "truncate",
                    )}
                  >
                    {open ? JSON.stringify(c.args, null, 2) : args}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** Right-hand panel: the graph with the selected message's path, and its steps. */
export function GraphPanel({
  runs,
  live,
  onClose,
}: {
  runs: UiRun[];
  live: boolean;
  onClose?: () => void;
}) {
  const { t, f } = useI18n();
  const G = t.graph;
  const steps = runs.flatMap((r) => r.steps);
  const latest = runs.at(-1);
  const totals = runs.reduce(
    (a, r) => ({ ms: a.ms + (r.ms ?? 0), tokens: a.tokens + r.tokens }),
    { ms: 0, tokens: 0 },
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <p className="text-sm font-medium">{G.title}</p>
          <p className="text-[11px] text-muted-foreground">
            {live ? G.running : runs.length ? G.selected : G.empty}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={G.close}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-3 pt-3">
          <GraphDiagram steps={steps} finished={!live} />
        </div>
        {runs.length > 0 ? (
          <div className="px-4 pb-4">
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl border bg-muted/30 p-2.5 text-center">
              <div>
                <p className="text-[10px] text-muted-foreground uppercase">
                  {G.steps}
                </p>
                <p className="text-sm font-medium tabular-nums">
                  {steps.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase">
                  {G.time}
                </p>
                <p className="text-sm font-medium tabular-nums">
                  {live ? "…" : `${(totals.ms / 1000).toFixed(1)} s`}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase">
                  Tokens
                </p>
                <p className="text-sm font-medium tabular-nums">
                  {live && !totals.tokens
                    ? "…"
                    : f.number(
                        totals.tokens ||
                          steps.reduce((s, x) => s + (x.tokens ?? 0), 0),
                      )}
                </p>
              </div>
            </div>
            {runs.map((r, i) => (
              <div key={r.id}>
                {i > 0 && (
                  <p className="mt-3 flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
                    <CircleDashed className="size-3.5" /> {G.resumed}
                  </p>
                )}
                <ol className="divide-y">
                  {r.steps.map((s, j) => (
                    <StepRow key={s.id ?? `${r.id}-${j}`} step={s} />
                  ))}
                </ol>
                {r.error && (
                  <p className="text-xs text-red-700">{G.runFailed}</p>
                )}
              </div>
            ))}
            {latest?.model && !live && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {G.lastModel} <span className="font-mono">{latest.model}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="px-4 pb-4 text-xs text-muted-foreground">{G.hint}</p>
        )}
      </div>
    </div>
  );
}

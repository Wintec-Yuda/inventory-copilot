// Spike: does Gemini (free tier) do tool calling + structured output through LangGraph?
// Run: node --env-file=../.env.local spike.mjs [model]
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { tool } from "@langchain/core/tools";
import { HumanMessage } from "@langchain/core/messages";
import { MessagesAnnotation, StateGraph, START, END } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { z } from "zod";

const key = process.env.GOOGLE_API_KEY;
if (!key) {
	console.log("GOOGLE_API_KEY is empty in .env.local");
	process.exit(1);
}

// 1. Which models does this key see?
const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
	headers: { "x-goog-api-key": key },
});
console.log("list models:", res.status);
if (!res.ok) {
	console.log((await res.text()).slice(0, 400));
	process.exit(1);
}
const { models } = await res.json();
const chat = models
	.filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
	.map((m) => m.name.replace("models/", ""))
	.filter((n) => /gemini/.test(n) && !/image|tts|audio|live|embedding/.test(n));
console.log("gemini chat models:", chat.join(", "));

const modelName = process.argv[2] ?? chat.find((n) => /flash/.test(n) && !/lite|preview|exp/.test(n)) ?? chat[0];
console.log("using:", modelName);

// 2. A tiny graph: agent -> tools -> agent
const getStock = tool(
	async ({ warehouse }) =>
		JSON.stringify([
			{ sku: "LMP-012", name: "Lampu LED 12W", warehouse, qty: 8, min: 20 },
			{ sku: "KBL-001", name: "Kabel NYM 2x1.5", warehouse, qty: 3, min: 10 },
		]),
	{
		name: "get_low_stock",
		description: "List products below minimum stock in a warehouse.",
		schema: z.object({ warehouse: z.string().describe("Warehouse name, e.g. Kediri") }),
	},
);

const llm = new ChatGoogleGenerativeAI({ model: modelName, apiKey: key, temperature: 0, maxRetries: 1 });
const withTools = llm.bindTools([getStock]);

const graph = new StateGraph(MessagesAnnotation)
	.addNode("agent", async (s) => ({ messages: [await withTools.invoke(s.messages)] }))
	.addNode("tools", new ToolNode([getStock]))
	.addEdge(START, "agent")
	.addConditionalEdges("agent", (s) => (s.messages.at(-1).tool_calls?.length ? "tools" : END))
	.addEdge("tools", "agent")
	.compile();

let t = Date.now();
const out = await graph.invoke({
	messages: [new HumanMessage("Produk apa yang stoknya di bawah minimum di gudang Kediri? Jawab singkat dalam bahasa Indonesia.")],
});
const calls = out.messages.flatMap((m) => m.tool_calls ?? []);
console.log("\ntool calls:", JSON.stringify(calls.map((c) => ({ name: c.name, args: c.args }))));
console.log("answer:", out.messages.at(-1).content);
console.log("graph ms:", Date.now() - t);

// 3. Structured output (invoice extraction)
const Invoice = z.object({
	supplier: z.string(),
	invoiceNumber: z.string(),
	poNumber: z.string().optional().describe("PO reference if present"),
	items: z.array(z.object({ description: z.string(), quantity: z.number(), unitPrice: z.number() })),
});
t = Date.now();
const inv = await llm.withStructuredOutput(Invoice).invoke(
	`Extract this invoice:\nCV Sinar Terang\nInvoice INV/2026/1207\nRef PO-2026-00004\n1. Lampu LED 12W  40 pcs x Rp 23.500\n2. Kabel NYM 2x1.5  5 roll x Rp 412.000\nTotal Rp 2.999.999`,
);
console.log("\nstructured:", JSON.stringify(inv));
console.log("structured ms:", Date.now() - t);

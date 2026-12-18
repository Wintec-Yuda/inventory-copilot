import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { textOf, toUiMessages } from "@/server/agent/messages";

describe("textOf", () => {
	it("reads plain strings and Gemini part arrays", () => {
		expect(textOf("hi")).toBe("hi");
		expect(textOf([{ type: "text", text: "a" }, { type: "thinking", thinking: "x" }, { type: "text", text: "b" }])).toBe("ab");
		expect(textOf(undefined)).toBe("");
	});
});

describe("toUiMessages", () => {
	it("folds tool calls and the final answer of one turn into a single assistant bubble", () => {
		const ui = toUiMessages([
			new HumanMessage({ id: "h1", content: "low stock?" }),
			new AIMessage({ id: "a1", content: "", tool_calls: [{ id: "c1", name: "get_low_stock", args: { limit: 5 } }] }),
			new ToolMessage({ content: '[{"sku":"ELK-004"}]', tool_call_id: "c1", name: "get_low_stock" }),
			new AIMessage({ id: "a2", content: "ELK-004 is out.", response_metadata: { model_label: "gemini-2.5-flash" } }),
			new HumanMessage({ id: "h2", content: "thanks" }),
		]);
		expect(ui).toHaveLength(3);
		expect(ui[1]).toMatchObject({ role: "assistant", text: "ELK-004 is out.", model: "gemini-2.5-flash" });
		expect(ui[1].tools).toEqual([{ id: "c1", name: "get_low_stock", args: { limit: 5 }, ok: true }]);
		expect(ui[2]).toMatchObject({ role: "user", text: "thanks" });
	});

	it("marks a tool that returned an error", () => {
		const ui = toUiMessages([
			new HumanMessage("x"),
			new AIMessage({ content: "", tool_calls: [{ id: "c1", name: "search_products", args: {} }] }),
			new ToolMessage({ content: '{"error":"Unknown warehouse"}', tool_call_id: "c1" }),
		]);
		expect(ui[1].tools[0].ok).toBe(false);
	});
});

// Creates LangGraph's checkpoint tables in the copilot schema. Safe to run repeatedly.
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

const saver = PostgresSaver.fromConnString(process.env.DATABASE_URL!, { schema: "copilot" });
await saver.setup();
await saver.end();
console.log("checkpointer tables ready in schema copilot");

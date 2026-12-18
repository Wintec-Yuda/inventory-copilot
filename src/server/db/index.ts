import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

// Supabase transaction pooler (port 6543): prepare: false is required, and max_pipeline: 1 because
// the pooler stalls when postgres-js pipelines queries on one connection (found while deploying Gudangku).
export const client =
	globalForDb.pg ??
	postgres(url, { prepare: false, fetch_types: false, max: 3, max_pipeline: 1, idle_timeout: 20, connect_timeout: 10 });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema, casing: "snake_case" });
export type Db = typeof db;

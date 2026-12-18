import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: process.env.ENV_FILE ?? ".env.local" });

export default defineConfig({
	dialect: "postgresql",
	schema: "./src/server/db/schema.ts",
	out: "./drizzle",
	casing: "snake_case",
	// Only manage the copilot schema; Gudangku owns public and its own drizzle.__drizzle_migrations.
	schemaFilter: ["copilot"],
	migrations: { schema: "copilot", table: "__drizzle_migrations" },
	dbCredentials: { url: process.env.DATABASE_URL! },
});

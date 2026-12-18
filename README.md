# Gudangku Copilot

AI assistant for [Gudangku](https://y-inventory.vercel.app), a multi-warehouse inventory demo. Ask about stock in plain language, draft purchase orders, and check supplier invoices against them. Every action that changes data waits for a person to approve it.

Built with Next.js, LangGraph (JS) and Google Gemini, with OpenRouter as a fallback. It reads and writes Gudangku data only through Gudangku's internal agent API, so the same stock rules, approvals and audit log apply.

**Status:** in development. The design is in [docs/DESIGN.md](docs/DESIGN.md) (in Indonesian); `spike/` holds the first test of Gemini tool calling and structured output.

## Run the spike

```bash
cd spike
npm install
node --env-file=../.env.local spike.mjs gemini-2.5-flash
```

`.env.local` needs `GOOGLE_API_KEY` (from Google AI Studio). It is gitignored.

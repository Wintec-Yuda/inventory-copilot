import { SAMPLE_IDS, sampleInvoice, type SampleId } from "@/server/samples";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";

/** GET /api/samples/invoice?id=match|price|short → { text } for the composer. */
export async function GET(req: Request) {
	if (!(await currentUser())) return Response.json({ error: "not_signed_in" }, { status: 401 });
	const id = new URL(req.url).searchParams.get("id") as SampleId;
	if (!SAMPLE_IDS.includes(id)) return Response.json({ error: "unknown_sample" }, { status: 400 });
	try {
		return Response.json({ text: await sampleInvoice(id) });
	} catch (err) {
		console.error("sample invoice failed", err);
		return Response.json({ error: "sample_unavailable" }, { status: 503 });
	}
}

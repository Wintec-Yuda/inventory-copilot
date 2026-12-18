import { currentUser } from "@/server/session";
import { Chat } from "./chat";

/** `?q=` pre-fills the message box (links from Gudangku). It is never sent without the user pressing send. */
export default async function NewChat({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
	const user = (await currentUser())!;
	const { q } = await searchParams;
	const draft = (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 500) ?? "";
	return <Chat key={`new-${draft}`} userName={user.name} initial={[]} draft={draft} gudangkuUrl={(process.env.GUDANGKU_API_URL ?? "").replace(/\/$/, "")} />;
}

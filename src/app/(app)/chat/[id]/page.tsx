import { notFound } from "next/navigation";
import { currentUser } from "@/server/session";
import { loadThread } from "@/server/threads";
import { Chat } from "../chat";

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const user = (await currentUser())!;
	if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
	const data = await loadThread(user.id, id);
	if (!data) notFound();
	return <Chat key={id} userName={user.name} threadId={id} initial={data.messages} gudangkuUrl={(process.env.GUDANGKU_API_URL ?? "").replace(/\/$/, "")} />;
}

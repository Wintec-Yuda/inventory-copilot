import { currentUser } from "@/server/session";
import { Chat } from "./chat";

export default async function NewChat() {
	const user = (await currentUser())!;
	return <Chat key="new" userName={user.name} initial={[]} gudangkuUrl={(process.env.GUDANGKU_API_URL ?? "").replace(/\/$/, "")} />;
}

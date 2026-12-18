import { redirect } from "next/navigation";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { getI18n } from "@/i18n/server";
import { currentUser } from "@/server/session";
import { listThreads } from "@/server/threads";
import { ThreadList } from "./chat/thread-list";
import { UserMenu } from "./chat/user-menu";

export const dynamic = "force-dynamic";

export default async function ChatLayout({ children }: { children: React.ReactNode }) {
	const user = await currentUser();
	if (!user) redirect("/#start");
	const [{ t }, threads] = await Promise.all([getI18n(), listThreads(user.id)]);

	return (
		<div className="flex h-dvh bg-muted/30">
			<aside className="hidden w-64 shrink-0 flex-col border-r bg-background md:flex">
				<div className="flex h-14 items-center border-b px-4">
					<Logo className="text-sm" />
				</div>
				<ThreadList threads={threads.map((th) => ({ ...th, updatedAt: th.updatedAt.toISOString() }))} />
				<p className="border-t px-4 py-3 text-[11px] leading-relaxed text-muted-foreground">{t.chat.disclaimer}</p>
			</aside>
			<div className="flex min-w-0 flex-1 flex-col">
				<header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background px-4">
					<Logo className="text-sm md:hidden" />
					<div className="hidden md:block" />
					<div className="flex items-center gap-2">
						<LanguageSwitcher />
						<UserMenu user={user} />
					</div>
				</header>
				{children}
			</div>
		</div>
	);
}

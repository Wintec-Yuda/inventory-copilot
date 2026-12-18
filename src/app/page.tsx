import { ArrowRight, ClipboardCheck, Database, GitBranch, ShieldCheck, Sparkles, UserRound, Zap } from "lucide-react";
import Link from "next/link";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Logo } from "@/components/logo";
import { getI18n } from "@/i18n/server";
import { DEMO_USERS, type Role } from "@/lib/demo-users";
import { signInAs } from "@/server/actions/session";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";

const GUDANGKU = "https://y-inventory.vercel.app";
const GITHUB = "https://github.com/Wintec-Yuda/inventory-copilot";
const PORTFOLIO = "https://m-yuda.vercel.app";
const ROLE_ICONS: Record<Role, typeof UserRound> = { staff: UserRound, manager: ClipboardCheck, admin: ShieldCheck };
const HOW_ICONS = [Database, GitBranch, Zap];

export default async function Landing() {
	const [{ t }, user] = await Promise.all([getI18n(), currentUser()]);
	const L = t.landing;

	return (
		<div className="min-h-dvh bg-gradient-to-b from-emerald-50/60 via-background to-background">
			<header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
				<Logo />
				<div className="flex items-center gap-3">
					<LanguageSwitcher />
					<a href={GUDANGKU} target="_blank" rel="noreferrer" className="hidden text-sm text-muted-foreground hover:text-foreground sm:inline">
						{t.common.openGudangku}
					</a>
				</div>
			</header>

			<main className="mx-auto max-w-5xl px-5">
				<section className="pt-10 pb-12 sm:pt-16">
					<span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-xs font-medium text-emerald-700">
						<Sparkles className="size-3.5" /> {L.badge}
					</span>
					<h1 className="mt-5 max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{L.title}</h1>
					<p className="mt-4 max-w-2xl text-lg text-pretty text-muted-foreground">{L.lead}</p>
					<p className="mt-4 font-mono text-xs text-muted-foreground">{L.stack}</p>
				</section>

				<section id="start" className="scroll-mt-6 pb-14">
					<h2 className="text-xl font-semibold tracking-tight">{L.pick}</h2>
					<p className="mt-1 text-sm text-muted-foreground">{L.pickHint}</p>
					<div className="mt-5 grid gap-3 sm:grid-cols-3">
						{DEMO_USERS.map((u) => {
							const Icon = ROLE_ICONS[u.role];
							const current = user?.id === u.id;
							return (
								<form key={u.id} action={signInAs.bind(null, u.id)}>
									<button
										type="submit"
										className="group flex w-full items-center gap-3 rounded-2xl border bg-background p-4 text-left transition hover:border-emerald-300 hover:shadow-sm"
									>
										<span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
											<Icon className="size-5" />
										</span>
										<span className="flex-1">
											<span className="block text-sm font-medium">
												{current ? L.continue : `${L.enter} ${t.common.roles[u.role]}`}
											</span>
											<span className="block text-xs text-muted-foreground">{u.name}</span>
										</span>
										<ArrowRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-emerald-700" />
									</button>
								</form>
							);
						})}
					</div>
				</section>

				<section className="grid gap-4 border-t py-12 sm:grid-cols-3">
					{L.how.map((h, i) => {
						const Icon = HOW_ICONS[i];
						return (
							<div key={h.title}>
								<Icon className="size-5 text-emerald-700" />
								<h3 className="mt-3 font-medium">{h.title}</h3>
								<p className="mt-1 text-sm text-muted-foreground">{h.body}</p>
							</div>
						);
					})}
				</section>
			</main>

			<footer className="border-t">
				<div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground">
					<p>{L.footer}</p>
					<div className="flex gap-4">
						<a href={GITHUB} target="_blank" rel="noreferrer" className="hover:text-foreground">GitHub</a>
						<a href={PORTFOLIO} target="_blank" rel="noreferrer" className="hover:text-foreground">Portfolio</a>
					</div>
				</div>
			</footer>
		</div>
	);
}

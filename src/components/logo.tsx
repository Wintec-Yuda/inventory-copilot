import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
	return (
		<span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)}>
			<span className="grid size-7 place-items-center rounded-lg bg-emerald-600 text-white">
				<Sparkles className="size-4" />
			</span>
			Gudangku <span className="text-emerald-700">Copilot</span>
		</span>
	);
}

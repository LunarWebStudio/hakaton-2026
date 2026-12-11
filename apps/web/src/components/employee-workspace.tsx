import { Link } from "@tanstack/react-router";
import { FileCheck2, LogOut } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function WorkspaceBrand() {
	return (
		<div className="flex items-center gap-3">
			<span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
				<FileCheck2 aria-hidden="true" className="size-5" />
			</span>
			<span className="text-sm font-bold leading-tight sm:text-base">
				Ознакомление с документами
			</span>
		</div>
	);
}

export function WorkspaceLayout({
	name,
	children,
}: {
	name: string;
	children: ReactNode;
}) {
	return (
		<div className="min-h-svh bg-[#f6f6f7]">
			<header className="border-b bg-white">
				<div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 sm:px-8">
					<WorkspaceBrand />
					<div className="flex items-center gap-4">
						<span className="hidden max-w-48 truncate text-sm font-medium sm:block">
							{name}
						</span>
						<Button asChild variant="outline" className="gap-1.5 border-border">
							<Link to="/auth/sign-out">
								<LogOut aria-hidden="true" />
								Выйти
							</Link>
						</Button>
					</div>
				</div>
			</header>
			<main className="mx-auto max-w-6xl px-4 py-7 sm:px-8 sm:py-10">
				{children}
			</main>
		</div>
	);
}

export function CertificateStatus({ linked }: { linked: boolean }) {
	return (
		<span
			className={
				linked
					? "inline-flex rounded-full bg-[#E0F4ED] px-3 py-1 text-sm font-medium text-[#155745]"
					: "inline-flex rounded-full bg-[#FFF2CA] px-3 py-1 text-sm font-medium text-[#684A00]"
			}
		>
			{linked ? "ЭП привязана" : "ЭП не привязана"}
		</span>
	);
}

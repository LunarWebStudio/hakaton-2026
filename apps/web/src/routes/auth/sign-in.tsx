import { createFileRoute, useNavigate } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import { WorkspaceBrand } from "@/components/employee-workspace";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/auth/sign-in")({
	component: SignInPage,
});

function SignInPage() {
	const navigate = useNavigate();
	const [ready, setReady] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		setReady(true);
	}, []);

	async function signIn(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		setSubmitting(true);
		setError(null);
		try {
			const result = await authClient.signIn.email({
				email: String(data.get("email") ?? "").trim(),
				password: String(data.get("password") ?? ""),
			});
			if (result.error) {
				setError(
					result.error.status && result.error.status >= 500
						? "Сервис входа недоступен. Попробуйте ещё раз."
						: "Проверьте электронную почту и пароль.",
				);
				return;
			}
			await navigate({ to: "/", replace: true, viewTransition: false });
		} catch {
			setError("Сервис входа недоступен. Попробуйте ещё раз.");
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<main className="grid min-h-svh place-items-center bg-secondary px-4 py-8">
			<section className="w-full max-w-[440px] rounded-xl border bg-white p-6 shadow-sm sm:p-8">
				<WorkspaceBrand />
				<h1 className="mt-8 text-3xl font-semibold">Вход в кабинет</h1>
				<form className="mt-6 grid gap-5" method="post" onSubmit={signIn}>
					<div className="grid gap-2">
						<Label htmlFor="sign-in-email">Электронная почта</Label>
						<input
							autoComplete="username"
							className="workspace-input"
							disabled={!ready || submitting}
							id="sign-in-email"
							name="email"
							required
							type="email"
						/>
					</div>
					<div className="grid gap-2">
						<Label htmlFor="sign-in-password">Пароль</Label>
						<input
							autoComplete="current-password"
							className="workspace-input"
							disabled={!ready || submitting}
							id="sign-in-password"
							name="password"
							required
							type="password"
						/>
					</div>
					{error && (
						<p
							role="alert"
							className="rounded-md bg-[#FDE8EB] p-3 text-sm text-[#A40517]"
						>
							{error}
						</p>
					)}
					<Button type="submit" disabled={!ready || submitting}>
						{submitting ? "Входим…" : "Войти"}
					</Button>
				</form>
			</section>
		</main>
	);
}

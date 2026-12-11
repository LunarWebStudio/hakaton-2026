import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_landing/")({
	async beforeLoad({ context }) {
		const session = await context.orpc.users.session.get
			.call()
			.catch(() => null);
		throw redirect({
			to:
				session?.user.role === "ADMIN"
					? "/admin"
					: session
						? "/employee"
						: "/auth/sign-in",
		});
	},
});

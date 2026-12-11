import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { WorkspaceLayout } from "@/components/employee-workspace";

export const Route = createFileRoute("/admin")({
	async beforeLoad(ctx) {
		const session = await ctx.context.orpc.users.session.get.call();
		if (!session) {
			throw redirect({ to: "/auth/sign-in" });
		}
		if (session.user.role !== "ADMIN") {
			throw redirect({ to: "/employee" });
		}
		return { session };
	},
	component: AdminLayout,
});

function AdminLayout() {
	const { session } = Route.useRouteContext();
	return (
		<WorkspaceLayout name={session.user.name}>
			<Outlet />
		</WorkspaceLayout>
	);
}

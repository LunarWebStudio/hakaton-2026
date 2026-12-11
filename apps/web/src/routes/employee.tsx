import { createFileRoute, redirect } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { EmployeeDocuments } from "@/components/employee-documents";
import {
	CertificateStatus,
	WorkspaceLayout,
} from "@/components/employee-workspace";

export const Route = createFileRoute("/employee")({
	async beforeLoad({ context }) {
		const session = await context.orpc.users.session.get.call();
		if (!session) throw redirect({ to: "/auth/sign-in" });
		if (session.user.role === "ADMIN") throw redirect({ to: "/admin" });
		return { session };
	},
	loader: ({ context }) => context.orpc.employees.me.call(),
	component: EmployeePage,
});

function EmployeePage() {
	const { session } = Route.useRouteContext();
	const employee = Route.useLoaderData();
	const linked = Boolean(employee?.certificateThumbprint);
	return (
		<WorkspaceLayout name={session.user.name}>
			<h1 className="mb-6 text-3xl font-semibold tracking-tight">
				Профиль сотрудника
			</h1>
			<div className="grid gap-4 lg:grid-cols-2">
				<section
					aria-label="Учётная запись"
					className="rounded-xl border bg-white p-5 sm:p-6"
				>
					<h2 className="text-xl font-semibold">
						{employee?.name ?? session.user.name}
					</h2>
					<dl className="mt-4 grid gap-3 text-sm">
						<div>
							<dt className="text-muted-foreground">Электронная почта</dt>
							<dd className="break-all font-medium">
								{employee?.email ?? session.user.email}
							</dd>
						</div>
						{employee?.department && (
							<div>
								<dt className="text-muted-foreground">Подразделение</dt>
								<dd className="font-medium">{employee.department}</dd>
							</div>
						)}
						{employee?.position && (
							<div>
								<dt className="text-muted-foreground">Должность</dt>
								<dd className="font-medium">{employee.position}</dd>
							</div>
						)}
						{employee?.employeeNumber && (
							<div>
								<dt className="text-muted-foreground">Табельный номер</dt>
								<dd className="font-medium">{employee.employeeNumber}</dd>
							</div>
						)}
					</dl>
				</section>
				<section
					aria-label="Электронная подпись"
					className="rounded-xl border bg-white p-5 sm:p-6"
				>
					<div className="flex flex-wrap items-center justify-between gap-3">
						<h2 className="flex items-center gap-2 text-xl font-semibold">
							<ShieldCheck aria-hidden="true" className="size-5 text-primary" />
							Электронная подпись
						</h2>
					</div>
					{[
						["КриптоПро", employee?.certificateThumbprint],
						["Госключ", employee?.goskeyThumbprint],
					].map(([name, fingerprint]) => (
						<div key={name} className="mt-4">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="font-medium">{name}</span>
								<CertificateStatus linked={Boolean(fingerprint)} />
							</div>
							{fingerprint && (
								<p className="mt-1 break-all font-mono text-sm">
									{fingerprint}
								</p>
							)}
						</div>
					))}
					{!linked && !employee?.goskeyThumbprint && (
						<p className="mt-4 text-sm text-muted-foreground">
							Сертификаты привязывает администратор. Узнать отпечаток Госключа
							можно при загрузке подписи в назначенном документе.
						</p>
					)}
				</section>
			</div>
			<EmployeeDocuments
				employeeId={session.user.id}
				certificateThumbprint={employee?.certificateThumbprint ?? null}
			/>
		</WorkspaceLayout>
	);
}

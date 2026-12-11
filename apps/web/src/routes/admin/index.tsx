import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Plus, Search } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { AdminDocuments } from "@/components/admin-documents";
import { SigningWorkstation } from "@/components/signing-workstation";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { listSigningCertificates } from "@/lib/cryptopro";
import { client } from "@/lib/orpc";

export const Route = createFileRoute("/admin/")({
	async loader({ context }) {
		const [employees, documents] = await Promise.all([
			context.orpc.employees.list.call(),
			context.orpc.documents.adminList.call({}),
		]);
		return { employees, documents };
	},
	component: EmployeeDirectory,
});

type Employee = Awaited<ReturnType<typeof client.employees.list>>[number];

const employeeFields = [
	{ name: "name", label: "ФИО", required: true },
	{
		name: "email",
		label: "Электронная почта для входа",
		type: "email",
		required: true,
	},
	{
		name: "password",
		label: "Пароль для входа",
		type: "password",
		minLength: 8,
		autoComplete: "new-password",
		required: true,
	},
	{ name: "employeeNumber", label: "Табельный номер" },
	{ name: "department", label: "Подразделение" },
	{ name: "position", label: "Должность" },
];

function EmployeeDirectory() {
	const { employees, documents } = Route.useLoaderData();
	const [filter, setFilter] = useState("");
	const [createOpen, setCreateOpen] = useState(false);
	const search = filter.trim().toLocaleLowerCase("ru");
	const visibleEmployees = employees.filter((employee) =>
		[
			employee.name,
			employee.email,
			employee.employeeNumber,
			employee.department,
		].some((value) => value?.toLocaleLowerCase("ru").includes(search)),
	);

	return (
		<>
			<div className="mb-6 flex flex-wrap items-center justify-between gap-4">
				<h1 className="text-3xl font-semibold tracking-tight">Сотрудники</h1>
				<Dialog open={createOpen} onOpenChange={setCreateOpen}>
					<DialogTrigger asChild>
						<Button>
							<Plus aria-hidden="true" />
							Добавить сотрудника
						</Button>
					</DialogTrigger>
					<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:p-6">
						<DialogHeader>
							<div className="grid gap-2 text-left">
								<DialogTitle>Новый сотрудник</DialogTitle>
								<DialogDescription>
									Сотрудник войдёт в кабинет по указанной почте и паролю.
								</DialogDescription>
							</div>
						</DialogHeader>
						<CreateEmployeeForm onSaved={() => setCreateOpen(false)} />
					</DialogContent>
				</Dialog>
			</div>

			<section
				aria-label="Список сотрудников"
				className="overflow-hidden rounded-xl border bg-white"
			>
				{employees.length > 0 && (
					<div className="border-b p-4 sm:px-6">
						<Label htmlFor="employee-filter" className="sr-only">
							Поиск по сотрудникам
						</Label>
						<div className="relative max-w-md">
							<Search
								aria-hidden="true"
								className="absolute left-3 top-3 size-5 text-muted-foreground"
							/>
							<input
								className="workspace-input pl-10"
								id="employee-filter"
								onChange={(event) => setFilter(event.target.value)}
								placeholder="Поиск по ФИО, почте или табельному номеру"
								type="search"
								value={filter}
							/>
						</div>
					</div>
				)}
				{visibleEmployees.length > 0 ? (
					<ul className="divide-y">
						{visibleEmployees.map((employee) => (
							<li
								className="grid gap-3 p-4 sm:px-6 lg:grid-cols-[minmax(13rem,1.3fr)_minmax(12rem,1fr)_auto] lg:items-center"
								key={employee.id}
							>
								<div className="min-w-0">
									<p className="font-semibold">{employee.name}</p>
									<p className="break-all text-sm text-muted-foreground">
										{employee.email}
									</p>
								</div>
								<div className="text-sm text-muted-foreground">
									{[employee.position, employee.department]
										.filter(Boolean)
										.join(" / ")}
									{employee.employeeNumber && (
										<p>Таб. № {employee.employeeNumber}</p>
									)}
								</div>
								<div className="flex flex-wrap items-center gap-3">
									<CertificateDialog employee={employee} />
									<CertificateDialog employee={employee} goskey />
								</div>
							</li>
						))}
					</ul>
				) : (
					<p className="p-6 text-muted-foreground">
						{employees.length > 0
							? "Никого не нашли. Попробуйте другой запрос."
							: "Здесь появятся созданные учётные записи сотрудников."}
					</p>
				)}
			</section>
			<div className="mt-10">
				<SigningWorkstation />
			</div>
			<AdminDocuments documents={documents} employees={employees} />
		</>
	);
}

function CreateEmployeeForm({ onSaved }: { onSaved: () => void }) {
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function createEmployee(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const text = (name: string) => String(data.get(name) ?? "").trim();
		setBusy(true);
		setError(null);
		try {
			await client.employees.create({
				name: text("name"),
				email: text("email"),
				password: String(data.get("password") ?? ""),
				department: text("department") || undefined,
				position: text("position") || undefined,
				employeeNumber: text("employeeNumber") || undefined,
			});
		} catch (error) {
			setError(
				error instanceof Error
					? error.message
					: "Не удалось создать сотрудника.",
			);
			return;
		} finally {
			setBusy(false);
		}
		onSaved();
		await router.invalidate();
	}

	return (
		<form
			className="grid gap-4 sm:grid-cols-2"
			method="post"
			onSubmit={createEmployee}
		>
			{employeeFields.map(({ name, label, ...props }) => (
				<div className="grid gap-2" key={name}>
					<Label htmlFor={name}>{label}</Label>
					<input className="workspace-input" id={name} name={name} {...props} />
				</div>
			))}
			{error && (
				<p
					role="alert"
					className="rounded-md bg-[#FDE8EB] p-3 text-sm text-[#A40517] sm:col-span-2"
				>
					{error}
				</p>
			)}
			<Button className="sm:col-span-2" type="submit" disabled={busy}>
				{busy ? "Создаём…" : "Создать сотрудника"}
			</Button>
		</form>
	);
}

function CertificateDialog({
	employee,
	goskey = false,
}: {
	employee: Employee;
	goskey?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const linked = goskey
		? employee.goskeyThumbprint
		: employee.certificateThumbprint;
	const provider = goskey ? "Госключ" : "КриптоПро";

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				<Button variant="outline" className="border-border">
					{provider} · {linked ? "Изменить ЭП" : "Привязать ЭП"}
				</Button>
			</DialogTrigger>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:p-6">
				<DialogHeader>
					<div className="grid gap-2 text-left">
						<DialogTitle>
							{provider} · {linked ? "Изменить ЭП" : "Привязать ЭП"}
						</DialogTitle>
						<DialogDescription>{employee.name}</DialogDescription>
					</div>
				</DialogHeader>
				{open && (
					<CertificateForm
						goskey={goskey}
						employee={employee}
						onSaved={() => setOpen(false)}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}

function CertificateForm({
	employee,
	goskey,
	onSaved,
}: {
	employee: Employee;
	goskey: boolean;
	onSaved: () => void;
}) {
	const router = useRouter();
	const [thumbprint, setThumbprint] = useState(
		(goskey ? employee.goskeyThumbprint : employee.certificateThumbprint) ?? "",
	);
	const [certificates, setCertificates] = useState<
		Awaited<ReturnType<typeof listSigningCertificates>>
	>([]);
	const [pluginStatus, setPluginStatus] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [saving, setSaving] = useState(false);
	const fingerprint = thumbprint
		.replace(/[\s:\-\u200e\u200f]/g, "")
		.toUpperCase();

	async function loadLocalCertificates() {
		setLoading(true);
		setPluginStatus(null);
		try {
			const local = await listSigningCertificates();
			setCertificates(local);
			if (local.length === 0)
				setPluginStatus(
					"В профиле Windows не найдено доступных сертификатов для подписи.",
				);
		} catch (error) {
			setCertificates([]);
			setPluginStatus(
				error instanceof Error
					? error.message
					: "Не удалось получить сертификаты из КриптоПро.",
			);
		} finally {
			setLoading(false);
		}
	}

	async function saveBinding(remove = false) {
		setError(null);
		if (!remove && !/^[0-9A-F]{40}$/.test(fingerprint)) {
			setError("Введите отпечаток из 40 шестнадцатеричных символов.");
			return;
		}
		setSaving(true);
		try {
			if (goskey)
				await client.employees.bindGoskey({
					employeeId: employee.id,
					thumbprint: remove ? null : fingerprint,
				});
			else
				await client.employees.bindCertificate({
					employeeId: employee.id,
					thumbprint: fingerprint,
				});
		} catch (error) {
			setError(
				error instanceof Error
					? error.message
					: "Не удалось привязать сертификат.",
			);
			return;
		} finally {
			setSaving(false);
		}
		onSaved();
		await router.invalidate();
	}

	return (
		<form
			className="grid gap-4"
			method="post"
			onSubmit={(event) => {
				event.preventDefault();
				void saveBinding();
			}}
		>
			{goskey ? (
				<p className="text-sm leading-relaxed">
					Сверьте личность сотрудника и отпечаток SHA-1 по его сертификату из
					Госключа. Сотрудник также увидит отпечаток при первой загрузке
					подписи. Проверьте его по независимому каналу до привязки. Привязка
					КриптоПро сохранится.
				</p>
			) : (
				<Button
					type="button"
					variant="outline"
					className="justify-self-start border-border"
					disabled={loading}
					onClick={loadLocalCertificates}
				>
					{loading ? "Загружаем сертификаты…" : "Выбрать сертификат с этого ПК"}
				</Button>
			)}
			{pluginStatus && (
				<div className="grid gap-2 rounded-md bg-secondary p-3 text-sm text-muted-foreground">
					<p role="status">{pluginStatus}</p>
					<p>Отпечаток можно ввести вручную.</p>
					<a
						className="w-fit font-medium text-primary underline underline-offset-2"
						href="https://www.cryptopro.ru/sites/default/files/products/cades/demopage/cades_bes_sample.html"
						rel="noopener noreferrer"
						target="_blank"
					>
						Проверить плагин на сайте КриптоПро
					</a>
				</div>
			)}
			{certificates.length > 0 && (
				<div className="grid gap-2">
					<Label htmlFor="local-certificate">Сертификаты КриптоПро</Label>
					<select
						className="workspace-input"
						id="local-certificate"
						value={
							certificates.some((cert) => cert.thumbprint === fingerprint)
								? fingerprint
								: ""
						}
						onChange={(event) => setThumbprint(event.target.value)}
					>
						<option value="">Выберите сертификат</option>
						{certificates.map((cert) => {
							const date = new Date(cert.validTo);
							return (
								<option key={cert.thumbprint} value={cert.thumbprint}>
									{cert.subject}
									{Number.isNaN(date.getTime())
										? ""
										: ` · до ${date.toLocaleDateString("ru-RU")}`}
								</option>
							);
						})}
					</select>
				</div>
			)}
			<div className="grid gap-2">
				<Label htmlFor="certificate-fingerprint">Отпечаток сертификата</Label>
				<input
					autoComplete="off"
					className="workspace-input font-mono"
					id="certificate-fingerprint"
					name="thumbprint"
					onChange={(event) => setThumbprint(event.target.value)}
					required
					spellCheck={false}
					value={thumbprint}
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
			<Button type="submit" disabled={saving}>
				{saving ? "Сохраняем…" : "Сохранить привязку"}
			</Button>
			{goskey && employee.goskeyThumbprint && (
				<Button
					type="button"
					variant="outline"
					disabled={saving}
					onClick={() => {
						if (
							window.confirm("Отвязать сертификат Госключа у этого сотрудника?")
						)
							void saveBinding(true);
					}}
				>
					Отвязать Госключ
				</Button>
			)}
		</form>
	);
}

import { AssignmentPdf } from "@/components/assignment-pdf";
import { useRouter } from "@tanstack/react-router";
import { Plus, RefreshCw } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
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
import { client } from "@/lib/orpc";

type AssignedDocument = Awaited<
	ReturnType<typeof client.documents.adminList>
>[number];

type Recipient = {
	id: string;
	name: string;
	email: string;
};

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
	dateStyle: "medium",
	timeStyle: "short",
	timeZone: "Europe/Moscow",
});

const signatureStatus = {
	idle: {
		label: "Ожидает подписи",
		color: "bg-secondary text-muted-foreground",
	},
	queued: {
		label: "Ждёт рабочего места",
		color: "bg-[#FFF2CA] text-[#684A00]",
	},
	processing: {
		label: "Подписание на рабочем месте",
		color: "bg-secondary text-foreground",
	},
	failed: {
		label: "Подпись не получена",
		color: "bg-[#FDE8EB] text-[#A40517]",
	},
	signed: {
		label: "Подписан",
		color: "bg-[#E0F4ED] text-[#155745]",
	},
} satisfies Record<
	AssignedDocument["signatureState"],
	{ label: string; color: string }
>;

const signatureErrorMessages: Partial<Record<string, string>> = {
	signing_failed:
		"Подписание не завершилось. Сотрудник может повторить запрос.",
	certificate_unavailable:
		"На рабочем месте не найден привязанный сертификат с доступным ключом.",
	certificate_changed:
		"Сертификат сотрудника изменился. Для подписания нужен новый запрос.",
	lease_expired: "Истекло время выполнения запроса на рабочем месте.",
};

export function AdminDocuments({
	documents,
	employees,
}: {
	documents: AssignedDocument[];
	employees: Recipient[];
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [refreshing, setRefreshing] = useState(false);

	async function refreshDocuments() {
		setRefreshing(true);
		try {
			await router.invalidate();
		} finally {
			setRefreshing(false);
		}
	}

	return (
		<section className="mt-10" aria-labelledby="admin-documents-title">
			<div className="mb-6 flex flex-wrap items-center justify-between gap-4">
				<div className="grid gap-1">
					<h2
						className="text-2xl font-semibold tracking-tight"
						id="admin-documents-title"
					>
						Назначенные документы
					</h2>
					<p className="text-sm text-muted-foreground">
						Сотрудник может выбрать КриптоПро или загрузить подпись из Госключа.
						Статус «Подписан» появляется после проверки ЭП.
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					{documents.length > 0 && (
						<Button
							type="button"
							variant="outline"
							className="border-border"
							disabled={refreshing}
							onClick={refreshDocuments}
						>
							<RefreshCw aria-hidden="true" />
							{refreshing ? "Обновляем…" : "Обновить список"}
						</Button>
					)}
					<Dialog open={open} onOpenChange={setOpen}>
						<DialogTrigger asChild>
							<Button disabled={employees.length === 0}>
								<Plus aria-hidden="true" />
								Назначить документ
							</Button>
						</DialogTrigger>
						<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:p-6">
							<DialogHeader>
								<div className="grid gap-2 text-left">
									<DialogTitle>Назначить документ</DialogTitle>
									<DialogDescription>
										Сотрудник увидит документ в своём кабинете.
									</DialogDescription>
								</div>
							</DialogHeader>
							<AssignDocumentForm
								employees={employees}
								onSaved={() => setOpen(false)}
							/>
						</DialogContent>
					</Dialog>
				</div>
			</div>
			<div className="overflow-hidden rounded-xl border bg-white">
				{documents.length > 0 ? (
					<ul className="divide-y">
						{documents.map((document) => (
							<li className="grid gap-3 p-4 sm:px-6" key={document.id}>
								<div className="flex flex-wrap items-start justify-between gap-3">
									<div className="min-w-0">
										<h3 className="break-words font-semibold">
											{document.title}
										</h3>
										<p className="break-words text-sm text-muted-foreground">
											{document.employeeName}
										</p>
										{document.oneCRevision && (
											<p className="text-sm text-muted-foreground">
												1С · редакция {document.oneCRevision}
											</p>
										)}
									</div>
									<span
										className={`rounded-full px-3 py-1 text-sm font-medium ${signatureStatus[document.signatureState].color}`}
									>
										{signatureStatus[document.signatureState].label}
									</span>
								</div>
								{document.signatureState === "failed" && (
									<p className="text-sm text-[#A40517]">
										{signatureErrorMessages[document.signatureError ?? ""] ??
											"Не удалось подтвердить подпись. Сотрудник может повторить запрос."}
									</p>
								)}
								<div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
									<p>
										Назначен{" "}
										<time dateTime={document.createdAt.toISOString()}>
											{dateFormat.format(document.createdAt)}
										</time>
									</p>
									{document.signedAt && (
										<p>
											Подписан{" "}
											<time dateTime={document.signedAt.toISOString()}>
												{dateFormat.format(document.signedAt)}
											</time>
											{document.signatureMethod === "goskey_manual"
												? " · Госключ, ручная загрузка"
												: " · КриптоПро"}
										</p>
									)}
								</div>
								<details className="text-sm">
									<summary className="w-fit cursor-pointer font-medium text-primary">
										Текст документа
									</summary>
									{document.pdfName && (
										<AssignmentPdf
											documentId={document.id}
											name={document.pdfName}
										/>
									)}
									<p className="mt-2 break-words whitespace-pre-wrap">
										{document.body}
									</p>
									{document.signedWithThumbprint && (
										<p className="mt-3 break-all text-muted-foreground">
											Отпечаток сертификата подписи{" "}
											<code>{document.signedWithThumbprint}</code>
										</p>
									)}
								</details>
							</li>
						))}
					</ul>
				) : (
					<p className="p-6 text-muted-foreground">
						{employees.length > 0
							? "Назначьте первый документ для ознакомления."
							: "Добавьте сотрудника, чтобы назначить ему документ."}
					</p>
				)}
			</div>
		</section>
	);
}

function AssignDocumentForm({
	employees,
	onSaved,
}: {
	employees: Recipient[];
	onSaved: () => void;
}) {
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);

	async function assignDocument(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const title = String(data.get("title") ?? "").trim();
		const body = String(data.get("body") ?? "").trim();
		const employeeId = String(data.get("employeeId") ?? "");
		if (!title || !body || !employeeId) {
			setError("Укажите сотрудника, название и текст документа.");
			return;
		}

		setSaving(true);
		setError(null);
		try {
			await client.documents.create({ title, body, employeeId });
		} catch (error) {
			setError(
				error instanceof Error
					? error.message
					: "Не удалось назначить документ.",
			);
			return;
		} finally {
			setSaving(false);
		}
		onSaved();
		await router.invalidate();
	}

	return (
		<form className="grid gap-4" method="post" onSubmit={assignDocument}>
			<div className="grid gap-2">
				<Label htmlFor="assignment-employee">Сотрудник</Label>
				<select
					className="workspace-input"
					defaultValue=""
					id="assignment-employee"
					name="employeeId"
					required
				>
					<option value="" disabled>
						Выберите сотрудника
					</option>
					{employees.map((employee) => (
						<option key={employee.id} value={employee.id}>
							{employee.name} ({employee.email})
						</option>
					))}
				</select>
			</div>
			<div className="grid gap-2">
				<Label htmlFor="assignment-title">Название документа</Label>
				<input
					className="workspace-input"
					id="assignment-title"
					maxLength={160}
					name="title"
					required
				/>
			</div>
			<div className="grid gap-2">
				<Label htmlFor="assignment-body">Текст документа</Label>
				<textarea
					className="workspace-input min-h-32 resize-y py-2"
					id="assignment-body"
					maxLength={16000}
					name="body"
					required
					rows={6}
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
				{saving ? "Назначаем…" : "Назначить"}
			</Button>
		</form>
	);
}

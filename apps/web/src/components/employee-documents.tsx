import { AssignmentPdf } from "@/components/assignment-pdf";
import { ORPCError } from "@orpc/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, PenLine, Smartphone } from "lucide-react";
import { useRef, useState } from "react";
import { GoskeyImport } from "@/components/goskey-import";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { client } from "@/lib/orpc";

type EmployeeDocument = Awaited<
	ReturnType<typeof client.documents.myList>
>[number];

const documentDateFormat = new Intl.DateTimeFormat("ru-RU", {
	dateStyle: "medium",
	timeZone: "Europe/Moscow",
});

const signatureStatusLabels: Record<
	EmployeeDocument["signatureState"],
	string
> = {
	idle: "Ожидает ознакомления",
	queued: "В очереди на подпись",
	processing: "Подписывается",
	failed: "Ошибка подписи",
	signed: "Подписан",
};

const signatureErrors: Record<
	NonNullable<EmployeeDocument["signatureError"]>,
	string
> = {
	signing_failed: "Рабочая станция не смогла подписать документ.",
	certificate_unavailable:
		"Рабочая станция не нашла привязанный сертификат или ключ. Обратитесь к администратору.",
	certificate_changed:
		"Привязка сертификата изменилась во время подписания. Обновите страницу и повторите попытку.",
	lease_expired: "Рабочая станция не завершила подписание вовремя.",
};

function awaitsSignature(document: EmployeeDocument) {
	return (
		document.signatureState === "queued" ||
		document.signatureState === "processing"
	);
}

export function EmployeeDocuments({
	employeeId,
	certificateThumbprint,
}: {
	employeeId: string;
	certificateThumbprint: string | null;
}) {
	const queryClient = useQueryClient();
	const queryKey = ["employees", employeeId, "documents"];
	const documents = useQuery<EmployeeDocument[]>({
		queryKey,
		queryFn: ({ signal }) => client.documents.myList({}, { signal }),
		refetchInterval: (query) =>
			query.state.data?.some(awaitsSignature) ? 2_000 : 5_000,
	});
	const list = documents.data ?? [];

	async function updateDocument(updated: EmployeeDocument) {
		await queryClient.cancelQueries({ queryKey, exact: true });
		queryClient.setQueryData<EmployeeDocument[]>(queryKey, (current) =>
			current?.map((document) =>
				document.id === updated.id && document.signatureState !== "signed"
					? updated
					: document,
			),
		);
		void documents.refetch();
	}

	return (
		<section
			aria-labelledby="employee-documents-heading"
			className="mt-8 rounded-xl border bg-white p-5 sm:p-6"
		>
			<h2 id="employee-documents-heading" className="text-xl font-semibold">
				Документы для ознакомления
			</h2>
			{documents.isPending && (
				<p role="status" className="mt-4 text-sm text-muted-foreground">
					Загружаем документы…
				</p>
			)}
			{documents.isError && (
				<div className="mt-4 flex flex-wrap items-center gap-3">
					<p role="alert" className="text-sm text-destructive">
						Не удалось обновить список документов.
					</p>
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={documents.isFetching}
						onClick={() => void documents.refetch()}
					>
						Повторить
					</Button>
				</div>
			)}
			{documents.data?.length === 0 && (
				<p className="mt-4 text-sm text-muted-foreground">
					Вам пока не назначили документы.
				</p>
			)}
			{list.length > 0 && (
				<ul className="mt-3 divide-y">
					{list.map((document) => (
						<EmployeeDocumentRow
							key={document.id}
							document={document}
							certificateThumbprint={certificateThumbprint}
							onRequested={updateDocument}
							refresh={() => void documents.refetch()}
						/>
					))}
				</ul>
			)}
		</section>
	);
}

function EmployeeDocumentRow({
	document,
	certificateThumbprint,
	onRequested,
	refresh,
}: {
	document: EmployeeDocument;
	certificateThumbprint: string | null;
	onRequested: (document: EmployeeDocument) => Promise<void>;
	refresh: () => void;
}) {
	const requesting = useRef(false);
	const [isRequesting, setIsRequesting] = useState(false);
	const [requestError, setRequestError] = useState("");
	const [goskey, setGoskey] = useState(false);
	const { signatureState, signatureError } = document;
	const signed = signatureState === "signed";
	const failed = signatureState === "failed";
	const waiting = awaitsSignature(document);
	const canRequest = !signed && !waiting && Boolean(certificateThumbprint);

	async function requestSignature() {
		if (requesting.current || !canRequest) return;

		requesting.current = true;
		setIsRequesting(true);
		setRequestError("");
		try {
			const updated = await client.documents.requestSignature({
				documentId: document.id,
			});
			await onRequested(updated);
		} catch (error) {
			setRequestError(
				error instanceof ORPCError && error.status < 500
					? error.message
					: "Не удалось отправить подтверждение. Повторите попытку.",
			);
			refresh();
		} finally {
			requesting.current = false;
			setIsRequesting(false);
		}
	}

	return (
		<li className="flex flex-wrap items-center justify-between gap-3 py-4">
			<div className="flex min-w-0 flex-1 items-start gap-3">
				<span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
					<FileText
						aria-hidden="true"
						className="size-5 text-muted-foreground"
					/>
				</span>
				<div className="min-w-0">
					<h3 className="break-words font-medium">{document.title}</h3>
					<p className="mt-0.5 text-sm text-muted-foreground">
						{document.signedAt
							? `Подписан ${documentDateFormat.format(new Date(document.signedAt))}`
							: `Назначен ${documentDateFormat.format(new Date(document.createdAt))}`}
					</p>
					{document.oneCDueDate && (
						<p className="mt-0.5 text-sm text-muted-foreground">
							Редакция {document.oneCRevision} · срок до{" "}
							{documentDateFormat.format(new Date(document.oneCDueDate))}
						</p>
					)}
				</div>
			</div>
			<div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
				<span
					className={
						signed
							? "inline-flex rounded-full bg-[#E0F4ED] px-3 py-1 text-sm font-medium text-[#155745]"
							: failed
								? "inline-flex rounded-full bg-destructive/10 px-3 py-1 text-sm font-medium text-destructive"
								: "inline-flex rounded-full bg-[#FFF2CA] px-3 py-1 text-sm font-medium text-[#684A00]"
					}
				>
					{signatureStatusLabels[signatureState]}
				</span>
				<Dialog
					onOpenChange={(open) => {
						if (open) {
							setRequestError("");
							setGoskey(false);
						}
					}}
				>
					<DialogTrigger asChild>
						<Button type="button" variant="outline" className="border-border">
							Открыть документ
						</Button>
					</DialogTrigger>
					<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl sm:p-6">
						<DialogHeader showCloseButton={false}>
							<div className="min-w-0 text-left">
								<DialogTitle className="break-words text-xl leading-tight font-semibold">
									{document.title}
								</DialogTitle>
								<DialogDescription className="mt-2">
									{signed
										? "Текст, подтверждённый электронной подписью."
										: "Прочитайте документ перед подтверждением ознакомления."}
								</DialogDescription>
							</div>
						</DialogHeader>
						{document.pdfName && (
							<AssignmentPdf documentId={document.id} name={document.pdfName} />
						)}
						<pre className="rounded-lg border bg-[#f6f6f7] p-4 font-sans text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
							{document.content}
						</pre>
						{signed && (
							<p role="status" className="text-sm font-medium text-[#155745]">
								Документ подписан.{" "}
								{document.signatureMethod === "goskey_manual"
									? "Система проверила и сохранила загруженную подпись."
									: "Система сохранила подпись КриптоПро."}
							</p>
						)}
						{waiting && (
							<p role="status" className="text-sm text-muted-foreground">
								{signatureState === "queued"
									? "Ознакомление подтверждено. Задание в очереди на подпись."
									: "Рабочая станция подписывает документ."}
							</p>
						)}
						{!signed && !waiting && !goskey && !certificateThumbprint && (
							<p className="text-sm text-muted-foreground">
								Для работы с КриптоПро попросите администратора привязать
								сертификат. Также можно подписать файл через Госключ.
							</p>
						)}
						{failed && !isRequesting && !goskey && (
							<p role="alert" className="text-sm text-destructive">
								{(signatureError && signatureErrors[signatureError]) ??
									"Подписание не удалось."}
							</p>
						)}
						{requestError && !signed && !waiting && !goskey && (
							<p role="alert" className="text-sm text-destructive">
								{requestError}
							</p>
						)}
						{!signed && !waiting && goskey && (
							<GoskeyImport
								documentId={document.id}
								thumbprint={document.goskeyThumbprint}
								onSigned={onRequested}
							/>
						)}
						{canRequest && !goskey && (
							<p className="text-sm text-muted-foreground">
								При выборе КриптоПро рабочая станция сразу получит запрос на
								подпись вашим сертификатом.
							</p>
						)}
						<div className="flex flex-wrap justify-end gap-2">
							<DialogClose asChild>
								<Button
									type="button"
									variant="outline"
									className="border-border"
								>
									Закрыть
								</Button>
							</DialogClose>
							{!signed && !waiting && (
								<Button
									type="button"
									className="h-auto min-h-11 whitespace-normal border-border"
									variant="outline"
									disabled={isRequesting}
									onClick={() => setGoskey(!goskey)}
								>
									<Smartphone aria-hidden />
									{goskey ? "К выбору способа" : "Подписать через Госключ"}
								</Button>
							)}
							{canRequest && !goskey && (
								<Button
									type="button"
									disabled={isRequesting}
									onClick={requestSignature}
									className="h-auto min-h-11 whitespace-normal"
								>
									<PenLine aria-hidden="true" />
									{isRequesting
										? "Отправляем…"
										: failed
											? "Повторить через КриптоПро"
											: "Подписать через КриптоПро"}
								</Button>
							)}
						</div>
					</DialogContent>
				</Dialog>
			</div>
		</li>
	);
}

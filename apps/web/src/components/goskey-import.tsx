import { ORPCError } from "@orpc/client";
import { Download, ExternalLink, Upload } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { client } from "@/lib/orpc";

const maxBytes = 1024 * 1024;

async function signatureBase64(file: File) {
	if (!file.size || file.size > maxBytes * 1.5)
		throw new Error("Выберите непустую подпись размером до 1 МБ.");
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (bytes[0] === 0x50 && bytes[1] === 0x4b)
		throw new Error("Распакуйте архив и выберите отдельный файл подписи.");
	// CMS DER starts with an ASN.1 SEQUENCE. Some services return Base64 or PEM.
	if (bytes[0] === 0x30) {
		if (bytes.length > maxBytes)
			throw new Error("Размер подписи превышает 1 МБ.");
		let binary = "";
		for (let i = 0; i < bytes.length; i += 8192)
			binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
		return btoa(binary);
	}
	const text = new TextDecoder()
		.decode(bytes)
		.trim()
		.replace(/^-----BEGIN (CMS|PKCS7)-----([\s\S]*)-----END \1-----$/, "$2")
		.replace(/\s/g, "");
	if (/^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 === 0) {
		const der = atob(text);
		if (der.length <= maxBytes && der.charCodeAt(0) === 0x30) return text;
	}
	throw new Error(
		"Выберите отсоединённую подпись .sig или .p7s размером до 1 МБ.",
	);
}

export function GoskeyImport({
	documentId,
	thumbprint,
	onSigned,
}: {
	documentId: string;
	thumbprint: string | null;
	onSigned: (
		document: Awaited<ReturnType<typeof client.documents.importGoskey>>,
	) => Promise<void>;
}) {
	const id = useId();
	const [file, setFile] = useState<File | null>(null);
	const [busy, setBusy] = useState<"download" | "upload" | null>(null);
	const [message, setMessage] = useState("");

	async function download() {
		setBusy("download");
		setMessage("");
		try {
			const { content, fileName } = await client.documents.goskeyFile({
				documentId,
			});
			const url = URL.createObjectURL(
				new Blob([new TextEncoder().encode(content)], {
					type: "text/plain;charset=utf-8",
				}),
			);
			const link = document.createElement("a");
			link.href = url;
			link.download = fileName;
			link.click();
			window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
		} catch (error) {
			setMessage(
				error instanceof ORPCError && error.status < 500
					? error.message
					: "Не удалось скачать документ. Повторите попытку.",
			);
		} finally {
			setBusy(null);
		}
	}

	async function upload() {
		if (!file || busy) return;
		setBusy("upload");
		setMessage("");
		try {
			let signature: string;
			try {
				signature = await signatureBase64(file);
			} catch (error) {
				setMessage(
					error instanceof Error
						? error.message
						: "Не удалось прочитать подпись.",
				);
				return;
			}
			const signed = await client.documents.importGoskey({
				documentId,
				signature,
			});
			await onSigned(signed);
		} catch (error) {
			setMessage(
				error instanceof ORPCError && error.status < 500
					? error.message
					: "Не удалось проверить подпись. Проверьте соединение и повторите попытку.",
			);
		} finally {
			setBusy(null);
		}
	}

	return (
		<section
			aria-label="Подписание через Госключ"
			className="grid min-w-0 gap-4 rounded-lg border p-4 text-sm leading-relaxed"
		>
			<div>
				<h3 className="font-semibold">1. Скачайте документ</h3>
				<p>
					Сохраните исходный TXT без изменений. Даже смена кодировки сделает
					подпись непригодной для проверки.
				</p>
				<Button
					className="mt-2 border-border"
					variant="outline"
					type="button"
					disabled={!!busy}
					onClick={download}
				>
					<Download aria-hidden />
					{busy === "download" ? "Готовим файл…" : "Скачать TXT"}
				</Button>
			</div>
			<div>
				<h3 className="font-semibold">2. Подпишите файл на телефоне</h3>
				<p>
					Загрузите TXT на{" "}
					<a
						className="font-medium text-primary underline"
						href="https://www.gosuslugi.ru/600373/1/form"
						target="_blank"
						rel="noopener noreferrer"
					>
						Госуслугах <ExternalLink className="inline size-3" aria-hidden />
					</a>
					. Если портал принимает только PDF, отправьте исходный TXT через
					официальный бот «Госключ» в MAX (@goskey_bot). Выберите УНЭП и
					подтвердите подпись в приложении «Госключ».
				</p>
				<p className="mt-1 text-muted-foreground">
					Используйте только разрешённые работодателем каналы передачи
					документов.
				</p>
			</div>
			<div className="grid min-w-0 gap-2">
				<label className="font-semibold" htmlFor={id}>
					3. Загрузите файл подписи
				</label>
				<p>
					Скачайте результат и распакуйте архив, если он есть. Выберите
					отсоединённую подпись .sig или .p7s до 1 МБ.
				</p>
				<input
					id={id}
					type="file"
					accept=".sig,.p7s,.sgn,.p7b,.pem,application/pkcs7-signature,application/octet-stream"
					className="min-w-0 w-full cursor-pointer truncate rounded-md border p-2 file:mr-2 file:font-medium file:text-primary"
					disabled={!!busy}
					onChange={(event) => {
						setFile(event.target.files?.[0] ?? null);
						setMessage("");
					}}
				/>
				{thumbprint ? (
					<p className="text-muted-foreground">
						Привязанный сертификат{" "}
						<code className="break-all">{thumbprint}</code>
					</p>
				) : (
					<p className="rounded-md bg-amber-50 p-3 text-amber-950">
						При первой загрузке вы увидите отпечаток сертификата. Передайте его
						администратору для сверки. После привязки повторите проверку этого
						же файла.
					</p>
				)}
				{message && (
					<p
						role="alert"
						className="select-text whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]"
					>
						{message}
					</p>
				)}
				<Button
					type="button"
					className="h-auto min-h-11 whitespace-normal"
					disabled={!file || !!busy}
					onClick={upload}
				>
					<Upload aria-hidden />
					{busy === "upload"
						? "Проверяем…"
						: thumbprint
							? "Проверить и сохранить подпись"
							: "Проверить подпись и узнать отпечаток"}
				</Button>
			</div>
		</section>
	);
}

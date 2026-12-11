import { useEffect, useRef, useState } from "react";
import { client } from "@/lib/orpc";
import { Button } from "@/components/ui/button";

export function AssignmentPdf({
	documentId,
	name,
}: {
	documentId: string;
	name: string;
}) {
	const [url, setUrl] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const objectUrl = useRef("");
	useEffect(
		() => () => {
			if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
		},
		[],
	);
	async function load() {
		setBusy(true);
		setError("");
		try {
			const file = await client.documents.pdf({ documentId });
			const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
			if (crypto.subtle) {
				const hash = Array.from(
					new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
					(b) => b.toString(16).padStart(2, "0"),
				)
					.join("")
					.toUpperCase();
				if (hash !== file.sha256) throw new Error("hash mismatch");
			}
			const next = URL.createObjectURL(
				new Blob([bytes], { type: "application/pdf" }),
			);
			if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
			objectUrl.current = next;
			setUrl(next);
		} catch {
			setError("Не удалось загрузить и проверить PDF. Повторите попытку.");
		} finally {
			setBusy(false);
		}
	}
	return (
		<section className="grid gap-3 rounded-lg border p-4">
			<p className="break-all font-medium">{name}</p>
			<p className="text-sm text-muted-foreground">
				Подтверждение ознакомления содержит SHA-256 этого PDF и номер редакции.
			</p>
			{!url ? (
				<Button type="button" variant="outline" disabled={busy} onClick={load}>
					{busy ? "Загружаем PDF…" : "Просмотреть PDF"}
				</Button>
			) : (
				<>
					<a className="text-primary underline" href={url} download={name}>
						Скачать PDF
					</a>
					<iframe
						title={name}
						src={url}
						className="h-[55vh] w-full rounded border"
					/>
				</>
			)}
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
		</section>
	);
}

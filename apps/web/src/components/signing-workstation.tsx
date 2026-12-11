import { useRouter } from "@tanstack/react-router";
import { MonitorCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	listSigningCertificates,
	SigningCertificateUnavailable,
	signDocumentContent,
} from "@/lib/cryptopro";
import { client } from "@/lib/orpc";

const pollInterval = 2_500;

export function SigningWorkstation() {
	const router = useRouter();
	const [connected, setConnected] = useState(false);
	const [starting, setStarting] = useState(false);
	const [processing, setProcessing] = useState<string | null>(null);
	const [message, setMessage] = useState("");
	const [error, setError] = useState("");

	async function connect() {
		setStarting(true);
		setError("");
		setMessage("");
		try {
			const certificates = await listSigningCertificates();
			if (certificates.length === 0) {
				setError("На этом ПК нет доступных сертификатов для подписи.");
				return;
			}
			setConnected(true);
		} catch (error) {
			setError(
				error instanceof Error ? error.message : "Сбой подключения КриптоПро.",
			);
		} finally {
			setStarting(false);
		}
	}

	useEffect(() => {
		if (!connected) return;
		let stopped = false;
		let timeout: ReturnType<typeof setTimeout>;

		async function processQueue() {
			try {
				const job = await client.documents.claimNextSignature({});
				if (!job) return;
				if (stopped) {
					await client.documents.failSignature({
						documentId: job.documentId,
						leaseId: job.leaseId,
						reason: "signing_failed",
					});
					return;
				}
				setProcessing(job.title);
				setError("");
				setMessage("");
				try {
					const signature = await signDocumentContent(
						job.content,
						job.thumbprint,
					);
					await client.documents.finishSignature({
						documentId: job.documentId,
						leaseId: job.leaseId,
						signature,
					});
					if (!stopped) setMessage(`Подписан документ «${job.title}»`);
				} catch (error) {
					if (!stopped) {
						setError(
							error instanceof Error ? error.message : "Сбой подписания.",
						);
					}
					await client.documents.failSignature({
						documentId: job.documentId,
						leaseId: job.leaseId,
						reason:
							error instanceof SigningCertificateUnavailable
								? "certificate_unavailable"
								: "signing_failed",
					});
				} finally {
					if (!stopped) {
						setProcessing(null);
						void router.invalidate();
					}
				}
			} catch (error) {
				if (!stopped) {
					setError(
						error instanceof Error
							? error.message
							: "Очередь временно недоступна.",
					);
				}
			} finally {
				if (!stopped) timeout = setTimeout(processQueue, pollInterval);
			}
		}

		// A single loop also covers slow native prompts without overlapping jobs.
		timeout = setTimeout(processQueue, 0);
		return () => {
			stopped = true;
			clearTimeout(timeout);
		};
	}, [connected, router]);

	return (
		<section
			className="rounded-xl border bg-white p-5 sm:p-6"
			aria-labelledby="signing-workstation-heading"
		>
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="flex items-start gap-3">
					<MonitorCheck
						className="mt-0.5 size-6 shrink-0 text-muted-foreground"
						aria-hidden="true"
					/>
					<div>
						<h2
							className="text-xl font-semibold"
							id="signing-workstation-heading"
						>
							Рабочее место подписания
						</h2>
						<p className="mt-1 max-w-prose text-sm text-muted-foreground">
							Подключите этот компьютер с КриптоПро и тестовыми сертификатами.
							Оставьте вкладку открытой для обработки запросов сотрудников.
						</p>
					</div>
				</div>
				{connected ? (
					<Button
						type="button"
						variant="outline"
						disabled={Boolean(processing)}
						onClick={() => setConnected(false)}
					>
						Отключить рабочее место
					</Button>
				) : (
					<Button
						type="button"
						disabled={starting}
						onClick={() => void connect()}
					>
						{starting ? "Проверяем КриптоПро…" : "Подключить рабочее место"}
					</Button>
				)}
			</div>
			<p className="mt-3 text-sm text-muted-foreground" role="status">
				{processing
					? `Подписываем «${processing}»`
					: connected
						? "Подключено. Ожидаем запросы сотрудников."
						: "Рабочее место отключено."}
			</p>
			{message && (
				<p className="mt-2 text-sm text-[#155745]" role="status">
					{message}
				</p>
			)}
			{error && (
				<p className="mt-2 text-sm text-destructive" role="alert">
					{error}
				</p>
			)}
		</section>
	);
}

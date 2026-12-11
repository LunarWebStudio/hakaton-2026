import { join } from "node:path";
import { ORPCError } from "@orpc/server";

// The command is fixed. Untrusted values travel through stdin as JSON.
const verifyCms = `
$ErrorActionPreference = 'Stop'
try {
    Add-Type -AssemblyName System.Security
    $inputData = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $content = [Convert]::FromBase64String($inputData.contentBase64)
} catch {
    exit 2
}

try {
    $signature = [Convert]::FromBase64String($inputData.signature)
    $envelope = [System.Security.Cryptography.Pkcs.SignedCms]::new()
    $envelope.Decode($signature)
    if ($envelope.ContentInfo.Content.Length -ne 0) { exit 1 }

    $contentInfo = [System.Security.Cryptography.Pkcs.ContentInfo]::new($content)
    $cms = [System.Security.Cryptography.Pkcs.SignedCms]::new($contentInfo, $true)
    $cms.Decode($signature)
    if ($cms.SignerInfos.Count -ne 1) { exit 1 }
    $signer = $cms.SignerInfos[0]
    $certificate = $signer.Certificate
    if ($null -eq $certificate) { exit 1 }
    $now = [DateTime]::UtcNow
    if ($certificate.NotBefore.ToUniversalTime() -gt $now -or $certificate.NotAfter.ToUniversalTime() -lt $now) { exit 1 }
    # Trust comes from an independent pin, not the uploaded certificate chain.
    $cms.CheckSignature($true)
    [Console]::Out.Write($certificate.Thumbprint)
    exit 0
} catch {
    exit 1
}
`;

function invalidSignature() {
	return new ORPCError("BAD_REQUEST", {
		message:
			"Подпись не соответствует документу или сертификату сотрудника. Проверьте файл подписи и срок действия сертификата.",
	});
}

// The caller must match this fingerprint to the employee's trusted binding.
export async function verifiedSignerThumbprint({
	content,
	signature,
}: {
	content: string;
	signature: string;
}): Promise<string> {
	let signer = "";
	let verifiedStatus: number;
	try {
		const powershell = join(
			process.env.SystemRoot ?? "C:\\Windows",
			"System32/WindowsPowerShell/v1.0/powershell.exe",
		);
		const input = JSON.stringify({
			contentBase64: Buffer.from(content, "utf8").toString("base64"),
			signature,
		});
		const verifier = Bun.spawn(
			process.platform === "linux"
				? [
						process.env.CMS_PYTHON || "/usr/bin/python3",
						join(import.meta.dir, "verify-cms-linux.py"),
					]
				: process.platform === "win32"
					? [powershell, "-NoProfile", "-NonInteractive", "-Command", verifyCms]
					: (() => {
							throw new Error("Unsupported signature verification platform");
						})(),
			{
				stdin: new Blob([input]),
				stdout: "pipe",
				stderr: "ignore",
				timeout: 15_000,
			},
		);
		[verifiedStatus, signer] = await Promise.all([
			verifier.exited,
			new Response(verifier.stdout).text(),
		]);
	} catch {
		verifiedStatus = 2;
	}
	if (verifiedStatus === 1) throw invalidSignature();
	if (verifiedStatus !== 0 || !/^[0-9A-F]{40}$/.test(signer)) {
		throw new ORPCError("SERVICE_UNAVAILABLE", {
			message: "Проверка подписи сейчас недоступна.",
		});
	}
	return signer;
}

export async function verifyDocumentSignature({
	content,
	signature,
	thumbprint,
}: {
	content: string;
	signature: string;
	thumbprint: string;
}): Promise<void> {
	const signer = await verifiedSignerThumbprint({ content, signature });
	if (signer !== thumbprint.toUpperCase()) throw invalidSignature();
}

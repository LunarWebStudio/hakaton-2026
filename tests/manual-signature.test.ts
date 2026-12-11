import { expect, test } from "bun:test";
import { verifyManualSignature } from "../apps/server/src/lib/manual-signature";
import { verifyDocumentSignature } from "../apps/server/src/lib/document-signature";

const content = "Редакция 2\nОзнакомлен\n";

// PowerShell 7 generates ephemeral certificates without touching the user store.
function fixtures() {
	const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security.Cryptography.Pkcs
function New-TestCert($name, $start, $end) {
    $rsa = [Security.Cryptography.RSA]::Create(2048)
    $req = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        "CN=$name", $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    return $req.CreateSelfSigned($start, $end)
}
function Sign($detached, $certs) {
    $data = [Security.Cryptography.Pkcs.ContentInfo]::new([Convert]::FromBase64String('${Buffer.from(content).toString("base64")}'))
    $cms = [Security.Cryptography.Pkcs.SignedCms]::new($data, $detached)
    foreach ($cert in $certs) {
        $signer = [Security.Cryptography.Pkcs.CmsSigner]::new($cert)
        $signer.IncludeOption = [Security.Cryptography.X509Certificates.X509IncludeOption]::EndCertOnly
        $cms.ComputeSignature($signer)
    }
    return [Convert]::ToBase64String($cms.Encode())
}
$now = [DateTimeOffset]::UtcNow
$a = New-TestCert A ($now.AddDays(-1)) ($now.AddDays(1))
$b = New-TestCert B ($now.AddDays(-1)) ($now.AddDays(1))
$expired = New-TestCert Expired ($now.AddDays(-4)) ($now.AddDays(-2))
@{
    thumbprint = $a.Thumbprint
    other = $b.Thumbprint
    detached = Sign $true $a
    attached = Sign $false $a
    multiple = Sign $true @($a, $b)
    expired = Sign $true $expired
} | ConvertTo-Json -Compress
`;
	const proc = Bun.spawnSync([
		"pwsh",
		"-NoProfile",
		"-NonInteractive",
		"-Command",
		script,
	]);
	if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
	return JSON.parse(proc.stdout.toString());
}

test.if(process.platform === "win32")(
	"manual CMS and the original workstation both verify the exact bytes and signer",
	async () => {
		const f = fixtures();
		const signature = f.detached;
		expect(await verifyManualSignature({ content, signature })).toBe(
			f.thumbprint,
		);
		await verifyDocumentSignature({
			content,
			signature,
			thumbprint: f.thumbprint,
		});
		await expect(
			verifyDocumentSignature({ content, signature, thumbprint: f.other }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		const trailing = Buffer.concat([
			Buffer.from(signature, "base64"),
			Buffer.of(0),
		]).toString("base64");
		for (const bad of [
			f.attached,
			f.multiple,
			f.expired,
			trailing,
			"AA==",
			"???",
		]) {
			await expect(
				verifyManualSignature({ content, signature: bad }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
		}
		await expect(
			verifyManualSignature({
				content: content.replaceAll("\n", "\r\n"),
				signature,
			}),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	},
	120_000,
);

import { ORPCError } from "@orpc/server";
import { verifiedSignerThumbprint } from "./document-signature";

// Windows CMS accepts trailing bytes. Archive only the single DER envelope
// that the verifier consumed.
function singleDerEnvelope(data: Buffer) {
	if (data.length < 2 || data[0] !== 0x30) return false;
	const size = data[1];
	if (size < 128) return size === data.length - 2;
	const width = size & 0x7f;
	if (width === 0 || width > 4 || data.length < width + 2 || !data[2]) {
		return false;
	}
	const length = data.readUIntBE(2, width);
	return length >= 128 && length === data.length - 2 - width;
}

// The route must check the returned fingerprint against the administrator's
// independent employee binding. CMS alone cannot attest to the app used.
export async function verifyManualSignature({
	content,
	signature,
}: {
	content: string;
	signature: string;
}): Promise<string> {
	const base64 = signature.replace(/[ \t\r\n]/g, "");
	const data = Buffer.from(base64, "base64");
	if (
		data.length > 1024 * 1024 ||
		data.toString("base64") !== base64 ||
		!singleDerEnvelope(data)
	) {
		throw new ORPCError("BAD_REQUEST", {
			message:
				"Выберите отдельный файл подписи CMS (.sig или .p7s) до 1 МБ. Если скачан архив, сначала распакуйте его.",
		});
	}
	return verifiedSignerThumbprint({ content, signature: base64 });
}

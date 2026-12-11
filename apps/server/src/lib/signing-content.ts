export function signingContent(document: {
	id: string;
	title: string;
	body: string;
	oneCAssignmentId: string | null;
	oneCDocumentId: string | null;
	oneCRevisionId: string | null;
	oneCRevision: string | null;
	pdfName?: string | null;
	pdfSha256?: string | null;
}) {
	const source = document.oneCAssignmentId
		? `\nНазначение 1С: ${document.oneCAssignmentId}\nДокумент 1С: ${document.oneCDocumentId}\nРедакция: ${document.oneCRevision} (${document.oneCRevisionId})`
		: "";
	const attachment = document.pdfSha256
		? `\nPDF: ${document.pdfName}\nSHA-256: ${document.pdfSha256}`
		: "";
	return `Подтверждаю ознакомление с документом\nНомер документа: ${document.id}${source}\n\n${document.title}\n\n${document.body}${attachment}`;
}

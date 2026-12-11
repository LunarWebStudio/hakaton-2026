import { verifyManualSignature } from "../../lib/manual-signature";
import { db } from "@lunarweb/database";
import { documentAssignment, user } from "@lunarweb/database/schema";
import { ORPCError } from "@orpc/server";
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod/v4";
import { verifyDocumentSignature } from "../../lib/document-signature";
import { signingContent } from "../../lib/signing-content";
import { roleProcedure } from "../orpc";

const adminProcedure = roleProcedure(["ADMIN"]);
const employeeProcedure = roleProcedure(["USER"]);
const leaseDurationMs = 5 * 60 * 1000;

const view = {
	id: documentAssignment.id,
	title: documentAssignment.title,
	body: documentAssignment.body,
	pdfName: documentAssignment.pdfName,
	pdfSha256: documentAssignment.pdfSha256,
	employeeId: documentAssignment.employeeId,
	employeeName: documentAssignment.employeeName,
	oneCAssignmentId: documentAssignment.oneCAssignmentId,
	oneCDueDate: documentAssignment.oneCDueDate,
	oneCRevision: documentAssignment.oneCRevision,
	createdAt: documentAssignment.createdAt,
	signatureMethod: documentAssignment.signatureMethod,
	signedAt: documentAssignment.signedAt,
	signedWithThumbprint: documentAssignment.signedWithThumbprint,
};

const details = {
	...view,
	oneCDocumentId: documentAssignment.oneCDocumentId,
	oneCRevisionId: documentAssignment.oneCRevisionId,
	signatureRequestedAt: documentAssignment.signatureRequestedAt,
	requestedThumbprint: documentAssignment.requestedThumbprint,
	requestedBindingUpdatedAt: sql<
		string | null
	>`${documentAssignment.requestedBindingUpdatedAt}::text`,
	signingLeaseId: documentAssignment.signingLeaseId,
	signingLeaseExpiresAt: documentAssignment.signingLeaseExpiresAt,
	signingSessionId: documentAssignment.signingSessionId,
	signingFailure: documentAssignment.signingFailure,
	currentThumbprint: user.certificateThumbprint,
	currentBindingUpdatedAt: sql<string>`${user.updatedAt}::text`,
	goskeyThumbprint: user.goskeyThumbprint,
	currentRole: user.role,
};

const createInput = z.object({
	title: z
		.string()
		.trim()
		.min(1)
		.max(160)
		.refine(
			(value) =>
				!value.includes("\0") && !/[\r\n\u0085\u2028\u2029]/.test(value),
			"РќР°Р·РІР°РЅРёРµ РґРѕР»Р¶РЅРѕ Р±С‹С‚СЊ РІ РѕРґРЅСѓ СЃС‚СЂРѕРєСѓ",
		),
	body: z
		.string()
		.trim()
		.min(1)
		.max(16000)
		.refine(
			(value) => !value.includes("\0"),
			"РќРµРґРѕРїСѓСЃС‚РёРјС‹Р№ СЃРёРјРІРѕР» РІ С‚РµРєСЃС‚Рµ",
		),
	employeeId: z.string().min(1).max(150),
});

const documentInput = z.object({ documentId: z.uuid() });
const leaseInput = documentInput.extend({ leaseId: z.uuid() });
const signatureInput = leaseInput.extend({
	signature: z
		.string()
		.max(160000)
		.transform((value) => value.replace(/[\t\n\r ]/g, ""))
		.refine(
			(value) =>
				value.length >= 4 &&
				value.length % 4 === 0 &&
				/^[A-Za-z0-9+/]+={0,2}$/.test(value),
			"РќРµРєРѕСЂСЂРµРєС‚РЅС‹Р№ С„РѕСЂРјР°С‚ РїРѕРґРїРёСЃРё",
		),
});
const failureInput = leaseInput.extend({
	reason: z.enum(["signing_failed", "certificate_unavailable"]),
});
const clearedLease = {
	signingLeaseId: null,
	signingLeaseExpiresAt: null,
	signingSessionId: null,
};

function selectDocuments(database: Pick<typeof db, "select">) {
	return database
		.select(details)
		.from(documentAssignment)
		.innerJoin(user, eq(documentAssignment.employeeId, user.id));
}

type DocumentDetails = Awaited<ReturnType<typeof selectDocuments>>[number];
type SignatureState = "idle" | "queued" | "processing" | "failed" | "signed";
type SignatureError =
	| NonNullable<DocumentDetails["signingFailure"]>
	| "certificate_changed"
	| "lease_expired";

function getSignatureStatus(document: DocumentDetails): {
	signatureState: SignatureState;
	signatureError: SignatureError | null;
} {
	if (document.signedAt)
		return { signatureState: "signed", signatureError: null };
	if (!document.signatureRequestedAt)
		return { signatureState: "idle", signatureError: null };
	if (document.signingFailure) {
		return {
			signatureState: "failed",
			signatureError: document.signingFailure,
		};
	}
	if (
		document.currentRole !== "USER" ||
		document.currentThumbprint !== document.requestedThumbprint ||
		document.currentBindingUpdatedAt !== document.requestedBindingUpdatedAt
	) {
		return { signatureState: "failed", signatureError: "certificate_changed" };
	}
	if (!document.signingLeaseExpiresAt)
		return { signatureState: "queued", signatureError: null };
	if (document.signingLeaseExpiresAt.getTime() <= Date.now()) {
		return { signatureState: "failed", signatureError: "lease_expired" };
	}
	return { signatureState: "processing", signatureError: null };
}

function toView(document: DocumentDetails) {
	const {
		id,
		title,
		body,
		employeeId,
		employeeName,
		oneCAssignmentId,
		oneCDueDate,
		oneCRevision,
		createdAt,
		signedAt,
		signedWithThumbprint,
	} = document;
	return {
		id,
		title,
		body,
		employeeId,
		employeeName,
		oneCAssignmentId,
		oneCDueDate,
		oneCRevision,
		createdAt,
		signedAt,
		signedWithThumbprint,
		signatureMethod: document.signedAt
			? (document.signatureMethod ?? ("cryptopro" as const))
			: null,
		pdfName: document.pdfName,
		pdfSha256: document.pdfSha256,
		...getSignatureStatus(document),
	};
}

function toEmployeeView(document: DocumentDetails) {
	return {
		...toView(document),
		goskeyThumbprint: document.goskeyThumbprint,
		content: signingContent(document),
	};
}

async function findDocument(
	database: Pick<typeof db, "select">,
	documentId: string,
	options: { employeeId?: string; lock?: boolean } = {},
) {
	const query = selectDocuments(database)
		.where(
			and(
				eq(documentAssignment.id, documentId),
				options.employeeId === undefined
					? undefined
					: eq(documentAssignment.employeeId, options.employeeId),
			),
		)
		.limit(1);
	const [document] = await (options.lock
		? query.for("update", { of: [documentAssignment, user] })
		: query);
	if (!document) {
		throw new ORPCError("NOT_FOUND", {
			message: "Р”РѕРєСѓРјРµРЅС‚ РЅРµ РЅР°Р№РґРµРЅ",
		});
	}
	return document;
}

function requireActiveLease(
	document: DocumentDetails,
	leaseId: string,
	sessionId: string,
) {
	const { signatureState, signatureError } = getSignatureStatus(document);
	if (
		document.signingLeaseId !== leaseId ||
		document.signingSessionId !== sessionId
	) {
		throw new ORPCError("CONFLICT", {
			message:
				"Р—Р°РїСЂРѕСЃ СѓР¶Рµ РѕР±СЂР°Р±РѕС‚Р°РЅ РёР»Рё РґРѕСЃС‚СѓРїРµРЅ РІ РґСЂСѓРіРѕР№ СЃРµСЃСЃРёРё",
		});
	}
	if (signatureError === "certificate_changed") {
		throw new ORPCError("CONFLICT", {
			message: "РџСЂРёРІСЏР·РєР° СЃРµСЂС‚РёС„РёРєР°С‚Р° РёР·РјРµРЅРёР»Р°СЃСЊ",
		});
	}
	if (signatureState !== "processing" || !document.requestedThumbprint) {
		throw new ORPCError("CONFLICT", {
			message: "Р’СЂРµРјСЏ РѕР±СЂР°Р±РѕС‚РєРё Р·Р°РїСЂРѕСЃР° РёСЃС‚РµРєР»Рѕ",
		});
	}
	return document.requestedThumbprint;
}

function requireManualSigning(document: DocumentDetails) {
	if (document.currentRole !== "USER") throw new ORPCError("FORBIDDEN");
	const { signatureState } = getSignatureStatus(document);
	if (signatureState === "signed")
		throw new ORPCError("CONFLICT", { message: "Документ уже подписан." });
	if (signatureState === "queued" || signatureState === "processing")
		throw new ORPCError("CONFLICT", {
			message: "Документ уже отправлен в КриптоПро. Дождитесь результата.",
		});
}
const manualInput = documentInput.extend({
	signature: z
		.string()
		.min(4)
		.max(1398104)
		.refine((value) => {
			const bytes = Buffer.from(value, "base64");
			return bytes.length <= 1048576 && bytes.toString("base64") === value;
		}, "Ожидается файл отделённой подписи до 1 МБ."),
});
export const documentsRouter = {
	pdf: roleProcedure(["ADMIN", "USER"])
		.input(documentInput)
		.handler(async ({ context, input }) => {
			const document = await findDocument(
				db,
				input.documentId,
				context.session.user.role === "ADMIN"
					? {}
					: { employeeId: context.session.user.id },
			);
			if (!document.pdfSha256 || !document.pdfName)
				throw new ORPCError("NOT_FOUND");
			const [attachment] = await db
				.select({ base64: documentAssignment.pdfBase64 })
				.from(documentAssignment)
				.where(eq(documentAssignment.id, document.id));
			if (!attachment?.base64) throw new ORPCError("NOT_FOUND");
			return {
				name: document.pdfName,
				sha256: document.pdfSha256,
				base64: attachment.base64,
			};
		}),
	goskeyFile: employeeProcedure
		.input(documentInput)
		.handler(async ({ context, input }) => {
			const document = await findDocument(db, input.documentId, {
				employeeId: context.session.user.id,
			});
			requireManualSigning(document);
			return {
				fileName: `oznakomlenie-${document.id}.txt`,
				content: signingContent(document),
			};
		}),
	importGoskey: employeeProcedure
		.input(manualInput)
		.handler(async ({ context, input }) => {
			const employeeId = context.session.user.id;
			const document = await findDocument(db, input.documentId, { employeeId });
			requireManualSigning(document);
			const content = signingContent(document);
			const thumbprint = await verifyManualSignature({
				content,
				signature: input.signature,
			});
			return db.transaction(async (tx) => {
				// Verify outside locks, then recheck ownership, content, certificate and queue atomically.
				const current = await findDocument(tx, document.id, {
					employeeId,
					lock: true,
				});
				requireManualSigning(current);
				if (
					signingContent(current) !== content ||
					current.goskeyThumbprint !== document.goskeyThumbprint
				)
					throw new ORPCError("CONFLICT", {
						message:
							"Изменился документ или привязка. Обновите страницу и повторите проверку.",
					});
				if (current.goskeyThumbprint !== thumbprint)
					throw new ORPCError("PRECONDITION_FAILED", {
						message:
							"Сертификат не совпадает с привязкой для Госключа или ещё не привязан. Отпечаток подписанта: " +
							thumbprint +
							". Обратитесь к администратору для сверки владельца и повторно загрузите подпись. Ознакомление не записано.",
					});
				const signed = {
					signature: input.signature,
					signatureMethod: "goskey_manual" as const,
					signedAt: new Date(),
					signedWithThumbprint: thumbprint,
					signatureRequestedAt: null,
					requestedThumbprint: null,
					requestedBindingUpdatedAt: null,
					signingFailure: null,
					...clearedLease,
				};
				await tx
					.update(documentAssignment)
					.set(signed)
					.where(eq(documentAssignment.id, current.id));
				return toEmployeeView({ ...current, ...signed });
			});
		}),

	adminList: adminProcedure.input(z.object({})).handler(async () => {
		const documents = await selectDocuments(db).orderBy(
			desc(documentAssignment.createdAt),
			desc(documentAssignment.id),
		);
		return documents.map(toView);
	}),
	create: adminProcedure.input(createInput).handler(({ input }) =>
		db.transaction(async (tx) => {
			const [employee] = await tx
				.select({ id: user.id, name: user.name })
				.from(user)
				.where(and(eq(user.id, input.employeeId), eq(user.role, "USER")))
				.limit(1)
				.for("share");
			if (!employee) {
				throw new ORPCError("NOT_FOUND", {
					message: "РЎРѕС‚СЂСѓРґРЅРёРє РЅРµ РЅР°Р№РґРµРЅ",
				});
			}

			const [document] = await tx
				.insert(documentAssignment)
				.values({
					id: crypto.randomUUID(),
					title: input.title,
					body: input.body,
					employeeId: employee.id,
					employeeName: employee.name,
				})
				.returning(view);
			return {
				...document,
				signatureState: "idle" as const,
				signatureError: null,
			};
		}),
	),
	myList: employeeProcedure.input(z.object({})).handler(async ({ context }) => {
		const documents = await selectDocuments(db)
			.where(eq(documentAssignment.employeeId, context.session.user.id))
			.orderBy(desc(documentAssignment.createdAt), desc(documentAssignment.id));
		return documents.map(toEmployeeView);
	}),
	requestSignature: employeeProcedure
		.input(documentInput)
		.handler(({ context, input }) =>
			db.transaction(async (tx) => {
				const document = await findDocument(tx, input.documentId, {
					employeeId: context.session.user.id,
					lock: true,
				});
				const { signatureState } = getSignatureStatus(document);
				if (
					signatureState === "queued" ||
					signatureState === "processing" ||
					signatureState === "signed"
				) {
					return toEmployeeView(document);
				}
				if (document.currentRole !== "USER") throw new ORPCError("FORBIDDEN");
				if (!document.currentThumbprint) {
					throw new ORPCError("PRECONDITION_FAILED", {
						message: "РЎРµСЂС‚РёС„РёРєР°С‚ РµС‰С‘ РЅРµ РїСЂРёРІСЏР·Р°РЅ",
					});
				}

				const nextRequest = {
					signatureRequestedAt: new Date(),
					requestedThumbprint: document.currentThumbprint,
					signingFailure: null,
					...clearedLease,
				};
				await tx
					.update(documentAssignment)
					.set({
						...nextRequest,
						requestedBindingUpdatedAt: sql`${document.currentBindingUpdatedAt}::timestamp`,
					})
					.where(eq(documentAssignment.id, document.id));
				return toEmployeeView({
					...document,
					...nextRequest,
					requestedBindingUpdatedAt: document.currentBindingUpdatedAt,
				});
			}),
		),
	claimNextSignature: adminProcedure
		.input(z.object({}))
		.handler(({ context }) =>
			db.transaction(async (tx) => {
				const [document] = await selectDocuments(tx)
					.where(
						and(
							isNotNull(documentAssignment.signatureRequestedAt),
							isNull(documentAssignment.signedAt),
							isNull(documentAssignment.signingLeaseId),
							isNull(documentAssignment.signingFailure),
							eq(user.role, "USER"),
							eq(
								user.certificateThumbprint,
								documentAssignment.requestedThumbprint,
							),
							eq(user.updatedAt, documentAssignment.requestedBindingUpdatedAt),
						),
					)
					.orderBy(
						asc(documentAssignment.signatureRequestedAt),
						asc(documentAssignment.id),
					)
					.limit(1)
					.for("update", { of: [documentAssignment, user], skipLocked: true });
				if (
					!document?.requestedThumbprint ||
					getSignatureStatus(document).signatureState !== "queued"
				) {
					return null;
				}

				const leaseId = crypto.randomUUID();
				await tx
					.update(documentAssignment)
					.set({
						signingLeaseId: leaseId,
						signingLeaseExpiresAt: new Date(Date.now() + leaseDurationMs),
						signingSessionId: context.session.session.id,
					})
					.where(eq(documentAssignment.id, document.id));

				return {
					documentId: document.id,
					leaseId,
					content: signingContent(document),
					thumbprint: document.requestedThumbprint,
					title: document.title,
					employeeName: document.employeeName,
				};
			}),
		),
	finishSignature: adminProcedure
		.input(signatureInput)
		.handler(async ({ context, input }) => {
			const sessionId = context.session.session.id;
			const document = await findDocument(db, input.documentId);
			const thumbprint = requireActiveLease(document, input.leaseId, sessionId);
			await verifyDocumentSignature({
				content: signingContent(document),
				signature: input.signature,
				thumbprint,
			});

			return db.transaction(async (tx) => {
				// A lease or certificate can change while the verifier runs.
				const current = await findDocument(tx, document.id, { lock: true });
				requireActiveLease(current, input.leaseId, sessionId);
				const signed = {
					signatureMethod: "cryptopro" as const,
					signature: input.signature,
					signedAt: new Date(),
					signedWithThumbprint: thumbprint,
					...clearedLease,
				};
				await tx
					.update(documentAssignment)
					.set(signed)
					.where(eq(documentAssignment.id, document.id));
				return toView({ ...current, ...signed });
			});
		}),
	failSignature: adminProcedure
		.input(failureInput)
		.handler(({ context, input }) =>
			db.transaction(async (tx) => {
				const document = await findDocument(tx, input.documentId, {
					lock: true,
				});
				requireActiveLease(document, input.leaseId, context.session.session.id);
				const failed = { signingFailure: input.reason, ...clearedLease };
				await tx
					.update(documentAssignment)
					.set(failed)
					.where(eq(documentAssignment.id, document.id));
				return toView({ ...document, ...failed });
			}),
		),
};

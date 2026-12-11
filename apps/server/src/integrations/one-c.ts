import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "@lunarweb/database";
import { documentAssignment, user } from "@lunarweb/database/schema";
import { and, eq, or } from "drizzle-orm";
import { Elysia } from "elysia";
import { z } from "zod/v4";
import { createCredentialUser } from "../auth/create-credential-user";
import { employeeRegistration } from "../auth/employee-registration";
import { signingContent } from "../lib/signing-content";

const token = Buffer.from(process.env.ONE_C_EXCHANGE_TOKEN ?? "");
const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const uuid = z.uuid().transform((value) => value.toLowerCase());
const employeeNumber = z.string().trim().min(1).max(80);

const oneLine = (length: number) =>
	z
		.string()
		.max(length)
		.refine(
			(value) => value.trim() && !/[\0\r\n\u0085\u2028\u2029]/.test(value),
		);

export const importSchema = z.strictObject({
	externalId: uuid,
	employeeNumber,
	documentId: uuid,
	revisionId: uuid,
	revision: oneLine(80),
	title: oneLine(160),
	body: z
		.string()
		.max(16000)
		.refine((value) => value.trim() && !value.includes("\0")),
	dueDate: z.iso.date(),
	pdf: z
		.strictObject({
			name: oneLine(160),
			base64: z.string().min(8).max(13981016),
			sha256: z.string().regex(/^[A-F0-9]{64}$/),
		})
		.optional(),
});

export const provisionSchema = z
	.strictObject({
		...employeeRegistration.shape,
		employeeNumber,
	})
	.refine(({ name, employeeNumber, department, position }) =>
		[name, employeeNumber, department, position].every(
			(value) => !value?.includes("\0"),
		),
	);

async function findConflictingAccounts(employeeNumber: string, email: string) {
	return db
		.select({
			employeeNumber: user.employeeNumber,
			email: user.email,
			role: user.role,
		})
		.from(user)
		.where(or(eq(user.employeeNumber, employeeNumber), eq(user.email, email)));
}

async function findAssignment(
	database: Pick<typeof db, "select">,
	externalId: string,
) {
	const [assignment] = await database
		.select()
		.from(documentAssignment)
		.where(eq(documentAssignment.oneCAssignmentId, externalId))
		.limit(1);
	return assignment;
}

export function exportAssignment(
	assignment: typeof documentAssignment.$inferSelect,
) {
	const result = { externalId: assignment.oneCAssignmentId };
	if (
		!assignment.signedAt ||
		!assignment.signature ||
		!assignment.signedWithThumbprint
	) {
		return { ...result, status: "pending" as const };
	}
	return {
		...result,
		status: "signed" as const,
		confirmationId: assignment.id,
		signedAt: assignment.signedAt.toISOString(),
		thumbprint: assignment.signedWithThumbprint,
		signatureMethod: assignment.signatureMethod ?? "cryptopro",
		signatureBase64: assignment.signature,
		signedContent: signingContent(assignment),
	};
}

export const oneCExchange = new Elysia({ prefix: "/integrations/1c/v1" })
	.onBeforeHandle(({ request, server, set, status }) => {
		set.headers["cache-control"] = "no-store";
		const ip = server?.requestIP(request)?.address;
		if (token.length < 32 || !ip || !loopback.has(ip)) {
			return status(404, { error: "not_found" });
		}
		const header = request.headers.get("authorization") ?? "";
		const supplied = Buffer.from(
			header.startsWith("Bearer ") ? header.slice(7) : "",
		);
		if (supplied.length !== token.length || !timingSafeEqual(supplied, token)) {
			return status(401, { error: "unauthorized" });
		}
	})
	.get("/employees/:employeeNumber", async ({ params, status }) => {
		const parsed = employeeNumber.safeParse(params.employeeNumber);
		if (!parsed.success)
			return status(400, { error: "invalid_employee_number" });
		const [employee] = await db
			.select({ employeeNumber: user.employeeNumber, email: user.email })
			.from(user)
			.where(and(eq(user.employeeNumber, parsed.data), eq(user.role, "USER")))
			.limit(1);
		if (!employee) return status(404, { error: "employee_not_found" });
		return { status: "existing" as const, ...employee };
	})
	.post("/employees", ({ body }) => provisionEmployee(body))
	.post("/assignments", ({ body }) => importAssignment(body))
	.get("/assignments/:externalId", async ({ params, status }) => {
		const parsed = uuid.safeParse(params.externalId);
		if (!parsed.success) return status(400, { error: "invalid_assignment_id" });
		const assignment = await findAssignment(db, parsed.data);
		if (!assignment) return status(404, { error: "assignment_not_found" });
		return exportAssignment(assignment);
	});

const status = (code: number, body: unknown) =>
	Response.json(body, { status: code });

export async function provisionEmployee(body: unknown): Promise<Response> {
	const parsed = provisionSchema.safeParse(body);
	if (!parsed.success) return status(400, { error: "invalid_employee" });
	const input = parsed.data;
	try {
		let accounts = await findConflictingAccounts(
			input.employeeNumber,
			input.email,
		);
		if (accounts.length === 0) {
			const employee = await createCredentialUser({ ...input, role: "USER" });
			if (employee) return status(201, { status: "created" });
			accounts = await findConflictingAccounts(
				input.employeeNumber,
				input.email,
			);
		}
		const [account] = accounts;
		if (
			accounts.length === 1 &&
			account?.role === "USER" &&
			account.employeeNumber === input.employeeNumber &&
			account.email === input.email
		) {
			return status(200, { status: "existing" });
		}
		return status(409, { error: "employee_conflict" });
	} catch {
		return status(503, { error: "employee_provisioning_unavailable" });
	}
}

export async function importAssignment(body: unknown): Promise<Response> {
	const parsed = importSchema.safeParse(body);
	if (!parsed.success) return status(400, { error: "invalid_assignment" });
	const input = parsed.data;
	if (input.pdf) {
		const bytes = Buffer.from(input.pdf.base64, "base64");
		if (
			bytes.length > 10 * 1024 * 1024 ||
			bytes.toString("base64") !== input.pdf.base64 ||
			bytes.subarray(0, 5).toString("ascii") !== "%PDF-" ||
			createHash("sha256").update(bytes).digest("hex").toUpperCase() !==
				input.pdf.sha256
		)
			return status(400, { error: "invalid_pdf" });
	}
	const payload = {
		pdfName: input.pdf?.name ?? null,
		pdfBase64: input.pdf?.base64 ?? null,
		pdfSha256: input.pdf?.sha256 ?? null,
		oneCAssignmentId: input.externalId,
		oneCEmployeeNumber: input.employeeNumber,
		oneCDocumentId: input.documentId,
		oneCRevisionId: input.revisionId,
		oneCRevision: input.revision,
		oneCDueDate: input.dueDate,
		title: input.title,
		body: input.body,
	};

	return db.transaction(async (tx) => {
		let assignment = await findAssignment(tx, input.externalId);
		if (!assignment) {
			const [employee] = await tx
				.select({ id: user.id, name: user.name })
				.from(user)
				.where(
					and(
						eq(user.employeeNumber, input.employeeNumber),
						eq(user.role, "USER"),
					),
				)
				.limit(1)
				.for("share");
			if (!employee) return status(422, { error: "employee_not_found" });

			const [created] = await tx
				.insert(documentAssignment)
				.values({
					...payload,
					id: crypto.randomUUID(),
					employeeId: employee.id,
					employeeName: employee.name,
				})
				.onConflictDoNothing({ target: documentAssignment.oneCAssignmentId })
				.returning();
			if (created) return status(201, exportAssignment(created));
			assignment = await findAssignment(tx, input.externalId);
		}

		if (
			!assignment ||
			!Object.entries(payload).every(
				([key, value]) => assignment[key as keyof typeof payload] === value,
			)
		) {
			return status(409, { error: "assignment_conflict" });
		}
		return status(200, exportAssignment(assignment));
	});
}

import { sql } from "drizzle-orm";
import {
	check,
	date,
	index,
	pgTable,
	text,
	timestamp,
	uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

export const documentAssignment = pgTable(
	"document_assignment",
	{
		id: uuid("id").primaryKey(),
		title: text("title").notNull(),
		body: text("body").notNull(),
		pdfName: text("pdf_name"),
		pdfBase64: text("pdf_base64"),
		pdfSha256: text("pdf_sha256"),
		employeeId: text("employee_id")
			.notNull()
			.references(() => user.id, { onDelete: "restrict" }),
		employeeName: text("employee_name").notNull(),
		oneCAssignmentId: uuid("one_c_assignment_id").unique(),
		oneCEmployeeNumber: text("one_c_employee_number"),
		oneCDocumentId: uuid("one_c_document_id"),
		oneCRevisionId: uuid("one_c_revision_id"),
		oneCRevision: text("one_c_revision"),
		oneCDueDate: date("one_c_due_date"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		signature: text("signature"),
		signatureMethod: text("signature_method").$type<
			"cryptopro" | "goskey_manual"
		>(),
		signedAt: timestamp("signed_at", { withTimezone: true }),
		signedWithThumbprint: text("signed_with_thumbprint"),
		signatureRequestedAt: timestamp("signature_requested_at", {
			withTimezone: true,
		}),
		requestedThumbprint: text("requested_thumbprint"),
		requestedBindingUpdatedAt: timestamp("requested_binding_updated_at"),
		signingLeaseId: uuid("signing_lease_id"),
		signingLeaseExpiresAt: timestamp("signing_lease_expires_at", {
			withTimezone: true,
		}),
		signingSessionId: text("signing_session_id"),
		signingFailure: text("signing_failure").$type<
			"signing_failed" | "certificate_unavailable"
		>(),
	},
	(table) => [
		index("document_assignment_employee_index").on(
			table.employeeId,
			table.createdAt,
		),
		index("document_assignment_signing_queue_index")
			.on(table.signatureRequestedAt, table.id)
			.where(sql`${table.signedAt} is null and ${table.signingLeaseId} is null
				and ${table.signingFailure} is null and ${table.signatureRequestedAt} is not null`),
		check(
			"document_assignment_complete_one_c_source",
			sql`num_nonnulls(${table.oneCAssignmentId}, ${table.oneCEmployeeNumber},
				${table.oneCDocumentId}, ${table.oneCRevisionId}, ${table.oneCRevision},
				${table.oneCDueDate}) in (0, 6)`,
		),
		check(
			"document_assignment_complete_request",
			sql`(
				${table.signatureRequestedAt} is null
				and ${table.requestedThumbprint} is null
				and ${table.requestedBindingUpdatedAt} is null
				and ${table.signingLeaseId} is null
				and ${table.signingFailure} is null
			) or (
				${table.signatureRequestedAt} is not null
				and ${table.requestedThumbprint} is not null
				and ${table.requestedThumbprint} ~ '^[0-9A-F]{40}$'
				and ${table.requestedBindingUpdatedAt} is not null
			)`,
		),
		check(
			"document_assignment_complete_signing_lease",
			sql`(
				${table.signingLeaseId} is null
				and ${table.signingLeaseExpiresAt} is null
				and ${table.signingSessionId} is null
			) or (
				${table.signingLeaseId} is not null
				and ${table.signingLeaseExpiresAt} is not null
				and ${table.signingSessionId} is not null
				and ${table.signingFailure} is null
				and ${table.signedAt} is null
			)`,
		),
		check(
			"document_assignment_valid_signing_failure",
			sql`${table.signingFailure} is null
				or (${table.signedAt} is null and ${table.signingFailure} in ('signing_failed', 'certificate_unavailable'))`,
		),
		check(
			"document_assignment_complete_signature",
			sql`(
				${table.signature} is null
				and ${table.signedAt} is null
				and ${table.signedWithThumbprint} is null
			) or (
				${table.signature} is not null
				and ${table.signedAt} is not null
				and ${table.signedWithThumbprint} is not null
				and ${table.signedWithThumbprint} ~ '^[0-9A-F]{40}$'
			)`,
		),
	],
);

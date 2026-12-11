CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean NOT NULL,
	"image" text,
	"created_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL,
	"role" text DEFAULT 'USER' NOT NULL,
	"department" text,
	"position" text,
	"employee_number" text,
	"goskey_thumbprint" text,
	"certificate_thumbprint" text,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_employee_number_unique" UNIQUE("employee_number"),
	CONSTRAINT "user_goskey_thumbprint_unique" UNIQUE("goskey_thumbprint"),
	CONSTRAINT "user_certificate_thumbprint_unique" UNIQUE("certificate_thumbprint"),
	CONSTRAINT "user_certificate_thumbprint_format" CHECK ("user"."certificate_thumbprint" ~ '^[0-9A-F]{40}$')
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "document_assignment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"pdf_name" text,
	"pdf_base64" text,
	"pdf_sha256" text,
	"employee_id" text NOT NULL,
	"employee_name" text NOT NULL,
	"one_c_assignment_id" uuid,
	"one_c_employee_number" text,
	"one_c_document_id" uuid,
	"one_c_revision_id" uuid,
	"one_c_revision" text,
	"one_c_due_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"signature" text,
	"signature_method" text,
	"signed_at" timestamp with time zone,
	"signed_with_thumbprint" text,
	"signature_requested_at" timestamp with time zone,
	"requested_thumbprint" text,
	"requested_binding_updated_at" timestamp,
	"signing_lease_id" uuid,
	"signing_lease_expires_at" timestamp with time zone,
	"signing_session_id" text,
	"signing_failure" text,
	CONSTRAINT "document_assignment_one_c_assignment_id_unique" UNIQUE("one_c_assignment_id"),
	CONSTRAINT "document_assignment_complete_one_c_source" CHECK (num_nonnulls("document_assignment"."one_c_assignment_id", "document_assignment"."one_c_employee_number",
				"document_assignment"."one_c_document_id", "document_assignment"."one_c_revision_id", "document_assignment"."one_c_revision",
				"document_assignment"."one_c_due_date") in (0, 6)),
	CONSTRAINT "document_assignment_complete_request" CHECK ((
				"document_assignment"."signature_requested_at" is null
				and "document_assignment"."requested_thumbprint" is null
				and "document_assignment"."requested_binding_updated_at" is null
				and "document_assignment"."signing_lease_id" is null
				and "document_assignment"."signing_failure" is null
			) or (
				"document_assignment"."signature_requested_at" is not null
				and "document_assignment"."requested_thumbprint" is not null
				and "document_assignment"."requested_thumbprint" ~ '^[0-9A-F]{40}$'
				and "document_assignment"."requested_binding_updated_at" is not null
			)),
	CONSTRAINT "document_assignment_complete_signing_lease" CHECK ((
				"document_assignment"."signing_lease_id" is null
				and "document_assignment"."signing_lease_expires_at" is null
				and "document_assignment"."signing_session_id" is null
			) or (
				"document_assignment"."signing_lease_id" is not null
				and "document_assignment"."signing_lease_expires_at" is not null
				and "document_assignment"."signing_session_id" is not null
				and "document_assignment"."signing_failure" is null
				and "document_assignment"."signed_at" is null
			)),
	CONSTRAINT "document_assignment_valid_signing_failure" CHECK ("document_assignment"."signing_failure" is null
				or ("document_assignment"."signed_at" is null and "document_assignment"."signing_failure" in ('signing_failed', 'certificate_unavailable'))),
	CONSTRAINT "document_assignment_complete_signature" CHECK ((
				"document_assignment"."signature" is null
				and "document_assignment"."signed_at" is null
				and "document_assignment"."signed_with_thumbprint" is null
			) or (
				"document_assignment"."signature" is not null
				and "document_assignment"."signed_at" is not null
				and "document_assignment"."signed_with_thumbprint" is not null
				and "document_assignment"."signed_with_thumbprint" ~ '^[0-9A-F]{40}$'
			))
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"serial" serial NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp,
	"name" varchar(255) NOT NULL,
	"size" integer NOT NULL,
	"content_type" varchar(255) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_assignment" ADD CONSTRAINT "document_assignment_employee_id_user_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_assignment_employee_index" ON "document_assignment" USING btree ("employee_id","created_at");--> statement-breakpoint
CREATE INDEX "document_assignment_signing_queue_index" ON "document_assignment" USING btree ("signature_requested_at","id") WHERE "document_assignment"."signed_at" is null and "document_assignment"."signing_lease_id" is null
				and "document_assignment"."signing_failure" is null and "document_assignment"."signature_requested_at" is not null;--> statement-breakpoint
CREATE INDEX "files_deleted_at_null_idx" ON "files" USING btree ("deleted_at") WHERE "files"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "files_id_idx" ON "files" USING btree ("id");--> statement-breakpoint
CREATE INDEX "files_created_at_idx" ON "files" USING btree ("created_at");
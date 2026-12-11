import { z } from "zod/v4";

const uuid = z.uuid();
const profile = z.object({
	id: uuid,
	employeeNumber: z.string().trim().min(1).max(80),
	name: z.string().trim().min(1).max(150),
	email: z.string().max(254),
	department: z.string().max(150),
	position: z.string().max(150),
});
export type RemoteProfile = z.infer<typeof profile>;
const profiles = z.object({
	items: z.array(profile).max(100),
	nextOffset: z.number().int().min(0).max(100000).nullable(),
});
const accesses = z.object({
	items: z
		.array(
			profile.extend({ requestId: uuid, password: z.string().min(8).max(128) }),
		)
		.max(10),
});
const assignments = z.object({
	items: z.array(z.object({ externalId: uuid })).max(10),
});
const claim = z.object({ externalId: uuid });
const accepted = z.object({ status: z.literal("accepted") });
const provisioned = z.object({ status: z.enum(["created", "existing"]) });
const confirmation = z.object({
	externalId: uuid,
	status: z.enum(["pending", "signed"]),
});

export interface RemoteDependencies {
	request(path: string, body?: unknown): Promise<unknown>;
	syncProfile(profile: RemoteProfile): Promise<void>;
	provision(body: unknown): Promise<Response>;
	importAssignment(body: unknown): Promise<Response>;
	// Only a signed record already verified and stored by the API may be exported.
	result(externalId: string): Promise<unknown>;
}

const safeFailureCodes = new Set([
	"employee_email_conflict",
	"assignment_id_mismatch",
	"assignment_not_found",
	"confirmation_id_mismatch",
	"invalid_remote_cursor",
]);

function safeFailureCode(error: unknown, fallback: string) {
	if (!(error instanceof Error)) return fallback;
	if (
		/^(?:onec_http|access_provision_http|assignment_import_http)_\d{3}$/.test(
			error.message,
		)
	) {
		return error.message;
	}
	if (safeFailureCodes.has(error.message)) return error.message;
	if (error.name === "ZodError") return "invalid_response";
	return fallback;
}

export async function runRemoteCycle(deps: RemoteDependencies) {
	const counts = {
		profiles: 0,
		access: 0,
		assignments: 0,
		confirmations: 0,
		errors: 0,
	};
	let loggedErrors = 0;
	let suppressedErrors = 0;
	const logItemError = (
		stage: string,
		entityId: string,
		error: unknown,
		fallback: string,
	) => {
		counts.errors++;
		if (loggedErrors >= 10) {
			suppressedErrors++;
			return;
		}
		loggedErrors++;
		console.error("[1C HTTP] synchronization item failed", {
			stage,
			entityId,
			code: safeFailureCode(error, fallback),
		});
	};
	let offset = 0;
	for (;;) {
		const page = profiles.parse(
			await deps.request(`/employees?offset=${offset}`),
		);
		for (const employee of page.items) {
			try {
				await deps.syncProfile(employee);
				counts.profiles++;
			} catch (error) {
				logItemError(
					"profile_sync",
					employee.id,
					error,
					"profile_sync_failed",
				);
			}
		}
		if (page.nextOffset === null) break;
		if (page.nextOffset <= offset) throw new Error("invalid_remote_cursor");
		offset = page.nextOffset;
	}
	const accessPage = accesses.parse(await deps.request("/access-requests"));
	for (const { id, requestId, ...employee } of accessPage.items) {
		let stage = "access_provision";
		try {
			const response = await deps.provision(employee);
			if (!response.ok)
				throw new Error(`access_provision_http_${response.status}`);
			provisioned.parse(await response.json());
			stage = "access_ack";
			accepted.parse(
				await deps.request(`/access-requests/${id}/ack`, {
					requestId,
					email: employee.email,
				}),
			);
			counts.access++;
		} catch (error) {
			logItemError(
				stage,
				id,
				error,
				stage === "access_ack"
					? "access_ack_failed"
					: "access_provision_failed",
			);
		}
	}
	const assignmentPage = assignments.parse(await deps.request("/assignments"));
	for (const { externalId } of assignmentPage.items) {
		let stage = "assignment_claim";
		try {
			const packet = await deps.request(`/assignments/${externalId}/claim`, {});
			if (claim.parse(packet).externalId !== externalId)
				throw new Error("assignment_id_mismatch");
			stage = "assignment_import";
			const response = await deps.importAssignment(packet);
			if (!response.ok)
				throw new Error(`assignment_import_http_${response.status}`);
			counts.assignments++;
			stage = "assignment_result";
			const result = await deps.result(externalId);
			const parsed = confirmation.parse(result);
			if (parsed.externalId !== externalId)
				throw new Error("confirmation_id_mismatch");
			if (parsed.status === "signed") {
				stage = "assignment_confirmation";
				accepted.parse(
					await deps.request(`/assignments/${externalId}/confirmation`, result),
				);
				counts.confirmations++;
			}
		} catch (error) {
			logItemError(
				stage,
				externalId,
				error,
				`${stage}_failed`,
			);
		}
	}
	if (suppressedErrors > 0) {
		console.warn("[1C HTTP] additional item errors omitted", {
			count: suppressedErrors,
		});
	}
	return counts;
}

export function createRemoteRequest(
	baseUrl: string,
	token: string,
	authorization?: string,
	fetcher: typeof fetch = fetch,
) {
	const base = new URL(baseUrl);
	const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
	if (
		(base.protocol !== "https:" && !(local && base.protocol === "http:")) ||
		base.username ||
		base.password ||
		base.search ||
		base.hash
	) {
		throw new Error(
			"ONE_C_REMOTE_URL must be an HTTPS service root without credentials, query or fragment",
		);
	}
	if (token.length < 32 || /[^\x21-\x7e]/.test(token))
		throw new Error(
			"ONE_C_EXCHANGE_TOKEN must contain at least 32 ASCII characters",
		);
	const headers = new Headers({
		"X-OTPB-Token": token,
		Accept: "application/json",
	});
	if (authorization) headers.set("Authorization", authorization);
	const root = base.href.replace(/\/$/, "");
	return async (path: string, body?: unknown): Promise<unknown> => {
		// Paths are fixed by the synchronizer; do not follow redirects with credentials.
		const response = await fetcher(root + path, {
			method: body === undefined ? "GET" : "POST",
			redirect: "error",
			headers:
				body === undefined
					? headers
					: new Headers([...headers, ["Content-Type", "application/json"]]),
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(30000),
		});
		if (!response.ok) {
			await response.body?.cancel();
			throw new Error(`onec_http_${response.status}`);
		}
		const limit = 15 * 1024 * 1024;
		const reader = response.body?.getReader();
		if (!reader) throw new Error("empty_onec_response");
		const chunks: Uint8Array[] = [];
		let length = 0;
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			length += value.byteLength;
			if (length > limit) {
				await reader.cancel();
				throw new Error("onec_response_too_large");
			}
			chunks.push(value);
		}
		return JSON.parse(Buffer.concat(chunks).toString("utf8"));
	};
}

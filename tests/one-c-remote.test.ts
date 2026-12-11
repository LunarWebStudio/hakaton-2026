import { expect, test } from "bun:test";
import {
	createRemoteRequest,
	runRemoteCycle,
	type RemoteDependencies,
} from "../apps/server/src/integrations/one-c-remote-sync";
const id = "019b0500-0000-7000-8000-000000000001";
const employeeId = "019b0500-0000-7000-8000-000000000002";
const requestId = "019b0500-0000-7000-8000-000000000003";
const employee = {
	id: employeeId,
	employeeNumber: "TEST-01",
	name: "Тест",
	email: "test@example.test",
	department: "Цех",
	position: "Оператор",
};
function fixture(
	options: {
		provisionFailure?: boolean;
		importFailure?: boolean;
		signed?: boolean;
		mismatch?: boolean;
		ackFailure?: boolean;
	} = {},
) {
	const calls: string[] = [];
	const deps: RemoteDependencies = {
		request: async (path, body) => {
			calls.push(path);
			if (path === "/employees?offset=0")
				return { items: [employee], nextOffset: 100 };
			if (path === "/employees?offset=100")
				return { items: [], nextOffset: null };
			if (path === "/access-requests")
				return {
					items: [{ ...employee, requestId, password: "test-password" }],
				};
			if (path.endsWith("/ack")) {
				expect(body).toEqual({ requestId, email: employee.email });
				if (options.ackFailure) throw new Error("lost_ack");
				return { status: "accepted" };
			}
			if (path === "/assignments") return { items: [{ externalId: id }] };
			if (path.endsWith("/claim"))
				return { externalId: options.mismatch ? employeeId : id };
			if (path.endsWith("/confirmation")) {
				expect(body).toHaveProperty("signatureBase64", "verified-signature");
				return { status: "accepted" };
			}
			throw new Error("unexpected_request");
		},
		syncProfile: async () => {},
		provision: async () =>
			Response.json(
				{ status: "created" },
				{ status: options.provisionFailure ? 409 : 201 },
			),
		importAssignment: async () =>
			Response.json({}, { status: options.importFailure ? 409 : 201 }),
		result: async () =>
			options.signed
				? {
						externalId: id,
						status: "signed",
						signatureBase64: "verified-signature",
					}
				: { externalId: id, status: "pending" },
	};
	return { deps, calls };
}
test("pagination, account ack and stored signed result return to 1C", async () => {
	const { deps, calls } = fixture({ signed: true });
	expect(await runRemoteCycle(deps)).toEqual({
		profiles: 1,
		access: 1,
		assignments: 1,
		confirmations: 1,
		errors: 0,
	});
	expect(calls).toContain("/employees?offset=100");
	expect(calls).toContain(`/assignments/${id}/confirmation`);
});
test("pending assignment never becomes an acquaintance", async () => {
	const { deps, calls } = fixture();
	expect((await runRemoteCycle(deps)).confirmations).toBe(0);
	expect(calls.some((p) => p.endsWith("/confirmation"))).toBe(false);
});
test("account conflict never acknowledges queued password", async () => {
	const { deps, calls } = fixture({ provisionFailure: true });
	expect((await runRemoteCycle(deps)).errors).toBe(1);
	expect(calls.some((p) => p.endsWith("/ack"))).toBe(false);
});
test("lost ack is retried in next cycle", async () => {
	const { deps, calls } = fixture({ ackFailure: true });
	await runRemoteCycle(deps);
	await runRemoteCycle(deps);
	expect(calls.filter((p) => p.endsWith("/ack"))).toHaveLength(2);
});
test("conflicting document cannot return signature", async () => {
	const { deps, calls } = fixture({ importFailure: true, signed: true });
	expect((await runRemoteCycle(deps)).errors).toBe(1);
	expect(calls.some((p) => p.endsWith("/confirmation"))).toBe(false);
});
test("wrong assignment UUID cannot return signature", async () => {
	const { deps, calls } = fixture({ mismatch: true, signed: true });
	expect((await runRemoteCycle(deps)).errors).toBe(1);
	expect(calls.some((p) => p.endsWith("/confirmation"))).toBe(false);
});
test("invalid pagination is rejected", async () => {
	const { deps } = fixture();
	deps.request = async () => ({ items: [], nextOffset: 0 });
	await expect(runRemoteCycle(deps)).rejects.toThrow("invalid_remote_cursor");
});
test("transport separates gateway Authorization from application token and refuses redirects", async () => {
	let seen: RequestInit | undefined;
	const fetcher = (async (_url, init) => {
		seen = init;
		return Response.json({ status: "ok" });
	}) as typeof fetch;
	const request = createRemoteRequest(
		"https://example.test/base/hs/otpb/v1/",
		"x".repeat(32),
		"Basic TEST",
		fetcher,
	);
	await request("/health");
	expect(new Headers(seen?.headers).get("authorization")).toBe("Basic TEST");
	expect(new Headers(seen?.headers).get("x-otpb-token")).toBe("x".repeat(32));
	expect(seen?.redirect).toBe("error");
});
test("plaintext remote credentials and embedded URL passwords are rejected", () => {
	expect(() =>
		createRemoteRequest("http://example.test/hs/otpb/v1", "x".repeat(32)),
	).toThrow();
	expect(() =>
		createRemoteRequest(
			"https://user:pass@example.test/hs/otpb/v1",
			"x".repeat(32),
		),
	).toThrow();
	expect(() =>
		createRemoteRequest("https://example.test/hs/otpb/v1", "short"),
	).toThrow();
});
test("unauthorized upstream response is not parsed or acknowledged", async () => {
	const fetcher = (async () =>
		Response.json(
			{ password: "private" },
			{ status: 401 },
		)) as unknown as typeof fetch;
	const request = createRemoteRequest(
		"https://example.test/hs/otpb/v1",
		"x".repeat(32),
		undefined,
		fetcher,
	);
	await expect(request("/health")).rejects.toThrow("onec_http_401");
});

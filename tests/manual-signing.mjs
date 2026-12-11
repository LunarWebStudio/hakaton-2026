/**
 * Windows integration smoke test with disposable RSA/CMS keys (no Goskey API).
 * Run only against an empty, disposable local server and database. It creates
 * test accounts and assignments, and claims the next signing job.
 * Set TEST_ISOLATED_API, FRONTEND_URL, MAIN_ADMIN_EMAIL, MAIN_ADMIN_PASSWORD,
 * ONE_C_EXCHANGE_TOKEN and optionally OPENSSL, then bun tests/manual-signing.mjs.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID, X509Certificate, createHash } from "node:crypto";
import {
	mkdtempSync,
	readFileSync,
	unlinkSync,
	rmdirSync,
	existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
	TEST_ISOLATED_API: api,
	FRONTEND_URL: origin,
	MAIN_ADMIN_EMAIL,
	MAIN_ADMIN_PASSWORD,
	ONE_C_EXCHANGE_TOKEN,
} = process.env;
assert.match(api ?? "", /^http:\/\/127\.0\.0\.1:\d+$/);
assert.notEqual(new URL(api).port, "3000", "Use a separate test server");
assert(
	origin && MAIN_ADMIN_EMAIL && MAIN_ADMIN_PASSWORD && ONE_C_EXCHANGE_TOKEN,
);
const dir = mkdtempSync(join(tmpdir(), "manual-signing-"));
const files = [];
const uuid = randomUUID;
function openssl(args, input) {
	return execFileSync(process.env.OPENSSL || "openssl", args, {
		input,
		windowsHide: true,
		stdio: ["pipe", "pipe", "pipe"],
		timeout: 20000,
	});
}
function certificate(label) {
	const key = join(dir, `${label}.key`);
	const cert = join(dir, `${label}.crt`);
	files.push(key, cert);
	openssl([
		"req",
		"-newkey",
		"rsa:2048",
		"-x509",
		"-noenc",
		"-days",
		"1",
		"-subj",
		`/CN=${label}`,
		"-keyout",
		key,
		"-out",
		cert,
	]);
	return {
		thumbprint: new X509Certificate(readFileSync(cert)).fingerprint.replaceAll(
			":",
			"",
		),
		sign: (content) =>
			openssl(
				[
					"cms",
					"-sign",
					"-binary",
					"-cades",
					"-outform",
					"DER",
					"-signer",
					cert,
					"-inkey",
					key,
				],
				Buffer.from(content, "utf8"),
			).toString("base64"),
	};
}
async function request(path, data, headers = {}) {
	return fetch(api + path, {
		method: data ? "POST" : "GET",
		headers: { "content-type": "application/json", origin, ...headers },
		body: data ? JSON.stringify(data) : undefined,
		signal: AbortSignal.timeout(25000),
	});
}
async function exchange(path, data) {
	const res = await request(`/integrations/1c/v1/${path}`, data, {
		authorization: `Bearer ${ONE_C_EXCHANGE_TOKEN}`,
	});
	assert.ok(res.ok, `${path} ${res.status}`);
	return res.json();
}
async function login(email, password) {
	const res = await request("/api/auth/sign-in/email", { email, password });
	assert.equal(res.status, 200);
	const cookie = res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ");
	assert.match(cookie, /session_token=/);
	return async (method, input = {}, reject = false) => {
		const response = await request(
			`/rpc/${method}`,
			{ json: input },
			{ cookie },
		);
		const body = await response.json();
		if (reject) {
			assert.ok(
				[400, 403, 404, 409, 412, 422].includes(response.status),
				`${method} should reject, got ${response.status}`,
			);
			return body.json;
		}
		assert.ok(
			response.ok,
			`${method} ${response.status} ${body.json?.message}`,
		);
		return body.json;
	};
}
async function employee() {
	const employeeNumber = uuid();
	const email = `${employeeNumber}@example.test`;
	const password = uuid();
	await exchange("employees", {
		employeeNumber,
		email,
		password,
		name: "Тестовый сотрудник",
	});
	const lookup = await exchange(
		`employees/${encodeURIComponent(employeeNumber)}`,
	);
	assert.equal(lookup.email, email);
	assert.equal(lookup.employeeNumber, employeeNumber);
	await exchange("employees", {
		employeeNumber,
		email,
		password: uuid(),
		name: "Тестовый сотрудник",
	});
	return { employeeNumber, rpc: await login(email, password) };
}
async function run() {
	const admin = await login(MAIN_ADMIN_EMAIL, MAIN_ADMIN_PASSWORD);
	assert.equal(
		(await admin("documents/adminList")).length,
		0,
		"Only run against a fresh database",
	);
	const { employeeNumber, rpc } = await employee();
	const other = await employee();
	const manual = certificate("manual");
	const local = certificate("workstation");
	async function assignment() {
		const externalId = uuid();
		const payload = {
			externalId,
			employeeNumber,
			documentId: uuid(),
			revisionId: uuid(),
			revision: "Редакция 2",
			title: "Ознакомление № 1",
			body: "Строка А\r\nСтрока Б — ё",
			dueDate: "2030-12-01",
		};
		let pdfTest;
		if (process.env.PDF_QA === "1") {
			const bytes = Buffer.from(
				`%PDF-1.4\n% test exact bytes ${externalId}\n%%EOF\n`,
				"utf8",
			);
			pdfTest = {
				name: "instruction.pdf",
				base64: bytes.toString("base64"),
				sha256: createHash("sha256").update(bytes).digest("hex").toUpperCase(),
			};
			payload.pdf = pdfTest;
			const bad = await request(
				"/integrations/1c/v1/assignments",
				{ ...payload, pdf: { ...pdfTest, sha256: "0".repeat(64) } },
				{ authorization: `Bearer ${ONE_C_EXCHANGE_TOKEN}` },
			);
			assert.equal(bad.status, 400);
		}
		await exchange("assignments", payload);
		await exchange("assignments", payload);
		if (pdfTest) {
			const changed = await request(
				"/integrations/1c/v1/assignments",
				{ ...payload, pdf: { ...pdfTest, name: "changed.pdf" } },
				{ authorization: `Bearer ${ONE_C_EXCHANGE_TOKEN}` },
			);
			assert.equal(changed.status, 409);
		}
		const record = (await rpc("documents/myList")).find(
			(x) => x.oneCAssignmentId === externalId,
		);
		assert(record);
		if (pdfTest) record.pdfTest = pdfTest;
		return {
			id: { documentId: record.id },
			record,
			proof: () => exchange(`assignments/${externalId}`),
		};
	}
	const a = await assignment();
	if (process.env.PDF_QA === "1") {
		await other.rpc("documents/pdf", a.id, true);
		const downloaded = await rpc("documents/pdf", a.id);
		assert.equal(downloaded.base64, a.record.pdfTest.base64);
		assert.equal(downloaded.sha256, a.record.pdfTest.sha256);
		assert.ok(
			a.record.content.endsWith(
				`PDF: ${downloaded.name}\nSHA-256: ${downloaded.sha256}`,
			),
		);
		assert.equal(a.record.pdfBase64, undefined);
		console.log("PASS PDF access, exact bytes and signed hash binding");
	} else {
		await rpc("documents/pdf", a.id, true);
	}
	const { employeeId } = a.record;
	const localPin = { employeeId, thumbprint: local.thumbprint };
	const manualPin = { employeeId, thumbprint: manual.thumbprint };
	await admin("employees/bindCertificate", localPin);
	await rpc("employees/bindGoskey", manualPin, true);
	await other.rpc("documents/goskeyFile", a.id, true);
	const file = await rpc("documents/goskeyFile", a.id);
	assert.match(file.fileName, /\.txt$/i);
	assert.equal(file.content, a.record.content);
	const signature = manual.sign(file.content);
	const upload = { ...a.id, signature };
	const missing = await rpc("documents/importGoskey", upload, true);
	assert.ok(
		JSON.stringify(missing).toUpperCase().includes(manual.thumbprint),
		"first upload should identify certificate for independent admin approval",
	);
	assert.equal((await a.proof()).status, "pending");
	await admin("employees/bindGoskey", manualPin);
	const me = await rpc("employees/me");
	assert.equal(me.certificateThumbprint, local.thumbprint);
	assert.equal(me.goskeyThumbprint, manual.thumbprint);
	await other.rpc("documents/importGoskey", upload, true);
	for (const invalid of [
		"AAAA",
		local.sign(file.content),
		manual.sign(`${file.content}!`),
	]) {
		await rpc("documents/importGoskey", { ...a.id, signature: invalid }, true);
	}
	assert.equal((await a.proof()).status, "pending");
	console.log(
		"PASS access control, independent pins, missing pin, wrong signer, modified bytes and invalid CMS",
	);
	await rpc("documents/importGoskey", upload);
	const proof = await a.proof();
	assert.equal(proof.status, "signed");
	assert.equal(proof.signatureMethod, "goskey_manual");
	assert.equal(proof.confirmationId, a.id.documentId);
	assert.equal(proof.signedContent, file.content);
	assert.equal(proof.signatureBase64, signature);
	assert.equal(proof.thumbprint, manual.thumbprint);
	assert.ok(Number.isFinite(Date.parse(proof.signedAt)));
	assert.equal(
		(await rpc("documents/myList"))[0].signatureMethod,
		"goskey_manual",
	);
	await rpc(
		"documents/importGoskey",
		{ ...a.id, signature: local.sign(file.content) },
		true,
	);
	assert.deepEqual(await a.proof(), proof);
	console.log(
		"PASS detached signature, exact 1C receipt, immutable signed record",
	);
	const b = await assignment();
	await rpc("documents/importGoskey", { ...b.id, signature }, true);
	assert.equal(
		(await rpc("documents/requestSignature", b.id)).signatureState,
		"queued",
	);
	await rpc(
		"documents/importGoskey",
		{ ...b.id, signature: manual.sign(b.record.content) },
		true,
	);
	const job = await admin("documents/claimNextSignature");
	assert.equal(job.documentId, b.id.documentId);
	assert.equal(job.thumbprint, local.thumbprint);
	await admin("documents/finishSignature", {
		...b.id,
		leaseId: job.leaseId,
		signature: local.sign(job.content),
	});
	const localProof = await b.proof();
	assert.equal(localProof.status, "signed");
	assert.equal(localProof.signatureMethod, "cryptopro");
	assert.equal(localProof.thumbprint, local.thumbprint);
	assert.equal(
		(await rpc("documents/myList")).find((x) => x.id === b.id.documentId)
			.signatureMethod,
		"cryptopro",
	);
	console.log(
		"PASS cross-assignment replay blocked, workstation queue and 1C export preserved",
	);
}
try {
	await run();
} finally {
	for (const path of files) if (existsSync(path)) unlinkSync(path);
	rmdirSync(dir);
}

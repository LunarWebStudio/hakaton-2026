import { db } from "@lunarweb/database";
import { user, documentAssignment } from "@lunarweb/database/schema";
import { and, eq } from "drizzle-orm";
import { exportAssignment, importAssignment, provisionEmployee } from "./one-c";
import { createRemoteRequest, runRemoteCycle } from "./one-c-remote-sync";

export function startRemoteOneCSync() {
	const url = process.env.ONE_C_REMOTE_URL;
	if (!url) {
		console.info(
			"[1C HTTP] remote synchronization disabled: ONE_C_REMOTE_URL is not set",
		);
		return () => {};
	}
	const interval = Number(process.env.ONE_C_REMOTE_POLL_MS || 10000);
	if (!Number.isInteger(interval) || interval < 5000 || interval > 300000) {
		throw new Error("ONE_C_REMOTE_POLL_MS must be between 5000 and 300000");
	}
	const request = createRemoteRequest(
		url,
		process.env.ONE_C_EXCHANGE_TOKEN || "",
		process.env.ONE_C_REMOTE_AUTHORIZATION,
	);
	let stopped = false;
	let timer: ReturnType<typeof setTimeout>;
	const tick = async () => {
		try {
			const counts = await runRemoteCycle({
				request,
				async syncProfile(profile) {
					// An existing employee number is the identity; changing email requires explicit resolution.
					const [employee] = await db
						.select({ id: user.id, email: user.email })
						.from(user)
						.where(
							and(
								eq(user.employeeNumber, profile.employeeNumber),
								eq(user.role, "USER"),
							),
						)
						.limit(1);
					if (!employee) return;
					if (employee.email !== profile.email.toLowerCase())
						throw new Error("employee_email_conflict");
					await db
						.update(user)
						.set({
							name: profile.name,
							department: profile.department || null,
							position: profile.position || null,
						})
						.where(
							and(
								eq(user.id, employee.id),
								eq(user.role, "USER"),
								eq(user.email, employee.email),
							),
						);
				},
				provision: provisionEmployee,
				importAssignment,
				async result(id) {
					const [assignment] = await db
						.select()
						.from(documentAssignment)
						.where(eq(documentAssignment.oneCAssignmentId, id))
						.limit(1);
					if (!assignment) throw new Error("assignment_not_found");
					return exportAssignment(assignment);
				},
			});
			if (counts.errors > 0) {
				console.warn(
					"[1C HTTP] synchronization cycle completed with errors",
					counts,
				);
			} else {
				console.info("[1C HTTP] synchronization cycle completed", counts);
			}
		} catch (error) {
			// Only transport status codes are logged. Never log response bodies or credentials.
			const code =
				error instanceof Error && /^onec_http_\d{3}$/.test(error.message)
					? error.message
					: "sync_failed";
			console.error(
				"[1C HTTP] synchronization cycle failed",
				code,
			);
		} finally {
			if (!stopped) {
				timer = setTimeout(tick, interval);
				timer.unref();
			}
		}
	};
	timer = setTimeout(tick, 0);
	timer.unref();
	console.info("[1C HTTP] remote synchronization enabled", {
		intervalMs: interval,
	});
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}

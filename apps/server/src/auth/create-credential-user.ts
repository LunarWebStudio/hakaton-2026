import { db } from "@lunarweb/database";
import { account, user } from "@lunarweb/database/schema";
import type { UserRole } from "@lunarweb/shared/schemas";
import { auth } from "./auth";

type CredentialUserInput = {
	name: string;
	email: string;
	password: string;
	role: UserRole;
	department?: string | null;
	position?: string | null;
	employeeNumber?: string | null;
};

/** Provision an account and its Better Auth credential together without opening a session. */
export async function createCredentialUser({
	password,
	...details
}: CredentialUserInput) {
	const { password: passwords } = await auth.$context;
	if (password.length < passwords.config.minPasswordLength) {
		throw new Error("Пароль слишком короткий");
	}
	if (password.length > passwords.config.maxPasswordLength) {
		throw new Error("Пароль слишком длинный");
	}
	const hashedPassword = await passwords.hash(password);
	const now = new Date();
	const userId = crypto.randomUUID();

	return db.transaction(async (tx) => {
		const [created] = await tx
			.insert(user)
			.values({
				...details,
				id: userId,
				email: details.email.trim().toLowerCase(),
				emailVerified: false,
				createdAt: now,
				updatedAt: now,
			})
			.onConflictDoNothing()
			.returning();
		if (!created) return null;

		await tx.insert(account).values({
			id: crypto.randomUUID(),
			userId,
			accountId: userId,
			providerId: "credential",
			password: hashedPassword,
			createdAt: now,
			updatedAt: now,
		});
		return created;
	});
}

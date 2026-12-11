import { db } from "@lunarweb/database";
import { user } from "@lunarweb/database/schema";
import { env } from "@lunarweb/env";
import { logger } from "@lunarweb/logger";
import { eq } from "drizzle-orm";
import { createCredentialUser } from "./create-credential-user";

export async function createMainAdminIfNotExists() {
	const email = env.MAIN_ADMIN_EMAIL.trim().toLowerCase();
	const findAccount = () =>
		db.query.user.findFirst({
			where: eq(user.email, email),
			columns: { role: true },
		});

	const existing = await findAccount();
	if (existing) {
		if (existing.role !== "ADMIN") {
			throw new Error(
				"MAIN_ADMIN_EMAIL уже принадлежит учётной записи без роли администратора",
			);
		}
		return;
	}

	const created = await createCredentialUser({
		name: "Администратор",
		email,
		password: env.MAIN_ADMIN_PASSWORD,
		role: "ADMIN",
	});
	if (created) {
		logger.info("Main admin created");
	} else if ((await findAccount())?.role !== "ADMIN") {
		throw new Error("Не удалось создать основного администратора");
	}
}

import { db } from "@lunarweb/database";
import { user } from "@lunarweb/database/schema";
import { ORPCError } from "@orpc/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod/v4";
import { createCredentialUser } from "../../auth/create-credential-user";
import { employeeRegistration } from "../../auth/employee-registration";
import { roleProcedure } from "../orpc";

const employeeFields = {
	id: user.id,
	name: user.name,
	email: user.email,
	department: user.department,
	position: user.position,
	employeeNumber: user.employeeNumber,
	certificateThumbprint: user.certificateThumbprint,
	goskeyThumbprint: user.goskeyThumbprint,
};

const bindingInput = z.object({
	employeeId: z.string().min(1).max(150),
	thumbprint: z
		.string()
		.max(128)
		.transform((value) => value.replace(/[\s\u200e\u200f]/g, "").toUpperCase())
		.pipe(z.string().regex(/^[0-9A-F]{40}$/, "Введите 40 символов отпечатка")),
});

const adminProcedure = roleProcedure(["ADMIN"]);
const employees = eq(user.role, "USER");

function isCertificateConflict(error: unknown): boolean {
	for (let cause: unknown = error; cause instanceof Error; ) {
		if (
			("code" in cause && cause.code === "23505") ||
			("errno" in cause && cause.errno === "23505")
		) {
			return true;
		}
		if (cause.cause === cause) return false;
		cause = cause.cause;
	}
	return false;
}

export const employeesRouter = {
	list: adminProcedure.handler(() =>
		db
			.select(employeeFields)
			.from(user)
			.where(employees)
			.orderBy(asc(user.name), asc(user.id)),
	),
	create: adminProcedure
		.input(employeeRegistration)
		.handler(async ({ input }) => {
			const employee = await createCredentialUser({ ...input, role: "USER" });
			if (!employee) {
				throw new ORPCError("CONFLICT", {
					message: "Такая почта или табельный номер уже используются",
				});
			}
			const {
				id,
				name,
				email,
				department,
				position,
				employeeNumber,
				certificateThumbprint,
				goskeyThumbprint,
			} = employee;
			return {
				id,
				name,
				email,
				department,
				position,
				employeeNumber,
				certificateThumbprint,
				goskeyThumbprint,
			};
		}),
	bindGoskey: adminProcedure
		.input(
			bindingInput.extend({
				thumbprint: bindingInput.shape.thumbprint.nullable(),
			}),
		)
		.handler(async ({ input }) => {
			try {
				// updatedAt is the generation of the independent workstation binding.
				const [employee] = await db
					.update(user)
					.set({ goskeyThumbprint: input.thumbprint })
					.where(and(eq(user.id, input.employeeId), employees))
					.returning(employeeFields);
				if (!employee)
					throw new ORPCError("NOT_FOUND", { message: "Сотрудник не найден" });
				return employee;
			} catch (error) {
				if (isCertificateConflict(error))
					throw new ORPCError("CONFLICT", {
						message:
							"Этот сертификат уже привязан к другому сотруднику для ручного подписания",
					});
				throw error;
			}
		}),
	bindCertificate: adminProcedure
		.input(bindingInput)
		.handler(async ({ input }) => {
			try {
				const [employee] = await db
					.update(user)
					.set({
						certificateThumbprint: input.thumbprint,
						updatedAt: new Date(),
					})
					.where(and(eq(user.id, input.employeeId), employees))
					.returning(employeeFields);
				if (!employee) {
					throw new ORPCError("NOT_FOUND", { message: "Сотрудник не найден" });
				}
				return employee;
			} catch (error) {
				if (isCertificateConflict(error)) {
					throw new ORPCError("CONFLICT", {
						message: "Этот сертификат уже привязан к другому сотруднику",
					});
				}
				throw error;
			}
		}),
	me: roleProcedure(["USER"]).handler(async ({ context }) => {
		const [employee] = await db
			.select(employeeFields)
			.from(user)
			.where(and(eq(user.id, context.session.user.id), employees))
			.limit(1);
		return employee ?? null;
	}),
};

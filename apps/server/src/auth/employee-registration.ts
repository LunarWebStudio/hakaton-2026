import { z } from "zod/v4";

const optionalText = z
	.string()
	.trim()
	.max(150)
	.optional()
	.transform((value) => value || null);

export const employeeRegistration = z.object({
	name: z.string().trim().min(1).max(150),
	email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
	password: z.string().min(8).max(128),
	department: optionalText,
	position: optionalText,
	employeeNumber: optionalText,
});

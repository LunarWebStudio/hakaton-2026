import { db } from "@lunarweb/database";
import * as schema from "@lunarweb/database/schema";
import type { UserRole } from "@lunarweb/shared/schemas";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { env } from "@lunarweb/env";

export const auth = betterAuth({
	database: drizzleAdapter(db, {
		provider: "pg",

		schema: schema,
	}),
	user: {
		additionalFields: {
			role: {
				type: "string",
				required: true,
				defaultValue: "USER" as UserRole,
				input: false,
			},
		},
	},
	trustedOrigins: [env.FRONTEND_URL, process.env.VITE_DEMO_LAN_ORIGIN].filter(
		(origin): origin is string => Boolean(origin),
	),
	emailAndPassword: {
		enabled: true,
		disableSignUp: true,
	},
	secret: process.env.BETTER_AUTH_SECRET,
	baseURL: process.env.BACKEND_URL,
	advanced: env.FRONTEND_URL.includes("localhost")
		? undefined
		: {
				defaultCookieAttributes: {
					secure: true,
					httpOnly: true,
					sameSite: "lax",
				},
				crossSubDomainCookies: {
					enabled: true,
					domain: env.CORS_COOKIE_DOMAIN,
				},
			},
});

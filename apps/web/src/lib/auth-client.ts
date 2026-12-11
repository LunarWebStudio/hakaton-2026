import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
	baseURL:
		import.meta.env.DEV && typeof window !== "undefined"
			? window.location.origin
			: import.meta.env.VITE_SERVER_URL,
});

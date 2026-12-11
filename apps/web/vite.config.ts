import tailwindcss from "@tailwindcss/vite";
import { nitroV2Plugin } from "@tanstack/nitro-v2-vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

const localApi =
	process.env.VITE_SERVER_URL_INTERNAL || "http://localhost:3000";
const demoLanOrigin = process.env.VITE_DEMO_LAN_ORIGIN;
const demoInterfaces = demoLanOrigin
	? new Set(["127.0.0.1", "::1", new URL(demoLanOrigin).hostname])
	: undefined;

export default defineConfig({
	plugins: [
		demoInterfaces && {
			name: "demo-lan-interface",
			configureServer(server) {
				server.middlewares.use((request, response, next) => {
					const address = request.socket.localAddress?.replace(/^::ffff:/, "");
					if (address && demoInterfaces.has(address)) {
						next();
						return;
					}
					response.writeHead(403).end();
				});
			},
		},
		tsconfigPaths(),
		tailwindcss(),
		tanstackStart({}),
		nitroV2Plugin({ preset: "bun", compatibilityDate: "2026-02-01" }),
		react(),
	],
	server: {
		host: demoLanOrigin ? "0.0.0.0" : undefined,
		allowedHosts: ["demo.w1png.ru"],
		proxy: { "/api/auth": localApi, "/rpc": localApi },
	},
});

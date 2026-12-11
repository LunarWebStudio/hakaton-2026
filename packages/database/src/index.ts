import { env } from "@lunarweb/env";
import { logger } from "@lunarweb/logger";
import { drizzle } from "drizzle-orm/bun-sql";
import * as schema from "./schema";

export const db = drizzle(env.DATABASE_URL || "", {
	logger: {
		logQuery(query) {
			logger.info(query);
		},
	},
	schema: schema,
});

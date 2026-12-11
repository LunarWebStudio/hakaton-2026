import type { InferRouterInputs, InferRouterOutputs } from "@orpc/server";
import { documentsRouter } from "./documents";
import { employeesRouter } from "./employee";
import { usersRouter } from "./user";

export const appRouter = {
	documents: documentsRouter,
	employees: employeesRouter,
	users: usersRouter,
};

export type AppRouter = typeof appRouter;
export type AppRouterOutputs = InferRouterOutputs<AppRouter>;
export type AppRouterInputs = InferRouterInputs<AppRouter>;

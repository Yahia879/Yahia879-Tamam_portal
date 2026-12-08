import { TRPCError } from "@trpc/server";
import { canViewRuntimeLogs } from "../../shared/runtime-log";
import { runtimeHistoryListInput, runtimeLogListInput } from "../../shared/runtime-log-view";
import { readDatabaseHistory, readDatabaseRuntimeLogs } from "../_core/audit-database";
import { getRuntimeExceptionSummary } from "../_core/runtime-exception-summary";
import { readServerRuntimeLogPage } from "../_core/read-runtime-logs";
import { protectedProcedure, router } from "../_core/trpc";

const administrator = protectedProcedure.use(({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "private, no-store");
  if (!canViewRuntimeLogs(ctx.user.role)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية عرض سجل النظام." });
  }
  return next();
});

export const runtimeLogsRouter = router({
  exceptionSummary: administrator.query(() => getRuntimeExceptionSummary()),
  list: administrator
    .input(runtimeLogListInput)
    .query(async ({ input }) => {
      try {
        return await readDatabaseRuntimeLogs(input) ?? await readServerRuntimeLogPage(input);
      } catch {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجلات الخادم." });
      }
    }),
  history: administrator.input(runtimeHistoryListInput).query(async ({ input }) => {
    try {
      return await readDatabaseHistory(input);
    } catch {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجل التغييرات." });
    }
  }),
});

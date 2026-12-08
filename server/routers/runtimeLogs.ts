import { TRPCError } from "@trpc/server";
import { RUNTIME_LOG_PERMISSION } from "../../shared/runtimeLogPermission";
import { permissionProcedure } from "../permissions";
import { runtimeHistoryListInput, runtimeLogListInput } from "../../shared/runtime-log-view";
import { readDatabaseHistory, readDatabaseRuntimeLogs } from "../_core/audit-database";
import { getRuntimeExceptionSummary } from "../_core/runtime-exception-summary";
import { readServerRuntimeLogPage } from "../_core/read-runtime-logs";
import { router } from "../_core/trpc";

const canViewLogs = permissionProcedure(RUNTIME_LOG_PERMISSION.id).use(({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "private, no-store");
  return next();
});

export const runtimeLogsRouter = router({
  exceptionSummary: canViewLogs.query(() => getRuntimeExceptionSummary()),
  list: canViewLogs
    .input(runtimeLogListInput)
    .query(async ({ input }) => {
      try {
        return await readDatabaseRuntimeLogs(input) ?? await readServerRuntimeLogPage(input);
      } catch {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجلات الخادم." });
      }
    }),
  history: canViewLogs.input(runtimeHistoryListInput).query(async ({ input }) => {
    try {
      return await readDatabaseHistory(input);
    } catch {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجل التغييرات." });
    }
  }),
});

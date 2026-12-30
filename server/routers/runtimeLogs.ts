import { TRPCError } from "@trpc/server";
import { RUNTIME_LOG_PERMISSIONS_BY_VIEW, type RuntimeLogView } from "../../shared/runtimeLogPermission";
import { checkPermission } from "../permissions";
import { runtimeHistoryListInput, runtimeLogListInput } from "../../shared/runtime-log-view";
import { readDatabaseHistory, readDatabaseRuntimeLogs } from "../_core/audit-database";
import { getRuntimeExceptionSummary } from "../_core/runtime-exception-summary";
import { readServerRuntimeLogPage } from "../_core/read-runtime-logs";
import { protectedProcedure, router } from "../_core/trpc";

const logProcedure = protectedProcedure.use(({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "private, no-store");
  return next();
});

async function requireLogView(userId: number, view: RuntimeLogView) {
  if (!(await checkPermission(userId, RUNTIME_LOG_PERMISSIONS_BY_VIEW[view]))) {
    throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية عرض هذا السجل." });
  }
}

export const runtimeLogsRouter = router({
  exceptionSummary: logProcedure.query(async ({ ctx }) => {
    await requireLogView(ctx.user.id, "summary");
    return getRuntimeExceptionSummary();
  }),
  list: logProcedure
    .input(runtimeLogListInput)
    .query(async ({ ctx, input }) => {
      await requireLogView(ctx.user.id, input.kind);
      try {
        return await readDatabaseRuntimeLogs(input) ?? await readServerRuntimeLogPage(input);
      } catch {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجلات الخادم." });
      }
    }),
  history: logProcedure.input(runtimeHistoryListInput).query(async ({ ctx, input }) => {
    await requireLogView(ctx.user.id, "history");
    try {
      return await readDatabaseHistory(input);
    } catch {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجل التغييرات." });
    }
  }),
});

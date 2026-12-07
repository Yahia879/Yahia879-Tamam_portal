import { TRPCError } from "@trpc/server";
import { canViewRuntimeLogs } from "../../shared/runtime-log";
import { runtimeLogListInput } from "../../shared/runtime-log-view";
import { readServerRuntimeLogPage } from "../_core/read-runtime-logs";
import { protectedProcedure, router } from "../_core/trpc";

export const runtimeLogsRouter = router({
  list: protectedProcedure
    .input(runtimeLogListInput)
    .query(async ({ ctx, input }) => {
      ctx.res.setHeader("Cache-Control", "private, no-store");
      if (!canViewRuntimeLogs(ctx.user.role)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية عرض سجل النظام." });
      }
      try {
        return await readServerRuntimeLogPage(input);
      } catch {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذّر قراءة سجلات الخادم." });
      }
    }),
});

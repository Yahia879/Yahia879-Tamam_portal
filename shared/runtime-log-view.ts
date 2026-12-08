import { z } from "zod";
import { describeRuntimeFailure } from "./runtime-log-context";
import { cleanRuntimeDiagnostics } from "./runtime-diagnostics";
import { runtimeRequestIdPattern, type RuntimeLogEntry } from "./runtime-log";

export const runtimeLogPageSize = 25;
export const runtimeStatusClasses = ["1xx", "2xx", "3xx", "4xx", "5xx", "none"] as const;
const listInput = z.object({
  source: z.enum(["all", "backend", "web", "mobile"]).default("all"),
  page: z.number().int().min(1).max(10_000),
  search: z.string().trim().max(120),
  period: z.enum(["all", "day", "week", "month"]),
  userId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  requestId: z.string().regex(runtimeRequestIdPattern).optional(),
});
export const runtimeLogListInput = listInput.extend({
  kind: z.enum(["action", "exception"]),
  statusClass: z.enum(runtimeStatusClasses).optional(),
  service: z.string().trim().min(1).max(64).optional(),
});
export const runtimeHistoryListInput = listInput.extend({
  action: z.enum(["all", "CREATE", "UPDATE", "DELETE"]),
  table: z.string().trim().max(64),
});
export type RuntimeHistoryListInput = z.infer<typeof runtimeHistoryListInput>;
export type RuntimeLogListInput = z.infer<typeof runtimeLogListInput>;

export const runtimeLogEntrySchema = z.object({
  source: z.enum(["backend", "web", "mobile"]),
  kind: z.enum(["action", "exception"]),
  timestamp: z.number().int().min(0).max(8_640_000_000_000_000),
  operation: z.string().min(1).max(256),
  code: z.string().max(100).optional(),
  status: z.number().int().min(100).max(599).optional(),
  durationMs: z.number().finite().nonnegative().optional(),
  userId: z.number().int().positive().optional(),
  userRole: z.string().max(80).optional(),
  actorName: z.string().max(160).optional(),
  eventKey: z.string().max(36).optional(),
  requestId: z.string().regex(runtimeRequestIdPattern).optional(),
  line: z.number().int().nonnegative().optional(),
  column: z.number().int().nonnegative().optional(),
  fatal: z.boolean().optional(),
  diagnostic: z.unknown().optional().transform(cleanRuntimeDiagnostics),
  target: z.object({ entityType: z.string().max(48), entityId: z.string().max(64).optional() }).optional(),
  failureContext: z.object({ service: z.string().max(64), stage: z.string().max(48) }).optional(),
}).transform(entry => entry.kind === "exception" && !entry.failureContext
  ? { ...entry, failureContext: describeRuntimeFailure(entry, entry.source) }
  : entry);

export const runtimeHistoryEntrySchema = z.object({
  id: z.string(), table: z.string(), recordId: z.string(), action: z.enum(["CREATE", "UPDATE", "DELETE"]),
  source: z.enum(["backend", "web", "mobile"]), operation: z.string().optional(),
  requestId: z.string().regex(runtimeRequestIdPattern).optional(),
  userId: z.number().optional(), userRole: z.string().optional(), actorName: z.string().max(160).optional(),
  oldValues: z.record(z.string(), z.unknown()).nullable(), newValues: z.record(z.string(), z.unknown()).nullable(),
  changedFields: z.array(z.string()).nullable(), timestamp: z.number(),
});
export type RuntimeHistoryEntry = z.infer<typeof runtimeHistoryEntrySchema>;

export const mobileLogFormat = "manara-mobile-runtime-v1";
export const mobileLogImportSchema = z.object({
  format: z.literal(mobileLogFormat),
  entries: z.array(runtimeLogEntrySchema.refine(entry => entry.source === "mobile")
    .transform(entry => ({ ...entry, actorName: undefined }))).max(512),
});

const periodDays = { all: 0, day: 1, week: 7, month: 30 };

export function paginateRuntimeLogs(entries: RuntimeLogEntry[], input: RuntimeLogListInput, now = Date.now()) {
  const search = input.search.toLowerCase();
  const since = periodDays[input.period] ? now - periodDays[input.period] * 86_400_000 : 0;
  const matches = entries.filter(entry => {
    if (entry.kind !== input.kind || entry.timestamp < since || (input.source && input.source !== "all" && entry.source !== input.source)) return false;
    if (input.userId !== undefined && entry.userId !== input.userId) return false;
    if (input.requestId && entry.requestId?.toLowerCase() !== input.requestId.toLowerCase()) return false;
    if (input.statusClass) {
      const statusClass = entry.status === undefined ? "none" : Math.floor(entry.status / 100) + "xx";
      if (statusClass !== input.statusClass) return false;
    }
    if (input.service) {
      const service = entry.failureContext?.service ?? describeRuntimeFailure(entry, entry.source).service;
      if (service.toLowerCase() !== input.service.toLowerCase()) return false;
    }
    return !search || [entry.operation, entry.code, entry.status, entry.userId, entry.requestId, entry.actorName,
      entry.target?.entityType, entry.target?.entityId, entry.failureContext?.service, entry.failureContext?.stage]
      .some(value => String(value ?? "").toLowerCase().includes(search));
  });
  matches.sort((first, second) => second.timestamp - first.timestamp);
  const pageCount = Math.max(1, Math.ceil(matches.length / runtimeLogPageSize));
  const page = Math.min(input.page, pageCount);
  const offset = (page - 1) * runtimeLogPageSize;
  return { entries: matches.slice(offset, offset + runtimeLogPageSize), total: matches.length, page, pageCount };
}

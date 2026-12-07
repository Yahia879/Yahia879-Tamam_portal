import { z } from "zod";
import type { RuntimeLogEntry } from "./runtime-log";

export const runtimeLogPageSize = 25;
export const runtimeLogListInput = z.object({
  kind: z.enum(["action", "exception"]),
  page: z.number().int().min(1).max(10_000),
  search: z.string().trim().max(120),
  period: z.enum(["all", "day", "week", "month"]),
});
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
  line: z.number().int().nonnegative().optional(),
  column: z.number().int().nonnegative().optional(),
  fatal: z.boolean().optional(),
});

export const mobileLogFormat = "manara-mobile-runtime-v1";
export const mobileLogImportSchema = z.object({
  format: z.literal(mobileLogFormat),
  entries: z.array(runtimeLogEntrySchema.refine(entry => entry.source === "mobile")).max(512),
});

const periodDays = { all: 0, day: 1, week: 7, month: 30 };

export function paginateRuntimeLogs(entries: RuntimeLogEntry[], input: RuntimeLogListInput, now = Date.now()) {
  const search = input.search.toLowerCase();
  const since = periodDays[input.period] ? now - periodDays[input.period] * 86_400_000 : 0;
  const matches = entries.filter(entry => {
    if (entry.kind !== input.kind || entry.timestamp < since) return false;
    return !search || [entry.operation, entry.code, entry.status, entry.userId]
      .some(value => String(value ?? "").toLowerCase().includes(search));
  });
  matches.sort((first, second) => second.timestamp - first.timestamp);
  const pageCount = Math.max(1, Math.ceil(matches.length / runtimeLogPageSize));
  const page = Math.min(input.page, pageCount);
  const offset = (page - 1) * runtimeLogPageSize;
  return { entries: matches.slice(offset, offset + runtimeLogPageSize), total: matches.length, page, pageCount };
}

import type { RowDataPacket } from "mysql2/promise";
import { describeRuntimeFailure } from "../../shared/runtime-log-context";
import type { LogSource } from "../../shared/runtime-log";
import { auditDatabase, ensureAuditTables } from "./audit-database";

const windowMs = 86_400_000;
const refreshMs = 60_000;
const sampleLimit = 5000;

type ExceptionRow = RowDataPacket & {
  source: LogSource;
  operation: string;
  error_code: string | null;
  status_code: number | null;
  service: string | null;
  stage: string | null;
  system_code: string | null;
  event_at: string;
};

type ExceptionGroup = {
  source: LogSource;
  operation: string;
  service: string;
  stage: string;
  code: string | null;
  systemCode: string | null;
  status: number | null;
  count: number;
  lastSeen: number;
};

type Summary =
  | { state: "pending" | "unavailable" }
  | { state: "ready"; groups: ExceptionGroup[]; generatedAt: number; truncated: boolean };

let cached: Summary = { state: "pending" };
let refreshAfter = 0;

async function loadSummary(database: NonNullable<ReturnType<typeof auditDatabase>>): Promise<Summary> {
  await ensureAuditTables();
  const generatedAt = Date.now();
  const [rows] = await database.query<ExceptionRow[]>(`SELECT source, operation, error_code, status_code, event_at,
    JSON_UNQUOTE(JSON_EXTRACT(event_context, '$.service')) AS service,
    JSON_UNQUOTE(JSON_EXTRACT(event_context, '$.stage')) AS stage,
    JSON_UNQUOTE(JSON_EXTRACT(diagnostic, '$.systemCode')) AS system_code
    FROM sys_exception_logs WHERE event_at >= ? ORDER BY event_at DESC, id DESC LIMIT ?`,
  [generatedAt - windowMs, sampleLimit + 1]);

  const groups = new Map<string, ExceptionGroup>();
  for (const row of rows.slice(0, sampleLimit)) {
    const { source, operation, error_code: code, system_code: systemCode } = row;
    const { service, stage } = row.service && row.stage ? { service: row.service, stage: row.stage }
      : describeRuntimeFailure({
        operation, code: code ?? undefined, status: row.status_code ?? undefined,
        diagnostic: systemCode ? { systemCode } : undefined,
      }, source);
    const key = JSON.stringify([source, service, operation, stage, code, systemCode, row.status_code]);
    const group = groups.get(key);
    if (group) {
      group.count += 1;
    } else {
      groups.set(key, { source, operation, service, stage, code, systemCode, status: row.status_code, count: 1, lastSeen: Number(row.event_at) });
    }
  }

  return {
    state: "ready", generatedAt, truncated: rows.length > sampleLimit,
    groups: Array.from(groups.values()).filter(group => group.count > 1)
      .sort((first, second) => second.count - first.count || second.lastSeen - first.lastSeen).slice(0, 10),
  };
}

export function getRuntimeExceptionSummary(): Summary {
  const database = auditDatabase();
  if (!database) return { state: "unavailable" };
  if (Date.now() >= refreshAfter) {
    // An administrator opening the summary starts a bounded refresh off the request's critical path.
    refreshAfter = Infinity;
    setImmediate(() => {
      void loadSummary(database)
        .then(result => { cached = result; })
        .catch(() => { cached = { state: "unavailable" }; })
        .finally(() => { refreshAfter = Date.now() + refreshMs; });
    });
  }
  return cached;
}

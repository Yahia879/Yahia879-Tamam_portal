import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";
import { createHash, randomUUID } from "node:crypto";
import { runtimeRequestIdPattern, type RuntimeLogEntry } from "../../shared/runtime-log";
import {
  runtimeLogPageSize, runtimeLogEntrySchema, runtimeHistoryEntrySchema,
  type RuntimeLogListInput, type RuntimeHistoryListInput, type RuntimeHistoryEntry,
} from "../../shared/runtime-log-view";

let pool: Pool | undefined;
let creating: Promise<void> | undefined;
let replayNeeded = true;

export function requestRuntimeLogReplay() {
  replayNeeded = true;
}

export function claimRuntimeLogReplay() {
  const pending = replayNeeded;
  replayNeeded = false;
  return pending;
}

export function auditDatabase() {
  if (process.env.DATABASE_URL && !pool) {
    pool = mysql.createPool({
      uri: process.env.DATABASE_URL, connectionLimit: 2, queueLimit: 16, connectTimeout: 2000,
      timezone: "Z", supportBigNumbers: true, bigNumberStrings: true,
    });
  }
  return pool;
}

export const actionAndExceptionTables = {
  action: "sys_action_logs",
  exception: "sys_exception_logs",
} as const;

export async function ensureAuditTables() {
  const database = auditDatabase();
  if (!database) return;
  creating ??= (async () => {
    for (const table of Object.values(actionAndExceptionTables)) {
      await database.query(`CREATE TABLE IF NOT EXISTS ${table} (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        event_key CHAR(36) CHARACTER SET ascii NOT NULL UNIQUE,
        request_id CHAR(36) CHARACTER SET ascii NULL,
        KEY by_request (request_id),
        source VARCHAR(12) NOT NULL,
        operation VARCHAR(256) NOT NULL,
        event_at BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NULL,
        user_role VARCHAR(80) NULL,
        error_code VARCHAR(100) NULL,
        status_code SMALLINT UNSIGNED NULL,
        duration_ms DOUBLE NULL,
        line_number INT UNSIGNED NULL,
        column_number INT UNSIGNED NULL,
        fatal TINYINT(1) NULL,
        event_context JSON NULL,
        ${table === actionAndExceptionTables.exception ? "diagnostic JSON NULL," : ""}
        KEY by_time (event_at, id),
        KEY by_source (source, event_at, id),
        KEY by_user (user_id, event_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      const [columns] = await database.query<RowDataPacket[]>(`SHOW COLUMNS FROM ${table} WHERE Field IN ('request_id', 'diagnostic', 'event_context')`);
      if (!columns.some(column => column.Field === "request_id")) {
        await database.query(`ALTER TABLE ${table} ADD COLUMN request_id CHAR(36) CHARACTER SET ascii NULL,
          ADD KEY by_request (request_id)`).catch((error: { code?: string }) => {
          if (error.code !== "ER_DUP_FIELDNAME") throw error;
        });
      }
      if (!columns.some(column => column.Field === "event_context")) {
        await database.query(`ALTER TABLE ${table} ADD COLUMN event_context JSON NULL`).catch((error: { code?: string }) => {
          if (error.code !== "ER_DUP_FIELDNAME") throw error;
        });
      }
      if (table === actionAndExceptionTables.exception && !columns.some(column => column.Field === "diagnostic")) {
        await database.query(`ALTER TABLE ${table} ADD COLUMN diagnostic JSON NULL`).catch((error: { code?: string }) => {
          if (error.code !== "ER_DUP_FIELDNAME") throw error;
        });
      }
    }
    await database.query(`CREATE TABLE IF NOT EXISTS sys_change_history (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      table_name VARCHAR(64) NOT NULL,
      record_id VARCHAR(300) NOT NULL,
      action_type ENUM('CREATE','UPDATE','DELETE') NOT NULL,
      source VARCHAR(12) NOT NULL,
      operation VARCHAR(256) NULL,
      request_id CHAR(36) CHARACTER SET ascii NULL,
      changed_by_user_id BIGINT UNSIGNED NULL,
      changed_by_role VARCHAR(80) NULL,
      old_values JSON NULL,
      new_values JSON NULL,
      changed_fields JSON NULL,
      event_at BIGINT UNSIGNED NOT NULL,
      file_pending TINYINT(1) NOT NULL DEFAULT 1,
      KEY by_time (event_at, id),
      KEY by_source (source, event_at, id),
      KEY by_record (table_name, record_id(120), event_at),
      KEY by_request (request_id),
      KEY by_actor (changed_by_user_id, event_at),
      KEY pending_file (file_pending, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [historyRequestColumn] = await database.query<RowDataPacket[]>(
      "SHOW COLUMNS FROM sys_change_history WHERE Field = 'request_id'",
    );
    if (!historyRequestColumn.length) {
      await database.query("ALTER TABLE sys_change_history ADD COLUMN request_id CHAR(36) CHARACTER SET ascii NULL, ADD KEY by_request (request_id)")
        .catch((error: { code?: string }) => {
          if (error.code !== "ER_DUP_FIELDNAME") throw error;
        });
    }
  })().catch(error => { creating = undefined; throw error; });
  return creating;
}

export async function persistRuntimeEntries(entries: RuntimeLogEntry[]) {
  const database = auditDatabase();
  if (!database || !entries.length) return;
  await ensureAuditTables();
  for (const kind of ["action", "exception"] as const) {
    const rows = entries.filter(entry => entry.kind === kind).map(entry => {
      const context = kind === "action" ? entry.target : entry.failureContext;
      return [
        entry.eventKey ?? randomUUID(), entry.requestId ?? null, entry.source, entry.operation, entry.timestamp, entry.userId ?? null,
        entry.userRole ?? null, entry.code ?? null, entry.status ?? null, entry.durationMs ?? null,
        entry.line ?? null, entry.column ?? null, entry.fatal === undefined ? null : Number(entry.fatal),
        context ? JSON.stringify(context) : null,
        ...(kind === "exception" ? [entry.diagnostic ? JSON.stringify(entry.diagnostic) : null] : []),
      ];
    });
    if (!rows.length) continue;
    await database.query(`INSERT INTO ${actionAndExceptionTables[kind]}
      (event_key, request_id, source, operation, event_at, user_id, user_role, error_code, status_code, duration_ms, line_number, column_number, fatal, event_context${kind === "exception" ? ", diagnostic" : ""})
      VALUES ? ON DUPLICATE KEY UPDATE id = id`, [rows]);
  }
}

type HistoryRow = RowDataPacket & {
  id: string; table_name: string; record_id: string; action_type: string; source: string;
  operation: string | null; request_id: string | null; changed_by_user_id: string | null; changed_by_role: string | null;
  old_values: unknown; new_values: unknown; changed_fields: unknown; event_at: string; actor_name?: string | null;
};

function jsonValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return JSON.parse(value);
}

export function historyEntryFromRow(row: HistoryRow): RuntimeHistoryEntry {
  return runtimeHistoryEntrySchema.parse({
    id: String(row.id), table: row.table_name, recordId: row.record_id, action: row.action_type,
    source: row.source, operation: row.operation ?? undefined, requestId: row.request_id ?? undefined,
    userId: row.changed_by_user_id == null ? undefined : Number(row.changed_by_user_id), userRole: row.changed_by_role ?? undefined, actorName: row.actor_name ?? undefined,
    oldValues: jsonValue(row.old_values), newValues: jsonValue(row.new_values),
    changedFields: jsonValue(row.changed_fields), timestamp: Number(row.event_at),
  });
}

// Keep the service fallback aligned with describeRuntimeFailure for actions and legacy exceptions.
const inferredService = `CASE
  WHEN LEFT(operation, 9) = 'onedrive.' THEN 'OneDrive'
  WHEN LEFT(operation, 13) = 'notification.' THEN 'notifications'
  WHEN LEFT(operation, 15) = 'projectSurplus.' THEN 'project-surplus'
  WHEN BINARY operation IN ('server.start', 'uncaughtException', 'unhandledRejection') THEN 'server'
  WHEN operation IN ('react.render', 'window.error', 'unhandledrejection', 'native.error')
    THEN IF(source = 'mobile', 'mobile-app', 'web-app')
  WHEN operation = 'fonts.load' THEN 'mobile-app'
  WHEN operation = 'session.restore' THEN 'auth'
  WHEN LOCATE('/reports/', operation) > 0 OR RIGHT(operation, 4) = '/pdf'
    OR SUBSTRING_INDEX(operation, '.', 1) = 'reports'
    OR LEFT(error_code, 7) = 'REPORT_' OR error_code = 'REQUEST_PDF_FAILED' THEN 'reports'
  WHEN operation = 'upload' OR LOCATE('/api/upload', operation) > 0 THEN 'uploads'
  WHEN SUBSTRING_INDEX(operation, '.', 1) REGEXP '^[A-Za-z][A-Za-z0-9]{0,45}$' THEN SUBSTRING_INDEX(operation, '.', 1)
  ELSE 'api' END`;

const periodDays = { all: 0, day: 1, week: 7, month: 30 };

async function pageRows<Row extends RowDataPacket>(
  database: Pool, table: string, input: RuntimeLogListInput | RuntimeHistoryListInput, searchFields: readonly string[],
  actorColumn: "user_id" | "changed_by_user_id",
) {
  const filters: string[] = [];
  const values: Array<string | number> = [];
  if (input.source !== "all") {
    filters.push("source = ?");
    values.push(input.source);
  }
  if (periodDays[input.period]) {
    filters.push("event_at >= ?");
    values.push(Date.now() - periodDays[input.period] * 86_400_000);
  }
  if ("action" in input && input.action !== "all") {
    filters.push("action_type = ?");
    values.push(input.action);
  }
  if ("table" in input && input.table) {
    filters.push("table_name = ?");
    values.push(input.table);
  }
  if (input.userId !== undefined) {
    filters.push(`${actorColumn} = ?`);
    values.push(input.userId);
  }
  if (input.requestId) {
    filters.push("request_id = ?");
    values.push(input.requestId.toLowerCase());
  }
  if ("kind" in input && input.statusClass) {
    if (input.statusClass === "none") {
      filters.push("status_code IS NULL");
    } else {
      const low = Number(input.statusClass[0]) * 100;
      filters.push("status_code BETWEEN ? AND ?");
      values.push(low, low + 99);
    }
  }
  if ("kind" in input && input.service) {
    const service = input.kind === "exception"
      ? `COALESCE(JSON_UNQUOTE(JSON_EXTRACT(event_context, '$.service')), ${inferredService})`
      : inferredService;
    filters.push(`LOWER(${service}) = LOWER(?)`);
    values.push(input.service);
  }
  if (input.search && "kind" in input && runtimeRequestIdPattern.test(input.search)) {
    filters.push("request_id = ?");
    values.push(input.search.toLowerCase());
  } else if (input.search) {
    filters.push("(" + searchFields.map(field => `LOCATE(LOWER(?), LOWER(CAST(${field} AS CHAR))) > 0`).join(" OR ") + ")");
    values.push(...searchFields.map(() => input.search));
  }
  const where = filters.length ? " WHERE " + filters.join(" AND ") : "";
  const [[count]] = await database.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM ${table}${where}`, values);
  const total = Number(count.total);
  const pageCount = Math.max(1, Math.ceil(total / runtimeLogPageSize));
  const page = Math.min(input.page, pageCount);
  const [rows] = total
    ? await database.query<Row[]>(`SELECT audit_page.*, LEFT(actor.name, 160) AS actor_name
      FROM (SELECT * FROM ${table}${where} ORDER BY event_at DESC, id DESC LIMIT ? OFFSET ?) audit_page
      LEFT JOIN users actor ON actor.id = audit_page.${actorColumn} ORDER BY audit_page.event_at DESC, audit_page.id DESC`,
      [...values, runtimeLogPageSize, (page - 1) * runtimeLogPageSize])
    : [[] as Row[]];
  return { entries: rows, total, page, pageCount };
}

export async function readDatabaseRuntimeLogs(input: RuntimeLogListInput) {
  const db = auditDatabase();
  if (!db) return null;
  await ensureAuditTables();
  const contextFields = input.kind === "action" ? ["entityType", "entityId"] : ["service", "stage"];
  const page = await pageRows(db, actionAndExceptionTables[input.kind], input, [
    "operation", "error_code", "status_code", "user_id",
    ...contextFields.map(field => `JSON_UNQUOTE(JSON_EXTRACT(event_context, '$.${field}'))`),
  ], "user_id");
  const entries = page.entries.map(row => runtimeLogEntrySchema.parse({
    kind: input.kind, source: row.source, requestId: row.request_id ?? undefined, timestamp: Number(row.event_at), operation: row.operation,
    userId: row.user_id == null ? undefined : Number(row.user_id), userRole: row.user_role ?? undefined, actorName: row.actor_name ?? undefined,
    status: row.status_code ?? undefined, durationMs: row.duration_ms ?? undefined,
    code: row.error_code ?? undefined, line: row.line_number ?? undefined, column: row.column_number ?? undefined,
    fatal: row.fatal == null ? undefined : Boolean(row.fatal),
    diagnostic: row.diagnostic == null ? undefined : jsonValue(row.diagnostic),
    target: input.kind === "action" ? jsonValue(row.event_context) ?? undefined : undefined,
    failureContext: input.kind === "exception" ? jsonValue(row.event_context) ?? undefined : undefined,
  }));
  return { ...page, entries };
}

export async function readDatabaseHistory(input: RuntimeHistoryListInput) {
  const db = auditDatabase();
  if (!db) return { entries: [] as RuntimeHistoryEntry[], page: 1, pageCount: 1, total: 0 };
  await ensureAuditTables();
  const page = await pageRows<HistoryRow>(db, "sys_change_history", input,
    ["table_name", "record_id", "operation", "request_id", "changed_by_user_id", "changed_fields"], "changed_by_user_id");
  return { ...page, entries: page.entries.map(historyEntryFromRow) };
}

export async function pendingHistoryFileRows(maximum: number, connection: import("mysql2/promise").PoolConnection) {
  const [rows] = await connection.query<HistoryRow[]>("SELECT * FROM sys_change_history WHERE file_pending = 1 ORDER BY id LIMIT ?", [maximum]);
  return rows.map(historyEntryFromRow);
}

export function legacyEventKey(entry: RuntimeLogEntry) {
  return createHash("sha256").update(JSON.stringify(entry)).digest("hex").slice(0, 36);
}

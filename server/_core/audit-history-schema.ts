import { createHash } from "node:crypto";
import { getTableName, is } from "drizzle-orm";
import { MySqlTable } from "drizzle-orm/mysql-core";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import * as schema from "../../drizzle/schema";
import { auditDatabase, ensureAuditTables } from "./audit-database";

const exclusions = new Set([
  "audit_logs", "permissions_audit_log", "request_history", "contract_modification_logs",
  "escalation_logs", "password_reset_tokens", "evaluation_tokens", "fund_lock",
  "project_number_sequence", "request_number_sequence", "contract_number_sequence",
]);

const monitoredTables = Array.from(new Set([
  ...Object.values(schema).flatMap(item => is(item, MySqlTable) ? [getTableName(item)] : []),
  "mawasim_seasons", "mawasim_requests", "mawasim_grants",
])).filter(table => !exclusions.has(table) && !table.startsWith("sys_"));

type Column = RowDataPacket & { tableName: string; columnName: string; dataType: string; keyType: string };
const changeTypes = { INSERT: "CREATE", UPDATE: "UPDATE", DELETE: "DELETE" } as const;
type Event = keyof typeof changeTypes;

const id = (name: string) => "`" + name.replace(/`/g, "``") + "`";
const text = (value: string) => "'" + value.replace(/'/g, "''") + "'";
const safelyVisibleTypes = new Set([
  "int", "integer", "smallint", "mediumint", "tinyint", "bigint", "decimal", "double", "float",
  "date", "datetime", "timestamp", "time", "year", "varchar", "char", "enum", "set",
]);
const privateColumn = /password|passcode|pwd|credential|secret|token|session|otp|hash|key$|salt|national|identity|idnumber|iban|accountnumber|bankaccount|phone|mobile|email|address|birth|signature|document|attach|photo|picture|avatar|proof|file|latitud|longitud|location|notes?|description|payload|comment|message|details|reason|url/i;

function canSnapshot(column: Column) {
  return safelyVisibleTypes.has(column.dataType) && !privateColumn.test(column.columnName);
}

const rowColumn = (row: "OLD" | "NEW", column: Column) => row + "." + id(column.columnName);

function snapshot(row: "OLD" | "NEW", columns: Column[]) {
  return "JSON_OBJECT(" + columns.map(column => {
    const value = rowColumn(row, column);
    const valueExpression = !canSnapshot(column) ? "'[redacted]'"
      : ["varchar", "char", "enum", "set"].includes(column.dataType) ? `LEFT(${value}, 200)` : value;
    return text(column.columnName) + ", " + valueExpression;
  }).join(", ") + ")";
}

function recordIdentifier(row: "OLD" | "NEW", primary: Column[]) {
  const parts = primary.map(column => {
    const value = rowColumn(row, column);
    return canSnapshot(column) ? value : `SHA2(CAST(${value} AS CHAR), 256)`;
  });
  return parts.length === 1 ? `LEFT(CAST(${parts[0]} AS CHAR), 300)` : `LEFT(JSON_ARRAY(${parts.join(", ")}), 300)`;
}

function triggerFor(table: string, event: Event, columns: Column[], primary: Column[]) {
  const businessColumns = columns.filter(column => !/^(last_?signed_?in|last_?seen_?at|last_?activity_?at|updated_?at)$/i.test(column.columnName));
  const changed = businessColumns.map(column => `NOT (BINARY ${rowColumn("OLD", column)} <=> BINARY ${rowColumn("NEW", column)})`);
  const fields = event === "UPDATE"
    ? `JSON_MERGE_PRESERVE(JSON_ARRAY(), ${changed.map((item, index) =>
      `IF(${item}, JSON_ARRAY(${text(businessColumns[index].columnName)}), JSON_ARRAY())`).join(", ")})`
    : `JSON_ARRAY(${columns.map(column => text(column.columnName)).join(", ")})`;
  const oldRow = event === "INSERT" ? "NULL" : snapshot("OLD", columns);
  const newRow = event === "DELETE" ? "NULL" : snapshot("NEW", columns);
  const context = (field: string) => `NULLIF(JSON_UNQUOTE(JSON_EXTRACT(@manara_audit_actor, '$.${field}')), 'null')`;
  const insert = `INSERT INTO sys_change_history
    (table_name, record_id, action_type, source, operation, changed_by_user_id, changed_by_role, old_values, new_values, changed_fields, event_at)
    VALUES (${text(table)}, ${recordIdentifier(event === "DELETE" ? "OLD" : "NEW", primary)}, '${changeTypes[event]}',
    COALESCE(${context("source")}, 'backend'), ${context("operation")}, CAST(${context("userId")} AS UNSIGNED),
    ${context("role")}, ${oldRow}, ${newRow}, ${fields}, FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3)) * 1000));`;
  const statements = event === "UPDATE" ? `IF ${changed.join(" OR ")} THEN ${insert} END IF;` : insert;
  const prefix = `manara_aud_${createHash("sha256").update(table).digest("hex").slice(0, 14)}_${event[0].toLowerCase()}_`;
  const name = prefix + createHash("sha256").update(statements).digest("hex").slice(0, 10);

  return {
    name, prefix,
    sql: `CREATE TRIGGER ${id(name)} AFTER ${event} ON ${id(table)} FOR EACH ROW
      BEGIN
        DECLARE CONTINUE HANDLER FOR SQLEXCEPTION BEGIN END;
        ${statements}
      END`,
  };
}

async function installTriggers(connection: PoolConnection) {
  const [metadata] = await connection.query<Column[]>(`SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName,
    DATA_TYPE AS dataType, COLUMN_KEY AS keyType FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?) ORDER BY TABLE_NAME, ORDINAL_POSITION`, [monitoredTables]);
  const [existing] = await connection.query<RowDataPacket[]>(`SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS
    WHERE TRIGGER_SCHEMA = DATABASE()`);
  const names = new Set(existing.map(row => String(row.name)));
  const tables = new Map<string, Column[]>();
  for (const column of metadata) {
    const columns = tables.get(column.tableName) ?? [];
    columns.push(column);
    tables.set(column.tableName, columns);
  }
  const skippedTables: string[] = [];
  for (const [table, columns] of Array.from(tables)) {
    const primary = columns.filter(column => column.keyType === "PRI");
    if (!primary.length) {
      skippedTables.push(table);
      continue;
    }
    for (const event of ["INSERT", "UPDATE", "DELETE"] as const) {
      const trigger = triggerFor(table, event, columns, primary);
      if (!names.has(trigger.name)) await connection.query(trigger.sql);
      for (const old of Array.from(names)) {
        if (old !== trigger.name && old.startsWith(trigger.prefix)) {
          await connection.query(`DROP TRIGGER IF EXISTS ${id(old)}`);
        }
      }
    }
  }
  return { tables: tables.size - skippedTables.length, skippedTables };
}

export async function installAuditHistory() {
  const database = auditDatabase();
  if (!database) return;
  await ensureAuditTables();
  const connection = await database.getConnection();
  try {
    const [[lock]] = await connection.query<RowDataPacket[]>(
      "SELECT GET_LOCK(CONCAT('manara_audit_setup_', LEFT(SHA2(DATABASE(), 256), 36)), 30) AS acquired",
    );
    if (Number(lock.acquired) !== 1) throw new Error("Could not acquire Manara audit setup lock");
    try {
      return await installTriggers(connection);
    } finally {
      await connection.query("DO RELEASE_LOCK(CONCAT('manara_audit_setup_', LEFT(SHA2(DATABASE(), 256), 36)))");
    }
  } finally {
    connection.release();
  }
}

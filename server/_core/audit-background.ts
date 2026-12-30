import {
  auditDatabase, claimRuntimeLogReplay, ensureAuditTables, legacyEventKey, pendingHistoryFileRows,
  persistRuntimeEntries, requestRuntimeLogReplay,
} from "./audit-database";
import { appendAuditFile, runtimeLogDirectory } from "./audit-files";
import { installAuditHistory } from "./audit-history-schema";
import { readRetainedRuntimeLogs } from "./read-runtime-logs";
import { getDb } from "../db";
import { ensureRuntimeLogPermission } from "./runtime-log-permission";
import type { RowDataPacket } from "mysql2/promise";

async function mirrorHistory() {
  const database = auditDatabase();
  if (!database) return;
  const connection = await database.getConnection();
  try {
    const [[lock]] = await connection.query<RowDataPacket[]>(
      "SELECT GET_LOCK(CONCAT('manara_audit_files_', LEFT(SHA2(DATABASE(), 256), 36)), 0) AS acquired",
    );
    if (Number(lock.acquired) !== 1) return;
    try {
      const entries = await pendingHistoryFileRows(40, connection);
      if (!entries.length) return;
      await appendAuditFile(runtimeLogDirectory(), "changes", entries);
      await connection.query("UPDATE sys_change_history SET file_pending = 0 WHERE id IN (?)", [entries.map(entry => entry.id)]);
    } finally {
      await connection.query("DO RELEASE_LOCK(CONCAT('manara_audit_files_', LEFT(SHA2(DATABASE(), 256), 36)))");
    }
  } finally {
    connection.release();
  }
}

async function replayLocalFiles() {
  for (const kind of ["action", "exception"] as const) {
    const entries = await readRetainedRuntimeLogs(kind);
    for (let offset = 0; offset < entries.length; offset += 250) {
      await persistRuntimeEntries(entries.slice(offset, offset + 250).map(entry => ({
        ...entry, eventKey: entry.eventKey ?? legacyEventKey(entry),
      })));
    }
  }
}

export function startRuntimeAudit() {
  if (!auditDatabase()) return;
  let configured = false;
  let nextReplayAt = 0;
  async function work() {
    try {
      await ensureAuditTables();
      if (!configured) {
        const db = await getDb(); // Wait for base application schema creation before attaching triggers.
        if (db) void ensureRuntimeLogPermission(db).catch(error => console.warn("[Runtime audit] Could not register the log view permission:", error));
        const installed = await installAuditHistory();
        if (installed?.skippedTables.length) console.warn("[Runtime audit] Tables without a primary key:", installed.skippedTables.join(", "));
        configured = true;
      }
      if (Date.now() >= nextReplayAt && claimRuntimeLogReplay()) {
        nextReplayAt = Date.now() + 30_000;
        try {
          await replayLocalFiles();
        } catch {
          requestRuntimeLogReplay();
        }
      }
      await mirrorHistory();
    } catch {
      if (!configured) console.warn("[Runtime audit] Schema setup pending. Verify audit database and TRIGGER privileges.");
    } finally {
      setTimeout(() => void work(), configured ? 2000 : 30_000).unref();
    }
  }
  void work();
}

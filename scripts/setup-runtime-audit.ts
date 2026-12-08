import "dotenv/config";
import { auditDatabase } from "../server/_core/audit-database";
import { installAuditHistory } from "../server/_core/audit-history-schema";

const database = auditDatabase();
if (!database) throw new Error("DATABASE_URL is required");
try {
  const result = await installAuditHistory();
  console.log("Manara audit tables and history triggers ready.", result);
} finally {
  await database.end();
}

import { bigint, boolean, customType, foreignKey, index, int, json, mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";
import { users } from "./schema";

const conversationId = customType<{ data: string }>({ dataType: () => "varchar(80) character set ascii collate ascii_bin" });
const sessionId = customType<{ data: string }>({ dataType: () => "char(36) character set ascii collate ascii_bin" });
const blob = customType<{ data: Buffer }>({ dataType: () => "longblob" });

export const rexConversations = mysqlTable("rex_conversations", {
  userId: int("userId").notNull(),
  id: conversationId("id").notNull(),
  title: varchar("title", { length: 64 }).notNull(),
  userNamed: boolean("userNamed").notNull().default(false),
  entries: json("entries").notNull(),
  checkpoint: json("checkpoint"),
  sessionId: sessionId("sessionId"),
  revision: int("revision", { unsigned: true }).notNull().default(0),
  updatedAt: bigint("updatedAt", { mode: "number", unsigned: true }).notNull().default(0),
  deleted: boolean("deleted").notNull().default(false),
  lease: sessionId("lease"),
  leaseUntil: bigint("leaseUntil", { mode: "number", unsigned: true }).notNull().default(0),
}, table => [
  primaryKey({ columns: [table.userId, table.id] }),
  index("rex_history_updated").on(table.userId, table.deleted, table.updatedAt),
  index("rex_history_session").on(table.userId, table.sessionId),
  foreignKey({ name: "rex_history_user", columns: [table.userId], foreignColumns: [users.id] }).onDelete("cascade"),
]);

export const rexConversationFiles = mysqlTable("rex_conversation_files", {
  userId: int("userId").notNull(),
  conversationId: conversationId("conversationId").notNull(),
  fieldKey: varchar("fieldKey", { length: 150 }).notNull(),
  name: varchar("name", { length: 180 }).notNull(),
  mimeType: varchar("mimeType", { length: 100 }).notNull(),
  contents: blob("contents").notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.conversationId, table.fieldKey] }),
  foreignKey({
    name: "rex_file_conversation", columns: [table.userId, table.conversationId],
    foreignColumns: [rexConversations.userId, rexConversations.id],
  }).onDelete("cascade"),
]);

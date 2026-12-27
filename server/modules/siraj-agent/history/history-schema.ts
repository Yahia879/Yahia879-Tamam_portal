import type { Pool } from "mysql2/promise";

export async function ensureRexHistorySchema(db: Pick<Pool, "query">) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS rex_conversations (
      userId INT NOT NULL,
      id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      title VARCHAR(64) NOT NULL,
      userNamed BOOLEAN NOT NULL DEFAULT FALSE,
      entries JSON NOT NULL,
      checkpoint JSON NULL,
      sessionId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      revision INT UNSIGNED NOT NULL DEFAULT 0,
      updatedAt BIGINT UNSIGNED NOT NULL DEFAULT 0,
      deleted BOOLEAN NOT NULL DEFAULT FALSE,
      lease CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      leaseUntil BIGINT UNSIGNED NOT NULL DEFAULT 0,
      PRIMARY KEY (userId, id),
      KEY rex_history_updated (userId, deleted, updatedAt),
      KEY rex_history_session (userId, sessionId),
      CONSTRAINT rex_history_user FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS rex_conversation_files (
      userId INT NOT NULL,
      conversationId VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      fieldKey VARCHAR(150) NOT NULL,
      name VARCHAR(180) NOT NULL,
      mimeType VARCHAR(100) NOT NULL,
      contents LONGBLOB NOT NULL,
      PRIMARY KEY (userId, conversationId, fieldKey),
      CONSTRAINT rex_file_conversation FOREIGN KEY (userId, conversationId)
        REFERENCES rex_conversations(userId, id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

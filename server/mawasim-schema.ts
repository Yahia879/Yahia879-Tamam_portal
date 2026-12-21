import { escapeId } from "mysql2";
import type { Pool, RowDataPacket } from "mysql2/promise";

export async function ensureMawasimPaymentPreviewColumn(db: Pick<Pool, "query">) {
  const [columns] = await db.query<RowDataPacket[]>("SHOW COLUMNS FROM mawasim_requests LIKE 'paymentPreview'");
  if (columns.length) return;
  try {
    await db.query("ALTER TABLE mawasim_requests ADD COLUMN paymentPreview BOOLEAN NOT NULL DEFAULT FALSE");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ER_DUP_FIELDNAME")) throw error;
  }
}

export async function ensureMawasimSchema(db: Pick<Pool, "query">) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS mawasim_seasons (
      id INT AUTO_INCREMENT PRIMARY KEY,
      hijriYear INT NOT NULL,
      title VARCHAR(160) NOT NULL,
      isOpen BOOLEAN NOT NULL DEFAULT FALSE,
      settings JSON NOT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  const [yearIndexes] = await db.query<(RowDataPacket & { indexName: string })[]>(`
    SELECT INDEX_NAME AS indexName
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'mawasim_seasons' AND NON_UNIQUE = 0
    GROUP BY INDEX_NAME
    HAVING COUNT(*) = 1 AND MAX(COLUMN_NAME) = 'hijriYear'
  `);
  for (const { indexName } of yearIndexes) {
    try {
      await db.query(`ALTER TABLE mawasim_seasons DROP INDEX ${escapeId(indexName, true)}`);
    } catch (error) {
      // Another instance may have removed the index after the lookup.
      if (!(error instanceof Error && "code" in error && error.code === "ER_CANT_DROP_FIELD_OR_KEY")) throw error;
    }
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS mawasim_requests (
      id INT AUTO_INCREMENT PRIMARY KEY,
      seasonId INT NOT NULL,
      mosqueId INT NULL,
      applicantId INT NULL,
      submittedBy INT NULL,
      mosqueName VARCHAR(255) NOT NULL,
      snapshot JSON NOT NULL,
      contact JSON NOT NULL,
      menPhoto LONGTEXT NULL,
      womenPhoto LONGTEXT NULL,
      requested JSON NOT NULL,
      extraServices JSON NULL,
      specialRequest TEXT NULL,
      status ENUM('submitted','approved','scheduled','completed','rejected') NOT NULL DEFAULT 'submitted',
      paymentPreview BOOLEAN NOT NULL DEFAULT FALSE,
      approved JSON NULL,
      serviceApprovals JSON NULL,
      reviewNote TEXT NULL,
      reviewedBy INT NULL,
      scheduledFor DATE NULL,
      assignedTo INT NULL,
      workOrders JSON NULL,
      execution JSON NULL,
      executedBy INT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY mawasim_season_mosque (seasonId, mosqueId),
      KEY mawasim_assigned (assignedTo, seasonId),
      CONSTRAINT mawasim_request_season FOREIGN KEY (seasonId) REFERENCES mawasim_seasons(id),
      CONSTRAINT mawasim_request_mosque FOREIGN KEY (mosqueId) REFERENCES mosques(id) ON DELETE SET NULL,
      CONSTRAINT mawasim_request_applicant FOREIGN KEY (applicantId) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT mawasim_request_submitter FOREIGN KEY (submittedBy) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT mawasim_request_reviewer FOREIGN KEY (reviewedBy) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT mawasim_request_assignee FOREIGN KEY (assignedTo) REFERENCES users(id) ON DELETE SET NULL,
      CONSTRAINT mawasim_request_executor FOREIGN KEY (executedBy) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await ensureMawasimPaymentPreviewColumn(db);
  const [menPhotoColumns] = await db.query<(RowDataPacket & { Null: "YES" | "NO" })[]>(
    "SHOW COLUMNS FROM mawasim_requests LIKE 'menPhoto'",
  );
  if (menPhotoColumns[0]?.Null === "NO") {
    await db.query("ALTER TABLE mawasim_requests MODIFY COLUMN menPhoto LONGTEXT NULL");
  }
  const [extraServiceCols] = await db.query<RowDataPacket[]>(
    "SHOW COLUMNS FROM mawasim_requests LIKE 'extraServices'",
  );
  if (extraServiceCols.length === 0) {
    await db.query("ALTER TABLE mawasim_requests ADD COLUMN extraServices JSON NULL AFTER requested");
  }
  const [serviceApprovalsCols] = await db.query<RowDataPacket[]>(
    "SHOW COLUMNS FROM mawasim_requests LIKE 'serviceApprovals'",
  );
  if (serviceApprovalsCols.length === 0) {
    await db.query("ALTER TABLE mawasim_requests ADD COLUMN serviceApprovals JSON NULL AFTER approved");
  }
  const [workOrdersCols] = await db.query<RowDataPacket[]>(
    "SHOW COLUMNS FROM mawasim_requests LIKE 'workOrders'",
  );
  if (workOrdersCols.length === 0) {
    await db.query("ALTER TABLE mawasim_requests ADD COLUMN workOrders JSON NULL AFTER assignedTo");
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS mawasim_water_purchases (
      submissionId VARCHAR(36) PRIMARY KEY,
      seasonId INT NOT NULL,
      supplierId INT NOT NULL,
      quantity INT NOT NULL,
      usedQuantity INT NOT NULL DEFAULT 0,
      reference VARCHAR(160) NOT NULL,
      createdBy INT NULL,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY mawasim_water_purchase_scope (seasonId, supplierId),
      CONSTRAINT mawasim_water_purchase_season FOREIGN KEY (seasonId) REFERENCES mawasim_seasons(id),
      CONSTRAINT mawasim_water_purchase_supplier FOREIGN KEY (supplierId) REFERENCES suppliers(id),
      CONSTRAINT mawasim_water_purchase_actor FOREIGN KEY (createdBy) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  const [waterUsageColumns] = await db.query<RowDataPacket[]>(
    "SHOW COLUMNS FROM mawasim_water_purchases LIKE 'usedQuantity'",
  );
  if (waterUsageColumns.length === 0) {
    try {
      await db.query("ALTER TABLE mawasim_water_purchases ADD COLUMN usedQuantity INT NOT NULL DEFAULT 0 AFTER quantity");
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ER_DUP_FIELDNAME")) throw error;
    }
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS mawasim_grants (
      id INT AUTO_INCREMENT PRIMARY KEY,
      seasonId INT NOT NULL,
      mosqueId INT NOT NULL,
      userId INT NOT NULL,
      grantedBy INT NULL,
      reason VARCHAR(500) NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY mawasim_grant_scope (seasonId, mosqueId, userId),
      KEY mawasim_grant_user (userId, seasonId),
      CONSTRAINT mawasim_grant_season FOREIGN KEY (seasonId) REFERENCES mawasim_seasons(id),
      CONSTRAINT mawasim_grant_mosque FOREIGN KEY (mosqueId) REFERENCES mosques(id) ON DELETE CASCADE,
      CONSTRAINT mawasim_grant_user_fk FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT mawasim_grant_actor FOREIGN KEY (grantedBy) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

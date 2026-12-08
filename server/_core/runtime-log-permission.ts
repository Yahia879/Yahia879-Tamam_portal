import { eq, inArray, like, sql } from "drizzle-orm";
import { modules, permissions, rolePermissions, roles, userPermissions } from "../../drizzle/schema";
import { LEGACY_RUNTIME_LOG_PERMISSION_ID, RUNTIME_LOG_DEFAULT_ROLES, RUNTIME_LOG_MODULE, RUNTIME_LOG_PERMISSIONS, RUNTIME_LOG_PERMISSION_IDS } from "../../shared/runtimeLogPermission";
import type { getDb } from "../db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
const setupByDatabase = new WeakMap<Database, Promise<void>>();

export function ensureRuntimeLogPermission(db: Database) {
  const existingSetup = setupByDatabase.get(db);
  if (existingSetup) return existingSetup;

  const setup = db.transaction(async tx => {
    await tx.insert(modules).ignore().values({ ...RUNTIME_LOG_MODULE, icon: "Activity", isActive: true });
    const [inserted] = await tx.insert(permissions).ignore().values(
      RUNTIME_LOG_PERMISSIONS.map(({ id, moduleId, action, nameAr, nameEn }) => ({ id, moduleId, action, nameAr, nameEn })),
    );
    if (inserted.affectedRows === 0) return;

    const [legacy] = await tx.select({ id: permissions.id }).from(permissions)
      .where(eq(permissions.id, LEGACY_RUNTIME_LOG_PERMISSION_ID));
    const rolesToMigrate = await tx.select({ id: roles.id, selection: roles.description }).from(roles)
      .where(legacy ? like(roles.description, `%"${LEGACY_RUNTIME_LOG_PERMISSION_ID}"%`) : inArray(roles.id, RUNTIME_LOG_DEFAULT_ROLES))
      .for("update");

    for (const permissionId of RUNTIME_LOG_PERMISSION_IDS) {
      if (legacy) {
        await tx.execute(sql`INSERT IGNORE INTO role_permissions (role_id, permission_id)
          SELECT role_id, ${permissionId} FROM role_permissions WHERE permission_id = ${LEGACY_RUNTIME_LOG_PERMISSION_ID}`);
        await tx.execute(sql`INSERT INTO user_permissions (user_id, permission_id, granted, granted_by, reason, expires_at, created_at)
          SELECT previous.user_id, ${permissionId}, previous.granted, previous.granted_by, previous.reason, previous.expires_at, previous.created_at
          FROM user_permissions previous
          WHERE previous.permission_id = ${LEGACY_RUNTIME_LOG_PERMISSION_ID} AND previous.user_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM user_permissions current_permission
            WHERE current_permission.user_id = previous.user_id AND current_permission.permission_id = ${permissionId}
          )`);
      } else if (rolesToMigrate.length) {
        await tx.insert(rolePermissions).ignore().values(rolesToMigrate.map(role => ({ roleId: role.id, permissionId })));
      }
    }

    if (legacy) {
      await tx.delete(rolePermissions).where(eq(rolePermissions.permissionId, LEGACY_RUNTIME_LOG_PERMISSION_ID));
      await tx.delete(userPermissions).where(eq(userPermissions.permissionId, LEGACY_RUNTIME_LOG_PERMISSION_ID));
    }

    for (const role of rolesToMigrate) {
      let selection: unknown;
      try { selection = JSON.parse(role.selection ?? "null"); } catch { continue; }
      if (!Array.isArray(selection) || (legacy && !selection.includes(LEGACY_RUNTIME_LOG_PERMISSION_ID))) continue;
      const next = new Set([...selection.filter(id => id !== LEGACY_RUNTIME_LOG_PERMISSION_ID), ...RUNTIME_LOG_PERMISSION_IDS]);
      await tx.update(roles).set({ description: JSON.stringify(Array.from(next)) }).where(eq(roles.id, role.id));
    }
  }).catch(error => {
    setupByDatabase.delete(db);
    throw error;
  });
  setupByDatabase.set(db, setup);
  return setup;
}

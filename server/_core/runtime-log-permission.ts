import { eq, inArray } from "drizzle-orm";
import { modules, permissions, rolePermissions, roles } from "../../drizzle/schema";
import { RUNTIME_LOG_DEFAULT_ROLES, RUNTIME_LOG_MODULE, RUNTIME_LOG_PERMISSION } from "../../shared/runtimeLogPermission";
import type { getDb } from "../db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
const setupByDatabase = new WeakMap<Database, Promise<void>>();

export function ensureRuntimeLogPermission(db: Database) {
  const existingSetup = setupByDatabase.get(db);
  if (existingSetup) return existingSetup;

  const setup = db.transaction(async tx => {
    await tx.insert(modules).ignore().values({ ...RUNTIME_LOG_MODULE, icon: "Activity", isActive: true });
    const [inserted] = await tx.insert(permissions).ignore().values(RUNTIME_LOG_PERMISSION);
    if (inserted.affectedRows === 0) return;

    // Retain the access those two roles already had, including saved role selections.
    // Inserting the permission and its defaults together makes later removals durable.
    const defaults = await tx.select({ id: roles.id, selection: roles.description }).from(roles)
      .where(inArray(roles.id, RUNTIME_LOG_DEFAULT_ROLES)).for("update");
    if (defaults.length) {
      await tx.insert(rolePermissions).ignore().values(defaults.map(role => ({
        roleId: role.id, permissionId: RUNTIME_LOG_PERMISSION.id,
      })));
    }
    for (const role of defaults) {
      let selection: unknown;
      try { selection = JSON.parse(role.selection ?? "null"); } catch { continue; }
      if (Array.isArray(selection) && !selection.includes(RUNTIME_LOG_PERMISSION.id)) {
        await tx.update(roles).set({ description: JSON.stringify([...selection, RUNTIME_LOG_PERMISSION.id]) })
          .where(eq(roles.id, role.id));
      }
    }
  }).catch(error => {
    setupByDatabase.delete(db);
    throw error;
  });
  setupByDatabase.set(db, setup);
  return setup;
}

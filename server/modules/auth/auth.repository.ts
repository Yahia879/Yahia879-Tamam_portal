import { TRPCError } from "@trpc/server";
import { and, eq, gt, inArray, isNull, like, ne, or } from "drizzle-orm";
import {
  auditLogs,
  passwordResetTokens,
  roles,
  userRoleAssignments,
  users,
  type InsertUser,
} from "../../../drizzle/schema";
import { getDb } from "../../db";
import type { LoginInput } from "./auth.validation";

export async function requireAuthDb() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "الخدمة غير متاحة حالياً",
    });
  return db;
}

type Database = Awaited<ReturnType<typeof requireAuthDb>>;

export function recordLogin(
  db: Database,
  userId: number,
  ip: string | undefined
) {
  return db.transaction(async tx => {
    await tx
      .update(users)
      .set({ lastSignedIn: new Date() })
      .where(eq(users.id, userId));
    await tx.insert(auditLogs).values({
      userId,
      action: "user_login",
      entityType: "user",
      entityId: userId,
      ipAddress: ip ?? null,
    });
  });
}
export function databaseErrorHasCode(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === code) return true;
  return "cause" in error && databaseErrorHasCode(error.cause, code);
}

export function findLoginUsers(db: Database, input: LoginInput) {
  return db
    .select()
    .from(users)
    .where(
      and(
        isNull(users.deletedAt),
        input.portal === "requester"
          ? and(
              eq(users.phone, input.phone),
              eq(users.role, "service_requester")
            )
          : and(
              eq(users.email, input.email),
              ne(users.role, "service_requester")
            )
      )
    )
    .orderBy(users.id);
}

export async function isAccountRoleEnabled(
  db: Database,
  userId: number,
  role: string
) {
  const userRoles = await db
    .select({ isActive: roles.isActive })
    .from(roles)
    .leftJoin(userRoleAssignments, eq(roles.id, userRoleAssignments.roleId))
    .where(
      or(
        eq(roles.id, role),
        and(
          eq(userRoleAssignments.userId, userId),
          or(
            isNull(userRoleAssignments.expiresAt),
            gt(userRoleAssignments.expiresAt, new Date())
          )
        )
      )
    );
  return userRoles.length === 0 || userRoles.some(({ isActive }) => isActive);
}

export async function insertRequester(
  db: Database,
  data: InsertUser & { phone: string }
) {
  return db.transaction(async tx => {
    const [duplicate] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        or(
          eq(users.email, data.email),
          and(
            eq(users.role, "service_requester"),
            isNull(users.deletedAt),
            or(
              eq(users.phone, data.phone),
              data.nationalId
                ? eq(users.nationalId, data.nationalId)
                : undefined
            )
          )
        )
      )
      .limit(1)
      .for("update");
    if (duplicate) return false;

    const [result] = await tx.insert(users).values(data);
    await tx.insert(auditLogs).values({
      action: "user_registered",
      entityType: "user",
      entityId: Number(result.insertId),
    });
    return true;
  });
}

export async function findRegistrationProof(db: Database, documentUrl: string) {
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.proofDocument, documentUrl),
        eq(users.role, "service_requester"),
        isNull(users.deletedAt)
      )
    )
    .limit(1);
  return owner;
}

export async function findPasswordResetUser(db: Database, email: string) {
  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      passwordHash: users.passwordHash,
    })
    .from(users)
    .where(
      and(
        eq(users.email, email),
        isNull(users.deletedAt),
        or(
          eq(users.status, "active"),
          and(
            eq(users.role, "service_requester"),
            inArray(users.status, ["pending", "suspended"])
          )
        )
      )
    )
    .limit(1);
  return user?.passwordHash ? user : null;
}

function activeResetToken(userId: number, token: string) {
  return and(
    eq(passwordResetTokens.userId, userId),
    eq(passwordResetTokens.token, token),
    eq(passwordResetTokens.used, false),
    gt(passwordResetTokens.expiresAt, new Date())
  );
}

export function replacePasswordResetToken(
  db: Database,
  userId: number,
  token: string,
  expiresAt: Date
) {
  return db.transaction(async tx => {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    await tx
      .delete(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.userId, userId),
          like(passwordResetTokens.token, "reset:%")
        )
      );
    await tx
      .insert(passwordResetTokens)
      .values({ userId, token, expiresAt, used: false });
  });
}

export async function hasPasswordResetToken(
  db: Database,
  userId: number,
  token: string
) {
  const [match] = await db
    .select({ id: passwordResetTokens.id })
    .from(passwordResetTokens)
    .where(activeResetToken(userId, token))
    .limit(1);
  return Boolean(match);
}

export function consumePasswordResetToken(
  db: Database,
  userId: number,
  token: string,
  previousHash: string,
  passwordHash: string
) {
  return db.transaction(async tx => {
    const [account] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, userId),
          eq(users.passwordHash, previousHash),
          isNull(users.deletedAt),
          ne(users.status, "blocked")
        )
      )
      .limit(1)
      .for("update");
    if (!account) return false;
    const [used] = await tx
      .update(passwordResetTokens)
      .set({ used: true })
      .where(activeResetToken(userId, token));
    if (used.affectedRows !== 1) return false;
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx.insert(auditLogs).values({
      userId,
      action: "password_reset_via_code",
      entityType: "user",
      entityId: userId,
    });
    return true;
  });
}

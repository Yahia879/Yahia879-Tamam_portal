import { createHmac, randomInt } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { createPasswordHash } from "./auth.password";
import { limitAuthAttempts } from "./auth.rate-limit";
import {
  consumePasswordResetToken,
  findPasswordResetUser,
  hasPasswordResetToken,
  replacePasswordResetToken,
  requireAuthDb,
} from "./auth.repository";
import { getLocalSessionKey } from "./auth.session";

const invalidCode = () =>
  new TRPCError({
    code: "BAD_REQUEST",
    message: "رمز التحقق غير صحيح أو منتهي الصلاحية",
  });

function resetToken(userId: number, code: string) {
  const key = getLocalSessionKey();
  if (!key)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "خدمة استعادة كلمة المرور غير متاحة حالياً",
    });
  return (
    "reset:" +
    createHmac("sha256", key)
      .update(userId + ":" + code)
      .digest("hex")
  );
}

export async function requestPasswordReset(
  email: string,
  ip: string | undefined
) {
  limitAuthAttempts("reset-request", ip, email, 20, 4);
  const db = await requireAuthDb();
  const user = await findPasswordResetUser(db, email);
  if (user) {
    const code = randomInt(0, 10_000).toString().padStart(4, "0");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await replacePasswordResetToken(
      db,
      user.id,
      resetToken(user.id, code),
      expiresAt
    );
    const { sendEmailNotification } = await import(
      "../../routers/notifications"
    );
    await sendEmailNotification(
      user.email,
      "رمز التحقق لإعادة تعيين كلمة المرور - بوابة تمام",
      "رمز إعادة تعيين كلمة المرور: " + code + ". الرمز صالح لمدة 15 دقيقة."
    );
  }
  return {
    success: true,
    message:
      "إذا كان الحساب مؤهلاً للاستعادة، سيصلك رمز التحقق عبر البريد الإلكتروني.",
  };
}

export async function verifyResetCode(
  email: string,
  code: string,
  ip: string | undefined
) {
  const clearAccountAttempts = limitAuthAttempts(
    "reset-code",
    ip,
    email,
    40,
    8
  );
  const db = await requireAuthDb();
  const user = await findPasswordResetUser(db, email);
  if (
    !user ||
    !(await hasPasswordResetToken(db, user.id, resetToken(user.id, code)))
  )
    throw invalidCode();
  clearAccountAttempts();
  return { success: true };
}

export async function resetPasswordWithCode(
  email: string,
  code: string,
  password: string,
  ip: string | undefined
) {
  limitAuthAttempts("reset-code", ip, email, 40, 8);
  const db = await requireAuthDb();
  const user = await findPasswordResetUser(db, email);
  if (!user?.passwordHash) throw invalidCode();
  const token = resetToken(user.id, code);
  if (!(await hasPasswordResetToken(db, user.id, token))) throw invalidCode();
  const passwordHash = await createPasswordHash(password);
  if (
    !(await consumePasswordResetToken(
      db,
      user.id,
      token,
      user.passwordHash,
      passwordHash
    ))
  )
    throw invalidCode();
  return { success: true, message: "تمت إعادة تعيين كلمة المرور بنجاح" };
}

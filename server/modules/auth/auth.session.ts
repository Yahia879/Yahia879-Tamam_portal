import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../../drizzle/schema";
import { COOKIE_NAME } from "../../../shared/const";
import type { TrpcContext } from "../../_core/context";
import { getSessionCookieOptions } from "../../_core/cookies";

export const localSessionMaxAge = 7 * 24 * 60 * 60 * 1000;

export function getLocalSessionKey() {
  const secret = process.env.JWT_SECRET;
  return secret && secret !== "fallback-secret"
    ? new TextEncoder().encode(secret)
    : null;
}

export function passwordVersion(hash: string | null) {
  return hash ? createHash("sha256").update(hash).digest("hex") : null;
}

export function accountCanSignIn(
  user: Pick<User, "deletedAt" | "status" | "role">
) {
  return (
    !user.deletedAt &&
    (user.status === "active" ||
      (user.role === "service_requester" &&
        (user.status === "pending" || user.status === "suspended")))
  );
}

export function signLocalSession(user: User, key: Uint8Array) {
  return new SignJWT({
    userId: user.id,
    role: user.role,
    passwordVersion: passwordVersion(user.passwordHash),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(key);
}

export function setLocalSessionCookie(ctx: TrpcContext, token: string) {
  ctx.res.cookie(COOKIE_NAME, token, {
    ...getSessionCookieOptions(ctx.req),
    sameSite: "lax",
    maxAge: localSessionMaxAge,
  });
}

export async function readLocalSession(token: string) {
  const key = getLocalSessionKey();
  if (!key) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (
      typeof payload.userId !== "number" ||
      !Number.isSafeInteger(payload.userId) ||
      payload.userId <= 0
    )
      return null;
    return { userId: payload.userId, passwordVersion: payload.passwordVersion };
  } catch {
    return null;
  }
}

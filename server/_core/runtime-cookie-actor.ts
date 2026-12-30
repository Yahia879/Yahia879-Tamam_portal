import { parse } from "cookie";
import { jwtVerify } from "jose";
import { COOKIE_NAME } from "../../shared/const";

// These public endpoints only need audit attribution. No account lookup or
// session update is required, and the cookie never grants endpoint access.
export async function readRuntimeCookieActor(cookieHeader?: string) {
  if (!cookieHeader || !process.env.JWT_SECRET) return undefined;
  try {
    const token = parse(cookieHeader)[COOKIE_NAME];
    if (!token) return undefined;
    const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.JWT_SECRET), { algorithms: ["HS256"] });
    const id = Number(payload.userId);
    if (!Number.isSafeInteger(id) || id <= 0) return undefined;
    const role = typeof payload.role === "string" ? payload.role.slice(0, 80) : undefined;
    return { id, role };
  } catch {
    return undefined;
  }
}

import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";

const windowMs = 15 * 60 * 1000;
const maxEntries = 20_000;
const attempts = new Map<string, { count: number; expiresAt: number }>();
let nextCleanup = 0;

export function limitAuthAttempts(
  operation: string,
  ip: string | undefined,
  identifier: string,
  ipLimit: number,
  accountLimit: number
) {
  const now = Date.now();
  if (now >= nextCleanup) {
    attempts.forEach((entry, key) => {
      if (entry.expiresAt <= now) attempts.delete(key);
    });
    nextCleanup = now + 60_000;
  }

  const keys = [
    [`${operation}:ip:${ip ?? "unknown"}`, ipLimit],
    [
      `${operation}:account:${createHash("sha256").update(identifier).digest("hex")}`,
      accountLimit,
    ],
  ] as const;
  const current = keys.map(([key]) => {
    const entry = attempts.get(key);
    return entry && entry.expiresAt > now
      ? entry
      : { count: 0, expiresAt: now + windowMs };
  });
  if (
    attempts.size >= maxEntries ||
    keys.some(([, limit], index) => current[index].count >= limit)
  ) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "محاولات كثيرة. يرجى المحاولة لاحقاً.",
    });
  }
  keys.forEach(([key], index) => {
    current[index].count++;
    attempts.set(key, current[index]);
  });

  return () => attempts.delete(keys[1][0]);
}

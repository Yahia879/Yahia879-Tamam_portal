import type { RequestHandler } from "express";
import { parse } from "cookie";
import { jwtVerify } from "jose";
import { createHash } from "node:crypto";
import { z } from "zod";
import { cleanRuntimeDiagnostics } from "../../shared/runtime-diagnostics";
import { runtimeRequestIdPattern } from "../../shared/runtime-log";
import { COOKIE_NAME } from "../../shared/const";
import { recordServerLog } from "./runtime-log";

const event = z.object({
  eventKey: z.string().regex(/^[a-zA-Z0-9_-]{12,36}$/),
  kind: z.enum(["action", "exception"]),
  requestId: z.string().regex(runtimeRequestIdPattern).optional(),
  operation: z.string().regex(/^[a-zA-Z0-9_./:*? -]{1,256}$/),
  timestamp: z.number().int().positive(),
  status: z.number().int().min(100).max(599).optional(),
  code: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).optional(),
  durationMs: z.number().finite().min(0).max(24 * 60 * 60 * 1000).optional(),
  line: z.number().int().min(0).max(2_147_483_647).optional(),
  column: z.number().int().min(0).max(2_147_483_647).optional(),
  fatal: z.boolean().optional(),
  diagnostic: z.unknown().optional(),
});
const batch = z.object({ source: z.enum(["web", "mobile"]), entries: z.array(event).min(1).max(32) });

const rateWindow = 60_000;
const senders = new Map<string, number>();
let windowEnd = 0;
let globalCount = 0;

function allowed(sender: string, now: number) {
  if (now >= windowEnd) {
    senders.clear();
    globalCount = 0;
    windowEnd = now + rateWindow;
  }
  if (globalCount >= 12_000) return false;
  const count = senders.get(sender) ?? 0;
  if (count >= 1200) return false;
  senders.set(sender, count + 1);
  globalCount++;
  return true;
}

async function readActor(cookieHeader?: string) {
  if (!cookieHeader || !process.env.JWT_SECRET) return {};
  const token = parse(cookieHeader)[COOKIE_NAME];
  if (!token) return {};
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.JWT_SECRET), { algorithms: ["HS256"] });
    const userId = Number(payload.userId);
    if (!Number.isSafeInteger(userId) || userId <= 0) return {};
    const userRole = typeof payload.role === "string" ? payload.role.slice(0, 80) : undefined;
    return { userId, userRole };
  } catch {
    return {};
  }
}

export const ingestRuntimeLogs: RequestHandler = (req, res) => {
  const now = Date.now();
  if (!allowed(req.ip ?? req.socket.remoteAddress ?? "local", now)) {
    res.setHeader("Retry-After", "60");
    res.sendStatus(429);
    return;
  }
  const values = batch.safeParse(req.body);
  if (!values.success) {
    res.sendStatus(400);
    return;
  }
  const { source, entries } = values.data;
  void readActor(req.headers.cookie).then(actor => {
    let accepted = true;
    for (const { eventKey, kind, timestamp, diagnostic, ...details } of entries) {
      const key = createHash("sha256").update(source + ":" + eventKey).digest("hex").slice(0, 36);
      const received = Math.min(now, Math.max(now - 7 * 86_400_000, timestamp));
      const clean = kind === "exception" ? cleanRuntimeDiagnostics(diagnostic) : undefined;
      if (!recordServerLog(kind, { ...details, ...actor, eventKey: key, diagnostic: clean }, source, received)) accepted = false;
    }
    res.sendStatus(accepted ? 202 : 503);
  }).catch(() => res.sendStatus(503));
};

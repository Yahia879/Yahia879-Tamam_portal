import { numericRuntimeEntityId } from "./runtime-action-target";
import { auditActor, runtimeRequestContext } from "./audit-context";
import { randomUUID } from "node:crypto";
import { appendAuditFile, runtimeLogDirectory } from "./audit-files";
import { persistRuntimeEntries, requestRuntimeLogReplay } from "./audit-database";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { availableParallelism, release, type } from "node:os";
import { browserRuntimeEnvironment, captureRuntimeDiagnostics, installRuntimeStackLimit, type RuntimeEnvironment } from "../../shared/runtime-diagnostics";
import type { RequestHandler, Response } from "express";
import {
  createRuntimeLogEntry, runtimeErrorCode, runtimeRequestIdHeader,
  type LogDetails, type LogKind, type LogSource, type RuntimeLogEntry,
} from "../../shared/runtime-log";

export { runtimeLogDirectory } from "./audit-files";

const queueLimit = 512;
const batchDelayMs = 25;
const fileLimitBytes = 4 * 1024 * 1024;

export function createServerRuntimeLogger(
  directory: string,
  maxFileBytes = fileLimitBytes,
  persist?: (entries: RuntimeLogEntry[]) => Promise<void>,
) {
  const pending: Record<LogKind, RuntimeLogEntry[]> = { action: [], exception: [] };
  let writing = false;

  async function writeBatch() {
    const actions = pending.action.splice(0);
    const exceptions = pending.exception.splice(0);
    try {
      await Promise.allSettled([
        appendAuditFile(directory, "action", actions, maxFileBytes),
        appendAuditFile(directory, "exception", exceptions, maxFileBytes),
        persist?.([...actions, ...exceptions]),
      ]);
    } catch {
      // Failure to write diagnostics must not affect requests.
    } finally {
      if (pending.action.length || pending.exception.length) {
        setTimeout(() => void writeBatch(), batchDelayMs);
      } else {
        writing = false;
      }
    }
  }

  return (kind: LogKind, details: LogDetails, source: LogSource = "backend", timestamp?: number) => {
    if (pending[kind].length === queueLimit) return false;
    const entry = createRuntimeLogEntry(source, kind, details);
    if (timestamp !== undefined) entry.timestamp = timestamp;
    if (persist) entry.eventKey ??= randomUUID();
    pending[kind].push(entry);
    if (!writing) {
      writing = true;
      setTimeout(() => void writeBatch(), batchDelayMs);
    }
    return true;
  };
}

const saveServerLog = createServerRuntimeLogger(runtimeLogDirectory(), undefined, async entries => {
  try {
    await persistRuntimeEntries(entries);
  } catch {
    requestRuntimeLogReplay();
  }
});

const backendEnvironment: RuntimeEnvironment = {
  deviceType: "Server", os: type(), osVersion: release(), architecture: process.arch,
  runtime: "Node.js", runtimeVersion: process.versions.node, cpuCores: availableParallelism(),
};

export function recordServerLog(kind: LogKind, details: LogDetails, source: LogSource = "backend", timestamp?: number) {
  const request = source === "backend" ? runtimeRequestContext.getStore() : undefined;
  let diagnostic = details.diagnostic;
  if (source === "backend" && kind === "exception") {
    diagnostic = {
      ...diagnostic,
      environment: backendEnvironment,
      clientEnvironment: request?.userAgent ? browserRuntimeEnvironment(request.userAgent) : undefined,
    };
  }
  return saveServerLog(kind, { ...details, requestId: details.requestId ?? request?.requestId, diagnostic }, source, timestamp);
}

function serverExceptionDiagnostics(error?: unknown) {
  const diagnostic = captureRuntimeDiagnostics(error);
  if (!(error instanceof Error) || diagnostic?.stack?.length) return diagnostic;
  // Some Node I/O errors carry a native error code but no JavaScript frames.
  // Capture where the server caught the error while preserving its original type and code.
  const stack = captureRuntimeDiagnostics(new Error())?.stack?.slice(1);
  return { ...diagnostic, stack };
}

export function recordServerException(details: LogDetails, error?: unknown) {
  recordServerLog("exception", { ...details, diagnostic: serverExceptionDiagnostics(error) });
}

const recurrentErrors = new Map<string, number>();
export function recordHandledException(operation: string, code: string, status?: number, error?: unknown) {
  const key = operation + ":" + code;
  const now = Date.now();
  if (now - (recurrentErrors.get(key) ?? -Infinity) < 30_000) return;
  if (recurrentErrors.size >= 128) recurrentErrors.clear();
  recurrentErrors.set(key, now);
  const actor = auditActor.getStore();
  const httpActor = runtimeRequestContext.getStore()?.actor;
  recordServerException({
    operation, code,
    status: status && status >= 100 && status <= 599 ? status : undefined,
    userId: actor?.userId ?? httpActor?.userId,
    userRole: actor?.role ?? httpActor?.userRole,
  }, error);
}

export function setRuntimeHttpActor(res: Response, user: { id: number; role?: string }) {
  const actor = { userId: user.id, userRole: user.role };
  res.locals.runtimeActor = actor;
  const request = runtimeRequestContext.getStore();
  if (request) request.actor = actor;
}

export const auditSensitiveRead: RequestHandler = (_req, res, next) => {
  res.locals.runtimeSensitiveRead = true;
  next();
};

export function classifyRuntimeHttpException(res: Response, code: string, error?: unknown) {
  res.locals.runtimeExceptionCode = code;
  res.locals.runtimeDiagnostic = serverExceptionDiagnostics(error);
  if (res.headersSent && res.statusCode < 500) {
    recordServerLog("exception", { operation: "reports.stream", code, diagnostic: res.locals.runtimeDiagnostic, ...res.locals.runtimeActor });
  }
}

export const logHttpActivity: RequestHandler = (req, res, next) => {
  if (req.path.replace(/\/$/, "") === "/runtime-logs/events") return next();
  const started = performance.now();
  const requestId = randomUUID();
  res.setHeader(runtimeRequestIdHeader, requestId);
  res.once("finish", () => {
    // tRPC writes per procedure, including calls that share an HTTP batch.
    if (res.locals.runtimeTrpcRequest) return;

    const status = res.statusCode;
    const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
    if (!isWrite && !res.locals.runtimeSensitiveRead && status < 400) return;

    // Express supplies the declared route, which excludes URL parameters and query data.
    const route: unknown = req.route?.path;
    const knownRoute = typeof route === "string" && !route.includes("*") ? route : undefined;
    const endpoint = knownRoute?.startsWith("/api/") ? knownRoute : knownRoute ? "/api" + knownRoute : "/api";
    const details = {
      operation: req.method + " " + endpoint,
      requestId,
      userId: res.locals.runtimeActor?.userId,
      userRole: res.locals.runtimeActor?.userRole,
      status,
      durationMs: performance.now() - started,
    };
    const target = knownRoute === "/request/:requestId/pdf"
      ? { entityType: "request", entityId: numericRuntimeEntityId(req.params?.requestId) }
      : undefined;
    recordServerLog("action", { ...details, target });
    if (status >= 500) recordServerLog("exception", {
      ...details, code: res.locals.runtimeExceptionCode ?? "HTTP_SERVER_ERROR", diagnostic: res.locals.runtimeDiagnostic,
    });
  });
  runtimeRequestContext.run({ requestId, userAgent: req.headers["user-agent"] }, next);
};

export function installProcessExceptionLog() {
  installRuntimeStackLimit();
  process.on("uncaughtExceptionMonitor", (error, origin) => {
    // Node exits immediately after its default fatal-error handling. Only this
    // crash path writes synchronously and it leaves Node's exit behavior intact.
    try {
      const directory = runtimeLogDirectory();
      const entry = createRuntimeLogEntry("backend", "exception", {
        operation: origin,
        code: runtimeErrorCode(error),
        fatal: true,
        eventKey: randomUUID(),
        diagnostic: captureRuntimeDiagnostics(error, backendEnvironment),
      });
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      writeFileSync(join(directory, "fatal-exception.jsonl"), JSON.stringify(entry) + "\n", { mode: 0o600 });
    } catch {
      // Preserve the original fatal error.
    }
  });
}

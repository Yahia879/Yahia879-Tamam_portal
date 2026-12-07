import { mkdir, appendFile, rename, stat } from "node:fs/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RequestHandler } from "express";
import {
  createRuntimeLogEntry, runtimeErrorCode,
  type LogDetails, type LogKind, type RuntimeLogEntry,
} from "../../shared/runtime-log";

const queueLimit = 512;
const batchDelayMs = 25;
const fileLimitBytes = 4 * 1024 * 1024;

export function createServerRuntimeLogger(directory: string, maxFileBytes = fileLimitBytes) {
  const pending: Record<LogKind, RuntimeLogEntry[]> = { action: [], exception: [] };
  let writing = false;

  async function append(kind: LogKind, entries: RuntimeLogEntry[]) {
    if (!entries.length) return;
    const file = join(directory, kind + ".jsonl");
    const content = entries.map(entry => JSON.stringify(entry)).join("\n") + "\n";
    try {
      const size = (await stat(file)).size;
      if (size + Buffer.byteLength(content) > maxFileBytes) {
        await rename(file, file + ".previous");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await appendFile(file, content, { encoding: "utf8", mode: 0o600 });
  }

  async function writeBatch() {
    const actions = pending.action.splice(0);
    const exceptions = pending.exception.splice(0);
    try {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await Promise.allSettled([append("action", actions), append("exception", exceptions)]);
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

  return (kind: LogKind, details: LogDetails) => {
    if (pending[kind].length === queueLimit) return;
    pending[kind].push(createRuntimeLogEntry("backend", kind, details));
    if (writing) return;
    writing = true;
    setTimeout(() => void writeBatch(), batchDelayMs);
  };
}

export function runtimeLogDirectory() {
  return resolve(process.env.MANARA_RUNTIME_LOG_DIR || "logs/runtime");
}

export const recordServerLog = createServerRuntimeLogger(runtimeLogDirectory());

export const logHttpActivity: RequestHandler = (req, res, next) => {
  const started = performance.now();
  res.once("finish", () => {
    // tRPC writes per procedure, including calls that share an HTTP batch.
    if (res.locals.runtimeTrpcRequest) return;

    const status = res.statusCode;
    const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
    if (!isWrite && status < 400) return;

    // Express supplies the declared route, which excludes URL parameters and query data.
    const route: unknown = req.route?.path;
    const knownRoute = typeof route === "string" && !route.includes("*") ? route : undefined;
    const endpoint = knownRoute?.startsWith("/api/") ? knownRoute : knownRoute ? "/api" + knownRoute : "/api";
    const details = {
      operation: req.method + " " + endpoint,
      status,
      durationMs: performance.now() - started,
    };
    recordServerLog("action", details);
    if (status >= 500) recordServerLog("exception", { ...details, code: "HTTP_SERVER_ERROR" });
  });
  next();
};

export function installProcessExceptionLog() {
  process.on("uncaughtExceptionMonitor", (error, origin) => {
    // Node exits immediately after its default fatal-error handling. Only this
    // crash path writes synchronously and it leaves Node's exit behavior intact.
    try {
      const directory = runtimeLogDirectory();
      const entry = createRuntimeLogEntry("backend", "exception", {
        operation: origin,
        code: runtimeErrorCode(error),
        fatal: true,
      });
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      writeFileSync(join(directory, "fatal-exception.jsonl"), JSON.stringify(entry) + "\n", { mode: 0o600 });
    } catch {
      // Preserve the original fatal error.
    }
  });
}

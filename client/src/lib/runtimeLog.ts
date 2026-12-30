import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { beginWebLogSessionChange, captureWebLogSession, flushWebCentralLogs, newWebLogKey, queueWebCentralLog } from "./sendRuntimeLogs";
import { browserRuntimeEnvironment, captureRuntimeDiagnostics, cleanRuntimeEnvironment, installRuntimeStackLimit, runtimeFrame, type RuntimeFrame } from "@shared/runtime-diagnostics";
import type { AppRouter } from "../../../server/routers";
import {
  createRuntimeLogEntry, runtimeErrorCode, runtimeRequestIdHeader, runtimeRequestIdPattern,
  type LogDetails, type LogKind, type RuntimeLogEntry,
} from "@shared/runtime-log";

const limit = 256;
const pending = { action: [] as RuntimeLogEntry[], exception: [] as RuntimeLogEntry[] };
let timer: ReturnType<typeof setTimeout> | undefined;
let writing = false;
let database: Promise<IDBDatabase> | undefined;

function openLogDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("manara-runtime-log", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("action", { autoIncrement: true });
      request.result.createObjectStore("exception", { autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Diagnostics database is blocked"));
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

function scheduleWrite() {
  if (!writing && timer === undefined) timer = setTimeout(() => void flush(), 250);
}

async function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (writing || (!pending.action.length && !pending.exception.length)) return;
  writing = true;
  const batch = { action: pending.action.splice(0), exception: pending.exception.splice(0) };
  try {
    const db = await openLogDatabase();
    const kinds: LogKind[] = ["action", "exception"];
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(kinds, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      for (const kind of kinds) {
        const store = transaction.objectStore(kind);
        const entries = batch[kind];
        entries.forEach((entry, index) => {
          const request = store.add(entry);
          if (index === entries.length - 1) {
            request.onsuccess = () => {
              const cutoff = Number(request.result) - limit;
              if (cutoff > 0) store.delete(IDBKeyRange.upperBound(cutoff));
            };
          }
        });
      }
    });
  } catch {
    // IndexedDB can be unavailable in private browsing or at storage capacity.
  } finally {
    writing = false;
    if (pending.action.length || pending.exception.length) scheduleWrite();
  }
}

export function recordWebLog(kind: LogKind, details: LogDetails, session = captureWebLogSession()) {
  if (pending[kind].length === limit) return;
  const entry = createRuntimeLogEntry("web", kind, {
    ...details,
    eventKey: newWebLogKey(),
    diagnostic: kind === "exception" ? {
      ...details.diagnostic,
      environment: typeof navigator === "undefined" ? undefined : cleanRuntimeEnvironment({
        ...browserRuntimeEnvironment(navigator.userAgent),
        cpuCores: navigator.hardwareConcurrency,
        memoryGB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      }),
    } : undefined,
  });
  pending[kind].push(entry);
  scheduleWrite();
  queueWebCentralLog(entry, session);
}

export function recordWebException(details: LogDetails, error?: unknown, fallback?: RuntimeFrame, session = captureWebLogSession()) {
  recordWebLog("exception", { ...details, diagnostic: captureRuntimeDiagnostics(error, undefined, fallback) }, session);
}

export function installWebRuntimeLog() {
  installRuntimeStackLimit();
  window.addEventListener("error", event => {
    if (!(event instanceof ErrorEvent)) return;
    recordWebException({
      operation: "window.error", code: runtimeErrorCode(event.error),
      line: event.lineno || undefined, column: event.colno || undefined,
    }, event.error,
      runtimeFrame(event.filename, event.lineno, event.colno));
  });
  window.addEventListener("unhandledrejection", event => {
    recordWebException({ operation: "unhandledrejection", code: runtimeErrorCode(event.reason) }, event.reason);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      void flush();
      void flushWebCentralLogs();
    }
  });
  window.addEventListener("online", () => void flushWebCentralLogs());
  recordWebLog("action", { operation: "app.open" });
}

function requestIdFromResponse(response: unknown) {
  if (!(response instanceof Response)) return undefined;
  const id = response.headers.get(runtimeRequestIdHeader);
  return id && runtimeRequestIdPattern.test(id) ? id : undefined;
}

export const runtimeLogLink: TRPCLink<AppRouter> =
  () => ({ op, next }) =>
    observable(observer => {
      const started = performance.now();
      const endSessionChange = op.path === "auth.login" || op.path === "auth.logout" ? beginWebLogSessionChange() : undefined;
      const session = captureWebLogSession();
      const subscription = next(op).subscribe({
        next(value) {
          if (op.type === "mutation") {
            recordWebLog("action", {
              operation: op.path, status: 200, durationMs: performance.now() - started,
              requestId: requestIdFromResponse(value.context?.response),
            }, session);
          }
          observer.next(value);
        },
        error(error) {
          if (op.signal?.aborted) {
            observer.error(error);
            return;
          }
          const status = error instanceof TRPCClientError && typeof error.data?.httpStatus === "number"
            ? error.data.httpStatus
            : undefined;
          const details = {
            operation: op.path, status, durationMs: performance.now() - started,
            requestId: requestIdFromResponse(error.meta?.response),
          };
          if (op.type === "mutation" || status === 401 || status === 403 || (status ?? 0) >= 500) recordWebLog("action", details, session);
          if (status === undefined || status >= 500) {
            recordWebException({
              ...details,
              code: status === undefined ? "RPC_TRANSPORT_ERROR" : "RPC_SERVER_ERROR",
            }, error, undefined, session);
          }
          observer.error(error);
        },
        complete: () => observer.complete(),
      });
      return () => {
        subscription.unsubscribe();
        endSessionChange?.();
      };
    });

export async function uploadWithRuntimeLog(url: string, init: RequestInit) {
  const started = performance.now();
  const session = captureWebLogSession();
  let status: number | undefined;
  let requestId: string | undefined;
  let failure: unknown;
  try {
    const response = await fetch(url, init);
    status = response.status;
    requestId = requestIdFromResponse(response);
    return response;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (!init.signal?.aborted) {
      const details = { operation: "upload", status, requestId, durationMs: performance.now() - started };
      recordWebLog("action", details, session);
      if (status === undefined || status >= 500) {
        recordWebException({ ...details, code: status === undefined ? "UPLOAD_TRANSPORT_ERROR" : "UPLOAD_SERVER_ERROR" }, failure, undefined, session);
      }
    }
  }
}

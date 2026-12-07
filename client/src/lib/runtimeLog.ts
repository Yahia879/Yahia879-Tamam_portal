import { TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import type { AppRouter } from "../../../server/routers";
import {
  createRuntimeLogEntry, runtimeErrorCode,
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

export async function readBrowserRuntimeLogs(kind: LogKind): Promise<unknown[]> {
  await flush();
  const db = await openLogDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(kind).objectStore(kind).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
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

export function recordWebLog(kind: LogKind, details: LogDetails) {
  if (pending[kind].length === limit) return;
  pending[kind].push(createRuntimeLogEntry("web", kind, details));
  scheduleWrite();
}

export function installWebRuntimeLog() {
  window.addEventListener("error", event => {
    if (!(event instanceof ErrorEvent)) return;
    recordWebLog("exception", {
      operation: "window.error",
      code: runtimeErrorCode(event.error),
      line: event.lineno || undefined,
      column: event.colno || undefined,
    });
  });
  window.addEventListener("unhandledrejection", event => {
    recordWebLog("exception", { operation: "unhandledrejection", code: runtimeErrorCode(event.reason) });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
  recordWebLog("action", { operation: "app.open" });
}

export const runtimeLogLink: TRPCLink<AppRouter> =
  () => ({ op, next }) =>
    observable(observer => {
      const started = performance.now();
      const subscription = next(op).subscribe({
        next(value) {
          if (op.type === "mutation") {
            recordWebLog("action", { operation: op.path, status: 200, durationMs: performance.now() - started });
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
          const details = { operation: op.path, status, durationMs: performance.now() - started };
          if (op.type === "mutation") recordWebLog("action", details);
          if (status === undefined || status >= 500) {
            recordWebLog("exception", {
              ...details,
              code: status === undefined ? "RPC_TRANSPORT_ERROR" : "RPC_SERVER_ERROR",
            });
          }
          observer.error(error);
        },
        complete: () => observer.complete(),
      });
      return () => subscription.unsubscribe();
    });

export async function uploadWithRuntimeLog(url: string, init: RequestInit) {
  const started = performance.now();
  let status: number | undefined;
  try {
    const response = await fetch(url, init);
    status = response.status;
    return response;
  } finally {
    if (!init.signal?.aborted) {
      const details = { operation: "upload", status, durationMs: performance.now() - started };
      recordWebLog("action", details);
      if (status === undefined || status >= 500) {
        recordWebLog("exception", { ...details, code: status === undefined ? "UPLOAD_TRANSPORT_ERROR" : "UPLOAD_SERVER_ERROR" });
      }
    }
  }
}

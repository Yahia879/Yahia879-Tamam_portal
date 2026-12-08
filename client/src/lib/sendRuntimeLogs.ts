import type { RuntimeLogEntry } from "@shared/runtime-log";
import { encodeRuntimeLogBatch } from "@shared/runtime-log-batch";

const queue: RuntimeLogEntry[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let sending = false;
let retryMs = 1000;

export function newWebLogKey() {
  return globalThis.crypto?.randomUUID?.() ?? (`w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

function schedule(delay = retryMs) {
  if (!sending && timer === undefined) timer = setTimeout(() => void flushWebCentralLogs(), delay);
}

export function queueWebCentralLog(entry: RuntimeLogEntry) {
  if (queue.length >= 256) queue.shift();
  queue.push(entry);
  schedule();
}

export async function flushWebCentralLogs() {
  clearTimeout(timer);
  timer = undefined;
  if (sending || !queue.length) return;
  const { count, body } = encodeRuntimeLogBatch("web", queue);
  if (!count) {
    queue.shift();
    if (queue.length) schedule();
    return;
  }
  sending = true;
  const entries = queue.splice(0, count);
  let retry = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch("/api/runtime-logs/events", {
      method: "POST",
      credentials: "same-origin",
      signal: controller.signal,
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body,
    });
    retry = response.status === 429 || response.status >= 500;
    if (response.status === 429) retryMs = Math.max(retryMs, 30_000);
  } catch {
    retry = true;
  } finally {
    clearTimeout(timeout);
    if (retry) {
      queue.unshift(...entries);
      queue.splice(256);
      retryMs = Math.min(retryMs * 2, 60_000);
    } else {
      retryMs = 1000;
    }
    sending = false;
    if (queue.length) schedule();
  }
}

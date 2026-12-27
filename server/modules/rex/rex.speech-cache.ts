import type { RexAudioOutput } from "./rex.provider";

type Speech = { audio: string; mimeType: "audio/wav" };
const maxCacheBytes = 24 * 1024 * 1024;
const lifetime = 20 * 60_000;
const completed = new Map<string, { value: Speech; expires: number }>();
type Listener = { output?: RexAudioOutput; signal?: AbortSignal };
type Work = { controller: AbortController; listeners: Set<Listener>; chunks: string[]; result: Promise<Speech> };
const pending = new Map<string, Work>();
let bytes = 0;

function remove(key: string) {
  bytes -= completed.get(key)?.value.audio.length ?? 0;
  completed.delete(key);
}

export async function cachedRexSpeech(key: string, synthesize: (signal: AbortSignal, emit: RexAudioOutput) => Promise<Speech>, listener: Listener = {}) {
  listener.signal?.throwIfAborted();
  const hit = completed.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  if (hit) remove(key);
  let work = pending.get(key);
  if (!work || work.controller.signal.aborted) {
    const controller = new AbortController();
    const listeners = new Set<Listener>();
    const chunks: string[] = [];
    const result = Promise.resolve().then(() => synthesize(controller.signal, (audio, replace) => {
      if (controller.signal.aborted) return;
      if (replace) chunks.length = 0;
      chunks.push(audio);
      listeners.forEach(item => { if (!item.signal?.aborted) item.output?.(audio, replace); });
    })).then(value => {
      controller.signal.throwIfAborted();
      const now = Date.now();
      for (const [id, entry] of Array.from(completed)) {
        if (entry.expires > now && bytes + value.audio.length <= maxCacheBytes && completed.size < 128) break;
        remove(id);
      }
      completed.set(key, { value, expires: now + lifetime });
      bytes += value.audio.length;
      return value;
    }).finally(() => { if (pending.get(key)?.controller === controller) pending.delete(key); });
    work = { controller, listeners, chunks, result };
    pending.set(key, work);
  }
  const active = work;
  const unsubscribe = () => {
    active.listeners.delete(listener);
    if (!active.listeners.size && pending.get(key) === active) active.controller.abort();
  };
  active.listeners.add(listener);
  listener.signal?.addEventListener("abort", unsubscribe, { once: true });
  try {
    for (const chunk of active.chunks) listener.output?.(chunk);
    return await active.result;
  } finally {
    listener.signal?.removeEventListener("abort", unsubscribe);
    unsubscribe();
  }
}

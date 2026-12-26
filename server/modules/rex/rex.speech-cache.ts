type Speech = { audio: string; mimeType: "audio/wav" };
const maxCacheBytes = 24 * 1024 * 1024;
const lifetime = 20 * 60_000;
const completed = new Map<string, { value: Speech; expires: number }>();
const pending = new Map<string, Promise<Speech>>();
let bytes = 0;

function remove(key: string) {
  bytes -= completed.get(key)?.value.audio.length ?? 0;
  completed.delete(key);
}

export function cachedRexSpeech(key: string, synthesize: () => Promise<Speech>) {
  const hit = completed.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value);
  if (hit) remove(key);
  const running = pending.get(key);
  if (running) return running;
  const work = Promise.resolve().then(synthesize).then(value => {
    const now = Date.now();
    for (const [id, entry] of Array.from(completed)) {
      if (entry.expires > now && bytes + value.audio.length <= maxCacheBytes && completed.size < 128) break;
      remove(id);
    }
    completed.set(key, { value, expires: now + lifetime });
    bytes += value.audio.length;
    return value;
  }).finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

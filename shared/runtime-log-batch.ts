// The collector accepts up to 48 KiB and 32 events. Reserve transport headroom.
const maxBatchBytes = 44 * 1024;
const maxBatchEntries = 32;

export function logJsonByteLength(json: string) {
  if (!/[^\x00-\x7f]/.test(json)) return json.length;

  let bytes = 0;
  for (let index = 0; index < json.length; index++) {
    const codePoint = json.codePointAt(index)!;
    if (codePoint > 0xffff) {
      bytes += 4;
      index++;
    } else if (codePoint >= 0x800) {
      bytes += 3;
    } else {
      bytes += codePoint >= 0x80 ? 2 : 1;
    }
  }
  return bytes;
}

export function encodeRuntimeLogBatch(source: "web" | "mobile", queue: readonly object[]) {
  const prefix = '{"source":"' + source + '","entries":[';
  let bytes = prefix.length + 2;
  const rows: string[] = [];
  for (const entry of queue.slice(0, maxBatchEntries)) {
    const json = JSON.stringify(entry);
    const size = logJsonByteLength(json) + (rows.length ? 1 : 0);
    if (bytes + size > maxBatchBytes) break;
    rows.push(json);
    bytes += size;
  }
  return { count: rows.length, body: prefix + rows.join(",") + "]}" };
}

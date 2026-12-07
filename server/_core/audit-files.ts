import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

export function runtimeLogDirectory() {
  return resolve(process.env.MANARA_RUNTIME_LOG_DIR || "logs/runtime");
}

export async function appendAuditFile(
  directory: string, kind: "action" | "exception" | "changes", entries: readonly unknown[], maxFileBytes = 4 * 1024 * 1024,
) {
  if (!entries.length) return;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, kind + ".jsonl");
  const content = entries.map(entry => JSON.stringify(entry)).join("\n") + "\n";
  try {
    const size = (await stat(file)).size;
    if (size + Buffer.byteLength(content) > maxFileBytes) await rename(file, file + ".previous");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await appendFile(file, content, { encoding: "utf8", mode: 0o600 });
}

import { open } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { LogKind, RuntimeLogEntry } from "../../shared/runtime-log";
import {
  paginateRuntimeLogs, runtimeLogEntrySchema, type RuntimeLogListInput,
} from "../../shared/runtime-log-view";
import { runtimeLogDirectory } from "./runtime-log";

const maxReadBytes = 4 * 1024 * 1024;

async function readLogFile(directory: string, filename: string, kind: LogKind): Promise<RuntimeLogEntry[]> {
  const file = await open(join(directory, filename), "r").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!file) return [];

  try {
    const { size } = await file.stat();
    if (!size) return [];
    // Reading a fixed range keeps the request bounded even as the writer appends.
    const stream = file.createReadStream({
      start: Math.max(0, size - maxReadBytes),
      end: size - 1,
      encoding: "utf8",
      autoClose: false,
    });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    const entries: RuntimeLogEntry[] = [];
    try {
      for await (const line of lines) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          // A snapshot may begin or end in the middle of an entry.
          continue;
        }
        const entry = runtimeLogEntrySchema.safeParse(parsed);
        if (entry.success && entry.data.kind === kind) {
          entries.push(entry.data);
        }
      }
    } finally {
      lines.close();
      stream.destroy();
    }
    return entries;
  } finally {
    await file.close();
  }
}

export async function readRetainedRuntimeLogs(kind: LogKind, directory = runtimeLogDirectory()) {
  const files = [kind + ".jsonl", kind + ".jsonl.previous"];
  if (kind === "exception") files.push("fatal-exception.jsonl");
  const entries = await Promise.all(files.map(file => readLogFile(directory, file, kind)));
  return entries.flat();
}

export async function readServerRuntimeLogPage(input: RuntimeLogListInput, directory?: string) {
  return paginateRuntimeLogs(await readRetainedRuntimeLogs(input.kind, directory), input);
}

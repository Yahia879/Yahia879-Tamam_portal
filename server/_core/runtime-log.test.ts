import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServerRuntimeLogger } from "./runtime-log";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "manara-runtime-log-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function readEntries(filename: string) {
  const content = await readFile(join(directory, filename), "utf8");
  return content.trim().split("\n").map(line => JSON.parse(line));
}

it("persists actions and exceptions separately using only the diagnostic fields", async () => {
  const record = createServerRuntimeLogger(directory);
  const input = {
    operation: "auth.login",
    status: 200,
    durationMs: 1.234,
    userId: 27,
    password: "never record this",
  };
  record("action", input);
  record("exception", { operation: "reports.export", code: "INTERNAL_SERVER_ERROR", status: 500 });

  await vi.waitFor(async () => {
    expect(await readEntries("action.jsonl")).toEqual([{
      source: "backend", kind: "action", timestamp: expect.any(Number),
      operation: "auth.login", status: 200, durationMs: 1.23, userId: 27,
    }]);
    expect(await readEntries("exception.jsonl")).toEqual([{
      source: "backend", kind: "exception", timestamp: expect.any(Number),
      operation: "reports.export", status: 500, code: "INTERNAL_SERVER_ERROR",
    }]);
  });
});

it("retains one previous file when the current action log reaches its size limit", async () => {
  const record = createServerRuntimeLogger(directory, 160);
  for (const [index, operation] of ["first", "second", "third"].entries()) {
    record("action", { operation });
    await vi.waitFor(async () => {
      expect(await readEntries("action.jsonl")).toMatchObject([{ operation }]);
      if (index > 0) {
        const entries = await readEntries("action.jsonl.previous");
        expect(entries[0].operation).toBe(index === 1 ? "first" : "second");
      }
    });
  }
});

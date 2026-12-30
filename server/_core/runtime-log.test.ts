import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { classifyRuntimeHttpException, createServerRuntimeLogger } from "./runtime-log";
import type { Response } from "express";
import { paginateRuntimeLogs } from "../../shared/runtime-log-view";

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
      failureContext: { service: "reports", stage: "generation" },
    }]);
  });
});

it("keeps central file copies for every source when database persistence fails", async () => {
  const persist = vi.fn().mockRejectedValue(new Error("database temporarily unavailable"));
  const record = createServerRuntimeLogger(directory, undefined, persist);
  record("action", { operation: "route./", eventKey: "web-fixture-event" }, "web", 100);
  record("exception", { operation: "native.error", eventKey: "mobile-fixture-event" }, "mobile", 200);

  await vi.waitFor(async () => {
    expect(persist).toHaveBeenCalledWith([
      expect.objectContaining({ source: "web", eventKey: "web-fixture-event", timestamp: 100 }),
      expect.objectContaining({ source: "mobile", eventKey: "mobile-fixture-event", timestamp: 200 }),
    ]);
    expect(await readEntries("action.jsonl")).toMatchObject([{ source: "web", timestamp: 100 }]);
    expect(await readEntries("exception.jsonl")).toMatchObject([{ source: "mobile", timestamp: 200 }]);
  });
});

it("retains the catch location for I/O errors without JavaScript frames", () => {
  const error = Object.assign(new Error("private file path"), { code: "ENOTDIR" });
  error.stack = "Error: private file path";
  const res = { locals: {} } as Response;

  classifyRuntimeHttpException(res, "UPLOAD_STORAGE_FAILED", error);

  expect(res.locals.runtimeDiagnostic).toMatchObject({
    errorType: "Error",
    systemCode: "ENOTDIR",
    stack: expect.arrayContaining([expect.objectContaining({ file: expect.stringContaining("runtime-log.test") })]),
  });
  expect(JSON.stringify(res.locals.runtimeDiagnostic)).not.toContain("private file path");
});

it("filters legacy file-backed logs by the request ID", () => {
  const requestId = randomUUID();
  const events = [
    { operation: "reports.export", status: 500, source: "backend", kind: "exception", timestamp: Date.now(), requestId },
    { operation: "reports.export", status: 500, source: "backend", kind: "exception", timestamp: Date.now() },
  ] as const;
  const result = paginateRuntimeLogs([...events], {
    source: "all", kind: "exception", period: "all", page: 1, search: requestId,
  });
  expect(result.entries).toEqual([events[0]]);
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

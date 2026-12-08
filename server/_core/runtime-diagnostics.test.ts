import { expect, it } from "vitest";
import { encodeRuntimeLogBatch, logJsonByteLength } from "../../shared/runtime-log-batch";
import {
  browserRuntimeEnvironment, captureRuntimeDiagnostics, cleanRuntimeDiagnostics, installRuntimeStackLimit, runtimeFrame,
} from "../../shared/runtime-diagnostics";

it("keeps useful stack locations and a database code, without messages or absolute paths", () => {
  const cause = Object.assign(new TypeError("password=super-secret"), { code: "ER_DATA_TOO_LONG" });
  cause.stack = [
    "TypeError: password=super-secret",
    "    at save (C:\\Users\\private-user\\project\\server\\routers\\categories.ts:87:9)",
    "    at click (https://private.example/assets/index-ab12.js?token=hidden:195:21)",
    "    at processTicksAndRejections (node:internal/process/task_queues:105:5)",
  ].join("\n");
  const event = captureRuntimeDiagnostics(new Error("wrapper secret", { cause }));
  expect(event).toMatchObject({
    errorType: "TypeError",
    systemCode: "ER_DATA_TOO_LONG",
    stack: [
      { file: "server/routers/categories.ts", line: 87, column: 9, functionName: "save" },
      { file: "assets/index-ab12.js", line: 195, column: 21, functionName: "click" },
      { file: "node:internal/process/task_queues", line: 105, column: 5 },
    ],
  });
  expect(JSON.stringify(event)).not.toMatch(/super-secret|wrapper secret|private-user|private\.example|token=hidden/);
});

it("uses a browser error location when the Error object is unavailable", () => {
  const fallback = runtimeFrame("https://private.test/assets/main-123.js?key=private", 33, 2);
  expect(captureRuntimeDiagnostics(undefined, undefined, fallback)).toMatchObject({
    stack: [{ file: "assets/main-123.js", line: 33, column: 2 }],
  });
});

it("accepts only bounded technical fields and normalizes native Hermes frames", () => {
  const error = new Error("opaque native error");
  error.stack = "Error: opaque native error\n    at render (address at index.android.bundle:1:1139)";
  expect(captureRuntimeDiagnostics(error, { os: "Android", deviceModel: "Pixel 9", memoryGB: 8 }))
    .toMatchObject({
      environment: { os: "Android", deviceModel: "Pixel 9", memoryGB: 8 },
      stack: [{ file: "index.android.bundle", line: 1, column: 1139 }],
    });

  const clean = cleanRuntimeDiagnostics({
    environment: { deviceModel: "someone@example.com", serialNumber: "private", cpuCores: 4096 },
    stack: Array.from({ length: 64 }, () => ({ file: "https://example.test/assets/app.js", line: 4 })),
    unknown: "private",
  });
  expect(clean?.environment).toBeUndefined();
  expect(clean?.stack).toHaveLength(32);
  expect(JSON.stringify(clean)).not.toMatch(/someone|serialNumber|private/);
});

it("captures a real V8 stack beyond ten frames and retains 32 valid frames in both code paths", () => {
  const errorConstructor = Error as ErrorConstructor & { stackTraceLimit: number };
  const previous = errorConstructor.stackTraceLimit;
  function recurse(remaining: number): Error {
    return remaining > 0 ? recurse(remaining - 1) : new Error("private");
  }

  try {
    errorConstructor.stackTraceLimit = 10;
    installRuntimeStackLimit();
    expect(captureRuntimeDiagnostics(recurse(45))?.stack).toHaveLength(32);
    expect(JSON.stringify(captureRuntimeDiagnostics(recurse(45)))).not.toContain("private");
  } finally {
    errorConstructor.stackTraceLimit = previous;
  }

  const stack = Array.from({ length: 32 }, (_, index) => ({ file: "dist/index.js", line: index + 1 }));
  expect(cleanRuntimeDiagnostics({ stack: [{ file: "invalid", line: 1 }, ...stack] })?.stack).toEqual(stack);
});

it.each(["web", "mobile"] as const)("keeps deep %s exception bursts under the collector body limit", source => {
  const frame = { file: "server/" + "a".repeat(97) + ".ts", line: 2_147_483_647, column: 2_147_483_647, functionName: "f".repeat(64) };
  const diagnostic = { stack: Array.from({ length: 32 }, () => frame) };
  const entries = Array.from({ length: 32 }, (_, index) => ({
    kind: "exception", eventKey: String(index), operation: "qa", diagnostic, note: "عربي 😀",
  }));
  const batches: string[] = [];
  for (let offset = 0; offset < entries.length;) {
    const { count, body } = encodeRuntimeLogBatch(source, entries.slice(offset));
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(entries.length);
    expect(logJsonByteLength(body)).toBe(Buffer.byteLength(body));
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(44 * 1024);
    batches.push(body);
    offset += count;
  }
  expect(batches.flatMap(body => JSON.parse(body).entries)).toEqual(entries);
});

it("recognizes browser, operating system and only a reported model", () => {
  const reduced = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/144.0.0.0 Mobile Safari/537.36";
  expect(browserRuntimeEnvironment(reduced)).toMatchObject({
    os: "Android", osVersion: "10", browser: "Chrome", browserVersion: "144.0.0.0", deviceType: "Phone",
  });
  expect(browserRuntimeEnvironment(reduced)?.deviceModel).toBeUndefined();
  expect(browserRuntimeEnvironment(reduced.replace("; K)", "; Pixel 9 Build/X)"))?.deviceModel).toBe("Pixel 9");
});

import { expect, it } from "vitest";
import {
  browserRuntimeEnvironment, captureRuntimeDiagnostics, cleanRuntimeDiagnostics, runtimeFrame,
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
    stack: Array.from({ length: 20 }, () => ({ file: "https://example.test/assets/app.js", line: 4 })),
    unknown: "private",
  });
  expect(clean?.environment).toBeUndefined();
  expect(clean?.stack).toHaveLength(8);
  expect(JSON.stringify(clean)).not.toMatch(/someone|serialNumber|private/);
});

it("recognizes browser, operating system and only a reported model", () => {
  const reduced = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/144.0.0.0 Mobile Safari/537.36";
  expect(browserRuntimeEnvironment(reduced)).toMatchObject({
    os: "Android", osVersion: "10", browser: "Chrome", browserVersion: "144.0.0.0", deviceType: "Phone",
  });
  expect(browserRuntimeEnvironment(reduced)?.deviceModel).toBeUndefined();
  expect(browserRuntimeEnvironment(reduced.replace("; K)", "; Pixel 9 Build/X)"))?.deviceModel).toBe("Pixel 9");
});

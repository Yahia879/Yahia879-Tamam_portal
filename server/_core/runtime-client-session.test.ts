import { afterEach, expect, it, vi } from "vitest";
import { beginWebLogSessionChange, captureWebLogSession, flushWebCentralLogs, queueWebCentralLog } from "../../client/src/lib/sendRuntimeLogs";
import { createRuntimeLogEntry } from "../../shared/runtime-log";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("sends queued events after a login or logout without attaching a different account", async () => {
  vi.useFakeTimers();
  const requests: { credentials?: RequestCredentials; operations: string[] }[] = [];
  const send = vi.fn(async (_url: string, options: RequestInit) => {
    requests.push({
      credentials: options.credentials,
      operations: JSON.parse(String(options.body)).entries.map((entry: { operation: string }) => entry.operation),
    });
    return new Response(null, { status: requests.length === 1 ? 503 : 202 });
  });
  vi.stubGlobal("fetch", send);

  const queue = (operation: string, session = captureWebLogSession()) =>
    queueWebCentralLog(createRuntimeLogEntry("web", "action", { operation }), session);

  const priorSession = captureWebLogSession();
  queue("prior.before");
  await flushWebCentralLogs();
  const end = beginWebLogSessionChange();
  queue("auth.login");
  end();
  queue("prior.inflight", priorSession);
  queue("current.action");
  await flushWebCentralLogs();
  await flushWebCentralLogs();

  expect(requests).toEqual([
    { credentials: "same-origin", operations: ["prior.before"] },
    { credentials: "omit", operations: ["prior.before", "auth.login", "prior.inflight"] },
    { credentials: "same-origin", operations: ["current.action"] },
  ]);
});

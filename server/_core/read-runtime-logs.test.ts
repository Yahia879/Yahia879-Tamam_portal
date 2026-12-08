import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import type { TrpcContext } from "./context";
import { readServerRuntimeLogPage } from "./read-runtime-logs";
import { runtimeLogsRouter } from "../routers/runtimeLogs";
import type { RuntimeLogEntry } from "../../shared/runtime-log";

import { RUNTIME_LOG_PERMISSION } from "../../shared/runtimeLogPermission";
import { hasRouteAccess } from "../../client/src/lib/routePermissions";

const grants = vi.hoisted(() => ({
  role: "super_admin",
  selected: null as string[] | null,
  persisted: [] as string[],
  overrides: [] as { permissionId: string; granted: boolean }[],
}));

vi.mock("../db", () => ({ getDb: async () => ({
  select: () => {
    let table: string;
    const query = {
      from: (value: Parameters<typeof getTableName>[0]) => { table = getTableName(value); return query; },
      where: () => query,
      leftJoin: () => query,
      limit: () => query,
      then: (resolve: (value: unknown[]) => unknown) => {
        const rows = {
          users: [{ role: grants.role }],
          roles: [{ id: grants.role, description: grants.selected === null ? null : JSON.stringify(grants.selected), isActive: true }],
          permissions: [{ id: RUNTIME_LOG_PERMISSION.id }],
          role_permissions: grants.persisted.map(permissionId => ({ roleId: grants.role, permissionId })),
          user_permissions: grants.overrides,
        };
        return Promise.resolve(Reflect.get(rows, table) ?? []).then(resolve);
      },
    };
    return query;
  },
}) }));

let directory: string;
const baseTime = Date.now();
const sample: RuntimeLogEntry = { operation: "auth.login", kind: "action", source: "backend", timestamp: baseTime };
const all = { kind: "action", period: "all", search: "", page: 1 } as const;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "manara-runtime-view-"));
  vi.stubEnv("MANARA_RUNTIME_LOG_DIR", directory);
  Object.assign(grants, { role: "super_admin", selected: null, persisted: [], overrides: [] });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

it("filters and paginates current and rotated actions without returning other fields", async () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({
    ...sample, timestamp: baseTime + index, status: 200, userId: 72, privateData: "not for display",
  }));
  await writeFile(join(directory, "action.jsonl.previous"), rows.slice(0, 15).map(row => JSON.stringify(row)).join("\n"));
  await writeFile(join(directory, "action.jsonl"), [
    ...rows.slice(15).map(row => JSON.stringify(row)),
    JSON.stringify({ ...sample, timestamp: baseTime - 86_400_000 * 8 }),
    JSON.stringify({ ...sample, source: "mobile" }),
    '{"incomplete":',
  ].join("\n"));

  const first = await readServerRuntimeLogPage({ ...all, search: "72", period: "week" });
  expect(first.total).toBe(30);
  expect(first.pageCount).toBe(2);
  expect(first.entries).toHaveLength(25);
  expect(first.entries[0]).toMatchObject({ timestamp: baseTime + 29, userId: 72, status: 200 });
  expect(first.entries[0]).not.toHaveProperty("privateData");

  const second = await readServerRuntimeLogPage({ ...all, search: "72", page: 3 });
  expect(second.page).toBe(2);
  expect(second.entries.map(row => row.timestamp)).toEqual(rows.slice(0, 5).map(row => row.timestamp).reverse());
});

it("includes fatal exceptions and tolerates missing files", async () => {
  expect(await readServerRuntimeLogPage({ ...all, kind: "exception" })).toMatchObject({ entries: [], total: 0 });
  await writeFile(join(directory, "fatal-exception.jsonl"), JSON.stringify({
    ...sample, kind: "exception", operation: "uncaughtException", fatal: true,
  }));
  const page = await readServerRuntimeLogPage({ ...all, kind: "exception" });
  expect(page.entries).toHaveLength(1);
  expect(page.entries[0]).toMatchObject({ fatal: true, operation: "uncaughtException" });
});

it("combines an exact account, source, service, status class and request ID for file-backed logs", async () => {
  const requestId = "7927c312-237a-4423-aa01-5f39c8b49f2a";
  const row = { ...sample, operation: "categories.createCategory", status: 500, userId: 4, requestId };
  const rows = [
    row, { ...row, userId: 44 }, { ...row, status: 403 }, { ...row, operation: "auth.login" },
    { ...row, requestId: undefined }, { ...row, source: "mobile" },
  ];
  await writeFile(join(directory, "action.jsonl"), rows.map(entry => JSON.stringify(entry)).join("\n"));

  const page = await readServerRuntimeLogPage({
    ...all, source: "backend", userId: 4, statusClass: "5xx", service: "categories", requestId: requestId.toUpperCase(),
  });
  expect(page.total).toBe(1);
  expect(page.entries[0]).toMatchObject(row);
});

function caller(role?: string) {
  if (role) grants.role = role;
  return runtimeLogsRouter.createCaller({
    req: {} as TrpcContext["req"],
    res: { setHeader: vi.fn() } as unknown as TrpcContext["res"],
    user: role ? { id: 1, role } as TrpcContext["user"] : null,
  });
}

it("requires authentication and preserves default administrator access", async () => {
  await expect(caller().list(all)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(caller("service_requester").list(all)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(caller("project_manager").list(all)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(caller("system_admin").list(all)).resolves.toMatchObject({ total: 0 });
  await expect(caller("super_admin").list(all)).resolves.toMatchObject({ total: 0 });

  const history = { action: "all", table: "", period: "all", search: "", page: 1 } as const;
  await expect(caller().history(history)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(caller("project_manager").history(history)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(caller("super_admin").history(history)).resolves.toMatchObject({ total: 0 });
  await expect(caller("project_manager").exceptionSummary()).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("uses explicit role selections and direct overrides for all log views", async () => {
  const permissionId = RUNTIME_LOG_PERMISSION.id;
  const custom = caller("custom_role_test");
  const history = { action: "all", table: "", period: "all", search: "", page: 1 } as const;

  grants.selected = ["*"];
  await expect(custom.list(all)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(hasRouteAccess("/runtime-logs", grants.role, ["*"], true)).toBe(false);

  grants.selected = [permissionId];
  await expect(custom.list(all)).resolves.toMatchObject({ total: 0 });
  await expect(custom.history(history)).resolves.toMatchObject({ total: 0 });
  await expect(custom.exceptionSummary()).resolves.toMatchObject({ state: "unavailable" });
  expect(hasRouteAccess("/runtime-logs/", grants.role, [permissionId], true)).toBe(true);

  grants.overrides = [{ permissionId, granted: false }];
  await expect(custom.list(all)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(custom.history(history)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(custom.exceptionSummary()).rejects.toMatchObject({ code: "FORBIDDEN" });

  grants.selected = [];
  grants.persisted = [permissionId];
  grants.overrides = [];
  await expect(caller("system_admin").list(all)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(hasRouteAccess("/runtime-logs", "system_admin", ["*"], false)).toBe(false);

  grants.persisted = [];
  grants.overrides = [{ permissionId, granted: true }];
  await expect(caller("board_chairman").list(all)).resolves.toMatchObject({ total: 0 });
});

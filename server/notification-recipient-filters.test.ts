import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { notificationsRouter } from "./routers/notifications";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  queries: [] as { sql: string; params: unknown[] }[],
  targets: [] as unknown[][],
}));

vi.mock("./permissions", () => ({ calculateUserPermissions: async () => state.permissions }));
vi.mock("./_core/runtime-log", () => ({ recordServerLog: vi.fn(), recordHandledException: vi.fn() }));
vi.mock("./db", async () => {
  // Let Drizzle build the actual MySQL query. Only the driver response is stubbed.
  const { drizzle } = await import("drizzle-orm/mysql2");
  const db = drizzle({
    query: async ({ sql }: { sql: string }, params: unknown[]) => {
      state.queries.push({ sql, params });
      return [sql.includes("from `users`") ? state.targets : [], []];
    },
  } as unknown as Parameters<typeof drizzle>[0]);
  return { getDb: async () => db };
});

const beneficiaryPermission = "notification_center.direct_send_beneficiary";
const staffPermission = "notification_center.direct_send_staff";

function caller(role = "projects_office") {
  return notificationsRouter.createCaller({ user: { id: 19, role }, req: {}, res: {} } as TrpcContext);
}

function lastQuery() {
  const query = state.queries.at(-1);
  if (!query) throw new Error("No database query was executed");
  return query;
}

beforeEach(() => {
  state.permissions = [beneficiaryPermission];
  state.queries = [];
  state.targets = [];
});

describe("direct notification beneficiary filters", () => {
  it("keeps the unfiltered account list and uses opposite Mawasim membership checks for the two groups", async () => {
    await caller().getBeneficiaryRecipients();
    expect(lastQuery().sql).not.toContain("mawasim_requests");
    expect(lastQuery().params).toEqual(["service_requester"]);

    await caller().getBeneficiaryRecipients({ type: "mawasim" });
    const { sql: mawasimSql } = lastQuery();
    expect(mawasimSql).toContain("exists (select `mawasim_requests`.`id`");
    expect(mawasimSql).toContain("`mawasim_requests`.`applicantId` = `users`.`id`");
    expect(mawasimSql).toContain("`mawasim_requests`.`applicantId` is null");
    expect(mawasimSql).toContain("`mawasim_requests`.`submittedBy` = `users`.`id`");
    expect(mawasimSql).toContain("`mosques`.`registeredBy` = `users`.`id`");
    expect(mawasimSql).toContain("`users`.`deletedAt` is null");

    await caller().getBeneficiaryRecipients({ type: "tamam_only" });
    expect(lastQuery().sql).toContain("not exists (select `mawasim_requests`.`id`");
  });

  it("binds the selected program and rejects invalid filters", async () => {
    await caller().getBeneficiaryRecipients({ type: "program", programId: "custom_123" });
    const { sql, params } = lastQuery();
    expect(sql).toContain("`mosque_requests`.`userId` = `users`.`id`");
    expect(sql).toContain("`mosque_requests`.`programType` = ?");
    expect(params).toEqual(["service_requester", "custom_123"]);
    await expect(caller().getBeneficiaryRecipients({ type: "program", programId: " " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller().getBeneficiaryRecipients({ type: "project", projectId: -1 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("enforces beneficiary and project permissions and limits project managers to their projects", async () => {
    state.permissions = [staffPermission, "projects.view"];
    await expect(caller().getBeneficiaryRecipients({ type: "mawasim" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().getBeneficiaryRecipientProjects()).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.permissions = [beneficiaryPermission];
    await expect(caller().getBeneficiaryRecipientProjects()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller().getBeneficiaryRecipients({ type: "project", projectId: 23 })).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.permissions.push("projects.view");
    await caller("project_manager").getBeneficiaryRecipientProjects();
    expect(lastQuery().sql).toContain("where `projects`.`managerId` = ?");
    expect(lastQuery().params).toEqual([19]);

    await caller("project_manager").getBeneficiaryRecipients({ type: "project", projectId: 23 });
    expect(lastQuery().sql).toContain("`projects`.`managerId` = ?");
    expect(lastQuery().sql).toContain("`mosque_requests`.`userId` = `users`.`id`");
    expect(lastQuery().sql).toContain("`mosques`.`registeredBy` = `users`.`id`");
    expect(lastQuery().params).toEqual(["service_requester", 19, 23]);
  });

  it("rejects the whole send when any selected ID falls outside the submitted audience", async () => {
    state.targets = [[7, "Beneficiary", "beneficiary@example.test", null, "service_requester"]];
    await expect(caller().sendCustomNotification({
      recipientIds: [7, 8],
      beneficiaryAudience: { type: "mawasim" },
      message: "Test message",
      channels: { in_app: true },
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });

    expect(lastQuery().sql).toContain("exists (select `mawasim_requests`.`id`");
    expect(lastQuery().params).toEqual([7, 8, "service_requester"]);
    expect(state.queries.every(query => !query.sql.startsWith("insert"))).toBe(true);
  });

  it("queues one in-app notification for a selected beneficiary even when their ID is repeated", async () => {
    state.targets = [[7, "Beneficiary", "beneficiary@example.test", null, "service_requester"]];
    const { jobId, totalRecipients } = await caller().sendCustomNotification({
      recipientId: 7,
      recipientIds: [7],
      beneficiaryAudience: { type: "program", programId: "bunyan" },
      message: "Test message",
      channels: { in_app: true },
    });
    expect(totalRecipients).toBe(1);
    await vi.waitFor(async () => {
      expect(await caller().getNotificationJobStatus({ jobId })).toMatchObject({
        status: "completed",
        processedCount: 1,
        successCount: 1,
      });
    });
    const inserts = state.queries.filter(query => query.sql.startsWith("insert into `notifications`"));
    expect(inserts).toHaveLength(1);
    expect(inserts[0].params).toContain(7);
  });
});

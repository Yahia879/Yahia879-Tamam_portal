import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mawasimRequests, mawasimSeasons } from "../../../drizzle/mawasim";
import { notifications, users } from "../../../drizzle/schema";
import {
  defaultSeasonalSettings,
  seasonalServices,
  type SeasonalWorkOrder,
} from "../../../shared/mawasim";
import { MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE } from "../../../shared/mawasimAssignments";
import type { TrpcContext } from "../../_core/context";
import { getDb } from "../../db";
import { mawasimRouter } from "../../routers/mawasim";

const grants = vi.hoisted(() => new Map<number, string[]>());
vi.mock("../../permissions", () => ({
  checkPermission: async (id: number, permission: string) =>
    grants.get(id)?.includes(permission) ?? false,
}));
vi.mock("../../routers/notifications", () => ({
  createNotification: vi.fn(),
  notifyDisbursementOrderCreation: vi.fn(),
  sendEmailNotification: vi.fn(),
}));
vi.mock("../../_core/runtime-log", async importOriginal => ({
  ...(await importOriginal<typeof import("../../_core/runtime-log")>()),
  recordServerLog: vi.fn(),
}));

const fixtureUrl = process.env.MAWASIM_INTEGRATION_DB_URL;

describe.skipIf(!fixtureUrl)("Mawasim grouped assignments in MariaDB", () => {
  let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
  const userIds: number[] = [];
  const seasonIds: number[] = [];
  const requestIds: number[] = [];
  const actor = (id: number) =>
    mawasimRouter.createCaller({
      user: { id, role: "field_team", status: "active", deletedAt: null },
      req: { headers: {} },
      res: {},
    } as TrpcContext);

  beforeAll(async () => {
    const target = new URL(fixtureUrl!);
    if (
      target.hostname !== "127.0.0.1" ||
      target.port !== "33316" ||
      target.pathname !== "/tamam_mawasim_fixture"
    ) {
      throw new Error(
        "MAWASIM_INTEGRATION_DB_URL must target the disposable loopback fixture."
      );
    }
    vi.stubEnv("DATABASE_URL", fixtureUrl);
    db = (await getDb())!;
  });

  afterAll(async () => {
    if (db) {
      if (userIds.length)
        await db
          .delete(notifications)
          .where(
            and(
              inArray(notifications.userId, userIds),
              eq(
                notifications.relatedType,
                MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE
              )
            )
          );
      if (requestIds.length)
        await db
          .delete(mawasimRequests)
          .where(inArray(mawasimRequests.id, requestIds));
      if (seasonIds.length)
        await db
          .delete(mawasimSeasons)
          .where(inArray(mawasimSeasons.id, seasonIds));
      if (userIds.length)
        await db.delete(users).where(inArray(users.id, userIds));
    }
    vi.unstubAllEnvs();
  });

  async function staff(name: string) {
    const [row] = await db.insert(users).values({
      name,
      email: `${name}-${crypto.randomUUID()}@example.test`,
      role: "field_team",
      status: "active",
    });
    userIds.push(Number(row.insertId));
    return Number(row.insertId);
  }

  it("locks and scopes grouped assignments, schedules as the assignee, and reconciles partial closure", async () => {
    const manager = await staff("manager");
    const dispatcher = await staff("dispatcher");
    const employee = await staff("employee");
    const coworker = await staff("coworker");
    grants.set(manager, [
      "mawasim.view_assigned",
      "mawasim.schedule_execution",
    ]);
    grants.set(dispatcher, [
      "mawasim.view",
      "mawasim.schedule_execution",
      "mawasim.issue_closing_order",
    ]);

    const settings = defaultSeasonalSettings();
    settings.services.carpet = {
      enabled: true,
      capacity: 600000,
      perMosqueLimit: 600000,
      budgetHalalas: 0,
      unitPriceHalalas: 100,
    };
    settings.services.water = {
      enabled: true,
      capacity: 100,
      perMosqueLimit: 100,
      budgetHalalas: 0,
      unitPriceHalalas: 100,
    };
    for (const [title, managerId] of [
      ["Fixture A", manager],
      ["Fixture B", dispatcher],
    ] as const) {
      const [season] = await db
        .insert(mawasimSeasons)
        .values({ title, managerId, hijriYear: 1448, settings });
      seasonIds.push(Number(season.insertId));
    }
    const [seasonA, seasonB] = seasonIds;
    const scheduledFor = "2027-01-12";
    const order = (
      id: string,
      service: "carpet" | "water"
    ): SeasonalWorkOrder => ({
      id,
      orderNumber: id,
      status: "scheduled",
      services: [service],
      extraServiceIds: [],
      timeSlot: "morning_early",
      scheduledFor,
      assignedTo: coworker,
      createdAt: new Date().toISOString(),
    });
    for (const [seasonId, mosqueName, quantity, orders] of [
      [
        seasonA,
        "Fixture Mosque A",
        { carpet: 214400, water: 20 },
        [order("carpet-a", "carpet"), order("water-a", "water")],
      ],
      [
        seasonB,
        "Fixture Mosque B",
        { carpet: 500000 },
        [],
      ],
    ] as const) {
      const [row] = await db.insert(mawasimRequests).values({
        seasonId,
        mosqueName,
        status: orders.length ? "scheduled" : "approved",
        assignedTo: orders.length ? coworker : null,
        scheduledFor: orders.length ? scheduledFor : null,
        approved: quantity,
        requested: quantity,
        contact: { name: "Fixture", phone: "0500000000" },
        snapshot: {
          city: "Fixture",
          district: "Fixture",
          address: "Fixture",
          worshippers: 100,
        },
        workOrders: [...orders],
      });
      requestIds.push(Number(row.insertId));
    }
    const [requestA, requestB] = requestIds;
    const prepared = await actor(dispatcher).createWorkOrder({
      seasonId: seasonB,
      requestId: requestB,
      services: ["carpet"],
      scheduleLater: true,
    });
    expect(prepared.workOrder).toMatchObject({
      status: "awaiting_schedule",
      scheduledFor: null,
      assignedTo: null,
    });
    const first = {
      seasonId: seasonA,
      requestId: requestA,
      workOrderId: "carpet-a",
    };
    const orders = [
      first,
      { seasonId: seasonB, requestId: requestB, workOrderId: prepared.workOrder.id },
    ];
    const input = { employeeId: employee, orders };
    await expect(
      actor(employee).assignmentOptions({ search: "" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(manager).assignWorkOrders(input)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      actor(dispatcher).assignWorkOrders({ ...input, orders: [first, first] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      (
        await actor(manager).assignmentOptions({
          search: "carpet",
          service: "carpet",
        })
      ).orders
    ).toMatchObject([{ requestId: requestA, workOrderId: "carpet-a" }]);

    const results = await Promise.allSettled([
      actor(dispatcher).assignWorkOrders(input),
      actor(dispatcher).assignWorkOrders(input),
    ]);
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    expect(results.find(result => result.status === "rejected")).toMatchObject({
      reason: { code: "CONFLICT" },
    });
    const assigned = await actor(employee).myWorkOrderAssignments();
    expect(assigned).toHaveLength(2);
    expect(new Set(assigned.map(item => item.order.assignment.id)).size).toBe(
      1
    );
    expect(
      assigned.every(item => item.order.status === "awaiting_schedule" && item.order.scheduledFor === null)
    ).toBe(true);
    expect(assigned[0]).not.toHaveProperty("contact");
    expect(await actor(coworker).myWorkOrderAssignments()).toEqual([]);
    const notices = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, employee),
          eq(notifications.relatedType, MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE)
        )
      );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      channel: "in_app",
      senderId: dispatcher,
    });

    const pendingRequest = await actor(dispatcher).workOrder({
      seasonId: seasonB,
      requestId: requestB,
    });
    expect(pendingRequest.request).toMatchObject({
      scheduledFor: null,
      assignedTo: null,
      status: "approved",
    });
    const closure = {
      ...first,
      items: [
        {
          id: "standard-carpet",
          kind: "standard" as const,
          service: "carpet" as const,
          label: seasonalServices.carpet.label,
          unit: seasonalServices.carpet.unit,
          approvedQuantity: 2144,
          actualQuantity: 1259,
        },
      ],
    };
    await expect(
      actor(dispatcher).closeWorkOrder(closure)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const scheduling = {
      ...first,
      assignmentId: assigned[0].order.assignment.id,
      scheduledFor: "2027-01-14",
      startTime: "10:00",
    };
    await expect(
      actor(coworker).rescheduleExecution(scheduling)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      actor(employee).rescheduleExecution({
        ...scheduling,
        assignmentId: undefined,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      actor(employee).rescheduleExecution(scheduling)
    ).resolves.toEqual({ changed: true });
    const scheduled = (await actor(employee).myWorkOrderAssignments()).find(
      item => item.workOrderId === "carpet-a"
    );
    expect(scheduled?.order).toMatchObject({
      status: "scheduled",
      scheduledFor: "2027-01-14",
      customTimeFrom: "10:00",
    });

    const closed = await actor(dispatcher).closeWorkOrder(closure);
    expect(closed.status).toBe("scheduled");
    expect(closed.execution.performed).toEqual({ carpet: 125900 });
    const staffView = await actor(dispatcher).staff({ seasonId: seasonA });
    expect(
      staffView.capacity.find(row => row.service === "carpet")
    ).toMatchObject({ approved: 214400, reserved: 125900, available: 474100 });
    expect(
      staffView.capacity.find(row => row.service === "water")
    ).toMatchObject({ reserved: 20, available: 80 });

    await expect(actor(employee).rescheduleExecution({ ...scheduling, ...orders[1] }))
      .resolves.toEqual({ changed: true });
    await actor(dispatcher).closeWorkOrder({
      ...orders[1],
      items: [{ ...closure.items[0], approvedQuantity: 5000, actualQuantity: 3000 }],
    });
    const secondSeason = await actor(dispatcher).staff({ seasonId: seasonB });
    expect(secondSeason.capacity.find(row => row.service === "carpet")).toMatchObject({
      approved: 500000, performed: 300000, reserved: 300000, available: 300000,
    });
  });
});

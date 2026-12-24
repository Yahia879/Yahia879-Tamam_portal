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
      capacity: 800000,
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
    settings.services.audio = { ...settings.services.water, capacity: 10, perMosqueLimit: 10 };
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
      service: "carpet" | "water" | "audio"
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
        { carpet: 214400, water: 20, audio: 1 },
        [
          order("carpet-a", "carpet"),
          order("water-a", "water"),
          order("audio-a", "audio"),
        ],
      ],
      [
        seasonA,
        "Fixture Mosque B",
        { carpet: 500000 },
        [],
      ],
      [
        seasonB,
        "Fixture Mosque C",
        { carpet: 1000, water: 10, audio: 1 },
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
    const [requestA, requestB, requestC] = requestIds;
    const prepared = await actor(dispatcher).createWorkOrder({
      seasonId: seasonA,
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
      { seasonId: seasonA, requestId: requestB, workOrderId: prepared.workOrder.id },
    ];
    const input = { employeeId: employee, orders };
    const other = await actor(dispatcher).createWorkOrder({
      seasonId: seasonB,
      requestId: requestC,
      services: ["carpet"],
      scheduleLater: true,
    });
    const otherReference = { seasonId: seasonB, requestId: requestC, workOrderId: other.workOrder.id };
    await expect(actor(employee).assignmentPreview({ orders })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(dispatcher).assignmentPreview({ orders: [first, otherReference] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(actor(dispatcher).assignmentPreview({ orders: [first, { ...otherReference, seasonId: seasonA }] }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    const preview = await actor(dispatcher).assignmentPreview({ orders });
    expect(preview).toMatchObject([
      { request: { id: requestA, mosqueName: "Fixture Mosque A", approved: { carpet: 214400 } }, orders: [{ id: "carpet-a" }] },
      { request: { id: requestB, mosqueName: "Fixture Mosque B", approved: { carpet: 500000 } }, orders: [{ id: prepared.workOrder.id }] },
    ]);
    expect(preview[0].orders).toHaveLength(1);
    await expect(
      actor(employee).assignmentOptions({ seasonId: seasonA })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(manager).assignmentOptions({ seasonId: seasonB })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(manager).assignWorkOrders({ ...input, orders: [{ ...first, seasonId: seasonB }, otherReference] }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(dispatcher).assignWorkOrders({ ...input, orders: [first, otherReference] }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(actor(dispatcher).assignWorkOrders({ ...input, orders: [first, { ...otherReference, seasonId: seasonA }] }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      actor(dispatcher).assignWorkOrders({ ...input, orders: [first, first] })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const sameRequest = { seasonId: seasonA, requestId: requestA, orderIds: ["water-a", "audio-a"] };
    await expect(actor(employee).mergeRequestOrders(sameRequest)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const internalMerge = await actor(dispatcher).mergeRequestOrders(sameRequest);
    await expect(actor(dispatcher).mergeRequestOrders(sameRequest)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(actor(dispatcher).assignWorkOrders({ ...input, orders: [{ ...first, workOrderId: "water-a" }, orders[1]] }))
      .rejects.toMatchObject({ code: "CONFLICT" });
    await expect(actor(dispatcher).assignmentOptions({ seasonId: seasonA, search: "water-a" })).resolves.toMatchObject({
      requests: [{ requestId: requestA, orders: [{ workOrderId: "water-a", status: "scheduled", selectable: false, grouped: true }] }],
    });
    const firstSeasonOptions = await actor(dispatcher).assignmentOptions({ seasonId: seasonA, service: "carpet" });
    expect(firstSeasonOptions.requests).toMatchObject([
      { requestId: requestB, orders: [{ workOrderId: prepared.workOrder.id, selectable: true }] },
      { requestId: requestA, orders: [{ workOrderId: "carpet-a", status: "scheduled", closed: false, selectable: true }] },
    ]);
    const otherSeasonOptions = await actor(dispatcher).assignmentOptions({ seasonId: seasonB, service: "carpet" });
    expect(otherSeasonOptions.requests).toMatchObject([{ requestId: requestC, orders: [{ workOrderId: other.workOrder.id }] }]);
    await expect(actor(dispatcher).assignmentOptions({ seasonId: seasonA })).resolves.toMatchObject({
      totalRequests: 2,
      requests: [{ requestId: requestB, orders: [expect.any(Object)] }, { requestId: requestA, orders: [expect.any(Object), expect.any(Object), expect.any(Object)] }],
    });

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
    expect(assigned.find(item => item.requestId === requestA)?.order).toMatchObject({ status: "scheduled", scheduledFor });
    expect(assigned.find(item => item.requestId === requestB)?.order).toMatchObject({ status: "awaiting_schedule", scheduledFor: null });
    expect(assigned[0]).not.toHaveProperty("contact");
    expect(await actor(coworker).myWorkOrderAssignments()).toEqual([]);
    await expect(actor(coworker).workOrderGroups({})).rejects.toMatchObject({ code: "FORBIDDEN" });
    const assignmentId = assigned[0].order.assignment.id;
    const registry = await actor(dispatcher).workOrderGroups({});
    expect(registry.groups).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: internalMerge.id, kind: "request", orders: expect.arrayContaining([
        expect.objectContaining({ mosqueName: "Fixture Mosque A", workOrderId: "water-a", labels: [seasonalServices.water.label] }),
        expect.objectContaining({ mosqueName: "Fixture Mosque A", workOrderId: "audio-a", labels: [seasonalServices.audio.label] }),
      ]) }),
      expect.objectContaining({ id: assignmentId, kind: "assignment", orders: expect.arrayContaining([
        expect.objectContaining({ mosqueName: "Fixture Mosque A", labels: [seasonalServices.carpet.label] }),
        expect.objectContaining({ mosqueName: "Fixture Mosque B", labels: [seasonalServices.carpet.label] }),
      ]) }),
    ]));
    const scoped = await actor(manager).workOrderGroups({});
    expect(scoped.groups.find(group => group.id === assignmentId)?.orders.map(order => order.requestId).sort((a, b) => a - b))
      .toEqual([requestA, requestB]);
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
      seasonId: seasonA,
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
      actor(dispatcher).closeWorkOrder({ ...closure, ...orders[1] })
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
    await expect(actor(dispatcher).assignmentPreview({ orders })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(actor(dispatcher).assignmentOptions({ seasonId: seasonA, search: "carpet-a" })).resolves.toMatchObject({
      requests: [{ requestId: requestA, orders: [{ workOrderId: "carpet-a", closed: true, selectable: false }] }],
    });
    await expect(actor(dispatcher).assignWorkOrders(input)).rejects.toMatchObject({
      code: "CONFLICT", message: expect.stringContaining("صدر أمر إغلاق"),
    });
    const staffView = await actor(dispatcher).staff({ seasonId: seasonA });
    expect(
      staffView.capacity.find(row => row.service === "carpet")
    ).toMatchObject({ approved: 714400, reserved: 625900, available: 174100 });
    expect(
      staffView.capacity.find(row => row.service === "water")
    ).toMatchObject({ reserved: 20, available: 80 });

    await expect(actor(employee).rescheduleExecution({ ...scheduling, ...orders[1] }))
      .resolves.toEqual({ changed: true });
    await actor(dispatcher).closeWorkOrder({
      ...orders[1],
      items: [{ ...closure.items[0], approvedQuantity: 5000, actualQuantity: 3000 }],
    });
    const afterBothClosures = await actor(dispatcher).staff({ seasonId: seasonA });
    expect(afterBothClosures.capacity.find(row => row.service === "carpet")).toMatchObject({
      approved: 714400, performed: 425900, reserved: 425900, available: 374100,
    });

    const waterReportOrder = await actor(dispatcher).createWorkOrder({ seasonId: seasonB, requestId: requestC, services: ["water"], scheduleLater: true });
    const reportOrders = [otherReference, { ...otherReference, workOrderId: waterReportOrder.workOrder.id }];
    await expect(actor(employee).createAssignmentReport({ orders: reportOrders })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(manager).createAssignmentReport({ orders: reportOrders })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(actor(dispatcher).createAssignmentReport({ orders: [first, ...reportOrders] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const report = await actor(dispatcher).createAssignmentReport({ orders: reportOrders });
    await expect(actor(dispatcher).createAssignmentReport({ orders: [...reportOrders].reverse() })).resolves.toEqual(report);
    await expect(actor(dispatcher).savedAssignmentReport({ seasonId: seasonB, ...report })).resolves.toMatchObject({
      requests: [{ request: { id: requestC }, orders: [{ id: otherReference.workOrderId }, { id: waterReportOrder.workOrder.id }] }],
    });
    await expect(actor(dispatcher).assignmentOptions({ seasonId: seasonB })).resolves.toMatchObject({
      requests: [{ requestId: requestC, orders: [{ grouped: true, selectable: false }, { grouped: true, selectable: false }] }],
    });
    expect((await actor(dispatcher).workOrderGroups({})).groups.find(group => group.id === report.reportId)?.kind).toBe("report");

    const [extraRequest] = await db.insert(mawasimRequests).values({
      seasonId: seasonB,
      mosqueName: "Fixture Mosque D",
      status: "scheduled",
      requested: { water: 1 },
      approved: { water: 1 },
      contact: { name: "Fixture", phone: "0500000000" },
      snapshot: { city: "Fixture", district: "Fixture", address: "Fixture", worshippers: 100 },
      workOrders: [order("water-d", "water")],
    });
    const requestD = Number(extraRequest.insertId);
    requestIds.push(requestD);
    const audioReportOrder = await actor(dispatcher).createWorkOrder({ seasonId: seasonB, requestId: requestC, services: ["audio"], scheduleLater: true });
    const differentRequests = [{ ...otherReference, workOrderId: audioReportOrder.workOrder.id }, { seasonId: seasonB, requestId: requestD, workOrderId: "water-d" }];
    await expect(actor(dispatcher).createAssignmentReport({ orders: [otherReference, differentRequests[1]] })).rejects.toMatchObject({ code: "CONFLICT" });
    const crossReport = await actor(dispatcher).createAssignmentReport({ orders: differentRequests });
    await expect(actor(dispatcher).savedAssignmentReport({ seasonId: seasonB, ...crossReport })).resolves.toMatchObject({
      requests: [{ request: { id: requestC }, orders: [{ id: audioReportOrder.workOrder.id }] }, { request: { id: requestD }, orders: [{ id: "water-d" }] }],
    });
  });
});

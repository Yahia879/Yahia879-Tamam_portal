import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  getSeasonalWorkOrderHours,
  normalizeSeasonalSearchText,
  seasonalServices,
  type SeasonalWorkOrder,
} from "../../../shared/mawasim";
import { mawasimAssignmentOrderKey } from "../../../shared/mawasimAssignments";
import {
  lockAssignmentRequests,
  lockAssignmentSeasons,
  notifyMawasimAssignment,
  readAssignableRequests,
  readAssignedRequests,
  saveAssignmentOrders,
  type MawasimAssignmentDb,
  type MawasimAssignmentTransaction,
} from "./assignment.repository";
import type {
  MawasimAssignmentInput,
  MawasimAssignmentOptions,
} from "./assignment.validation";

const optionLimit = 100;

function canAssignOrder(order: SeasonalWorkOrder) {
  return (order.status === "scheduled" || order.status === "awaiting_schedule") && !order.closure && !order.assignment;
}

type RequestSummary = Awaited<
  ReturnType<typeof readAssignableRequests>
>[number];

function orderSummary(request: RequestSummary, order: SeasonalWorkOrder) {
  const labels = [
    ...order.services.map(service => seasonalServices[service].label),
    ...(request.extraServices ?? [])
      .filter(item => order.extraServiceIds?.includes(item.id))
      .map(item => item.title),
  ];
  return {
    seasonId: request.seasonId,
    seasonTitle: request.seasonTitle,
    requestId: request.id,
    mosqueName: request.mosqueName,
    workOrderId: order.id,
    orderNumber: order.orderNumber,
    scheduledFor: order.scheduledFor,
    labels,
  };
}

export async function listMawasimAssignmentOptions(
  db: MawasimAssignmentDb,
  seasonIds: number[],
  input: MawasimAssignmentOptions
) {
  if (!seasonIds.length) return { orders: [], hasMore: false };
  const search = normalizeSeasonalSearchText(input.search);
  const rows = await readAssignableRequests(db, seasonIds);
  const orders = rows.flatMap(row =>
    (row.workOrders ?? []).flatMap(order => {
      if (!canAssignOrder(order)) return [];
      if (input.service === "extra" && !order.extraServiceIds?.length)
        return [];
      if (
        input.service &&
        input.service !== "extra" &&
        !order.services.includes(input.service)
      )
        return [];
      const item = orderSummary(row, order);
      return !search ||
        [
          item.mosqueName,
          item.seasonTitle,
          item.orderNumber,
          String(item.requestId),
          ...item.labels,
        ].some(value => normalizeSeasonalSearchText(value).includes(search))
        ? [item]
        : [];
    })
  );
  return {
    orders: orders.slice(0, optionLimit),
    hasMore: orders.length > optionLimit,
  };
}

export async function listMyMawasimAssignments(
  db: MawasimAssignmentDb,
  employeeId: number
) {
  const rows = await readAssignedRequests(db, employeeId);
  const assignments = rows.flatMap(row =>
    (row.workOrders ?? []).flatMap(order => {
      if (!order.assignment || order.assignedTo !== employeeId) return [];
      const {
        id,
        status,
        scheduledFor,
        timeSlot,
        customTimeFrom,
        customTimeTo,
        assignment,
      } = order;
      return [
        {
          ...orderSummary(row, order),
          order: {
            id,
            status,
            orderNumber: order.orderNumber,
            scheduledFor,
            timeSlot,
            customTimeFrom,
            customTimeTo,
            assignment,
          },
        },
      ];
    })
  );
  return assignments.sort((a, b) =>
    b.order.assignment.assignedAt.localeCompare(a.order.assignment.assignedAt)
  );
}

export function mawasimWorkOrderSchedule(orders: readonly SeasonalWorkOrder[]) {
  const next = orders
    .filter((order): order is SeasonalWorkOrder & { scheduledFor: string } =>
      order.status === "scheduled" && order.scheduledFor !== null
    )
    .sort(
      (a, b) =>
        a.scheduledFor.localeCompare(b.scheduledFor) ||
        getSeasonalWorkOrderHours(a)[0].localeCompare(
          getSeasonalWorkOrderHours(b)[0]
        )
    )[0];
  return {
    scheduledFor: next?.scheduledFor ?? null,
    assignedTo: next?.assignedTo ?? null,
  };
}

export async function assignMawasimWorkOrders(
  db: MawasimAssignmentDb,
  input: MawasimAssignmentInput,
  actorId: number,
  access: {
    assertSeason: (season: { managerId: number | null }) => Promise<void>;
    validateEmployee: (
      tx: MawasimAssignmentTransaction,
      employeeId: number
    ) => Promise<{ name: string }>;
  }
) {
  return db.transaction(async tx => {
    const seasonIds = Array.from(new Set(input.orders.map(order => order.seasonId)));
    const requestIds = Array.from(new Set(input.orders.map(order => order.requestId)));
    // Keep the existing season-before-request lock order, including across seasons.
    const seasons = await lockAssignmentSeasons(tx, seasonIds);
    if (seasons.length !== seasonIds.length)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "تعذّر العثور على أحد المواسم المحددة.",
      });
    for (const season of seasons) await access.assertSeason(season);

    const employee = await access.validateEmployee(tx, input.employeeId);
    const requests = await lockAssignmentRequests(tx, requestIds);
    const requestsById = new Map(
      requests.map(request => [request.id, request])
    );
    for (const reference of input.orders) {
      const request = requestsById.get(reference.requestId);
      const order = request?.workOrders?.find(
        item => item.id === reference.workOrderId
      );
      if (!request || request.seasonId !== reference.seasonId || !order) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "تعذّر العثور على أحد أوامر العمل المحددة.",
        });
      }
      if (
        !["approved", "scheduled"].includes(request.status) ||
        !canAssignOrder(order)
      ) {
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "تغيّرت حالة أحد أوامر العمل المحددة، حدّث القائمة وحاول مرة أخرى.",
        });
      }
    }

    const selected = new Set(input.orders.map(mawasimAssignmentOrderKey));
    const assignment = {
      id: randomUUID(),
      assignedAt: new Date().toISOString(),
    };
    for (const request of requests) {
      const workOrders = (request.workOrders ?? []).map(
        (order): SeasonalWorkOrder =>
          selected.has(
            mawasimAssignmentOrderKey({
              requestId: request.id,
              workOrderId: order.id,
            })
          )
            ? {
                ...order,
                status: "awaiting_schedule",
                scheduledFor: null,
                customTimeFrom: null,
                customTimeTo: null,
                assignedTo: input.employeeId,
                assigneeName: employee.name.slice(0, 160),
                assignment,
              }
            : order
      );
      const schedule = mawasimWorkOrderSchedule(workOrders);
      await saveAssignmentOrders(tx, request.id, {
        ...schedule,
        workOrders,
        status: schedule.scheduledFor ? "scheduled" : "approved",
      });
    }
    await notifyMawasimAssignment(tx, {
      employeeId: input.employeeId,
      senderId: actorId,
      orderCount: input.orders.length,
      requestCount: requests.length,
    });
    return { assignmentId: assignment.id, orderCount: input.orders.length };
  });
}

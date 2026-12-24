import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  getSeasonalWorkOrderHours,
  normalizeSeasonalSearchText,
  seasonalServices,
  type SeasonalWorkOrder,
} from "../../../shared/mawasim";
import { getMawasimOrderGroup, mawasimAssignmentOrderKey, type MawasimOrderPreviewEntry } from "../../../shared/mawasimAssignments";
import {
  lockAssignmentRequests,
  lockAssignmentSeasons,
  notifyMawasimAssignment,
  readAssignmentOptionRequests,
  readAssignmentPreviewRequests,
  readAssignedRequests,
  saveAssignmentOrders,
  type MawasimAssignmentDb,
  type MawasimAssignmentTransaction,
} from "./assignment.repository";
import type {
  MawasimAssignmentInput,
  MawasimAssignmentOptions,
  MawasimAssignmentPreviewInput,
} from "./assignment.validation";

const requestPageSize = 15;

function hasWorkOrderClosure(order: SeasonalWorkOrder) {
  return order.status === "completed" || Boolean(order.closure);
}

function canAssignOrder(requestStatus: string, order: SeasonalWorkOrder) {
  return (requestStatus === "approved" || requestStatus === "scheduled") &&
    (order.status === "awaiting_schedule" || order.status === "scheduled") &&
    !hasWorkOrderClosure(order) && !getMawasimOrderGroup(order);
}

type RequestSummary = Awaited<
  ReturnType<typeof readAssignmentOptionRequests>
>[number];

export function mawasimOrderSummary(request: RequestSummary, order: SeasonalWorkOrder): MawasimOrderPreviewEntry & {
  seasonId: number; seasonTitle: string; scheduledFor: string | null; status: SeasonalWorkOrder["status"];
} {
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
    mosqueId: request.mosqueId,
    mosqueName: request.mosqueName,
    workOrderId: order.id,
    orderNumber: order.orderNumber,
    scheduledFor: order.scheduledFor,
    status: order.status,
    labels,
  };
}

export async function listMawasimAssignmentOptions(
  db: MawasimAssignmentDb,
  input: MawasimAssignmentOptions
) {
  const search = normalizeSeasonalSearchText(input.search);
  const rows = await readAssignmentOptionRequests(db, input.seasonId);
  const requests = rows.flatMap(row => {
    const orders = (row.workOrders ?? []).flatMap(order => {
      if (input.service === "extra" && !order.extraServiceIds?.length)
        return [];
      if (
        input.service &&
        input.service !== "extra" &&
        !order.services.includes(input.service)
      )
        return [];
      const item = {
        ...mawasimOrderSummary(row, order),
        selectable: canAssignOrder(row.status, order),
        closed: hasWorkOrderClosure(order),
        grouped: Boolean(getMawasimOrderGroup(order)),
      };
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
    });
    return orders.length ? [{ requestId: row.id, mosqueName: row.mosqueName, orders }] : [];
  });
  const totalPages = Math.max(1, Math.ceil(requests.length / requestPageSize));
  const page = Math.min(input.page, totalPages);
  return {
    requests: requests.slice((page - 1) * requestPageSize, page * requestPageSize),
    totalRequests: requests.length,
    page,
    totalPages,
  };
}

export async function previewMawasimAssignment(db: MawasimAssignmentDb | MawasimAssignmentTransaction, input: MawasimAssignmentPreviewInput) {
  const seasonId = input.orders[0].seasonId;
  const requestIds = Array.from(new Set(input.orders.map(order => order.requestId)));
  const rows = await readAssignmentPreviewRequests(db, seasonId, requestIds);
  const requests = new Map(rows.map(request => [request.id, request]));
  return requestIds.map(requestId => {
    const request = requests.get(requestId);
    if (!request) throw new TRPCError({ code: "NOT_FOUND", message: "تعذّر العثور على أحد الطلبات المحددة." });
    const orders = input.orders.filter(reference => reference.requestId === requestId).map(reference => {
      const order = request.workOrders?.find(item => item.id === reference.workOrderId);
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "تعذّر العثور على أحد أوامر العمل المحددة." });
      if (!canAssignOrder(request.status, order)) {
        throw new TRPCError({ code: "CONFLICT", message: "أحد أوامر العمل المحددة لم يعد متاحاً للتكليف. راجع اختيارك." });
      }
      return order;
    });
    return mawasimAssignmentReportRequest(request, orders);
  });
}

export function mawasimAssignmentReportRequest(request: Awaited<ReturnType<typeof readAssignmentPreviewRequests>>[number], workOrders: SeasonalWorkOrder[]) {
  const orders = workOrders.map(({ id, orderNumber, services, extraServiceIds, scheduledFor, status }) =>
    ({ id, orderNumber, services, extraServiceIds, scheduledFor, status }));
  const { city, district, address } = request.snapshot;
  const { name, phone } = request.contact;
  const extraIds = new Set(orders.flatMap(order => order.extraServiceIds ?? []));
  const extraServices = (request.extraServices ?? [])
    .filter(extra => extraIds.has(extra.id))
    .map(({ id, title, unit, quantity }) => ({ id, title, unit, quantity }));
  return {
    request: { id: request.id, mosqueName: request.mosqueName, snapshot: { city, district, address },
      contact: { name, phone }, imamName: request.imamName, imamPhone: request.imamPhone,
      approved: request.approved, requested: request.requested, extraServices },
    orders,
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
          ...mawasimOrderSummary(row, order),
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
    const { seasonId } = input.orders[0];
    const requestIds = Array.from(new Set(input.orders.map(order => order.requestId)));
    const [season] = await lockAssignmentSeasons(tx, [seasonId]);
    if (!season)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "تعذّر العثور على الموسم المحدد.",
      });
    await access.assertSeason(season);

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
      if (reference.seasonId !== seasonId || !request || request.seasonId !== seasonId || !order) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "تعذّر العثور على أحد أوامر العمل المحددة.",
        });
      }
      if (!canAssignOrder(request.status, order)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: hasWorkOrderClosure(order)
            ? "صدر أمر إغلاق لأحد أوامر العمل المحددة. أزله من التكليف وحاول مرة أخرى."
            : "تغيّرت حالة أحد أوامر العمل المحددة، حدّث القائمة وحاول مرة أخرى.",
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

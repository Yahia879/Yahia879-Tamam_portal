import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { SeasonalWorkOrder } from "../../../shared/mawasim";
import { getMawasimOrderGroup } from "../../../shared/mawasimAssignments";
import {
  lockAssignmentRequests,
  lockAssignmentSeasons,
  readGroupedRequests,
  saveAssignmentOrders,
  type MawasimAssignmentDb,
} from "./assignment.repository";
import { mawasimOrderSummary } from "./assignment.service";
import type { MawasimRequestMergeInput } from "./assignment.validation";

type Group = NonNullable<ReturnType<typeof getMawasimOrderGroup>> & {
  assigneeName: string | null;
  orders: ReturnType<typeof mawasimOrderSummary>[];
};

const groupPageSize = 12;

export async function listMawasimWorkOrderGroups(
  db: MawasimAssignmentDb,
  seasonIds: number[],
  requestedPage: number
) {
  const groups = new Map<string, Group>();
  const requests =
    seasonIds.length > 0 ? await readGroupedRequests(db, seasonIds) : [];
  for (const request of requests) {
    for (const order of request.workOrders ?? []) {
      const group = getMawasimOrderGroup(order);
      if (!group) continue;
      const summary = mawasimOrderSummary(request, order);
      const current = groups.get(group.id);
      if (current) current.orders.push(summary);
      else
        groups.set(group.id, {
          ...group,
          assigneeName:
            group.kind === "assignment" ? (order.assigneeName ?? null) : null,
          orders: [summary],
        });
    }
  }
  const sorted = Array.from(groups.values()).sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
  );
  const totalPages = Math.max(1, Math.ceil(sorted.length / groupPageSize));
  const page = Math.min(requestedPage, totalPages);
  return {
    groups: sorted.slice((page - 1) * groupPageSize, page * groupPageSize),
    page,
    totalPages,
  };
}

export async function mergeMawasimRequestOrders(
  db: MawasimAssignmentDb,
  input: MawasimRequestMergeInput,
  assertSeason: (season: { managerId: number | null }) => Promise<void>
) {
  return db.transaction(async tx => {
    const [season] = await lockAssignmentSeasons(tx, [input.seasonId]);
    if (!season)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "تعذّر العثور على موسم الطلب.",
      });
    await assertSeason(season);
    const [request] = await lockAssignmentRequests(tx, [input.requestId]);
    if (!request || request.seasonId !== input.seasonId) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "تعذّر العثور على الطلب.",
      });
    }
    const selected = new Set(input.orderIds);
    const orders = request.workOrders ?? [];
    const matching = orders.filter(order => selected.has(order.id));
    if (
      request.status === "rejected" ||
      matching.length !== selected.size ||
      matching.some(
        order =>
          (order.status !== "scheduled" && order.status !== "completed") ||
          getMawasimOrderGroup(order)
      )
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "تغيّرت حالة أوامر العمل. حدّث القائمة وحاول مرة أخرى.",
      });
    }
    const mergedBatch = {
      id: randomUUID(),
      mergedAt: new Date().toISOString(),
    };
    const workOrders = orders.map(
      (order): SeasonalWorkOrder =>
        selected.has(order.id) ? { ...order, mergedBatch } : order
    );
    await saveAssignmentOrders(tx, request.id, { workOrders });
    return mergedBatch;
  });
}

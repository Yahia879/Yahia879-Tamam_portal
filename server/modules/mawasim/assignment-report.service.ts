import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { mawasimAssignmentOrderKey } from "../../../shared/mawasimAssignments";
import {
  mawasimAssignmentReportRequest,
  previewMawasimAssignment,
} from "./assignment.service";
import {
  lockAssignmentRequests,
  lockAssignmentSeasons,
  readSavedAssignmentReportRequests,
  saveAssignmentOrders,
  type MawasimAssignmentDb,
  type MawasimAssignmentTransaction,
} from "./assignment.repository";
import type { MawasimAssignmentPreviewInput } from "./assignment.validation";

export async function readMawasimAssignmentReport(
  db: MawasimAssignmentDb | MawasimAssignmentTransaction,
  seasonId: number,
  reportId: string
) {
  const rows = await readSavedAssignmentReportRequests(db, seasonId, reportId);
  const requests = rows.flatMap(request => {
    const orders = (request.workOrders ?? []).filter(
      order =>
        order.mergedBatch?.id === reportId &&
        order.mergedBatch.source === "assignment-report"
    );
    return orders.length
      ? [mawasimAssignmentReportRequest(request, orders)]
      : [];
  });
  const mergedAt = rows[0]?.workOrders?.find(
    order => order.mergedBatch?.id === reportId
  )?.mergedBatch?.mergedAt;
  if (!mergedAt || !requests.length)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "تعذّر العثور على تقرير الدمج.",
    });
  return { mergedAt, requests };
}

export async function createMawasimAssignmentReport(
  db: MawasimAssignmentDb,
  input: MawasimAssignmentPreviewInput,
  assertSeason: (season: { managerId: number | null }) => Promise<void>
) {
  return db.transaction(async tx => {
    const first = input.orders[0];
    const [season] = await lockAssignmentSeasons(tx, [first.seasonId]);
    if (!season)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "تعذّر العثور على الموسم المحدد.",
      });
    await assertSeason(season);
    const requestIds = Array.from(
      new Set(input.orders.map(order => order.requestId))
    );
    const requests = await lockAssignmentRequests(tx, requestIds);
    const selected = new Set(input.orders.map(mawasimAssignmentOrderKey));
    const prior = requests
      .find(
        request =>
          request.id === first.requestId && request.seasonId === first.seasonId
      )
      ?.workOrders?.find(order => order.id === first.workOrderId)?.mergedBatch;
    if (prior?.source === "assignment-report") {
      const report = await readMawasimAssignmentReport(
        tx,
        first.seasonId,
        prior.id
      );
      const keys = report.requests.flatMap(({ request, orders }) =>
        orders.map(order =>
          mawasimAssignmentOrderKey({
            requestId: request.id,
            workOrderId: order.id,
          })
        )
      );
      if (keys.length === selected.size && keys.every(key => selected.has(key)))
        return { reportId: prior.id };
    }

    await previewMawasimAssignment(tx, input);
    const mergedBatch = {
      id: randomUUID(),
      mergedAt: new Date().toISOString(),
      source: "assignment-report" as const,
    };
    for (const request of requests) {
      const workOrders = (request.workOrders ?? []).map(order =>
        selected.has(
          mawasimAssignmentOrderKey({
            requestId: request.id,
            workOrderId: order.id,
          })
        )
          ? { ...order, mergedBatch }
          : order
      );
      await saveAssignmentOrders(tx, request.id, { workOrders });
    }
    return { reportId: mergedBatch.id };
  });
}

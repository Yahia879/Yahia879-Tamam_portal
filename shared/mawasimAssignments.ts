import type { SeasonalWorkOrder } from "./mawasim";

export const MAWASIM_ASSIGNMENT_PATH = "/mawasim/assignments";
export const MAWASIM_ASSIGN_WORK_ORDERS_PATH = "/mawasim/assign-work-orders";
export const MAWASIM_WORK_ORDER_GROUPS_PATH = "/mawasim/work-order-groups";
export const MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE = "mawasim_work_assignment";
export const MAWASIM_ASSIGNMENT_MAX_ORDERS = 30;

export function mawasimAssignmentOrderKey(order: {
  requestId: number;
  workOrderId: string;
}) {
  return `${order.requestId}:${order.workOrderId}`;
}

export type MawasimOrderPreviewEntry = {
  requestId: number;
  mosqueId: number | null;
  mosqueName: string;
  workOrderId: string;
  orderNumber: string;
  labels: readonly string[];
};

export function getMawasimOrderGroup(order: Pick<SeasonalWorkOrder, "assignment" | "mergedBatch">) {
  if (order.assignment) return { id: order.assignment.id, createdAt: order.assignment.assignedAt, kind: "assignment" as const };
  if (order.mergedBatch) return { id: order.mergedBatch.id, createdAt: order.mergedBatch.mergedAt, kind: order.mergedBatch.source === "assignment-report" ? "report" as const : "request" as const };
  return undefined;
}

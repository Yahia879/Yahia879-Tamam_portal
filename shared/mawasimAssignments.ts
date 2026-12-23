export const MAWASIM_ASSIGNMENT_PATH = "/mawasim/assignments";
export const MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE = "mawasim_work_assignment";
export const MAWASIM_ASSIGNMENT_MAX_ORDERS = 30;

export function mawasimAssignmentOrderKey(order: {
  requestId: number;
  workOrderId: string;
}) {
  return `${order.requestId}:${order.workOrderId}`;
}

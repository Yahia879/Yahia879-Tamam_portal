import { z } from "zod";
import { seasonalServiceIds } from "../../../shared/mawasim";
import {
  MAWASIM_ASSIGNMENT_MAX_ORDERS,
  mawasimAssignmentOrderKey,
} from "../../../shared/mawasimAssignments";

const id = z.number().int().positive();
const orderReference = z
  .object({
    seasonId: id,
    requestId: id,
    workOrderId: z.string().trim().min(1).max(64),
  })
  .strict();

export const assignmentOptionsSchema = z
  .object({
    seasonId: id,
    search: z.string().trim().max(120).default(""),
    service: z.enum([...seasonalServiceIds, "extra"]).optional(),
    page: id.max(10_000).default(1),
  })
  .strict();

const selectedAssignmentOrders = z
  .array(orderReference)
  .min(2)
  .max(MAWASIM_ASSIGNMENT_MAX_ORDERS)
  .superRefine((orders, context) => {
    if (new Set(orders.map(order => order.seasonId)).size > 1) {
      context.addIssue({
        code: "custom",
        message: "اختر أوامر عمل من الموسم نفسه.",
      });
    }
    if (new Set(orders.map(mawasimAssignmentOrderKey)).size !== orders.length) {
      context.addIssue({
        code: "custom",
        message: "لا يمكن تكليف الموظف بأمر العمل نفسه مرتين.",
      });
    }
  });

export const assignmentPreviewSchema = z
  .object({ orders: selectedAssignmentOrders })
  .strict();
export const createAssignmentSchema = assignmentPreviewSchema
  .extend({
    employeeId: id,
  })
  .refine(
    input => new Set(input.orders.map(order => order.requestId)).size >= 2,
    { path: ["orders"], message: "اختر أوامر عمل من طلبين مختلفين على الأقل." }
  );
export const savedAssignmentReportSchema = z
  .object({ seasonId: id, reportId: z.uuid() })
  .strict();

export type MawasimAssignmentPreviewInput = z.infer<
  typeof assignmentPreviewSchema
>;
export type MawasimAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type MawasimAssignmentOptions = z.infer<typeof assignmentOptionsSchema>;

export const workOrderGroupsSchema = z
  .object({ page: id.max(10_000).default(1) })
  .strict();
export const mergeRequestOrdersSchema = z
  .object({
    seasonId: id,
    requestId: id,
    orderIds: z
      .array(orderReference.shape.workOrderId)
      .min(2)
      .max(MAWASIM_ASSIGNMENT_MAX_ORDERS)
      .refine(
        ids => new Set(ids).size === ids.length,
        "اختر كل أمر عمل مرة واحدة."
      ),
  })
  .strict();

export type MawasimRequestMergeInput = z.infer<typeof mergeRequestOrdersSchema>;

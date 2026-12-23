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
    search: z.string().trim().max(120).default(""),
    service: z.enum([...seasonalServiceIds, "extra"]).optional(),
  })
  .strict();

export const createAssignmentSchema = z
  .object({
    employeeId: id,
    orders: z.array(orderReference).min(2).max(MAWASIM_ASSIGNMENT_MAX_ORDERS),
  })
  .strict()
  .superRefine(({ orders }, context) => {
    if (new Set(orders.map(order => order.requestId)).size < 2) {
      context.addIssue({
        code: "custom",
        path: ["orders"],
        message: "اختر أوامر عمل من طلبين مختلفين على الأقل.",
      });
    }
    if (new Set(orders.map(mawasimAssignmentOrderKey)).size !== orders.length) {
      context.addIssue({
        code: "custom",
        path: ["orders"],
        message: "لا يمكن تكليف الموظف بأمر العمل نفسه مرتين.",
      });
    }
  });

export type MawasimAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type MawasimAssignmentOptions = z.infer<typeof assignmentOptionsSchema>;

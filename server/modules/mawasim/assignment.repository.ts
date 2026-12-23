import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { mawasimRequests, mawasimSeasons } from "../../../drizzle/mawasim";
import { notifications } from "../../../drizzle/schema";
import { MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE } from "../../../shared/mawasimAssignments";
import type { getDb } from "../../db";

export type MawasimAssignmentDb = NonNullable<
  Awaited<ReturnType<typeof getDb>>
>;
export type MawasimAssignmentTransaction = Parameters<
  Parameters<MawasimAssignmentDb["transaction"]>[0]
>[0];

const requestFields = {
  id: mawasimRequests.id,
  seasonId: mawasimRequests.seasonId,
  mosqueName: mawasimRequests.mosqueName,
  extraServices: mawasimRequests.extraServices,
  workOrders: mawasimRequests.workOrders,
};

function readRequests(db: MawasimAssignmentDb) {
  return db
    .select({ ...requestFields, seasonTitle: mawasimSeasons.title })
    .from(mawasimRequests)
    .innerJoin(mawasimSeasons, eq(mawasimSeasons.id, mawasimRequests.seasonId));
}

export function readAssignableRequests(
  db: MawasimAssignmentDb,
  seasonIds: number[]
) {
  return readRequests(db)
    .where(
      and(
        inArray(mawasimRequests.seasonId, seasonIds),
        eq(mawasimRequests.paymentPreview, false),
        inArray(mawasimRequests.status, ["approved", "scheduled"]),
        isNotNull(mawasimRequests.workOrders)
      )
    )
    .orderBy(desc(mawasimRequests.id));
}

export function readAssignedRequests(
  db: MawasimAssignmentDb,
  employeeId: number
) {
  const ownedOrder = JSON.stringify({ assignedTo: employeeId, assignment: {} });
  return readRequests(db)
    .where(
      and(
        eq(mawasimRequests.paymentPreview, false),
        sql`JSON_CONTAINS(${mawasimRequests.workOrders}, ${ownedOrder}) = 1`
      )
    )
    .orderBy(desc(mawasimRequests.id));
}

export function lockAssignmentSeasons(
  tx: MawasimAssignmentTransaction,
  seasonIds: number[]
) {
  return tx
    .select({ id: mawasimSeasons.id, managerId: mawasimSeasons.managerId })
    .from(mawasimSeasons)
    .where(inArray(mawasimSeasons.id, seasonIds))
    .orderBy(asc(mawasimSeasons.id))
    .for("update");
}

export function lockAssignmentRequests(
  tx: MawasimAssignmentTransaction,
  requestIds: number[]
) {
  return tx
    .select({ ...requestFields, status: mawasimRequests.status })
    .from(mawasimRequests)
    .where(
      and(
        inArray(mawasimRequests.id, requestIds),
        eq(mawasimRequests.paymentPreview, false)
      )
    )
    .orderBy(asc(mawasimRequests.id))
    .for("update");
}

export function saveAssignmentOrders(
  tx: MawasimAssignmentTransaction,
  requestId: number,
  values: Pick<
    typeof mawasimRequests.$inferInsert,
    "workOrders" | "status" | "scheduledFor" | "assignedTo"
  >
) {
  return tx
    .update(mawasimRequests)
    .set(values)
    .where(eq(mawasimRequests.id, requestId));
}

export function notifyMawasimAssignment(
  tx: MawasimAssignmentTransaction,
  input: {
    employeeId: number;
    senderId: number;
    orderCount: number;
    requestCount: number;
  }
) {
  // Store the in-app notification with the assignment, without invoking outbound channels.
  return tx.insert(notifications).values({
    userId: input.employeeId,
    senderId: input.senderId,
    type: "request_update",
    title: "تكليف مجمّع بأوامر عمل مواسم",
    message: `أُسند إليك ${input.orderCount} أمر عمل من ${input.requestCount} طلبات. افتح تكليفاتي في مواسم لتحديد مواعيد التنفيذ.`,
    relatedType: MAWASIM_ASSIGNMENT_NOTIFICATION_TYPE,
    channel: "in_app",
  });
}

import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { mosqueRequests } from "../../../drizzle/schema";
import type { TrpcContext } from "../../_core/context";
import { getDb } from "../../db";
import { authRouter } from "../../routers/auth";
import { categoriesRouter } from "../../routers/categories";
import { formsRouter } from "../../routers/forms";
import { mawasimRouter } from "../../routers/mawasim";
import { mosquesRouter } from "../../routers/mosques";
import { notificationsRouter } from "../../routers/notifications";
import { programsRouter } from "../../routers/programs";
import { requestsRouter } from "../../routers/requests";
import { sedanaExecutionRouter } from "../../routers/sedanaExecution";
import { sedanaInquiriesRouter } from "../../routers/sedanaInquiries";
import { storageRouter } from "../../routers/storage";
import { supportTicketsRouter } from "../../routers/supportTickets";
import { usersRouter } from "../../routers/users";

export function rexApis(ctx: TrpcContext) {
  return {
    auth: authRouter.createCaller(ctx),
    categories: categoriesRouter.createCaller(ctx),
    forms: formsRouter.createCaller(ctx),
    mawasim: mawasimRouter.createCaller(ctx),
    mosques: mosquesRouter.createCaller(ctx),
    notifications: notificationsRouter.createCaller(ctx),
    programs: programsRouter.createCaller(ctx),
    requests: requestsRouter.createCaller(ctx),
    shipments: sedanaExecutionRouter.createCaller(ctx),
    sedana: sedanaInquiriesRouter.createCaller(ctx),
    storage: storageRouter.createCaller(ctx),
    support: supportTicketsRouter.createCaller(ctx),
    users: usersRouter.createCaller(ctx),
  };
}

export type RexApis = ReturnType<typeof rexApis>;

export async function ownRequest(userId: number, id: number) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  const [row] = await db.select({
    id: mosqueRequests.id,
    requestNumber: mosqueRequests.requestNumber,
    status: mosqueRequests.status,
    currentStage: mosqueRequests.currentStage,
    isEvaluated: mosqueRequests.isEvaluated,
  }).from(mosqueRequests).where(and(eq(mosqueRequests.userId, userId), eq(mosqueRequests.id, id))).limit(1);
  return row;
}

export const statusLabels: Record<string, string> = {
  pending: "قيد المراجعة", under_review: "تحت الدراسة", approved: "معتمد", in_progress: "قيد التنفيذ",
  completed: "مكتمل", rejected: "مرفوض", cancelled: "ملغى", closed: "مغلق",
};

export const statusLabel = (status: string | null | undefined) => (status && statusLabels[status]) || "حالة متاحة في التفاصيل";

export async function myApprovedMosques(api: RexApis) {
  return (await api.mosques.getMyMosques({ limit: 100, page: 1, status: "approved" })).mosques;
}

// Match backend routers (requests.create / sedanaInquiries.submitInquiry):
// Sedana is not restricted to a single phone number on the server.
export const sedanaAllowed = (_phone?: string | null) => true;

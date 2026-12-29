import { z } from "zod";
import { router, protectedProcedure } from "../_core/trpc";
import { getDb } from "../db";
import { sedanaInquiries, users, mosques, mosqueRequests } from "../../drizzle/schema";
import { eq, desc, and, or, sql, like } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { latestSedanaQualification, lockRequesterSubmission, requireSedanaMosque, type RequesterSubmissionTx } from "../modules/sedana/requester-submission";
import { createNotification, notifySedanaEvent } from "./notifications";

export const sedanaInquiriesRouter = router({
  // تقديم استبيان تأهيل سدانة من قبل الإمام
  submitInquiry: protectedProcedure
    .input(
      z.object({
        mosqueId: z.number(),
        specificNeeds: z.string().min(5, "يرجى توضيح الاحتياج بحد أدنى 5 أحرف"),
        hasCleaningWarehouse: z.enum(["yes", "no", "partial"]).default("yes"),
        warehouseDetails: z.string().optional().nullable(),
        hasOperationalPlan: z.enum(["yes", "no"]).default("yes"),
        operationalPlanDetails: z.string().optional().nullable(),
        additionalNotes: z.string().optional().nullable(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذر الاتصال بقاعدة البيانات" });
      }

      const createInquiry = async (store: typeof db | RequesterSubmissionTx) => {
        // التحقق من وجود استبيان معلق مسبقاً لهذا المسجد من نفس المستخدم
        const [existingPending] = await store
          .select()
          .from(sedanaInquiries)
          .where(
            and(
              eq(sedanaInquiries.userId, ctx.user.id),
              eq(sedanaInquiries.mosqueId, input.mosqueId),
              eq(sedanaInquiries.status, "pending")
            )
          )
          .limit(1);

        if (existingPending) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لديك استبيان تأهيل قيد المراجعة والتواصل بالفعل لهذا المسجد، سيتم التواصل معك قريباً من قِبل الفريق.",
          });
        }

        // إضافة الاستبيان الجديد
        return store.insert(sedanaInquiries).values({
          userId: ctx.user.id,
          mosqueId: input.mosqueId,
          specificNeeds: input.specificNeeds,
          hasCleaningWarehouse: input.hasCleaningWarehouse,
          warehouseDetails: input.warehouseDetails || null,
          hasOperationalPlan: input.hasOperationalPlan,
          operationalPlanDetails: input.operationalPlanDetails || null,
          additionalNotes: input.additionalNotes || null,
          status: "pending",
        });
      };
      const [result] = ctx.user.role === "service_requester"
        ? await db.transaction(async tx => {
          const account = await lockRequesterSubmission(tx, ctx.user.id);
          if (account?.status !== "active" || account.deletedAt) {
            throw new TRPCError({ code: "FORBIDDEN", message: "تأهيل سدانة متاح لحسابات المستفيدين النشطة." });
          }
          await requireSedanaMosque(tx, ctx.user.id, input.mosqueId);
          const latest = await latestSedanaQualification(tx, ctx.user.id, input.mosqueId);
          if (latest?.status === "approved") {
            throw new TRPCError({ code: "CONFLICT", message: "سبق اعتماد تأهيل سدانة لهذا المسجد." });
          }
          return createInquiry(tx);
        })
        : await createInquiry(db);

      // إرسال إشعار لمسؤولي ومكتب المشاريع
      try {
        const [mosqueRow] = await db
          .select({ name: mosques.name })
          .from(mosques)
          .where(eq(mosques.id, input.mosqueId))
          .limit(1);
        notifySedanaEvent({
          event: "sedana_inquiry_submitted",
          requestId: (result as any)?.insertId,
          mosqueName: mosqueRow?.name || "المسجد",
          requesterUserId: ctx.user.id,
          actorName: ctx.user.name,
        }).catch(err => console.error("Sedana inquiry notif error:", err));
      } catch (e) {
        console.error("Error triggering inquiry notification:", e);
      }

      return {
        success: true,
        message: "تم إرسال استبيان طلب سدانة بنجاح، وسيتم التواصل معك هاتفياً من قِبل فريق الجمعية.",
        inquiryId: (result as any)?.insertId,
      };
    }),

  // الحصول على أحدث حالة استبيان تأهيل للمستخدم الحالي (لمسجد محدد أو أحدث استبيان)
  getMyInquiryStatus: protectedProcedure
    .input(
      z.object({
        mosqueId: z.number().optional(),
      }).optional()
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) return null;

      const conditions = [eq(sedanaInquiries.userId, ctx.user.id)];
      if (input?.mosqueId) {
        conditions.push(eq(sedanaInquiries.mosqueId, input.mosqueId));
      }

      const [inquiry] = await db
        .select({
          id: sedanaInquiries.id,
          mosqueId: sedanaInquiries.mosqueId,
          specificNeeds: sedanaInquiries.specificNeeds,
          hasCleaningWarehouse: sedanaInquiries.hasCleaningWarehouse,
          warehouseDetails: sedanaInquiries.warehouseDetails,
          hasOperationalPlan: sedanaInquiries.hasOperationalPlan,
          operationalPlanDetails: sedanaInquiries.operationalPlanDetails,
          additionalNotes: sedanaInquiries.additionalNotes,
          status: sedanaInquiries.status,
          actionType: sedanaInquiries.actionType,
          actionNotes: sedanaInquiries.actionNotes,
          redirectProgram: sedanaInquiries.redirectProgram,
          reviewedAt: sedanaInquiries.reviewedAt,
          completedRequestId: sedanaInquiries.completedRequestId,
          createdAt: sedanaInquiries.createdAt,
          mosqueName: mosques.name,
          mosqueCity: mosques.city,
        })
        .from(sedanaInquiries)
        .leftJoin(mosques, eq(sedanaInquiries.mosqueId, mosques.id))
        .where(and(...conditions))
        .orderBy(desc(sedanaInquiries.createdAt), desc(sedanaInquiries.id))
        .limit(1);

      return inquiry || null;
    }),

  // جلب كافة الاستبيانات للوحة الإدارة
  getAllInquiries: protectedProcedure
    .input(
      z.object({
        status: z.enum(["all", "pending", "approved", "rejected"]).optional().default("all"),
        search: z.string().optional(),
      }).optional()
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) return [];

      const { checkPermission } = await import("../permissions");
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const canView = isAdmin ||
        (await checkPermission(ctx.user.id, "requester_sedana.view")) ||
        (await checkPermission(ctx.user.id, "sedanaInquiries.view"));
      if (!canView) return [];

      let query = db
        .select({
          inquiry: sedanaInquiries,
          userName: users.name,
          userPhone: users.phone,
          userEmail: users.email,
          userRole: users.role,
          requesterType: users.requesterType,
          mosqueName: mosques.name,
          mosqueCity: mosques.city,
          mosqueDistrict: mosques.district,
          reviewerName: sql<string | null>`(SELECT name FROM users WHERE users.id = ${sedanaInquiries.reviewedBy})`,
        })
        .from(sedanaInquiries)
        .innerJoin(users, eq(sedanaInquiries.userId, users.id))
        .innerJoin(mosques, eq(sedanaInquiries.mosqueId, mosques.id))
        .$dynamic();

      const conditions = [];

      if (input?.status && input.status !== "all") {
        conditions.push(eq(sedanaInquiries.status, input.status));
      }

      if (input?.search && input.search.trim()) {
        const searchTerm = `%${input.search.trim()}%`;
        conditions.push(
          or(
            like(users.name, searchTerm),
            like(users.phone, searchTerm),
            like(mosques.name, searchTerm),
            like(sedanaInquiries.specificNeeds, searchTerm)
          )
        );
      }

      if (conditions.length > 0) {
        query = query.where(and(...conditions));
      }

      const results = await query.orderBy(desc(sedanaInquiries.createdAt));
      return results;
    }),

  // إحصائيات الاستبيانات لشارات التبويب
  getInquiriesStats: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return { total: 0, pending: 0, approved: 0, rejected: 0 };

    const results = await db
      .select({
        status: sedanaInquiries.status,
        count: sql<number>`count(*)`,
      })
      .from(sedanaInquiries)
      .groupBy(sedanaInquiries.status);

    const stats = { total: 0, pending: 0, approved: 0, rejected: 0 };
    results.forEach(r => {
      const cnt = Number(r.count) || 0;
      stats.total += cnt;
      if (r.status === "pending") stats.pending = cnt;
      else if (r.status === "approved") stats.approved = cnt;
      else if (r.status === "rejected") stats.rejected = cnt;
    });

    return stats;
  }),

  // مراجعة الاستبيان واتخاذ إجراء (قبول وتمكين أو رفض/توجيه)
  reviewInquiry: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum(["approved", "rejected"]),
        actionType: z.enum(["enable_sedana", "redirect_alternative", "reject"]).default("enable_sedana"),
        actionNotes: z.string().optional().nullable(),
        redirectProgram: z.string().optional().nullable(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) {
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "تعذر الاتصال بقاعدة البيانات" });
      }

      const { checkPermission } = await import("../permissions");
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const canReview = isAdmin ||
        (await checkPermission(ctx.user.id, "requester_sedana.review")) ||
        (await checkPermission(ctx.user.id, "sedanaInquiries.edit"));

      if (!canReview) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "غير مصرح لك بمراجعة طلبات سدانة (تتطلب صلاحية اتخاذ إجراء واعتماد الطلب)"
        });
      }

      if (input.status === "rejected" && (!input.actionNotes || !input.actionNotes.trim())) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "يرجى تسجيل سبب ومبررات الرفض" });
      }

      const [inquiry] = await db
        .select()
        .from(sedanaInquiries)
        .where(eq(sedanaInquiries.id, input.id))
        .limit(1);

      if (!inquiry) {
        throw new TRPCError({ code: "NOT_FOUND", message: "الاستبيان غير موجود" });
      }

      await db
        .update(sedanaInquiries)
        .set({
          status: input.status,
          actionType: input.actionType,
          actionNotes: input.actionNotes?.trim() || null,
          redirectProgram: input.redirectProgram || null,
          reviewedBy: ctx.user.id,
          reviewedAt: new Date(),
        })
        .where(eq(sedanaInquiries.id, input.id));

      // إرسال إشعار للمستفيد عبر نظام إشعارات سدانة الموحد
      try {
        const [mosqueRow] = await db
          .select({ name: mosques.name })
          .from(mosques)
          .where(eq(mosques.id, inquiry.mosqueId))
          .limit(1);

        notifySedanaEvent({
          event: input.status === "approved" ? "sedana_inquiry_approved" : "sedana_inquiry_rejected",
          requestId: inquiry.id,
          mosqueName: mosqueRow?.name || "المسجد",
          requesterUserId: inquiry.userId,
          actorName: ctx.user.name,
          data: {
            reason: input.actionNotes?.trim() || undefined,
          },
        }).catch(err => console.error("Sedana inquiry review notif error:", err));
      } catch (notifErr) {
        console.error("Error creating notification for sedana inquiry review:", notifErr);
      }

      return {
        success: true,
        message: input.status === "approved"
          ? "تم قبول وتأهيل المسجد بنجاح، وأصبح بإمكان الإمام رفع طلب سدانة وتوقيع الاتفاقية."
          : "تم حفظ الرفض / التوجيه بنجاح وإشعار الإمام.",
      };
    }),

  // ربط الاستبيان برقم الطلب المكتمل عند رفعه
  linkCompletedRequest: protectedProcedure
    .input(
      z.object({
        inquiryId: z.number(),
        requestId: z.number(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) return { success: false };

      // Older clients still call this after creation.
      return db.transaction(async tx => {
        const [inquiry] = await tx.select().from(sedanaInquiries).where(and(
          eq(sedanaInquiries.id, input.inquiryId), eq(sedanaInquiries.userId, ctx.user.id),
          eq(sedanaInquiries.status, "approved"),
        )).limit(1).for("update");
        const [request] = await tx.select({ id: mosqueRequests.id }).from(mosqueRequests).where(and(
          eq(mosqueRequests.id, input.requestId), eq(mosqueRequests.userId, ctx.user.id),
          eq(mosqueRequests.programType, "sedana"), eq(mosqueRequests.mosqueId, inquiry?.mosqueId ?? 0),
        )).limit(1);
        if (!inquiry || !request || (inquiry.completedRequestId && inquiry.completedRequestId !== request.id)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "تعذّر ربط هذا الطلب بتأهيل سدانة." });
        }
        if (!inquiry.completedRequestId) {
          await tx.update(sedanaInquiries).set({ completedRequestId: request.id }).where(eq(sedanaInquiries.id, inquiry.id));
        }
        return { success: true };
      });
    }),
});

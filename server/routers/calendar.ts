import { router, protectedProcedure } from "../_core/trpc";
import { z } from "zod";
import { getDb } from "../db";
import { 
  customCalendarEvents, 
  fieldVisits, 
  mosqueRequests, 
  mosques, 
  users 
} from "../../drizzle/schema";
import { eq, and, gte, lte, ne, sql, desc, or, like } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createNotification } from "./notifications";
import { calculateUserPermissions, permissionProcedure } from "../permissions";
import { UNIFIED_CALENDAR_EVENT_TYPES, calendarAccess, type UnifiedCalendarEventType } from "../../shared/calendarPermissions";
import { mawasimRequests, mawasimSeasons } from "../../drizzle/mawasim";
import { getSeasonalWorkOrderHours, hasLegacySeasonalAppointment } from "../../shared/mawasim";

async function getMawasimAppointments(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, scope: {
  userId: number; allSeasons: boolean; assignedTo?: number | null;
  startDate?: string; endDate?: string; search?: string;
}) {
  const requests = await db.select({
    id: mawasimRequests.id, seasonId: mawasimRequests.seasonId, mosqueName: mawasimRequests.mosqueName,
    city: sql<string | null>`JSON_UNQUOTE(JSON_EXTRACT(${mawasimRequests.snapshot}, '$.city'))`,
    status: mawasimRequests.status, scheduledFor: mawasimRequests.scheduledFor,
    assignedTo: mawasimRequests.assignedTo, assigneeName: users.name, workOrders: mawasimRequests.workOrders,
  }).from(mawasimRequests)
    .innerJoin(mawasimSeasons, eq(mawasimRequests.seasonId, mawasimSeasons.id))
    .leftJoin(users, eq(mawasimRequests.assignedTo, users.id))
    .where(and(
      ne(mawasimRequests.status, "rejected"),
      eq(mawasimRequests.paymentPreview, false),
      or(sql`JSON_LENGTH(${mawasimRequests.workOrders}) > 0`, and(
        sql`${mawasimRequests.scheduledFor} IS NOT NULL`,
        scope.startDate ? gte(mawasimRequests.scheduledFor, scope.startDate) : undefined,
        scope.endDate ? lte(mawasimRequests.scheduledFor, scope.endDate) : undefined,
      )),
      scope.allSeasons ? undefined : eq(mawasimSeasons.managerId, scope.userId),
    ));

  return requests.flatMap(request => {
    const appointments = (request.workOrders ?? []).flatMap(order => {
      if (!order.scheduledFor || (order.status !== "scheduled" && order.status !== "completed")) return [];
      const [startTime, endTime] = getSeasonalWorkOrderHours(order);
      return [{ id: order.id, number: order.orderNumber, date: order.scheduledFor,
        startTime, endTime, assignee: order.assignedTo, assigneeName: order.assigneeName, status: order.status }];
    });
    if (request.scheduledFor && hasLegacySeasonalAppointment(request)) {
      appointments.push({ id: "legacy", number: `#${request.id}`, date: request.scheduledFor,
        startTime: "", endTime: "", assignee: request.assignedTo, assigneeName: request.assigneeName,
        status: request.status === "completed" ? "completed" : "scheduled" });
    }
    return appointments.filter(appointment =>
      (!scope.startDate || appointment.date >= scope.startDate) &&
      (!scope.endDate || appointment.date <= scope.endDate) &&
      (scope.assignedTo == null || appointment.assignee === scope.assignedTo) &&
      (!scope.search || [request.mosqueName, request.city, appointment.number, String(request.id), appointment.assigneeName]
        .some(value => value?.toLowerCase().includes(scope.search!))),
    ).map(appointment => ({
      id: `mawasim-${request.id}-${appointment.id}`,
      type: "mawasim", typeLabel: "تنفيذ خدمات مواسم", programType: "mawasim",
      requestId: request.id, requestNumber: appointment.number,
      title: `تنفيذ خدمات مواسم: ${request.mosqueName}`, mosqueName: request.mosqueName, mosqueCity: request.city,
      date: appointment.date, startTime: appointment.startTime || undefined, endTime: appointment.endTime || undefined,
      assignedToId: appointment.assignee ?? null, assignedToName: appointment.assigneeName || "غير محدد",
      status: appointment.status,
      linkUrl: `/mawasim/requests/${request.seasonId}/${request.id}`,
    }));
  });
}

async function assertCanManageCustomEvent(db: any, id: number, userId: number) {
  const access = calendarAccess(await calculateUserPermissions(userId));
  if (!access.canCreateCustom || !access.canView("custom")) throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لإدارة الحدث المخصص" });
  const [event] = await db.select().from(customCalendarEvents).where(eq(customCalendarEvents.id, id)).limit(1);
  if (!event) throw new TRPCError({ code: "NOT_FOUND", message: "الحدث غير موجود" });
  if (event.createdBy !== userId) throw new TRPCError({ code: "FORBIDDEN", message: "يمكنك إدارة الأحداث التي أضفتها فقط" });
}

export const calendarRouter = router({
  // 1. جلب المواعيد الموحدة (الزيارات الميدانية + الاستجابة السريعة + التقرير الختامي + الأحداث المخصصة)
  getUnifiedEvents: protectedProcedure
    .input(
      z.object({
        startDate: z.string().optional(), // YYYY-MM-DD
        endDate: z.string().optional(), // YYYY-MM-DD
        types: z.array(z.enum(UNIFIED_CALENDAR_EVENT_TYPES)).optional(),
        ownFieldVisitsOnly: z.boolean().optional(),
        eventType: z.enum(["all", ...UNIFIED_CALENDAR_EVENT_TYPES]).default("all"),
        assignedTo: z.number().optional().nullable(),
        programType: z.string().optional().nullable(),
        search: z.string().optional().nullable(),
      })
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const unifiedEvents: any[] = [];
      const search = input.search?.trim().toLowerCase() || "";

      // تطبيق صلاحيات أنواع المواعيد ونطاق الزيارات الخاصة بالمستخدم
      const permissions = await calculateUserPermissions(ctx.user.id);
      const access = calendarAccess(permissions);
      if (!access.canRead) throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض المواعيد" });
      const canView = (type: UnifiedCalendarEventType) => access.canView(type) && (!input.types || input.types.includes(type));
      const enforceOwnOnly = access.ownFieldVisitsOnly || input.ownFieldVisitsOnly === true;

      // -------------------------------------------------------------
      // 1. الزيارات الميدانية (Field Visits)
      // -------------------------------------------------------------
      if (canView("field_visit") && (input.eventType === "all" || input.eventType === "field_visit")) {
        const visitConditions: any[] = [
          sql`${fieldVisits.scheduledDate} IS NOT NULL`,
          sql`COALESCE(${fieldVisits.status}, 'scheduled') != 'cancelled'`,
        ];

        if (input.startDate) {
          visitConditions.push(sql`DATE(${fieldVisits.scheduledDate}) >= DATE(${input.startDate})`);
        }
        if (input.endDate) {
          visitConditions.push(sql`DATE(${fieldVisits.scheduledDate}) <= DATE(${input.endDate})`);
        }
        
        if (enforceOwnOnly) {
          visitConditions.push(eq(fieldVisits.assignedTo, ctx.user.id));
        } else if (input.assignedTo) {
          visitConditions.push(eq(fieldVisits.assignedTo, input.assignedTo));
        }

        const rawVisits = await db
          .select({
            id: fieldVisits.id,
            scheduledDate: sql<string>`DATE_FORMAT(${fieldVisits.scheduledDate}, '%Y-%m-%d')`,
            scheduledTime: fieldVisits.scheduledTime,
            scheduleNotes: fieldVisits.scheduleNotes,
            status: fieldVisits.status,
            assignedToId: fieldVisits.assignedTo,
            assignedToName: users.name,
            assignedToRole: users.role,
            requestId: mosqueRequests.id,
            requestNumber: mosqueRequests.requestNumber,
            programType: mosqueRequests.programType,
            currentStage: mosqueRequests.currentStage,
            contactName: mosqueRequests.fieldVisitContactName,
            contactPhone: mosqueRequests.fieldVisitContactPhone,
            mosqueName: mosques.name,
            mosqueCity: mosques.city,
          })
          .from(fieldVisits)
          .innerJoin(mosqueRequests, eq(fieldVisits.requestId, mosqueRequests.id))
          .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
          .leftJoin(users, eq(fieldVisits.assignedTo, users.id))
          .where(and(...visitConditions));

        const existingVisitRequestIds = new Set<number>();

        for (const v of rawVisits) {
          if (v.requestId) existingVisitRequestIds.add(v.requestId);
          if (input.programType && v.programType !== input.programType) continue;
          if (search) {
            const matchesSearch = 
              v.requestNumber?.toLowerCase().includes(search) ||
              v.mosqueName?.toLowerCase().includes(search) ||
              v.mosqueCity?.toLowerCase().includes(search) ||
              v.assignedToName?.toLowerCase().includes(search) ||
              v.contactName?.toLowerCase().includes(search);
            if (!matchesSearch) continue;
          }

          unifiedEvents.push({
            id: `visit-${v.id}`,
            rawId: v.id,
            type: "field_visit",
            typeLabel: "زيارة ميدانية",
            title: `معاينة ميدانية: ${v.mosqueName || v.requestNumber}`,
            description: v.scheduleNotes || "زيارة ومعاينة ميدانية للطلب",
            date: v.scheduledDate,
            startTime: v.scheduledTime || "09:00",
            endTime: undefined,
            assignedToId: v.assignedToId,
            assignedToName: v.assignedToName || "غير محدد",
            assignedToRole: v.assignedToRole,
            requestId: v.requestId,
            requestNumber: v.requestNumber,
            programType: v.programType,
            currentStage: v.currentStage,
            mosqueName: v.mosqueName,
            mosqueCity: v.mosqueCity,
            location: v.mosqueName ? `${v.mosqueName} - ${v.mosqueCity || ''}` : undefined,
            contactName: v.contactName,
            contactPhone: v.contactPhone,
            priority: "medium",
            status: v.status || "scheduled",
            colorTheme: {
              badgeBg: "bg-purple-100 dark:bg-purple-950/60",
              badgeText: "text-purple-800 dark:text-purple-300",
              border: "border-purple-300 dark:border-purple-800",
              dot: "bg-purple-600 dark:bg-purple-400",
              gradient: "from-purple-500 to-indigo-600",
            },
            linkUrl: `/requests/${v.requestId}`,
          });
        }

        // جلب الزيارات المجدولة المباشرة في جدول mosque_requests للطلبات التي لا تملك سجلاً في field_visits
        const reqVisitConditions: any[] = [
          sql`${mosqueRequests.fieldVisitScheduledDate} IS NOT NULL`,
        ];

        if (input.startDate) {
          reqVisitConditions.push(sql`DATE(${mosqueRequests.fieldVisitScheduledDate}) >= DATE(${input.startDate})`);
        }
        if (input.endDate) {
          reqVisitConditions.push(sql`DATE(${mosqueRequests.fieldVisitScheduledDate}) <= DATE(${input.endDate})`);
        }
        
        if (enforceOwnOnly) {
          reqVisitConditions.push(eq(mosqueRequests.fieldVisitAssignedTo, ctx.user.id));
        } else if (input.assignedTo) {
          reqVisitConditions.push(eq(mosqueRequests.fieldVisitAssignedTo, input.assignedTo));
        }

        const rawReqVisits = await db
          .select({
            id: mosqueRequests.id,
            scheduledDate: sql<string>`DATE_FORMAT(${mosqueRequests.fieldVisitScheduledDate}, '%Y-%m-%d')`,
            scheduledTime: mosqueRequests.fieldVisitScheduledTime,
            requestNumber: mosqueRequests.requestNumber,
            programType: mosqueRequests.programType,
            currentStage: mosqueRequests.currentStage,
            contactName: mosqueRequests.fieldVisitContactName,
            contactPhone: mosqueRequests.fieldVisitContactPhone,
            assignedToId: mosqueRequests.fieldVisitAssignedTo,
            assignedToName: users.name,
            assignedToRole: users.role,
            mosqueName: mosques.name,
            mosqueCity: mosques.city,
          })
          .from(mosqueRequests)
          .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
          .leftJoin(users, eq(mosqueRequests.fieldVisitAssignedTo, users.id))
          .where(and(...reqVisitConditions));

        for (const rv of rawReqVisits) {
          if (existingVisitRequestIds.has(rv.id)) continue;
          if (input.programType && rv.programType !== input.programType) continue;
          if (search) {
            const matchesSearch = 
              rv.requestNumber?.toLowerCase().includes(search) ||
              rv.mosqueName?.toLowerCase().includes(search) ||
              rv.mosqueCity?.toLowerCase().includes(search) ||
              rv.assignedToName?.toLowerCase().includes(search) ||
              rv.contactName?.toLowerCase().includes(search);
            if (!matchesSearch) continue;
          }

          unifiedEvents.push({
            id: `req-visit-${rv.id}`,
            rawId: rv.id,
            type: "field_visit",
            typeLabel: "زيارة ميدانية",
            title: `معاينة ميدانية: ${rv.mosqueName || rv.requestNumber}`,
            description: "زيارة ومعاينة ميدانية مجدولة للطلب",
            date: rv.scheduledDate,
            startTime: rv.scheduledTime || "09:00",
            endTime: undefined,
            assignedToId: rv.assignedToId,
            assignedToName: rv.assignedToName || "غير محدد",
            assignedToRole: rv.assignedToRole,
            requestId: rv.id,
            requestNumber: rv.requestNumber,
            programType: rv.programType,
            currentStage: rv.currentStage,
            mosqueName: rv.mosqueName,
            mosqueCity: rv.mosqueCity,
            location: rv.mosqueName ? `${rv.mosqueName} - ${rv.mosqueCity || ''}` : undefined,
            contactName: rv.contactName,
            contactPhone: rv.contactPhone,
            priority: "medium",
            status: "scheduled",
            colorTheme: {
              badgeBg: "bg-purple-100 dark:bg-purple-950/60",
              badgeText: "text-purple-800 dark:text-purple-300",
              border: "border-purple-300 dark:border-purple-800",
              dot: "bg-purple-600 dark:bg-purple-400",
              gradient: "from-purple-500 to-indigo-600",
            },
            linkUrl: `/requests/${rv.id}`,
          });
        }
      }

      // -------------------------------------------------------------
      // 2. الاستجابة السريعة (Quick Response)
      // -------------------------------------------------------------
      if (canView("quick_response") && (input.eventType === "all" || input.eventType === "quick_response")) {
        const quickConditions: any[] = [
          eq(mosqueRequests.requestTrack, "quick_response"),
          sql`${mosqueRequests.quickResponseScheduledDate} IS NOT NULL`,
        ];

        if (input.startDate) {
          quickConditions.push(sql`DATE(${mosqueRequests.quickResponseScheduledDate}) >= DATE(${input.startDate})`);
        }
        if (input.endDate) {
          quickConditions.push(sql`DATE(${mosqueRequests.quickResponseScheduledDate}) <= DATE(${input.endDate})`);
        }
        
        if (enforceOwnOnly) {
          quickConditions.push(eq(mosqueRequests.assignedTo, ctx.user.id));
        } else if (input.assignedTo) {
          quickConditions.push(eq(mosqueRequests.assignedTo, input.assignedTo));
        }

        const rawQuick = await db
          .select({
            id: mosqueRequests.id,
            scheduledDate: sql<string>`DATE_FORMAT(${mosqueRequests.quickResponseScheduledDate}, '%Y-%m-%d')`,
            scheduledTime: mosqueRequests.quickResponseScheduledTime,
            requestNumber: mosqueRequests.requestNumber,
            programType: mosqueRequests.programType,
            currentStage: mosqueRequests.currentStage,
            status: mosqueRequests.status,
            assignedToId: mosqueRequests.assignedTo,
            assignedToName: users.name,
            assignedToRole: users.role,
            contactName: mosqueRequests.fieldVisitContactName,
            contactPhone: mosqueRequests.fieldVisitContactPhone,
            technicalEvalJustification: mosqueRequests.technicalEvalJustification,
            mosqueName: mosques.name,
            mosqueCity: mosques.city,
          })
          .from(mosqueRequests)
          .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
          .leftJoin(users, eq(mosqueRequests.assignedTo, users.id))
          .where(and(...quickConditions));

        for (const q of rawQuick) {
          if (input.programType && q.programType !== input.programType) continue;
          if (search) {
            const matchesSearch = 
              q.requestNumber?.toLowerCase().includes(search) ||
              q.mosqueName?.toLowerCase().includes(search) ||
              q.mosqueCity?.toLowerCase().includes(search) ||
              q.assignedToName?.toLowerCase().includes(search) ||
              q.contactName?.toLowerCase().includes(search);
            if (!matchesSearch) continue;
          }

          unifiedEvents.push({
            id: `quick-${q.id}`,
            rawId: q.id,
            type: "quick_response",
            typeLabel: "استجابة سريعة",
            title: `استجابة سريعة: ${q.mosqueName || q.requestNumber}`,
            description: q.technicalEvalJustification || "تنفيذ زيارة وخدمة استجابة سريعة فورية",
            date: q.scheduledDate,
            startTime: q.scheduledTime || "10:00",
            endTime: undefined,
            assignedToId: q.assignedToId,
            assignedToName: q.assignedToName || "غير محدد",
            assignedToRole: q.assignedToRole,
            requestId: q.id,
            requestNumber: q.requestNumber,
            programType: q.programType,
            currentStage: q.currentStage,
            mosqueName: q.mosqueName,
            mosqueCity: q.mosqueCity,
            location: q.mosqueName ? `${q.mosqueName} - ${q.mosqueCity || ''}` : undefined,
            contactName: q.contactName,
            contactPhone: q.contactPhone,
            priority: "high",
            status: q.status || "in_progress",
            colorTheme: {
              badgeBg: "bg-amber-100 dark:bg-amber-950/60",
              badgeText: "text-amber-800 dark:text-amber-300",
              border: "border-amber-300 dark:border-amber-800",
              dot: "bg-amber-500 dark:bg-amber-400",
              gradient: "from-amber-500 to-orange-600",
            },
            linkUrl: `/requests/${q.id}`,
          });
        }
      }

      // -------------------------------------------------------------
      // 3. التقرير الختامي (Final Report)
      // -------------------------------------------------------------
      if (canView("final_report") && (input.eventType === "all" || input.eventType === "final_report")) {
        const finalConditions: any[] = [
          sql`${mosqueRequests.finalReportScheduledDate} IS NOT NULL`,
        ];

        if (input.startDate) {
          finalConditions.push(sql`DATE(${mosqueRequests.finalReportScheduledDate}) >= DATE(${input.startDate})`);
        }
        if (input.endDate) {
          finalConditions.push(sql`DATE(${mosqueRequests.finalReportScheduledDate}) <= DATE(${input.endDate})`);
        }
        
        if (enforceOwnOnly) {
          finalConditions.push(eq(mosqueRequests.finalReportAssignedTo, ctx.user.id));
        } else if (input.assignedTo) {
          finalConditions.push(eq(mosqueRequests.finalReportAssignedTo, input.assignedTo));
        }

        const rawFinal = await db
          .select({
            id: mosqueRequests.id,
            scheduledDate: sql<string>`DATE_FORMAT(${mosqueRequests.finalReportScheduledDate}, '%Y-%m-%d')`,
            scheduledTime: mosqueRequests.finalReportScheduledTime,
            requestNumber: mosqueRequests.requestNumber,
            programType: mosqueRequests.programType,
            currentStage: mosqueRequests.currentStage,
            status: mosqueRequests.status,
            assignedToId: mosqueRequests.finalReportAssignedTo,
            assignedToName: users.name,
            assignedToRole: users.role,
            contactName: mosqueRequests.fieldVisitContactName,
            contactPhone: mosqueRequests.fieldVisitContactPhone,
            mosqueName: mosques.name,
            mosqueCity: mosques.city,
          })
          .from(mosqueRequests)
          .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
          .leftJoin(users, eq(mosqueRequests.finalReportAssignedTo, users.id))
          .where(and(...finalConditions));

        for (const f of rawFinal) {
          if (input.programType && f.programType !== input.programType) continue;
          if (search) {
            const matchesSearch = 
              f.requestNumber?.toLowerCase().includes(search) ||
              f.mosqueName?.toLowerCase().includes(search) ||
              f.mosqueCity?.toLowerCase().includes(search) ||
              f.assignedToName?.toLowerCase().includes(search) ||
              f.contactName?.toLowerCase().includes(search);
            if (!matchesSearch) continue;
          }

          unifiedEvents.push({
            id: `final-${f.id}`,
            rawId: f.id,
            type: "final_report",
            typeLabel: "تقرير ختامي",
            title: `إعداد التقرير الختامي: ${f.mosqueName || f.requestNumber}`,
            description: "إعداد ورفع التقرير الختامي وتوثيق المشروع للإغلاق النهائي",
            date: f.scheduledDate,
            startTime: f.scheduledTime || "11:00",
            endTime: undefined,
            assignedToId: f.assignedToId,
            assignedToName: f.assignedToName || "غير محدد",
            assignedToRole: f.assignedToRole,
            requestId: f.id,
            requestNumber: f.requestNumber,
            programType: f.programType,
            currentStage: f.currentStage,
            mosqueName: f.mosqueName,
            mosqueCity: f.mosqueCity,
            location: f.mosqueName ? `${f.mosqueName} - ${f.mosqueCity || ''}` : undefined,
            contactName: f.contactName,
            contactPhone: f.contactPhone,
            priority: "medium",
            status: f.status || "in_progress",
            colorTheme: {
              badgeBg: "bg-emerald-100 dark:bg-emerald-950/60",
              badgeText: "text-emerald-800 dark:text-emerald-300",
              border: "border-emerald-300 dark:border-emerald-800",
              dot: "bg-emerald-600 dark:bg-emerald-400",
              gradient: "from-emerald-500 to-teal-600",
            },
            linkUrl: `/requests/${f.id}`,
          });
        }
      }

      // -------------------------------------------------------------
      // 4. الأحداث والمهام المخصصة (Custom Events)
      // -------------------------------------------------------------
      if (canView("custom") && (input.eventType === "all" || input.eventType === "custom")) {
        const customConditions: any[] = [];

        if (input.startDate) {
          customConditions.push(sql`DATE(${customCalendarEvents.eventDate}) >= DATE(${input.startDate})`);
        }
        if (input.endDate) {
          customConditions.push(sql`DATE(${customCalendarEvents.eventDate}) <= DATE(${input.endDate})`);
        }
        
        if (enforceOwnOnly) {
          customConditions.push(eq(customCalendarEvents.assignedTo, ctx.user.id));
        } else if (input.assignedTo) {
          customConditions.push(eq(customCalendarEvents.assignedTo, input.assignedTo));
        }

        const rawCustom = await db
          .select({
            id: customCalendarEvents.id,
            title: customCalendarEvents.title,
            description: customCalendarEvents.description,
            eventType: customCalendarEvents.eventType,
            createdById: customCalendarEvents.createdBy,
            eventDate: sql<string>`DATE_FORMAT(${customCalendarEvents.eventDate}, '%Y-%m-%d')`,
            startTime: customCalendarEvents.startTime,
            endTime: customCalendarEvents.endTime,
            location: customCalendarEvents.location,
            priority: customCalendarEvents.priority,
            status: customCalendarEvents.status,
            assignedToId: customCalendarEvents.assignedTo,
            assignedToName: users.name,
            assignedToRole: users.role,
            requestId: customCalendarEvents.requestId,
            requestNumber: mosqueRequests.requestNumber,
            programType: mosqueRequests.programType,
            mosqueName: mosques.name,
          })
          .from(customCalendarEvents)
          .leftJoin(users, eq(customCalendarEvents.assignedTo, users.id))
          .leftJoin(mosqueRequests, eq(customCalendarEvents.requestId, mosqueRequests.id))
          .leftJoin(mosques, eq(customCalendarEvents.mosqueId, mosques.id))
          .where(customConditions.length > 0 ? and(...customConditions) : sql`1=1`);

        const eventTypeMap: Record<string, string> = {
          meeting: "اجتماع عمل",
          inspection: "معاينة خاصة",
          follow_up: "متابعة دورية",
          task: "مهمة ميدانية",
          custom: "حدث مخصص",
          other: "أخرى",
        };

        for (const c of rawCustom) {
          if (input.programType && c.programType && c.programType !== input.programType) continue;
          if (search) {
            const matchesSearch = 
              c.title?.toLowerCase().includes(search) ||
              c.description?.toLowerCase().includes(search) ||
              c.location?.toLowerCase().includes(search) ||
              c.assignedToName?.toLowerCase().includes(search) ||
              c.requestNumber?.toLowerCase().includes(search);
            if (!matchesSearch) continue;
          }

          unifiedEvents.push({
            id: `custom-${c.id}`,
            rawId: c.id,
            type: "custom",
            typeLabel: eventTypeMap[c.eventType] || "حدث مخصص",
            customCategory: c.eventType,
            createdById: c.createdById,
            title: c.title,
            description: c.description || undefined,
            date: c.eventDate,
            startTime: c.startTime || "09:00",
            endTime: c.endTime || undefined,
            assignedToId: c.assignedToId,
            assignedToName: c.assignedToName || "غير محدد",
            assignedToRole: c.assignedToRole,
            requestId: c.requestId || undefined,
            requestNumber: c.requestNumber || undefined,
            programType: c.programType || undefined,
            mosqueName: c.mosqueName || undefined,
            location: c.location || c.mosqueName || undefined,
            priority: c.priority || "medium",
            status: c.status || "scheduled",
            colorTheme: {
              badgeBg: "bg-blue-100 dark:bg-blue-950/60",
              badgeText: "text-blue-800 dark:text-blue-300",
              border: "border-blue-300 dark:border-blue-800",
              dot: "bg-blue-600 dark:bg-blue-400",
              gradient: "from-blue-500 to-cyan-600",
            },
            linkUrl: c.requestId ? `/requests/${c.requestId}` : undefined,
          });
        }
      }

      if (canView("mawasim") && ["all", "mawasim"].includes(input.eventType) && (!input.programType || input.programType === "mawasim")) {
        unifiedEvents.push(...await getMawasimAppointments(db, {
          userId: ctx.user.id, allSeasons: permissions.includes("mawasim.view"),
          assignedTo: enforceOwnOnly ? ctx.user.id : input.assignedTo,
          startDate: input.startDate, endDate: input.endDate, search,
        }));
      }

      // Sort by date ASC, then time ASC
      unifiedEvents.sort((a, b) => {
        const dateCompare = (a.date || "").localeCompare(b.date || "");
        if (dateCompare !== 0) return dateCompare;
        return (a.startTime || "00:00").localeCompare(b.startTime || "00:00");
      });

      return unifiedEvents;
    }),

  // 2. إنشاء حدث مخصص جديد
  createCustomEvent: permissionProcedure("appointments.create_custom")
    .input(
      z.object({
        title: z.string().min(2, "عنوان الحدث مطلوب"),
        description: z.string().optional(),
        eventType: z.string().default("custom"),
        eventDate: z.string(), // YYYY-MM-DD
        startTime: z.string().optional(),
        endTime: z.string().optional(),
        assignedTo: z.number().optional().nullable(),
        requestId: z.number().optional().nullable(),
        mosqueId: z.number().optional().nullable(),
        location: z.string().optional(),
        priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [result] = await db.insert(customCalendarEvents).values({
        title: input.title,
        description: input.description || null,
        eventType: input.eventType || "custom",
        eventDate: new Date(input.eventDate),
        startTime: input.startTime || null,
        endTime: input.endTime || null,
        assignedTo: input.assignedTo || null,
        requestId: input.requestId || null,
        mosqueId: input.mosqueId || null,
        location: input.location || null,
        priority: input.priority || "medium",
        status: "scheduled",
        createdBy: ctx.user.id,
      });

      // إرسال إشعار للموظف المسند إليه إذا وجد
      if (input.assignedTo && input.assignedTo !== ctx.user.id) {
        await createNotification({
          userId: input.assignedTo,
          title: "حدث/مهمة جديدة في التقويم",
          message: `تم إسناد مهمة جديدة إليك: ${input.title} بتاريخ ${input.eventDate}`,
          type: "system",
          relatedType: "calendar_event",
          relatedId: (result as any)?.insertId || 0,
        });
      }

      return { success: true, id: (result as any)?.insertId, message: "تم إضافة الحدث بنجاح" };
    }),

  // 3. تعديل حدث مخصص
  updateCustomEvent: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().min(2, "عنوان الحدث مطلوب"),
        description: z.string().optional(),
        eventType: z.string().optional(),
        eventDate: z.string(),
        startTime: z.string().optional(),
        endTime: z.string().optional(),
        assignedTo: z.number().optional().nullable(),
        requestId: z.number().optional().nullable(),
        mosqueId: z.number().optional().nullable(),
        location: z.string().optional(),
        priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
        status: z.enum(["scheduled", "completed", "cancelled"]).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await assertCanManageCustomEvent(db, input.id, ctx.user.id);
      await db.update(customCalendarEvents).set({
        title: input.title,
        description: input.description || null,
        eventType: input.eventType || "custom",
        eventDate: new Date(input.eventDate),
        startTime: input.startTime || null,
        endTime: input.endTime || null,
        assignedTo: input.assignedTo || null,
        requestId: input.requestId || null,
        mosqueId: input.mosqueId || null,
        location: input.location || null,
        priority: input.priority || "medium",
        status: input.status || "scheduled",
      }).where(eq(customCalendarEvents.id, input.id));

      return { success: true, message: "تم تعديل الحدث بنجاح" };
    }),

  // 4. حذف حدث مخصص
  deleteCustomEvent: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      await assertCanManageCustomEvent(db, input.id, ctx.user.id);
      await db.delete(customCalendarEvents).where(eq(customCalendarEvents.id, input.id));
      return { success: true, message: "تم حذف الحدث بنجاح" };
    }),

  // 5. إحصائيات سريعة للتقويم
  getCalendarSummaryStats: protectedProcedure
    .input(
      z.object({
        startDate: z.string(),
        endDate: z.string(),
        types: z.array(z.enum(UNIFIED_CALENDAR_EVENT_TYPES)).optional(),
        ownFieldVisitsOnly: z.boolean().optional(),
      })
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const todayStr = new Date().toISOString().split("T")[0];

      // التحقق من صلاحيات العرض
      const permissions = await calculateUserPermissions(ctx.user.id);
      const access = calendarAccess(permissions);
      if (!access.canRead) throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض المواعيد" });
      const canView = (type: UnifiedCalendarEventType) => access.canView(type) && (!input.types || input.types.includes(type));
      const enforceOwnOnly = access.ownFieldVisitsOnly || input.ownFieldVisitsOnly === true;

      // 1. عدد الزيارات الميدانية (دمج الجدولين بدون تكرار)
      const visitCountConditions: any[] = [
        sql`${fieldVisits.scheduledDate} IS NOT NULL`,
        sql`COALESCE(${fieldVisits.status}, 'scheduled') != 'cancelled'`,
        sql`DATE(${fieldVisits.scheduledDate}) >= DATE(${input.startDate})`,
        sql`DATE(${fieldVisits.scheduledDate}) <= DATE(${input.endDate})`
      ];
      if (enforceOwnOnly) {
        visitCountConditions.push(eq(fieldVisits.assignedTo, ctx.user.id));
      }

      const [fieldVisitsCount] = canView("field_visit") ? await db
        .select({ count: sql<number>`count(DISTINCT ${fieldVisits.requestId})` })
        .from(fieldVisits)
        .where(and(...visitCountConditions)) : [{ count: 0 }];

      const reqVisitCountConditions: any[] = [
        sql`${mosqueRequests.fieldVisitScheduledDate} IS NOT NULL`,
        sql`DATE(${mosqueRequests.fieldVisitScheduledDate}) >= DATE(${input.startDate})`,
        sql`DATE(${mosqueRequests.fieldVisitScheduledDate}) <= DATE(${input.endDate})`,
        sql`${mosqueRequests.id} NOT IN (SELECT requestId FROM field_visits WHERE scheduledDate IS NOT NULL AND COALESCE(status, 'scheduled') != 'cancelled')`
      ];
      if (enforceOwnOnly) {
        reqVisitCountConditions.push(eq(mosqueRequests.fieldVisitAssignedTo, ctx.user.id));
      }

      const [reqVisitsCount] = canView("field_visit") ? await db
        .select({ count: sql<number>`count(*)` })
        .from(mosqueRequests)
        .where(and(...reqVisitCountConditions)) : [{ count: 0 }];

      // 2. عدد مهام الاستجابة السريعة
      const quickCountConditions: any[] = [
        eq(mosqueRequests.requestTrack, "quick_response"),
        sql`${mosqueRequests.quickResponseScheduledDate} IS NOT NULL`,
        sql`DATE(${mosqueRequests.quickResponseScheduledDate}) >= DATE(${input.startDate})`,
        sql`DATE(${mosqueRequests.quickResponseScheduledDate}) <= DATE(${input.endDate})`
      ];


      if (enforceOwnOnly) quickCountConditions.push(eq(mosqueRequests.assignedTo, ctx.user.id));
      const [quickResponseCount] = canView("quick_response") ? await db
        .select({ count: sql<number>`count(*)` })
        .from(mosqueRequests)
        .where(and(...quickCountConditions)) : [{ count: 0 }];

      // 3. عدد التقارير الختامية
      const finalCountConditions: any[] = [
        sql`${mosqueRequests.finalReportScheduledDate} IS NOT NULL`,
        sql`DATE(${mosqueRequests.finalReportScheduledDate}) >= DATE(${input.startDate})`,
        sql`DATE(${mosqueRequests.finalReportScheduledDate}) <= DATE(${input.endDate})`
      ];


      if (enforceOwnOnly) finalCountConditions.push(eq(mosqueRequests.finalReportAssignedTo, ctx.user.id));
      const [finalReportsCount] = canView("final_report") ? await db
        .select({ count: sql<number>`count(*)` })
        .from(mosqueRequests)
        .where(and(...finalCountConditions)) : [{ count: 0 }];

      // 4. عدد الأحداث المخصصة
      const customCountConditions: any[] = [
        sql`DATE(${customCalendarEvents.eventDate}) >= DATE(${input.startDate})`,
        sql`DATE(${customCalendarEvents.eventDate}) <= DATE(${input.endDate})`
      ];


      if (enforceOwnOnly) customCountConditions.push(eq(customCalendarEvents.assignedTo, ctx.user.id));
      const [customEventsCount] = canView("custom") ? await db
        .select({ count: sql<number>`count(*)` })
        .from(customCalendarEvents)
        .where(and(...customCountConditions)) : [{ count: 0 }];

      // 5. مواعيد اليوم
      const todayVisitCond: any[] = [
        sql`DATE(${fieldVisits.scheduledDate}) = DATE(${todayStr})`, 
        sql`COALESCE(${fieldVisits.status}, 'scheduled') != 'cancelled'`
      ];
      if (enforceOwnOnly) todayVisitCond.push(eq(fieldVisits.assignedTo, ctx.user.id));

      const todayReqCond: any[] = [
        sql`DATE(${mosqueRequests.fieldVisitScheduledDate}) = DATE(${todayStr})`, 
        sql`${mosqueRequests.id} NOT IN (SELECT requestId FROM field_visits WHERE scheduledDate IS NOT NULL AND COALESCE(status, 'scheduled') != 'cancelled')`
      ];
      if (enforceOwnOnly) todayReqCond.push(eq(mosqueRequests.fieldVisitAssignedTo, ctx.user.id));

      const todayQuickCond: any[] = [
        eq(mosqueRequests.requestTrack, "quick_response"), 
        sql`DATE(${mosqueRequests.quickResponseScheduledDate}) = DATE(${todayStr})`
      ];


      const todayFinalCond: any[] = [
        sql`DATE(${mosqueRequests.finalReportScheduledDate}) = DATE(${todayStr})`
      ];


      const todayCustomCond: any[] = [
        sql`DATE(${customCalendarEvents.eventDate}) = DATE(${todayStr})`
      ];


      if (enforceOwnOnly) {
        todayQuickCond.push(eq(mosqueRequests.assignedTo, ctx.user.id));
        todayFinalCond.push(eq(mosqueRequests.finalReportAssignedTo, ctx.user.id));
        todayCustomCond.push(eq(customCalendarEvents.assignedTo, ctx.user.id));
      }
      const [todayFieldVisits] = canView("field_visit") ? await db.select({ count: sql<number>`count(DISTINCT ${fieldVisits.requestId})` }).from(fieldVisits).where(and(...todayVisitCond)) : [{ count: 0 }];
      const [todayReqVisits] = canView("field_visit") ? await db.select({ count: sql<number>`count(*)` }).from(mosqueRequests).where(and(...todayReqCond)) : [{ count: 0 }];
      const [todayQuick] = canView("quick_response") ? await db.select({ count: sql<number>`count(*)` }).from(mosqueRequests).where(and(...todayQuickCond)) : [{ count: 0 }];
      const [todayFinal] = canView("final_report") ? await db.select({ count: sql<number>`count(*)` }).from(mosqueRequests).where(and(...todayFinalCond)) : [{ count: 0 }];
      const [todayCustom] = canView("custom") ? await db.select({ count: sql<number>`count(*)` }).from(customCalendarEvents).where(and(...todayCustomCond)) : [{ count: 0 }];

      const mawasimAppointments = canView("mawasim") ? await getMawasimAppointments(db, {
        userId: ctx.user.id, allSeasons: permissions.includes("mawasim.view"),
        assignedTo: enforceOwnOnly ? ctx.user.id : undefined,
        startDate: input.startDate < todayStr ? input.startDate : todayStr,
        endDate: input.endDate > todayStr ? input.endDate : todayStr,
      }) : [];
      const mawasimCount = mawasimAppointments.filter(event => event.date >= input.startDate && event.date <= input.endDate).length;

      const vCount = Number(fieldVisitsCount?.count || 0) + Number(reqVisitsCount?.count || 0);
      const qCount = Number(quickResponseCount?.count || 0);
      const fCount = Number(finalReportsCount?.count || 0);
      const cCount = Number(customEventsCount?.count || 0);
      const tCount = Number(todayFieldVisits?.count || 0) + Number(todayReqVisits?.count || 0) + Number(todayQuick?.count || 0) + Number(todayFinal?.count || 0) + Number(todayCustom?.count || 0);

      return {
        fieldVisits: vCount,
        quickResponse: qCount,
        finalReports: fCount,
        customEvents: cCount,
        mawasimAppointments: mawasimCount,
        total: vCount + qCount + fCount + cCount + mawasimCount,
        todayCount: tCount + mawasimAppointments.filter(event => event.date === todayStr).length,
      };
    }),
});

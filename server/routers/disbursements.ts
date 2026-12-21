import { z } from "zod";
import { router, protectedProcedure } from "../_core/trpc";
import { permissionProcedure, checkPermission } from "../permissions";
import { getDb } from "../db";
import { getOrderBoqAllocations } from "../boqPayments";
import { boqAllocationsSchema, boqQuantityUnits } from "../../shared/boqPayments";
import {
  disbursementRequests,
  disbursementOrders,
  disbursementOrderNotes,
  disbursementRequestStatuses,
  disbursementOrderStatuses,
  projects,
  contractsEnhanced,
  contractPayments,
  payments,
  suppliers,
  users,
  notifications,
  donationOpportunities,
  mosqueRequests,
  mosques,
  userRoleAssignments,
  roles,
  projectFinancialDetails,
  projectChangeOrders,
  receiptVouchers,
  fundMovements,
  quantitySchedules,
  custodyRequests,
  progressReports,
} from "../../drizzle/schema";
import { eq, desc, asc, count, and, sql, isNull, isNotNull, or, like, inArray, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createNotification, notifyDisbursementRequestCreation, notifyDisbursementOrderCreation, notifyDisbursementOrderApproval, notifyDisbursementOrderRejection, sendEmailNotification } from "./notifications";
import { sendSms } from "../services/sms";
import { hasMawasimBatchPaymentMetadata } from "../services/mawasimPayments";
import { triggerBeneficiarySatisfactionSurvey } from "./requests";
import { lockFund, postFundDisbursement } from "../fund";

// جلب وتدقيق تقرير الإنجاز المرتبط بطلب أو أمر الصرف
async function resolveLinkedProgressReport(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  request: {
    attachmentsJson?: string | null;
    contractPaymentId?: number | null;
    paymentId?: number | null;
    description?: string | null;
    title?: string | null;
    projectId?: number | null;
  } | null | undefined
) {
  if (!request) return null;
  try {
    let reportId: number | null = null;
    let reportNumber: string | null = null;

    if (request.attachmentsJson) {
      try {
        const atts = typeof request.attachmentsJson === "string" ? JSON.parse(request.attachmentsJson) : request.attachmentsJson;
        if (Array.isArray(atts)) {
          const linkedAtt = atts.find((a: any) => a.name === "linked_request_info");
          if (linkedAtt && linkedAtt.url) {
            const parsed = typeof linkedAtt.url === "string" ? JSON.parse(linkedAtt.url) : linkedAtt.url;
            if (parsed.reportId) reportId = Number(parsed.reportId);
            if (parsed.reportNumber) reportNumber = String(parsed.reportNumber);
          }
        }
      } catch (e) {}
    }

    if (reportId && !isNaN(reportId)) {
      const [found] = await db
        .select({
          id: progressReports.id,
          reportNumber: progressReports.reportNumber,
          title: progressReports.title,
          recommendations: progressReports.recommendations,
          workSummary: progressReports.workSummary,
          actualProgress: progressReports.actualProgress,
          plannedProgress: progressReports.plannedProgress,
          status: progressReports.status,
          reportDate: progressReports.reportDate,
        })
        .from(progressReports)
        .where(eq(progressReports.id, reportId));
      if (found) return found;
    }

    if (reportNumber) {
      const [found] = await db
        .select({
          id: progressReports.id,
          reportNumber: progressReports.reportNumber,
          title: progressReports.title,
          recommendations: progressReports.recommendations,
          workSummary: progressReports.workSummary,
          actualProgress: progressReports.actualProgress,
          plannedProgress: progressReports.plannedProgress,
          status: progressReports.status,
          reportDate: progressReports.reportDate,
        })
        .from(progressReports)
        .where(eq(progressReports.reportNumber, reportNumber));
      if (found) return found;
    }

    // مطابقة رقم التقرير إذا ورد في نص العنوان أو الوصف (مثل: RPT-2026-...)
    const textToSearch = `${request.title || ""} ${request.description || ""}`;
    const rptMatch = textToSearch.match(/RPT-\d{4}-\d+/i);
    if (rptMatch) {
      const [found] = await db
        .select({
          id: progressReports.id,
          reportNumber: progressReports.reportNumber,
          title: progressReports.title,
          recommendations: progressReports.recommendations,
          workSummary: progressReports.workSummary,
          actualProgress: progressReports.actualProgress,
          plannedProgress: progressReports.plannedProgress,
          status: progressReports.status,
          reportDate: progressReports.reportDate,
        })
        .from(progressReports)
        .where(eq(progressReports.reportNumber, rptMatch[0]));
      if (found) return found;
    }

    // محاولة المطابقة عبر المشروع ومعرف الدفعة المذكورة في ملخص التقرير
    if (request.projectId && request.contractPaymentId) {
      const reports = await db
        .select({
          id: progressReports.id,
          reportNumber: progressReports.reportNumber,
          title: progressReports.title,
          recommendations: progressReports.recommendations,
          workSummary: progressReports.workSummary,
          actualProgress: progressReports.actualProgress,
          plannedProgress: progressReports.plannedProgress,
          status: progressReports.status,
          reportDate: progressReports.reportDate,
        })
        .from(progressReports)
        .where(eq(progressReports.projectId, request.projectId));
      
      const matched = reports.find(r => 
        (r.workSummary && r.workSummary.includes(`[معرف الدفعة: ${request.contractPaymentId}]`)) ||
        (r.workSummary && r.workSummary.includes(`[معرف المستخلص: ${request.contractPaymentId}]`))
      );
      if (matched) return matched;
    }

    // محاولة مطابقة المستخلصات التابعة للمشروع إذا كان الطلب لمستخلص
    if (request.projectId) {
      const isInvoiceRequest = (request.title && request.title.includes("مستخلص")) ||
                               (request.description && request.description.includes("مستخلص"));
      if (isInvoiceRequest) {
        const reports = await db
          .select({
            id: progressReports.id,
            reportNumber: progressReports.reportNumber,
            title: progressReports.title,
            recommendations: progressReports.recommendations,
            workSummary: progressReports.workSummary,
            actualProgress: progressReports.actualProgress,
            plannedProgress: progressReports.plannedProgress,
            status: progressReports.status,
            reportDate: progressReports.reportDate,
          })
          .from(progressReports)
          .where(eq(progressReports.projectId, request.projectId));

        const invoiceReport = reports.find(r =>
          (r.workSummary && /\[نوع:\s*مستخلص/i.test(r.workSummary)) ||
          (r.title && r.title.includes("مستخلص"))
        );
        if (invoiceReport) return invoiceReport;
      }
    }
  } catch (err) {
    console.error("Error resolving linked progress report:", err);
  }
  return null;
}

// توليد رقم طلب صرف
async function generateDisbursementRequestNumber(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  isDirect: boolean = false
): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = isDirect ? `DRD-${currentYear}-` : `DR-${currentYear}-`;
  
  const [lastRequest] = await db
    .select({ requestNumber: disbursementRequests.requestNumber })
    .from(disbursementRequests)
    .where(like(disbursementRequests.requestNumber, `${prefix}%`))
    .orderBy(desc(disbursementRequests.requestNumber))
    .limit(1);
    
  let sequence = 1;
  if (lastRequest && lastRequest.requestNumber) {
    const parts = lastRequest.requestNumber.split("-");
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastSeq)) {
      sequence = lastSeq + 1;
    }
  }
  
  return `${prefix}${sequence.toString().padStart(4, "0")}`;
}

// توليد رقم أمر صرف
async function generateDisbursementOrderNumber(db: NonNullable<Awaited<ReturnType<typeof getDb>>>): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `DO-${currentYear}-`;
  
  const [lastOrder] = await db
    .select({ orderNumber: disbursementOrders.orderNumber })
    .from(disbursementOrders)
    .where(like(disbursementOrders.orderNumber, `${prefix}%`))
    .orderBy(desc(disbursementOrders.orderNumber))
    .limit(1);
    
  let sequence = 1;
  if (lastOrder && lastOrder.orderNumber) {
    const parts = lastOrder.orderNumber.split("-");
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastSeq)) {
      sequence = lastSeq + 1;
    }
  }
  
  return `${prefix}${sequence.toString().padStart(4, "0")}`;
}

// تحويل طلب صرف معتمد تلقائياً إلى أمر صرف
export async function autoCreateDisbursementOrderFromRequest(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  requestId: number,
  currentUserId?: number | null
): Promise<{ id: number; orderNumber: string } | null> {
  const [request] = await db
    .select()
    .from(disbursementRequests)
    .where(eq(disbursementRequests.id, requestId));

  if (!request) return null;

  // التحقق من وجود أمر صرف سابق
  const [existingOrder] = await db
    .select()
    .from(disbursementOrders)
    .where(eq(disbursementOrders.disbursementRequestId, requestId));

  if (existingOrder) {
    if (existingOrder.status === "rejected") {
      if (existingOrder.sourceType === "mawasim" && hasMawasimBatchPaymentMetadata(request.attachmentsJson)) return null;
      await db
        .update(disbursementOrders)
        .set({
          amount: request.amount,
          status: "edited" as any,
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: null,
          rejectedRole: null,
          updatedAt: new Date(),
        })
        .where(eq(disbursementOrders.id, existingOrder.id));
    }
    return { id: existingOrder.id, orderNumber: existingOrder.orderNumber };
  }

  // استخراج بيانات المورد المخصص من المرفقات إن وجد
  let customSupplier: any = null;
  if (request.attachmentsJson) {
    try {
      const attachments = typeof request.attachmentsJson === "string"
        ? JSON.parse(request.attachmentsJson)
        : request.attachmentsJson;
      if (Array.isArray(attachments)) {
        const infoAttachment = attachments.find((a: any) => a.name === "custom_supplier_info");
        if (infoAttachment && infoAttachment.url) {
          customSupplier = typeof infoAttachment.url === "string"
            ? JSON.parse(infoAttachment.url)
            : infoAttachment.url;
        }
      }
    } catch (e) {
      console.error("Error parsing custom supplier for auto order creation:", e);
    }
  }

  // جلب بيانات العقد المرتبط إن وجد
  let contract: any = null;
  if (request.contractId) {
    const [c] = await db
      .select()
      .from(contractsEnhanced)
      .where(eq(contractsEnhanced.id, request.contractId))
      .limit(1);
    contract = c;
  }

  if (!contract && request.projectId) {
    const [c] = await db
      .select()
      .from(contractsEnhanced)
      .where(
        and(
          eq(contractsEnhanced.projectId, request.projectId),
          sql`${contractsEnhanced.status} IN ('approved', 'active')`
        )
      )
      .orderBy(desc(contractsEnhanced.createdAt))
      .limit(1);
    contract = c;
  }

  // جلب اسم المشروع والـ requestId التابع للمشروع
  let projectName = "";
  let projectRequestId: number | null = null;
  if (request.projectId) {
    const [p] = await db
      .select({ name: projects.name, requestId: projects.requestId })
      .from(projects)
      .where(eq(projects.id, request.projectId))
      .limit(1);
    if (p) {
      projectName = p.name;
      projectRequestId = p.requestId;
    }
  }

  const beneficiaryName =
    customSupplier?.name ||
    contract?.secondPartyName ||
    projectName ||
    request.title ||
    "مستفيد غير محدد";

  const beneficiaryBank =
    customSupplier?.bank ||
    contract?.secondPartyBankName ||
    null;

  const beneficiaryIban =
    customSupplier?.iban ||
    contract?.secondPartyIban ||
    null;

  const beneficiaryAccountName =
    customSupplier?.bankAccountName ||
    customSupplier?.name ||
    contract?.secondPartyAccountName ||
    beneficiaryName;

  const sadadNumber = customSupplier?.sadadNumber || null;
  const billerCode = customSupplier?.billerCode || null;
  const adminFees = customSupplier?.adminFees !== undefined && customSupplier?.adminFees !== null
    ? String(customSupplier.adminFees)
    : (request.adminFees ? String(request.adminFees) : "0.00");

  let contractPaymentItemsJson: string | null = null;
  let linkedRequestId: number | null = contract?.requestId || projectRequestId || null;

  if (contract?.paymentScheduleJson) {
    try {
      const schedule = typeof contract.paymentScheduleJson === "string"
        ? JSON.parse(contract.paymentScheduleJson)
        : contract.paymentScheduleJson;

      if (Array.isArray(schedule) && schedule.length > 0) {
        let matchedPayment = schedule.find(
          (sp: any) => String(sp.id) === String(request.contractPaymentId) || sp.name === request.title
        );
        if (!matchedPayment && request.contractPaymentId) {
          const [cp] = await db
            .select()
            .from(contractPayments)
            .where(eq(contractPayments.id, request.contractPaymentId))
            .limit(1);
          if (cp) {
            matchedPayment = schedule[cp.phaseOrder] || schedule.find((sp: any) => sp.name === cp.phaseName);
          }
        }
        if (!matchedPayment && schedule.length === 1) {
          matchedPayment = schedule[0];
        }
        if (matchedPayment?.items && Array.isArray(matchedPayment.items) && matchedPayment.items.length > 0) {
          contractPaymentItemsJson = JSON.stringify(matchedPayment.items);
        }
      }
    } catch (e) {
      console.error("Error resolving contract payment items for auto disbursement order:", e);
    }
  }

  if (!linkedRequestId && request.projectId) {
    try {
      const [p] = await db
        .select({ requestId: projects.requestId })
        .from(projects)
        .where(eq(projects.id, request.projectId))
        .limit(1);
      if (p?.requestId) linkedRequestId = p.requestId;
    } catch (e) {}
  }

  const orderNumber = await generateDisbursementOrderNumber(db);

  const [orderResult] = await db.insert(disbursementOrders).values({
    orderNumber,
    disbursementRequestId: request.id,
    amount: request.amount,
    beneficiaryName,
    beneficiaryBank,
    beneficiaryIban,
    beneficiaryAccountName,
    paymentMethod: "bank_transfer",
    sadadNumber,
    billerCode,
    adminFees,
    sourceType: request.contractId || contract?.id ? "contract" : undefined,
    itemsJson: contractPaymentItemsJson,
    requestId: linkedRequestId,
    status: "pending",
    createdBy: currentUserId || request.approvedBy || request.requestedBy || null,
  });

  const orderId = Number(orderResult.insertId);

  try {
    await notifyDisbursementOrderCreation(
      orderId,
      orderNumber,
      request.requestNumber,
      request.amount,
      request.projectId
    );
  } catch (e) {
    console.error("Error sending order creation notification:", e);
  }

  try {
    const managers = await db
      .select({ id: users.id })
      .from(users)
      .where(and(
        sql`${users.role} IN ('super_admin', 'system_admin', 'general_manager')`,
        isNull(users.deletedAt)
      ));

    for (const manager of managers) {
      await createNotification({
        userId: manager.id,
        title: "أمر صرف جديد يحتاج اعتماد",
        message: `تم تحويل طلب الصرف رقم ${request.requestNumber} ${
          projectName ? `للمشروع ${projectName}` : ""
        } تلقائياً إلى أمر صرف رقم ${orderNumber} بمبلغ ${Number(request.amount).toLocaleString("ar-SA")} ريال. يرجى الاعتماد.`,
        type: "warning",
        relatedType: "disbursement_order",
        relatedId: orderId,
      });
    }
  } catch (e) {
    console.error("Error sending manager notifications:", e);
  }

  return {
    id: orderId,
    orderNumber,
  };
}

export const disbursementsRouter = router({
  // عدد المعاملات المعلقة التي تتطلب إجراء/اعتماد من المستخدم الحالي
  getPendingActionCounts: protectedProcedure
    .query(async ({ ctx }) => {
      const db = await getDb();
      if (!db) return { pendingRequestsCount: 0, pendingOrdersCount: 0, hasPendingRequests: false, hasPendingOrders: false };

      const user = ctx.user;
      const userRole = user.role;
      const userEmail = user.email || "";

      // التحقق من الأدوار والمسؤوليات
      const isExecDirector =
        ["general_manager", "executive_director", "super_admin", "system_admin"].includes(userRole) ||
        userEmail === "ceo@manarah.org.sa" ||
        userEmail === "test10@gmail.com" ||
        (user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
        (user as any)?.customRole?.nameAr === "الرئيس التنفيذي";

      const isFinancial =
        ["financial", "financial_manager"].includes(userRole) ||
        userEmail === "solayani@manarah.org.sa" ||
        userEmail === "test2@gmail.com" ||
        (user as any)?.customRole?.nameAr === "الإدارة المالية" ||
        (user as any)?.customRole?.nameAr === "المدير المالي";

      // 1. طلبات الصرف المعلقة:
      // - تظهر النقطة الحمراء لمُعد/منشئ الطلب في المرحلة الأولى (pending / draft)
      // - تظهر للمدير التنفيذي بعد اعتماد منشئ الطلب في المرحلة الثانية (pending_executive)
      let pendingRequestsCount = 0;

      // أ) طلبات منشئ الطلب في المرحلة الأولى
      const [creatorPendingReq] = await db
        .select({ value: sql<number>`count(*)` })
        .from(disbursementRequests)
        .where(
          and(
            inArray(disbursementRequests.status, ["pending", "draft"]),
            eq(disbursementRequests.requestedBy, user.id)
          )
        );
      pendingRequestsCount += Number(creatorPendingReq?.value || 0);

      // ب) طلبات بانتظار اعتماد المدير التنفيذي
      if (isExecDirector) {
        const [execPendingReq] = await db
          .select({ value: sql<number>`count(*)` })
          .from(disbursementRequests)
          .where(eq(disbursementRequests.status, "pending_executive"));
        pendingRequestsCount += Number(execPendingReq?.value || 0);
      }

      // 2. أوامر الصرف المعلقة:
      // - تظهر النقطة الحمراء للمسؤول المالي في المرحلة الأولى (pending / draft / edited)
      // - تظهر للمدير التنفيذي بعد اعتماد المسؤول المالي في المرحلة الثانية (pending_executive)
      // - تظهر للمدير التنفيذي أيضاً عند طلب إلغاء اعتماد أمر صرف منفذ بانتظار تأكيده
      let pendingOrdersCount = 0;

      // أ) أوامر بانتظار اعتماد المسؤول المالي
      if (isFinancial) {
        const [finPendingOrders] = await db
          .select({ value: sql<number>`count(*)` })
          .from(disbursementOrders)
          .where(inArray(disbursementOrders.status, ["pending", "draft", "edited"]));
        pendingOrdersCount += Number(finPendingOrders?.value || 0);
      }

      // ب) أوامر بانتظار اعتماد المدير التنفيذي (المرحلة الثانية)
      if (isExecDirector) {
        const [execPendingOrders] = await db
          .select({ value: sql<number>`count(*)` })
          .from(disbursementOrders)
          .where(eq(disbursementOrders.status, "pending_executive"));
        pendingOrdersCount += Number(execPendingOrders?.value || 0);
      }

      // ج) أوامر بانتظار تأكيد إلغاء الاعتماد (حصراً للمدير التنفيذي دون المدير العام super_admin أو أي دور آخر)
      const isStrictExecDirector =
        !["super_admin", "system_admin"].includes(userRole) &&
        (
          userEmail.toLowerCase().trim() === "ceo@manarah.org.sa" ||
          userRole === "executive_director" ||
          userRole === "general_manager" ||
          (user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
          (user as any)?.customRole?.nameAr === "الرئيس التنفيذي"
        );

      if (isStrictExecDirector) {
        const [cancelPendingOrders] = await db
          .select({ value: sql<number>`count(*)` })
          .from(disbursementOrders)
          .where(
            and(
              eq(disbursementOrders.status, "executed"),
              eq(disbursementOrders.cancellationRequested, true)
            )
          );
        pendingOrdersCount += Number(cancelPendingOrders?.value || 0);
      }

      // 3. مركز الاعتماد المالي (صاحب الصلاحية / رئيس مجلس الإدارة):
      // - تظهر النقطة الحمراء عند وجود أوامر صرف بحالة "بانتظار اعتماد صاحب الصلاحية" (approved)
      let pendingBoardExecutiveCount = 0;
      const hasBoardChairmanPerm = 
        userRole === "board_chairman" ||
        ["super_admin", "system_admin"].includes(userRole) ||
        await checkPermission(user.id, "board_chairman") ||
        await checkPermission(user.id, "board_chairman_view") ||
        await checkPermission(user.id, "board_leadership.board_chairman") ||
        await checkPermission(user.id, "board_leadership.board_chairman_view") ||
        await checkPermission(user.id, "board.board_chairman") ||
        await checkPermission(user.id, "board.board_chairman_view");

      if (hasBoardChairmanPerm) {
        const [boardPendingOrders] = await db
          .select({ value: sql<number>`count(*)` })
          .from(disbursementOrders)
          .where(eq(disbursementOrders.status, "approved" as any));
        pendingBoardExecutiveCount = Number(boardPendingOrders?.value || 0);
      }

      return {
        pendingRequestsCount,
        pendingOrdersCount,
        pendingBoardExecutiveCount,
        hasPendingRequests: pendingRequestsCount > 0,
        hasPendingOrders: pendingOrdersCount > 0,
        hasPendingBoardExecutive: pendingBoardExecutiveCount > 0,
      };
    }),

  // ==================== طلبات الصرف ====================

  // جلب قائمة طلبات الصرف
  listRequests: permissionProcedure("disbursements.view")
    .input(
      z.object({
        projectId: z.number().optional(),
        status: z.string().optional(),
        requestType: z.string().optional(),
        search: z.string().optional(),
        page: z.number().default(1),
        limit: z.number().default(10),
        includeDirect: z.boolean().default(false).optional(),
      }).optional()
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const { projectId, status, requestType, search, page = 1, limit = 10, includeDirect = false } = input || {};

      const conditions = [];
      if (projectId) conditions.push(eq(disbursementRequests.projectId, projectId));
      if (status && status !== "all") conditions.push(eq(disbursementRequests.status, status as any));
      
      if (requestType === "custom") {
        conditions.push(isNull(disbursementRequests.projectId));
      } else if (requestType === "linked") {
        conditions.push(isNotNull(disbursementRequests.projectId));
      }

      if (!includeDirect) {
        conditions.push(eq(disbursementRequests.isDirect, false));
      }

      if (search) {
        const searchPattern = `%${search.toLowerCase()}%`;
        conditions.push(
          or(
            like(sql`LOWER(${disbursementRequests.requestNumber})`, searchPattern),
            like(sql`LOWER(${disbursementRequests.title})`, searchPattern),
            like(sql`LOWER(${disbursementRequests.description})`, searchPattern),
            like(sql`LOWER(${projects.name})`, searchPattern)
          )
        );
      }

      const requests = await db
        .select({
          id: disbursementRequests.id,
          requestNumber: disbursementRequests.requestNumber,
          title: disbursementRequests.title,
          description: disbursementRequests.description,
          amount: disbursementRequests.amount,
          paymentType: disbursementRequests.paymentType,
          completionPercentage: disbursementRequests.completionPercentage,
          attachmentsJson: disbursementRequests.attachmentsJson,
          status: disbursementRequests.status,
          requestedBy: disbursementRequests.requestedBy,
          requestedAt: disbursementRequests.requestedAt,
          dateMiladi: disbursementRequests.dateMiladi,
          projectId: disbursementRequests.projectId,
          contractId: disbursementRequests.contractId,
          projectName: projects.name,
          projectNumber: projects.projectNumber,
          requestedByName: users.name,
          contractPaymentId: disbursementRequests.contractPaymentId,
          paymentId: disbursementRequests.paymentId,
          fundRestrictionType: disbursementRequests.fundRestrictionType,
          rejectionReason: disbursementRequests.rejectionReason,
          isException: disbursementRequests.isException,
          creatorSignatureName: disbursementRequests.creatorSignatureName,
          approvalNotes: disbursementRequests.approvalNotes,
          orderId: disbursementOrders.id,
          orderNumber: disbursementOrders.orderNumber,
          orderStatus: disbursementOrders.status,
          supplierName: contractsEnhanced.secondPartyName,
          supplierBank: contractsEnhanced.secondPartyBankName,
          supplierIban: contractsEnhanced.secondPartyIban,
          supplierAccountName: contractsEnhanced.secondPartyAccountName,
        })
        .from(disbursementRequests)
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .leftJoin(users, eq(disbursementRequests.requestedBy, users.id))
        .leftJoin(disbursementOrders, eq(disbursementRequests.id, disbursementOrders.disbursementRequestId))
        .leftJoin(contractsEnhanced, eq(disbursementRequests.contractId, contractsEnhanced.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          sql`CASE 
            WHEN ${disbursementRequests.status} = 'pending_executive' THEN 0
            WHEN ${disbursementRequests.status} = 'pending' THEN 1
            WHEN ${disbursementRequests.status} = 'draft' THEN 2
            ELSE 3
          END ASC`,
          desc(disbursementRequests.createdAt)
        )
        .limit(limit)
        .offset((page - 1) * limit);

      const [countResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(disbursementRequests)
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      return {
        requests,
        total: countResult?.count || 0,
        page,
        limit,
      };
    }),

  // جلب طلب صرف بالتفصيل
  getRequestById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input, ctx }) => {
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const hasViewRequests = await checkPermission(ctx.user.id, "disbursements.view");
      const hasChairman = await checkPermission(ctx.user.id, "board_chairman");
      const hasChairmanView = await checkPermission(ctx.user.id, "board_chairman_view");

      if (!isAdmin && !hasViewRequests && !hasChairman && !hasChairmanView) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض تفاصيل طلب الصرف" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [request] = await db
        .select({
          id: disbursementRequests.id,
          requestNumber: disbursementRequests.requestNumber,
          title: disbursementRequests.title,
          description: disbursementRequests.description,
          amount: disbursementRequests.amount,
          adminFees: disbursementRequests.adminFees,
          paymentType: disbursementRequests.paymentType,
          completionPercentage: disbursementRequests.completionPercentage,
          attachmentsJson: disbursementRequests.attachmentsJson,
          status: disbursementRequests.status,
          requestedAt: disbursementRequests.requestedAt,
          approvedAt: disbursementRequests.approvedAt,
          approvalNotes: disbursementRequests.approvalNotes,
          rejectedAt: disbursementRequests.rejectedAt,
          rejectionReason: disbursementRequests.rejectionReason,
          projectId: disbursementRequests.projectId,
          contractId: disbursementRequests.contractId,
          contractPaymentId: disbursementRequests.contractPaymentId,
          paymentId: disbursementRequests.paymentId,
          requestedBy: disbursementRequests.requestedBy,
          requestedByName: users.name,
          requestedBySignatureName: users.signatureName,
          requestedBySignatureDepartment: users.signatureDepartment,
          requestedBySignatureUrl: users.signatureUrl,
          requestedByShowSignature: users.showSignatureInDocuments,
          creatorSignatureName: disbursementRequests.creatorSignatureName,
          creatorSignatureDepartment: disbursementRequests.creatorSignatureDepartment,
          creatorSignatureUrl: disbursementRequests.creatorSignatureUrl,
          executiveDirectorSignatureName: disbursementRequests.executiveDirectorSignatureName,
          executiveDirectorSignatureDepartment: disbursementRequests.executiveDirectorSignatureDepartment,
          executiveDirectorSignatureUrl: disbursementRequests.executiveDirectorSignatureUrl,
          isException: disbursementRequests.isException,
          exceptionApprovedBy: disbursementRequests.exceptionApprovedBy,
          showCreatorSignature: disbursementRequests.showCreatorSignature,
          showExecutiveDirectorSignature: disbursementRequests.showExecutiveDirectorSignature,
          dateMiladi: disbursementRequests.dateMiladi,
          fundingSourceName: disbursementRequests.fundingSourceName,
          fundRestrictionType: disbursementRequests.fundRestrictionType,
          fundRestrictedProjectId: disbursementRequests.fundRestrictedProjectId,
          supplierName: contractsEnhanced.secondPartyName,
          supplierBank: contractsEnhanced.secondPartyBankName,
          supplierIban: contractsEnhanced.secondPartyIban,
          supplierAccountName: contractsEnhanced.secondPartyAccountName,
        })
        .from(disbursementRequests)
        .leftJoin(users, eq(disbursementRequests.requestedBy, users.id))
        .leftJoin(contractsEnhanced, eq(disbursementRequests.contractId, contractsEnhanced.id))
        .where(eq(disbursementRequests.id, input.id));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب الصرف غير موجود" });
      }

      // جلب بيانات المشروع
      let project = null;
      let projId = request.projectId;

      // إذا لم يكن هناك projectId في الطلب، نحاول الحصول عليه من الدفعة أو العقد
      if (!projId && request.contractPaymentId) {
        const [paymentData] = await db
          .select({ contractId: contractPayments.contractId })
          .from(contractPayments)
          .where(eq(contractPayments.id, request.contractPaymentId));
        if (paymentData?.contractId) {
          const [c] = await db
            .select({ projectId: contractsEnhanced.projectId })
            .from(contractsEnhanced)
            .where(eq(contractsEnhanced.id, paymentData.contractId));
          if (c?.projectId) projId = c.projectId;
        }
      }
      if (!projId && request.contractId) {
        const [c] = await db
          .select({ projectId: contractsEnhanced.projectId })
          .from(contractsEnhanced)
          .where(eq(contractsEnhanced.id, request.contractId));
        if (c?.projectId) projId = c.projectId;
      }

      if (projId) {
        const [projectData] = await db
          .select({
            id: projects.id,
            name: projects.name,
            projectNumber: projects.projectNumber,
            budget: projects.budget,
            managerName: users.name,
            city: mosques.city,
            address: mosques.address,
            district: mosques.district,
            donorName: projects.donorName,
            programType: mosqueRequests.programType,
            programData: mosqueRequests.programData,
          })
          .from(projects)
          .leftJoin(users, eq(projects.managerId, users.id))
          .leftJoin(mosqueRequests, eq(projects.requestId, mosqueRequests.id))
          .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
          .where(eq(projects.id, projId));
        project = projectData || null;
      }

      // جلب فرصة التبرع المرتبطة بالمشروع إن وجدت
      let opportunity = null;
      let financialDetail = null;
      if (projId) {
        const [opportunityData] = await db
          .select({
            id: donationOpportunities.id,
            title: donationOpportunities.title,
            collectedAmount: donationOpportunities.collectedAmount,
            targetAmount: donationOpportunities.targetAmount,
            status: donationOpportunities.status,
          })
          .from(donationOpportunities)
          .where(eq(donationOpportunities.projectId, projId))
          .limit(1);
        opportunity = opportunityData || null;

        const [finDetail] = await db
          .select()
          .from(projectFinancialDetails)
          .where(eq(projectFinancialDetails.projectId, projId));
        financialDetail = finDetail || null;
      }

      // جلب بيانات العقد إن وجد (حتى لو كان غير معتمد أو لم يُربط به الطلب مباشرة)
      let contract = null;
      let targetContractId = request.contractId;

      if (!targetContractId && request.contractPaymentId) {
        const [paymentData] = await db
          .select({ contractId: contractPayments.contractId })
          .from(contractPayments)
          .where(eq(contractPayments.id, request.contractPaymentId));
        if (paymentData) {
          targetContractId = paymentData.contractId;
        }
      }

      // إذا لم يكن هناك عقد مسجل بالطلب، نبحث عن أي عقد مسجل للمشروع
      if (!targetContractId && projId) {
        const [projectContract] = await db
          .select({ id: contractsEnhanced.id })
          .from(contractsEnhanced)
          .where(eq(contractsEnhanced.projectId, projId))
          .orderBy(desc(contractsEnhanced.createdAt))
          .limit(1);
        if (projectContract) {
          targetContractId = projectContract.id;
        }
      }

      if (targetContractId) {
        const [contractData] = await db
          .select({
            id: contractsEnhanced.id,
            contractNumber: contractsEnhanced.contractNumber,
            contractTitle: contractsEnhanced.contractTitle,
            secondPartyName: contractsEnhanced.secondPartyName,
            secondPartyBankName: contractsEnhanced.secondPartyBankName,
            secondPartyIban: contractsEnhanced.secondPartyIban,
            secondPartyAccountName: contractsEnhanced.secondPartyAccountName,
            supportingEntity: contractsEnhanced.supportingEntity,
            supportType: contractsEnhanced.supportType,
            supportedAmount: contractsEnhanced.supportedAmount,
            managementPercentage: contractsEnhanced.managementPercentage,
            contractAmount: contractsEnhanced.contractAmount,
            mosqueCity: contractsEnhanced.mosqueCity,
          })
          .from(contractsEnhanced)
          .where(eq(contractsEnhanced.id, targetContractId));
        contract = contractData;
      }

      // جلب أمر الصرف المرتبط إن وجد
      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.disbursementRequestId, input.id));

      const resolvedSupplierName = request.supplierName || contract?.secondPartyName || null;
      const resolvedSupplierBank = request.supplierBank || contract?.secondPartyBankName || null;
      const resolvedSupplierIban = request.supplierIban || contract?.secondPartyIban || null;
      const resolvedSupplierAccountName = request.supplierAccountName || contract?.secondPartyAccountName || contract?.secondPartyName || null;

      let resolvedSignatureName = request.creatorSignatureName || request.requestedBySignatureName || request.requestedByName;
      let resolvedSignatureDepartment = request.creatorSignatureDepartment || request.requestedBySignatureDepartment;
      let resolvedSignatureUrl = (request.creatorSignatureUrl !== null && request.creatorSignatureUrl !== undefined)
        ? request.creatorSignatureUrl
        : (request.requestedByShowSignature === false ? null : request.requestedBySignatureUrl);

      const hasSignInfo = !!(resolvedSignatureName && resolvedSignatureDepartment);

      // جلب بيانات وصورة توقيع المدير التنفيذي المعتمد بتوقيع وصلاحية توقيع طلبات الصرف
      let executiveDirectorSignatureUrl: string | null = null;
      let executiveDirectorName: string | null = null;
      let executiveDirectorSignatureDepartment: string | null = null;

      const { calculateUserPermissions } = await import("../permissions");

      let execDirector: any = null;

      // جلب بيانات مُنفذ الاستثناء الحية (لتحديث خانة التوقيع عند تغيير البيانات من البروفايل)
      let liveExceptionApproverData: any = null;
      if (request.isException && request.exceptionApprovedBy) {
        const [exceptionApprover] = await db
          .select({
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            name: users.name,
          })
          .from(users)
          .where(eq(users.id, request.exceptionApprovedBy));
        if (exceptionApprover) {
          liveExceptionApproverData = exceptionApprover;
        }
      }

      if ((request as any).approvedBy) {
        const [approver] = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
            role: users.role,
          })
          .from(users)
          .where(eq(users.id, (request as any).approvedBy));

        if (approver) {
          execDirector = approver;
        }
      }

      if (!execDirector) {
        const potentialGMs = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
            role: users.role,
          })
          .from(users)
          .where(
            and(
              isNull(users.deletedAt),
              eq(users.status, "active" as any),
              inArray(users.role, ["general_manager" as any, "executive_director" as any])
            )
          );

        for (const u of potentialGMs) {
          const userPerms = await calculateUserPermissions(u.id);
          if (userPerms.includes("disbursements.sign")) {
            execDirector = u;
            break;
          }
        }
      }

      if (!execDirector) {
        const allStaffSigners = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
            role: users.role,
          })
          .from(users)
          .where(
            and(
              isNull(users.deletedAt),
              eq(users.status, "active" as any),
              ne(users.role, "service_requester" as any)
            )
          );

        for (const u of allStaffSigners) {
          const userPerms = await calculateUserPermissions(u.id);
          if (userPerms.includes("disbursements.sign")) {
            const [customRole] = await db
              .select({ nameAr: roles.nameAr })
              .from(userRoleAssignments)
              .innerJoin(roles, eq(userRoleAssignments.roleId, roles.id))
              .where(eq(userRoleAssignments.userId, u.id))
              .limit(1);

            if (
              (customRole && (customRole.nameAr || "").includes("المدير التنفيذي")) ||
              (u.signatureDepartment || "").includes("المدير التنفيذي")
            ) {
              execDirector = u;
              break;
            }
          }
        }
      }

      // إذا كان طلب الصرف يحتوي على Snapshot محفوظ لتوقيع المدير التنفيذي نستخدمه فوراً دون الرجوع لبيانات الحساب الحية
      if ((request as any).executiveDirectorSignatureName || (request as any).executiveDirectorSignatureUrl) {
        executiveDirectorName = (request as any).executiveDirectorSignatureName;
        executiveDirectorSignatureDepartment = (request as any).executiveDirectorSignatureDepartment || "المدير التنفيذي";
        executiveDirectorSignatureUrl = (request as any).executiveDirectorSignatureUrl;
      } else if (execDirector) {
        executiveDirectorName = execDirector.signatureName || execDirector.name;
        executiveDirectorSignatureDepartment = execDirector.signatureDepartment || "المدير التنفيذي";
        const isShowSig = 
          execDirector.showSignatureInDocuments === true || 
          (execDirector.showSignatureInDocuments as any) === 1 || 
          execDirector.showSignatureInDocuments === null || 
          execDirector.showSignatureInDocuments === undefined || 
          String(execDirector.showSignatureInDocuments) === "true" ||
          String(execDirector.showSignatureInDocuments) === "1";

        if (execDirector.signatureUrl && execDirector.signatureUrl.trim() !== "" && isShowSig) {
          executiveDirectorSignatureUrl = execDirector.signatureUrl;
        }
      }

      // حساب الأجور الإدارية ونسبتها المحدثة من البيانات المالية للمشروع أو العقد
      let computedAdminFees = request.adminFees ? parseFloat(request.adminFees.toString()) : 0;
      let computedManagementPercentage = contract?.managementPercentage ? parseFloat(contract.managementPercentage.toString()) : 0;
      const contractOrProjectAmount = contract?.contractAmount 
        ? parseFloat(contract.contractAmount.toString()) 
        : (project?.budget ? parseFloat(project.budget.toString()) : parseFloat(request.amount || "0"));

      if (financialDetail) {
        const feeVal = parseFloat(financialDetail.adminFeeValue || "0");
        const feeAmt = parseFloat(financialDetail.adminFeeAmount || "0");
        if (financialDetail.adminFeeType === "fixed" && (feeVal > 0 || feeAmt > 0)) {
          computedAdminFees = feeAmt > 0 ? feeAmt : feeVal;
          computedManagementPercentage = contractOrProjectAmount > 0 ? parseFloat(((computedAdminFees / contractOrProjectAmount) * 100).toFixed(2)) : computedManagementPercentage;
        } else if (financialDetail.adminFeeType === "percentage" && feeVal > 0) {
          computedManagementPercentage = feeVal;
          computedAdminFees = contractOrProjectAmount > 0 ? (contractOrProjectAmount * feeVal) / 100 : feeAmt;
        } else if (parseFloat(financialDetail.associationFundingAmount || "0") > 0) {
          computedAdminFees = parseFloat(financialDetail.associationFundingAmount || "0");
          computedManagementPercentage = contractOrProjectAmount > 0 ? parseFloat(((computedAdminFees / contractOrProjectAmount) * 100).toFixed(2)) : computedManagementPercentage;
        }
      } else if (computedManagementPercentage > 0) {
        computedAdminFees = (contractOrProjectAmount * computedManagementPercentage) / 100;
      }

      const linkedProgressReport = await resolveLinkedProgressReport(db, request);

      return {
        ...request,
        adminFees: computedAdminFees > 0 ? computedAdminFees.toFixed(2) : (request.adminFees || null),
        computedAdminFees,
        computedManagementPercentage,
        requestedBySignatureName: resolvedSignatureName,
        requestedBySignatureDepartment: resolvedSignatureDepartment,
        requestedBySignatureUrl: resolvedSignatureUrl,
        executiveDirectorName,
        executiveDirectorSignatureDepartment,
        executiveDirectorSignatureUrl,
        creatorHasSignPermission: hasSignInfo,
        // بيانات مُنفذ الاستثناء الحية (تتحدث تلقائياً عند تغيير البيانات من البروفايل)
        liveExceptionApproverName: liveExceptionApproverData
          ? (liveExceptionApproverData.signatureName || liveExceptionApproverData.name || null)
          : null,
        liveExceptionApproverDepartment: liveExceptionApproverData
          ? (liveExceptionApproverData.signatureDepartment || null)
          : null,
        liveExceptionApproverSignatureUrl: liveExceptionApproverData
          ? (liveExceptionApproverData.signatureUrl || null)
          : null,
        supplierName: resolvedSupplierName,
        supplierBank: resolvedSupplierBank,
        supplierIban: resolvedSupplierIban,
        supplierAccountName: resolvedSupplierAccountName,
        project,
        contract,
        financialDetail,
        opportunity: opportunity || null,
        disbursementOrder: order || null,
        linkedProgressReport,
      };
    }),

  // جلب فرصة التبرع المرتبطة بمشروع معين
  getDonationOpportunity: permissionProcedure("disbursements.view")
    .input(z.object({ projectId: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [opportunity] = await db
        .select()
        .from(donationOpportunities)
        .where(eq(donationOpportunities.projectId, input.projectId))
        .limit(1);

      return opportunity || null;
    }),

  // جلب فرص التبرع النشطة
  getActiveDonations: permissionProcedure("disbursements.view")
    .input(z.object({
      excludeClosedRequests: z.boolean().optional(),
    }).optional())
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const whereConditions = [eq(donationOpportunities.status, 'active')];

      if (input?.excludeClosedRequests) {
        whereConditions.push(
          or(
            isNull(donationOpportunities.requestId),
            and(
              ne(mosqueRequests.currentStage, "closed"),
              ne(mosqueRequests.status, "completed"),
              or(isNull(mosqueRequests.closureStatus), ne(mosqueRequests.closureStatus, "confirmed"))
            )
          )!
        );
      }

      const list = await db
        .select({
          id: donationOpportunities.id,
          title: donationOpportunities.title,
          targetAmount: donationOpportunities.targetAmount,
          collectedAmount: donationOpportunities.collectedAmount,
          status: donationOpportunities.status,
          requestId: donationOpportunities.requestId,
          requestNumber: mosqueRequests.requestNumber,
          requestStage: mosqueRequests.currentStage,
          requestStatus: mosqueRequests.status,
          requestClosureStatus: mosqueRequests.closureStatus,
        })
        .from(donationOpportunities)
        .leftJoin(mosqueRequests, eq(donationOpportunities.requestId, mosqueRequests.id))
        .where(whereConditions.length > 1 ? and(...whereConditions) : whereConditions[0])
        .orderBy(desc(donationOpportunities.createdAt));

      return list;
    }),

  // التحقق من حالة صرف فرصة التبرع للطلب
  checkRequestDisbursementStatus: protectedProcedure
    .input(z.object({ requestId: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const opp = await db
        .select({ id: donationOpportunities.id })
        .from(donationOpportunities)
        .where(eq(donationOpportunities.requestId, input.requestId))
        .limit(1);

      const requests = await db
        .select({
          id: disbursementRequests.id,
          attachmentsJson: disbursementRequests.attachmentsJson,
          orderStatus: disbursementOrders.status,
        })
        .from(disbursementRequests)
        .leftJoin(disbursementOrders, eq(disbursementRequests.id, disbursementOrders.disbursementRequestId));

      let hasDisbursementRequest = false;
      let hasApprovedDisbursement = false;
      let hasExecutedDisbursement = false;
      let orderStatus: string | null = null;
      let disbursementRequestId: number | null = null;

      for (const req of requests) {
        if (!req.attachmentsJson) continue;
        try {
          const attachments = typeof req.attachmentsJson === 'string' 
            ? JSON.parse(req.attachmentsJson) 
            : req.attachmentsJson;
          if (Array.isArray(attachments)) {
            const metadataObj = attachments.find((a: any) => a.name === 'custom_supplier_info' && a.type === 'metadata');
            if (metadataObj && metadataObj.url) {
              const meta = JSON.parse(metadataObj.url);
              const isMatch = meta.mosqueRequestId === input.requestId ||
                (opp.length > 0 && Number(meta.donationOpportunityId) === opp[0].id);
              if (isMatch) {
                hasDisbursementRequest = true;
                disbursementRequestId = req.id;
                orderStatus = req.orderStatus || null;
                if (req.orderStatus === 'approved' || req.orderStatus === 'executed') {
                  hasApprovedDisbursement = true;
                }
                if (req.orderStatus === 'executed') {
                  hasExecutedDisbursement = true;
                }
                break;
              }
            }
          }
        } catch (e) {
          console.error("Error parsing attachmentsJson:", e);
        }
      }

      return {
        hasDisbursementRequest,
        hasApprovedDisbursement,
        hasExecutedDisbursement,
        orderStatus,
        disbursementRequestId,
      };
    }),

  // إنشاء طلب صرف جديد
  createRequest: permissionProcedure("disbursements.create")
    .input(
      z.object({
        projectId: z.number().optional().nullable(),
        contractId: z.number().optional(),
        contractPaymentId: z.number().optional(),
        paymentId: z.number().optional(),
        title: z.string().min(1, "عنوان الطلب مطلوب"),
        description: z.string().optional(),
        amount: z.number().min(0, "المبلغ يجب أن يكون 0 أو أكبر").default(0),
        paymentType: z.enum(["advance", "progress", "final", "retention"]).default("progress"),
        completionPercentage: z.number().min(0).max(100).optional(),
        dateMiladi: z.string().optional(),
        // الحقول الجديدة        fundingSourceId: z.number().optional(),
        fundingSourceName: z.string().optional(),
        ownerDepartmentId: z.number().optional(),
        ownerDepartmentName: z.string().optional(),
        workDescription: z.string().optional(),
        actualCost: z.number().optional(),
        adminFees: z.number().optional(),
        attachments: z.array(z.object({
          name: z.string(),
          url: z.string(),
          type: z.string().optional(),
        })).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من الصلاحيات
      const hasPerm = await checkPermission(ctx.user.id, "disbursements.create");
      if (!hasPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إنشاء طلب صرف" });
      }

      let projectId = input.projectId;
      let project: any = null;

      if (projectId) {
        // التحقق من وجود المشروع
        const [projectData] = await db
          .select()
          .from(projects)
          .where(eq(projects.id, projectId));

        if (!projectData) {
          throw new TRPCError({ code: "NOT_FOUND", message: "المشروع غير موجود" });
        }
        project = projectData;
      }

      let validatedContractPaymentId = input.contractPaymentId;
      if (validatedContractPaymentId) {
        const [paymentExists] = await db
          .select({ id: contractPayments.id })
          .from(contractPayments)
          .where(eq(contractPayments.id, validatedContractPaymentId));
        if (!paymentExists) {
          validatedContractPaymentId = undefined;
        } else {
          // التحقق من عدم وجود طلب صرف نشط (غير مرفوض) لنفس الدفعة/التقرير
          const [existingRequest] = await db
            .select({ id: disbursementRequests.id, requestNumber: disbursementRequests.requestNumber })
            .from(disbursementRequests)
            .where(
              and(
                eq(disbursementRequests.contractPaymentId, validatedContractPaymentId),
                sql`${disbursementRequests.status} != 'rejected'`
              )
            )
            .limit(1);

          if (existingRequest) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `تقرير الإنجاز هذا مرتبط بالفعل بطلب صرف نشط رقم ${existingRequest.requestNumber}`
            });
          }
        }
      }

      let validatedPaymentId = input.paymentId;
      if (validatedPaymentId) {
        const [paymentExists] = await db
          .select({ id: payments.id })
          .from(payments)
          .where(eq(payments.id, validatedPaymentId));
        if (!paymentExists) {
          validatedPaymentId = undefined;
        } else {
          // التحقق من عدم وجود طلب صرف نشط (غير مرفوض) لنفس الدفعة اليدوية
          const [existingRequest] = await db
            .select({ id: disbursementRequests.id, requestNumber: disbursementRequests.requestNumber })
            .from(disbursementRequests)
            .where(
              and(
                eq(disbursementRequests.paymentId, validatedPaymentId),
                sql`${disbursementRequests.status} != 'rejected'`
              )
            )
            .limit(1);

          if (existingRequest) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `هذه الدفعة مرتبطة بالفعل بطلب صرف نشط رقم ${existingRequest.requestNumber}`
            });
          }
        }
      }

      const userHasSignPermission = await checkPermission(ctx.user.id, "disbursements.sign");
      let creatorSignatureName: string | null = null;
      let creatorSignatureDepartment: string | null = null;
      let creatorSignatureUrl: string | null = null;
      if (userHasSignPermission) {
        const [userSignData] = await db
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id));
        if (userSignData) {
          creatorSignatureName = userSignData.signatureName || userSignData.name;
          creatorSignatureDepartment = userSignData.signatureDepartment;
          if (userSignData.showSignatureInDocuments !== false && (userSignData.showSignatureInDocuments as any) !== 0) {
            creatorSignatureUrl = userSignData.signatureUrl || null;
          }
        }
      }

      const requestNumber = await generateDisbursementRequestNumber(db);

      const [result] = await db.insert(disbursementRequests).values({
        requestNumber,
        projectId: projectId || null,
        contractId: input.contractId,
        contractPaymentId: validatedContractPaymentId,
        paymentId: validatedPaymentId,
        title: input.title,
        description: input.description,
        amount: input.amount.toString(),
        adminFees: input.adminFees ? input.adminFees.toString() : null,
        paymentType: input.paymentType,
        dateMiladi: input.dateMiladi ? new Date(input.dateMiladi) : null,
        completionPercentage: input.completionPercentage,
        fundingSourceName: input.fundingSourceName || null,
        attachmentsJson: input.attachments ? JSON.stringify(input.attachments) : null,
        status: "pending",
        requestedBy: ctx.user.id,
        creatorSignatureName,
        creatorSignatureDepartment,
        creatorSignatureUrl,
      });

      // مزامنة المستخلص في جدول مستخلصات العقد paymentScheduleJson إن وجد (فقط عند إنشاء مستخلص تعاقدي جديد وليس عند رفع طلب صرف لتقرير إنجاز)
      const isProgressReportDisbursement = 
        input.title?.startsWith("طلب صرف") || 
        input.description?.includes("تقرير إنجاز") || 
        input.description?.includes("[معرف المستخلص:") || 
        input.description?.includes("[معرف الدفعة:");

      const targetContractId = !isProgressReportDisbursement ? (input.contractId || (project?.contracts && project.contracts[0]?.id)) : undefined;
      if (targetContractId) {
        try {
          const [c] = await db.select().from(contractsEnhanced).where(eq(contractsEnhanced.id, targetContractId));
          if (c) {
            const cAny = c as any;
            let parsedSched: any = { paymentSystem: cAny.paymentSystem || "milestones", schedule: [] };
            if (c.paymentScheduleJson) {
              let raw: any = c.paymentScheduleJson;
              while (typeof raw === "string") {
                try {
                  raw = JSON.parse(raw);
                } catch {
                  break;
                }
              }
              if (Array.isArray(raw)) {
                parsedSched = { paymentSystem: cAny.paymentSystem || "milestones", schedule: raw };
              } else if (raw && typeof raw === "object") {
                parsedSched = {
                  paymentSystem: raw.paymentSystem || cAny.paymentSystem || "milestones",
                  schedule: Array.isArray(raw.schedule) ? raw.schedule : [],
                };
              }
            }
            if (parsedSched.paymentSystem === "milestones") {
              const schedList = parsedSched.schedule || [];
              const existingIdx = schedList.findIndex((m: any) => m.name === input.title || m.id === `disb-${result.insertId}` || m.id === `milestone-${result.insertId}`);
              const newMilestoneItem = {
                id: `disb-${result.insertId}`,
                name: input.title,
                phaseName: input.title,
                completionPercentage: input.completionPercentage ?? 0,
                amount: input.amount ?? 0,
                dueDate: input.dateMiladi || undefined,
                description: input.description || "",
                notes: input.description || "",
                items: [],
              };
              if (existingIdx >= 0) {
                schedList[existingIdx] = { ...schedList[existingIdx], ...newMilestoneItem };
              } else {
                schedList.push(newMilestoneItem);
              }
              await db.update(contractsEnhanced).set({
                paymentScheduleJson: parsedSched as any,
              }).where(eq(contractsEnhanced.id, targetContractId));
            }
          }
        } catch (e) {
          console.error("Error syncing milestone to contract paymentScheduleJson:", e);
        }
      }

      await notifyDisbursementRequestCreation(
        result.insertId,
        requestNumber,
        input.title,
        input.amount.toString(),
        projectId || null
      );

      // إرسال إشعار للإدارة المالية
      const financialUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, "financial"), isNull(users.deletedAt)));

      for (const user of financialUsers) {
        await createNotification({
          userId: user.id,
          title: "طلب صرف جديد",
          message: `تم تقديم طلب صرف جديد رقم ${requestNumber} ${
            project ? `للمشروع ${project.name}` : "لطلب صرف مخصص (غير مربوط بمشروع)"
          }`,
          type: "info",
          relatedType: "disbursement_request",
          relatedId: Number(result.insertId),
        });
      }

      return {
        success: true,
        id: result.insertId,
        requestNumber,
        message: "تم إنشاء طلب الصرف بنجاح",
      };
    }),

  updateRequest: permissionProcedure("disbursements.edit")
    .input(
      z.object({
        id: z.number(),
        title: z.string().min(1, "عنوان الطلب مطلوب"),
        description: z.string().optional(),
        amount: z.number().min(0, "المبلغ يجب أن يكون 0 أو أكبر").default(0),
        adminFees: z.number().optional(),
        paymentType: z.enum(["advance", "progress", "final", "retention"]).default("progress"),
        completionPercentage: z.number().min(0).max(100).optional(),
        dateMiladi: z.string().optional(),
        contractPaymentId: z.number().optional(),
        paymentId: z.number().optional(),
        attachments: z.array(z.object({
          name: z.string(),
          url: z.string(),
          type: z.string().optional(),
        })).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من الصلاحيات
      const hasPerm = await checkPermission(ctx.user.id, "disbursements.edit");
      if (!hasPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تعديل طلب صرف" });
      }

      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, input.id));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب الصرف غير موجود" });
      }

      // لا يمكن تعديل الطلب إذا تم دفعه أو تم ربطه بأمر صرف
      const [changeOrder] = await db.select({ id: projectChangeOrders.id }).from(projectChangeOrders)
        .where(eq(projectChangeOrders.disbursementRequestId, input.id)).limit(1);
      if (changeOrder) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "طلب الصرف مرتبط بأمر تغيير وبنوده محفوظة؛ ارفض الطلب وأنشئ أمر تغيير جديداً لتعديل البنود أو المستفيد" });
      }
      if (request.fundRestrictionType && Number(request.amount) !== input.amount) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "مبلغ طلب الصرف من الصندوق محجوز؛ أنشئ طلباً جديداً لتغيير المبلغ" });
      }
      if (request.status === "paid") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن تعديل طلب صرف تم دفعه بالفعل" });
      }

      // تحقق إن كان هناك أمر صرف مرتبط بالطلب (وليس مرفوضاً)
      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(
          and(
            eq(disbursementOrders.disbursementRequestId, input.id),
            sql`${disbursementOrders.status} != 'rejected'`
          )
        );

      if (order) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن تعديل طلب صرف تم تحويله إلى أمر صرف" });
      }

      let validatedContractPaymentId = input.contractPaymentId;
      if (validatedContractPaymentId) {
        const [paymentExists] = await db
          .select({ id: contractPayments.id })
          .from(contractPayments)
          .where(eq(contractPayments.id, validatedContractPaymentId));
        if (!paymentExists) {
          validatedContractPaymentId = undefined;
        } else {
          // التحقق من عدم وجود طلب صرف نشط (غير مرفوض) لنفس الدفعة/التقرير من قبل طلب آخر غير هذا الطلب
          const [existingRequest] = await db
            .select({ id: disbursementRequests.id, requestNumber: disbursementRequests.requestNumber })
            .from(disbursementRequests)
            .where(
              and(
                eq(disbursementRequests.contractPaymentId, validatedContractPaymentId),
                sql`${disbursementRequests.id} != ${input.id}`,
                sql`${disbursementRequests.status} != 'rejected'`
              )
            )
            .limit(1);

          if (existingRequest) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `تقرير الإنجاز هذا مرتبط بالفعل بطلب صرف نشط رقم ${existingRequest.requestNumber}`
            });
          }
        }
      }

      let validatedPaymentId = input.paymentId;
      if (validatedPaymentId) {
        const [paymentExists] = await db
          .select({ id: payments.id })
          .from(payments)
          .where(eq(payments.id, validatedPaymentId));
        if (!paymentExists) {
          validatedPaymentId = undefined;
        } else {
          // التحقق من عدم وجود طلب صرف نشط (غير مرفوض) لنفس الدفعة من قبل طلب آخر غير هذا الطلب
          const [existingRequest] = await db
            .select({ id: disbursementRequests.id, requestNumber: disbursementRequests.requestNumber })
            .from(disbursementRequests)
            .where(
              and(
                eq(disbursementRequests.paymentId, validatedPaymentId),
                sql`${disbursementRequests.id} != ${input.id}`,
                sql`${disbursementRequests.status} != 'rejected'`
              )
            )
            .limit(1);

          if (existingRequest) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `هذه الدفعة مرتبطة بالفعل بطلب صرف نشط رقم ${existingRequest.requestNumber}`
            });
          }
        }
      }

      await db
        .update(disbursementRequests)
        .set({
          title: input.title,
          description: input.description,
          amount: input.amount.toString(),
          adminFees: input.adminFees ? input.adminFees.toString() : null,
          paymentType: input.paymentType,
          completionPercentage: input.completionPercentage,
          dateMiladi: input.dateMiladi ? new Date(input.dateMiladi) : null,
          contractPaymentId: validatedContractPaymentId,
          paymentId: validatedPaymentId,
          attachmentsJson: input.attachments ? JSON.stringify(input.attachments) : undefined,
          updatedAt: new Date(),
          // Clear rejection reason when a rejected request is edited
          rejectionReason: request.status === "rejected" ? null : request.rejectionReason,
        })
        .where(eq(disbursementRequests.id, input.id));

      if (request.contractId) {
        try {
          const [c] = await db.select().from(contractsEnhanced).where(eq(contractsEnhanced.id, request.contractId));
          if (c?.paymentScheduleJson) {
            let parsedSched: any = c.paymentScheduleJson;
            while (typeof parsedSched === "string") {
              try {
                parsedSched = JSON.parse(parsedSched);
              } catch {
                break;
              }
            }
            const schedList = Array.isArray(parsedSched) ? parsedSched : (parsedSched?.schedule || []);
            const existingIdx = schedList.findIndex((m: any) => m.name === request.title || m.id === `disb-${input.id}` || m.id === `milestone-${input.id}`);
            if (existingIdx >= 0) {
              schedList[existingIdx] = {
                ...schedList[existingIdx],
                name: input.title,
                phaseName: input.title,
                completionPercentage: input.completionPercentage ?? schedList[existingIdx].completionPercentage,
                amount: input.amount ?? schedList[existingIdx].amount,
                dueDate: input.dateMiladi || schedList[existingIdx].dueDate,
                description: input.description || schedList[existingIdx].description,
                notes: input.description || schedList[existingIdx].notes,
              };
              const newJson = Array.isArray(parsedSched) ? schedList : { ...parsedSched, schedule: schedList };
              await db.update(contractsEnhanced).set({
                paymentScheduleJson: newJson as any,
              }).where(eq(contractsEnhanced.id, request.contractId));
            }
          }
        } catch (e) {
          console.error("Error updating milestone in paymentScheduleJson:", e);
        }
      }

      return {
        success: true,
        message: "تم تحديث طلب الصرف بنجاح",
      };
    }),

  // اعتماد طلب صرف (سلسلة الاعتمادات - Stage 1 & Stage 2)
  approveRequest: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, input.id));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب الصرف غير موجود" });
      }

      const hasApprovePerm = await checkPermission(ctx.user.id, "disbursements.approve");
      if (!hasApprovePerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية اعتماد طلبات الصرف" });
      }

      const isExecDirector = ["general_manager", "executive_director"].includes(ctx.user.role) || (ctx.user as any)?.customRole?.nameAr === "المدير التنفيذي" || (ctx.user as any)?.customRole?.nameEn?.toLowerCase() === "executive director";

      // المرحلة الأولى: اعتماد مُعد الطلب أو المدير التنفيذي (pending / draft -> pending_executive)
      if (request.status === "pending" || request.status === "draft") {
        const isPreparer = request.requestedBy === ctx.user.id;
        
        if (!isPreparer) {
          throw new TRPCError({ 
            code: "FORBIDDEN", 
            message: "فقط مُعدّ الطلب يمتلك صلاحية اعتماد المرحلة الأولى لطلبات الصرف" 
          });
        }

        // توثيق وحفظ توقيع وبيانات مُعد الطلب (Snapshot)
        const [preparerUser] = await db
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id));

        const pName = preparerUser?.signatureName || preparerUser?.name || request.creatorSignatureName;
        const pDept = preparerUser?.signatureDepartment || request.creatorSignatureDepartment || "مُعدّ الطلب";
        const pSigUrl = preparerUser?.showSignatureInDocuments !== false && (preparerUser?.showSignatureInDocuments as any) !== 0
          ? (preparerUser?.signatureUrl || request.creatorSignatureUrl)
          : null;

        await db
          .update(disbursementRequests)
          .set({
            status: "pending_executive",
            creatorSignatureName: pName,
            creatorSignatureDepartment: pDept,
            creatorSignatureUrl: pSigUrl,
            approvalNotes: input.notes || request.approvalNotes,
            updatedAt: new Date(),
          })
          .where(eq(disbursementRequests.id, input.id));

        // إرسال إشعار للمدير التنفيذي / المدراء
        const executiveUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              inArray(users.role, ["general_manager", "executive_director"]),
              isNull(users.deletedAt)
            )
          );

        for (const execUser of executiveUsers) {
          await createNotification({
            userId: execUser.id,
            title: "طلب صرف بانتظار الاعتماد",
            message: `تم اعتماد طلب الصرف رقم ${request.requestNumber} من قِبَل مُعد الطلب، وهو الآن بانتظار اعتماد المدير التنفيذي`,
            type: "warning",
            relatedType: "disbursement_request",
            relatedId: input.id,
          });
        }

        return {
          success: true,
          status: "pending_executive",
          message: "تمت المرحلة الأولى من الاعتماد بنجاح، والطلب الآن بانتظار اعتماد المدير التنفيذي",
        };
      }

      // المرحلة الثانية: اعتماد المدير التنفيذي فقط (pending_executive -> approved)
      if (request.status === "pending_executive") {
        if (!isExecDirector && !hasApprovePerm) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "فقط المدير التنفيذي يمتلك صلاحية اعتماد المرحلة الثانية لطلبات الصرف",
          });
        }

        // توثيق وحفظ توقيع وبيانات المدير التنفيذي (Snapshot) لضمان عدم تغيرها عند تعديل البروفايل لاحقاً
        const [execUserSign] = await db
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id));

        const exName = execUserSign?.signatureName || execUserSign?.name || "م. عبدالهادي آل فائق";
        const exDept = execUserSign?.signatureDepartment || "المدير التنفيذي";
        const exSigUrl = execUserSign?.showSignatureInDocuments !== false && (execUserSign?.showSignatureInDocuments as any) !== 0
          ? (execUserSign?.signatureUrl || null)
          : null;

        await db
          .update(disbursementRequests)
          .set({
            status: "approved",
            approvedBy: ctx.user.id,
            approvedAt: new Date(),
            approvalNotes: input.notes || request.approvalNotes,
            executiveDirectorSignatureName: exName,
            executiveDirectorSignatureDepartment: exDept,
            executiveDirectorSignatureUrl: exSigUrl,
            updatedAt: new Date(),
          })
          .where(eq(disbursementRequests.id, input.id));

        // تحديث قيمة الدفعة المجدولة في العقد أو الدفعة اليدوية إذا كان المبلغ أقل
        const req = request as any;
        if (req.contractPaymentId) {
          const [contractPayment] = await db
            .select()
            .from(contractPayments)
            .where(eq(contractPayments.id, req.contractPaymentId));

          if (contractPayment) {
            const cpAmount = Number(contractPayment.amount);
            const requestAmount = Number(req.amount);
            if (requestAmount < cpAmount) {
              await db
                .update(contractPayments)
                .set({
                  amount: req.amount,
                  updatedAt: new Date(),
                })
                .where(eq(contractPayments.id, req.contractPaymentId));
            }
          }
        }

        if (req.paymentId) {
          const [manualPayment] = await db
            .select()
            .from(payments)
            .where(eq(payments.id, req.paymentId));

          if (manualPayment) {
            const mpAmount = Number(manualPayment.amount);
            const requestAmount = Number(req.amount);
            if (requestAmount < mpAmount) {
              await db
                .update(payments)
                .set({
                  amount: req.amount,
                  updatedAt: new Date(),
                })
                .where(eq(payments.id, req.paymentId));
            }
          }
        }

        // تحويل الطلب تلقائياً إلى أمر صرف بمجرد اعتماده من المدير التنفيذي
        const autoOrder = await autoCreateDisbursementOrderFromRequest(db, request.id, ctx.user.id);

        // إرسال إشعار لمقدم/منشئ الطلب
        if (request.requestedBy) {
          await createNotification({
            userId: request.requestedBy,
            title: "تم اعتماد طلب الصرف نهائياً",
            message: autoOrder
              ? `تم اعتماد طلب الصرف رقم ${request.requestNumber} بنجاح من قِبَل المدير التنفيذي وتم تحويله تلقائياً إلى أمر صرف رقم ${autoOrder.orderNumber}`
              : `تم اعتماد طلب الصرف رقم ${request.requestNumber} بنجاح من قِبَل المدير التنفيذي`,
            type: "success",
            relatedType: "disbursement_request",
            relatedId: input.id,
          });
        }

        // إرسال إشعار للإدارة المالية
        const financialUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, "financial"), isNull(users.deletedAt)));

        const project = request.projectId
          ? (await db
              .select({ name: projects.name })
              .from(projects)
              .where(eq(projects.id, request.projectId)))[0]
          : null;

        for (const user of financialUsers) {
          await createNotification({
            userId: user.id,
            title: "طلب صرف معتمد - تم إنشاء أمر الصرف تلقائياً",
            message: `تم اعتماد طلب الصرف رقم ${request.requestNumber} ${
              project ? `للمشروع ${project.name}` : ""
            } بمبلغ ${Number(request.amount).toLocaleString("ar-SA")} ريال من قِبَل المدير التنفيذي ${
              autoOrder ? `وتم تحويله تلقائياً إلى أمر صرف رقم ${autoOrder.orderNumber}` : ""
            }.`,
            type: "info",
            relatedType: autoOrder ? "disbursement_order" : "disbursement_request",
            relatedId: autoOrder?.id || input.id,
          });
        }

        return {
          success: true,
          status: "approved",
          orderId: autoOrder?.id,
          orderNumber: autoOrder?.orderNumber,
          message: "تم اعتماد طلب الصرف بنجاح من قِبَل المدير التنفيذي وتم تحويله تلقائياً إلى أمر صرف",
        };
      }

      throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن اعتماد هذا الطلب في حالته الحالية" });
    }),

  // رفض طلب صرف
  rejectRequest: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        reason: z.string().min(1, "سبب الرفض مطلوب"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const hasPerm = await checkPermission(ctx.user.id, "disbursements.approve");
      if (!hasPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية رفض طلب الصرف" });
      }

      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, input.id));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب الصرف غير موجود" });
      }

      await db
        .update(disbursementRequests)
        .set({
          status: "rejected",
          rejectedBy: ctx.user.id,
          rejectedAt: new Date(),
          rejectionReason: input.reason,
        })
        .where(eq(disbursementRequests.id, input.id));

      if (request.contractPaymentId) {
        await db
          .update(contractPayments)
          .set({
            status: "pending",
            paidAt: null,
            paidBy: null,
            updatedAt: new Date(),
          })
          .where(eq(contractPayments.id, request.contractPaymentId));
      }

      if (request.paymentId) {
        await db
          .update(payments)
          .set({
            status: "pending",
            paidAt: null,
            updatedAt: new Date(),
          })
          .where(eq(payments.id, request.paymentId));
      }

      // إرسال إشعار لمقدم الطلب
      if (request.requestedBy) {
        await createNotification({
          userId: request.requestedBy,
          title: "تم رفض طلب الصرف",
          message: `تم رفض طلب الصرف رقم ${request.requestNumber}: ${input.reason}`,
          type: "error",
          relatedType: "disbursement_request",
          relatedId: input.id,
        });
      }

      return { success: true, message: "تم رفض طلب الصرف" };
    }),

  // استثناء اعتماد طلب صرف (اعتماد بديل لمنشئ الطلب)
  exceptionApproveRequest: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        notes: z.string().min(1, "سبب أو مبرر الاستثناء مطلوب"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من صلاحية استثناء اعتماد مُعد الطلب
      const hasExceptionPerm = await checkPermission(ctx.user.id, "disbursements.exception_approve");

      if (!hasExceptionPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية استثناء اعتماد مُعد الطلب",
        });
      }

      if (!input.notes || !input.notes.trim()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "يرجى توضيح سبب أو مبرر استثناء الاعتماد",
        });
      }

      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, input.id));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب الصرف غير موجود" });
      }

      if (request.requestedBy === ctx.user.id) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن استخدام استثناء الاعتماد على طلباتك المنشأة بنفسك، يمكنك استخدام زر الاعتماد العادي لمُعد الطلب",
        });
      }

      if (request.status !== "pending" && request.status !== "draft") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن عمل استثناء اعتماد إلا للطلبات التي في مرحلة اعتماد مُعد الطلب",
        });
      }

      // جلب بيانات توقيع المستخدم المنفذ للاستثناء
      const [approverData] = await db
        .select({
          name: users.name,
          signatureName: users.signatureName,
          signatureDepartment: users.signatureDepartment,
          signatureUrl: users.signatureUrl,
        })
        .from(users)
        .where(eq(users.id, ctx.user.id));

      const approverName = approverData?.signatureName || approverData?.name || ctx.user.name || "معتمد الاستثناء";
      const approverDept = approverData?.signatureDepartment || "إدارة النظام";
      const approverSigUrl = approverData?.signatureUrl || null;

      // عند الاستثناء: اعتماد المرحلة الأولى نيابة عن منشئ الطلب وتحديث الـ Snapshot
      await db
        .update(disbursementRequests)
        .set({
          status: "pending_executive",
          creatorSignatureName: approverName,
          creatorSignatureDepartment: approverDept,
          creatorSignatureUrl: approverSigUrl,
          isException: true,
          exceptionApprovedBy: ctx.user.id,
          approvalNotes: `[مبرر استثناء اعتماد مُعد الطلب]: ${input.notes.trim()}`,
          updatedAt: new Date(),
        })
        .where(eq(disbursementRequests.id, input.id));

      // إرسال إشعار للمدير التنفيذي
      const executiveUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            inArray(users.role, ["general_manager", "executive_director"]),
            isNull(users.deletedAt)
          )
        );

      for (const execUser of executiveUsers) {
        await createNotification({
          userId: execUser.id,
          title: "طلب صرف - استثناء اعتماد مُعد الطلب",
          message: `تم استخدام استثناء الاعتماد لطلب الصرف رقم ${request.requestNumber} بواسطة (${approverName}) بمبرر: ${input.notes.trim()}`,
          type: "warning",
          relatedType: "disbursement_request",
          relatedId: input.id,
        });
      }

      return {
        success: true,
        status: "pending_executive",
        message: "تم تنفيذ استثناء الاعتماد بنجاح وتوثيق مبرر الاعتماد واسم وتوقيع المعتمِد",
      };
    }),

  // استثناء اعتماد مُعد الأمر (أمر الصرف)
  exceptionApproveOrder: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        notes: z.string().min(1, "سبب أو مبرر الاستثناء مطلوب"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من صلاحية استثناء اعتماد مُعد الأمر
      const hasExceptionPerm =
        (await checkPermission(ctx.user.id, "disbursement_orders.exception_approve")) ||
        (await checkPermission(ctx.user.id, "orders_and_letters.disbursement_orders_exception_approve"));

      if (!hasExceptionPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية استثناء اعتماد مُعد أمر الصرف",
        });
      }

      if (!input.notes || !input.notes.trim()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "يرجى توضيح سبب أو مبرر استثناء الاعتماد",
        });
      }

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (ctx.user.email === "solayani@manarah.org.sa") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "يمكنك اعتماد أمر الصرف بشكل عادي دون الحاجة لاستخدام استثناء الاعتماد",
        });
      }

      if (order.status !== "pending" && order.status !== "draft" && order.status !== "edited") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن عمل استثناء اعتماد إلا للأوامر التي في مرحلة اعتماد مُعد الأمر",
        });
      }

      // جلب بيانات توقيع المستخدم المنفذ للاستثناء
      const [approverData] = await db
        .select({
          name: users.name,
          signatureName: users.signatureName,
          signatureDepartment: users.signatureDepartment,
          signatureUrl: users.signatureUrl,
        })
        .from(users)
        .where(eq(users.id, ctx.user.id));

      const approverName = approverData?.signatureName || approverData?.name || ctx.user.name || "معتمد الاستثناء";
      const approverDept = approverData?.signatureDepartment || "الإدارة المالية";
      const approverSigUrl = approverData?.signatureUrl || null;

      // عند الاستثناء: اعتماد المرحلة الأولى نيابة عن منشئ الأمر وتحديث الـ Snapshot
      await db
        .update(disbursementOrders)
        .set({
          status: "pending_executive",
          creatorSignatureName: approverName,
          creatorSignatureDepartment: approverDept,
          creatorSignatureUrl: approverSigUrl,
          isException: true,
          exceptionApprovedBy: ctx.user.id,
          financialApprovedAt: new Date(),
          approvalNotes: `[مبرر استثناء اعتماد مُعد الأمر]: ${input.notes.trim()}`,
          showCreatorSignature: true,
          updatedAt: new Date(),
        })
        .where(eq(disbursementOrders.id, input.id));

      // إرسال إشعار للمدير التنفيذي
      const executiveUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            inArray(users.role, ["general_manager", "executive_director"]),
            isNull(users.deletedAt)
          )
        );

      for (const execUser of executiveUsers) {
        await createNotification({
          userId: execUser.id,
          title: "أمر صرف - استثناء اعتماد مُعد الأمر",
          message: `تم استخدام استثناء الاعتماد لأمر الصرف رقم ${order.orderNumber} بواسطة (${approverName}) بمبرر: ${input.notes.trim()}`,
          type: "warning",
          relatedType: "disbursement_order",
          relatedId: input.id,
        });
      }

      return {
        success: true,
        status: "pending_executive",
        message: "تم تنفيذ استثناء الاعتماد بنجاح وتوثيق مبرر الاعتماد واسم وتوقيع المعتمِد",
      };
    }),

  // ==================== أوامر الصرف ====================

  // جلب قائمة أوامر الصرف
  listOrders: protectedProcedure
    .input(
      z.object({
        status: z.enum(disbursementOrderStatuses).optional(),
        search: z.string().optional(),
        page: z.number().default(1),
        limit: z.number().default(10),
        requestId: z.number().optional(),
      }).optional()
    )
    .query(async ({ input, ctx }) => {
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const isFinancial = ["financial", "financial_manager", "general_manager", "executive_director", "board_chairman"].includes(ctx.user.role);
      const hasViewRequests = await checkPermission(ctx.user.id, "disbursements.view");
      const hasViewOrders = await checkPermission(ctx.user.id, "disbursement_orders.view");
      const hasOrdersAndLetters =
        (await checkPermission(ctx.user.id, "orders_and_letters")) ||
        (await checkPermission(ctx.user.id, "orders_and_letters.view")) ||
        (await checkPermission(ctx.user.id, "orders_and_letters.disbursement_orders"));

      if (!isAdmin && !isFinancial && !hasViewRequests && !hasViewOrders && !hasOrdersAndLetters) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض سجل أوامر الصرف" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const { status, search, page = 1, limit = 10, requestId } = input || {};

      const scopeConditions: any[] = [];

      if (requestId) {
        const [targetReq] = await db
          .select({ id: mosqueRequests.id, programData: mosqueRequests.programData })
          .from(mosqueRequests)
          .where(eq(mosqueRequests.id, requestId));

        const poNumbers: string[] = [];
        if (targetReq?.programData) {
          let pData: any = targetReq.programData;
          while (typeof pData === "string") {
            try { pData = JSON.parse(pData); } catch { break; }
          }
          const sedanaProc = pData?.sedanaProcurement;
          if (Array.isArray(sedanaProc?.purchaseOrders)) {
            sedanaProc.purchaseOrders.forEach((p: any) => {
              if (p.orderNumber) poNumbers.push(p.orderNumber.trim());
            });
          }
          if (sedanaProc?.activePurchaseOrder?.orderNumber) {
            poNumbers.push(sedanaProc.activePurchaseOrder.orderNumber.trim());
          }
          if (Array.isArray(sedanaProc?.csrLetters)) {
            sedanaProc.csrLetters.forEach((c: any) => {
              if (c.letterNumber) poNumbers.push(c.letterNumber.trim());
            });
          }
          if (sedanaProc?.activeCsrLetter?.letterNumber) {
            poNumbers.push(sedanaProc.activeCsrLetter.letterNumber.trim());
          }
        }

        const reqConds = [
          eq(disbursementOrders.requestId, requestId),
          eq(projects.requestId, requestId),
        ];

        if (poNumbers.length > 0) {
          reqConds.push(inArray(disbursementOrders.purchaseOrderNumber, poNumbers));
          reqConds.push(inArray(disbursementOrders.csrLetterNumber, poNumbers));
        }

        scopeConditions.push(or(...reqConds));
      }

      if (search) {
        const searchPattern = `%${search.toLowerCase()}%`;
        scopeConditions.push(
          or(
            like(sql`LOWER(${disbursementOrders.orderNumber})`, searchPattern),
            like(sql`LOWER(${disbursementOrders.beneficiaryName})`, searchPattern),
            like(sql`LOWER(${disbursementRequests.title})`, searchPattern),
            like(sql`LOWER(${disbursementRequests.description})`, searchPattern),
            like(sql`LOWER(${projects.name})`, searchPattern)
          )
        );
      }

      const conditions = [...scopeConditions];
      if (status) conditions.push(eq(disbursementOrders.status, status));

      const orders = await db
        .select({
          id: disbursementOrders.id,
          orderNumber: disbursementOrders.orderNumber,
          amount: disbursementOrders.amount,
          beneficiaryName: disbursementOrders.beneficiaryName,
          beneficiaryBank: disbursementOrders.beneficiaryBank,
          beneficiaryIban: disbursementOrders.beneficiaryIban,
          purchaseOrderNumber: disbursementOrders.purchaseOrderNumber,
          csrLetterNumber: disbursementOrders.csrLetterNumber,
          sourceType: disbursementOrders.sourceType,
          adminFees: disbursementOrders.adminFees,
          itemsTotal: disbursementOrders.itemsTotal,
          requestId: disbursementOrders.requestId,
          paymentMethod: disbursementOrders.paymentMethod,
          status: disbursementOrders.status,
          createdBy: disbursementOrders.createdBy,
          approvedBy: disbursementOrders.approvedBy,
          createdAt: disbursementOrders.createdAt,
          approvedAt: disbursementOrders.approvedAt,
          financialApprovedAt: disbursementOrders.financialApprovedAt,
          isException: disbursementOrders.isException,
          creatorSignatureName: disbursementOrders.creatorSignatureName,
          creatorSignatureDepartment: disbursementOrders.creatorSignatureDepartment,
          creatorSignatureUrl: disbursementOrders.creatorSignatureUrl,
          approvalNotes: disbursementOrders.approvalNotes,
          executiveNotes: disbursementOrders.executiveNotes,
          executiveNotesReply: disbursementOrders.executiveNotesReply,
          executiveNotesRepliedBy: disbursementOrders.executiveNotesRepliedBy,
          executiveNotesRepliedAt: disbursementOrders.executiveNotesRepliedAt,
          lastNoteSide: disbursementOrders.lastNoteSide,
          notesCount: disbursementOrders.notesCount,
          exceptionApprovedBy: disbursementOrders.exceptionApprovedBy,
          rejectionReason: disbursementOrders.rejectionReason,
          rejectedAt: disbursementOrders.rejectedAt,
          rejectedBy: disbursementOrders.rejectedBy,
          disbursementRequestId: disbursementOrders.disbursementRequestId,
          cancellationRequested: disbursementOrders.cancellationRequested,
          cancellationType: disbursementOrders.cancellationType,
          cancellationReason: disbursementOrders.cancellationReason,
          cancellationRequestedBy: disbursementOrders.cancellationRequestedBy,
          cancellationRequestedAt: disbursementOrders.cancellationRequestedAt,
          cancellationConfirmedBy: disbursementOrders.cancellationConfirmedBy,
          cancellationConfirmedAt: disbursementOrders.cancellationConfirmedAt,
          requestNumber: disbursementRequests.requestNumber,
          isDirect: disbursementRequests.isDirect,
          requestTitle: sql<string>`COALESCE(NULLIF(${disbursementRequests.title}, ''), ${disbursementRequests.description}, '')`,
          requestDescription: disbursementRequests.description,
          attachmentsJson: disbursementRequests.attachmentsJson,
          projectId: projects.id,
          projectName: projects.name,
          projectBudget: projects.budget,
        })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          sql`CASE 
            WHEN ${disbursementOrders.status} = 'pending_executive' THEN 0 
            WHEN ${disbursementOrders.status} = 'pending' THEN 1 
            WHEN ${disbursementOrders.status} = 'draft' THEN 2 
            ELSE 3 
          END`,
          desc(disbursementOrders.createdAt)
        )
        .limit(limit)
        .offset((page - 1) * limit);

      // إضافة بيانات العقد والمبالغ المدفوعة
      const ordersWithDetails = await Promise.all(
        orders.map(async (order) => {
          // جلب بيانات العقد
          let contractAmount = 0;
          let totalPaid = 0;
          let remainingAmount = 0;

          if (order.projectId) {
            // جلب العقد المرتبط بالمشروع
            const [contract] = await db
              .select({ contractAmount: contractsEnhanced.contractAmount })
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.projectId, order.projectId));
            
            if (contract) {
              contractAmount = Number(contract.contractAmount || 0);
            }

            // حساب إجمالي المدفوع
            const [paidResult] = await db
              .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
              .from(disbursementRequests)
              .where(
                and(
                  eq(disbursementRequests.projectId, order.projectId),
                  eq(disbursementRequests.status, "paid")
                )
              );
            
            totalPaid = Number(paidResult?.total || 0);
            remainingAmount = contractAmount - totalPaid - Number(order.amount);
          }

          // جلب أسماء المستخدمين
          const [creator] = await db
            .select({ name: users.name })
            .from(users)
            .where(eq(users.id, (order as any).createdBy || 0));

          let approverName = null;
          if ((order as any).approvedBy) {
            const [approver] = await db
              .select({ name: users.name })
              .from(users)
              .where(eq(users.id, (order as any).approvedBy));
            approverName = approver?.name;
          }

          let repliedByName = null;
          if ((order as any).executiveNotesRepliedBy) {
            const [replier] = await db
              .select({ name: users.name })
              .from(users)
              .where(eq(users.id, (order as any).executiveNotesRepliedBy));
            repliedByName = replier?.name;
          }

          let cancellationRequestedByName = null;
          if ((order as any).cancellationRequestedBy) {
            const [canceller] = await db
              .select({ name: users.name })
              .from(users)
              .where(eq(users.id, (order as any).cancellationRequestedBy));
            cancellationRequestedByName = canceller?.name;
          }

          return {
            ...order,
            contractAmount,
            totalPaid,
            remainingAmount,
            createdByName: creator?.name,
            approvedByName: approverName,
            executiveNotesRepliedByName: repliedByName,
            cancellationRequestedByName,
          };
        })
      );

      const [countResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      // حساب الإحصائيات العامة للمبالغ وأوامر الصرف وفق النطاق المحدد (مثل رقم الطلب إن وجد)
      const buildStatsCondition = (statusCond?: any) => {
        const conds = [...scopeConditions];
        if (statusCond) conds.push(statusCond);
        return conds.length > 0 ? and(...conds) : undefined;
      };

      const [pendingCountResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(buildStatsCondition(or(
          eq(disbursementOrders.status, "pending"),
          eq(disbursementOrders.status, "edited"),
          eq(disbursementOrders.status, "draft")
        )));

      const [approvedCountResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(buildStatsCondition(eq(disbursementOrders.status, "approved")));

      const [executedCountResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(buildStatsCondition(eq(disbursementOrders.status, "executed")));

      const [rejectedCountResult] = await db
        .select({ count: sql<number>`count(*)` })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(buildStatsCondition(eq(disbursementOrders.status, "rejected")));

      const [totalAmountResult] = await db
        .select({ total: sql<number>`COALESCE(SUM(${disbursementOrders.amount}), 0)` })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id))
        .where(buildStatsCondition());

      return {
        orders: ordersWithDetails,
        total: countResult?.count || 0,
        page,
        limit,
        stats: {
          pendingCount: pendingCountResult?.count || 0,
          approvedCount: approvedCountResult?.count || 0,
          executedCount: executedCountResult?.count || 0,
          rejectedCount: rejectedCountResult?.count || 0,
          totalAmount: Number(totalAmountResult?.total || 0),
        }
      };
    }),

  // إحصائيات أعداد أوامر الصرف المجمعة لكل طلب
  getDisbursementCountsByRequest: protectedProcedure
    .query(async () => {
      const db = await getDb();
      if (!db) return {};

      const rows = await db
        .select({
          reqId: sql<number>`COALESCE(${disbursementOrders.requestId}, ${projects.requestId})`,
          poNum: disbursementOrders.purchaseOrderNumber,
          csrNum: disbursementOrders.csrLetterNumber,
          orderId: disbursementOrders.id,
        })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .leftJoin(projects, eq(disbursementRequests.projectId, projects.id));

      const counts: Record<number, number> = {};
      const countedOrderIdsByReq = new Map<number, Set<number>>();

      rows.forEach((r) => {
        let targetReqId = r.reqId;
        if (!targetReqId && r.poNum) {
          const match = r.poNum.match(/^PO-(\d+)-/i);
          if (match) targetReqId = parseInt(match[1], 10);
        }
        if (!targetReqId && r.csrNum) {
          const match = r.csrNum.match(/^CSR-(\d+)-/i);
          if (match) targetReqId = parseInt(match[1], 10);
        }

        if (targetReqId) {
          const s = countedOrderIdsByReq.get(targetReqId) || new Set<number>();
          if (!s.has(r.orderId)) {
            s.add(r.orderId);
            countedOrderIdsByReq.set(targetReqId, s);
            counts[targetReqId] = (counts[targetReqId] || 0) + 1;
          }
        }
      });

      return counts;
    }),

  // جلب أمر صرف بالتفصيل
  getOrderById: protectedProcedure
    .input(z.object({ id: z.number(), scope: z.literal("board_order_report").optional() }))
    .query(async ({ input, ctx }) => {
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const hasViewRequests = await checkPermission(ctx.user.id, "disbursements.view");
      const hasViewOrders = await checkPermission(ctx.user.id, "disbursement_orders.view");
      const hasBoardOrderReport = await checkPermission(ctx.user.id, "board_leadership.bank_transfers_view_order_report");
      const hasChairman = await checkPermission(ctx.user.id, "board_chairman");
      const hasChairmanView = await checkPermission(ctx.user.id, "board_chairman_view");

      if (input.scope === "board_order_report" && !isAdmin && !hasViewRequests && !hasViewOrders && !hasBoardOrderReport) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Missing disbursement order report permission" });
      }

      if (!isAdmin && !hasViewRequests && !hasViewOrders && !hasBoardOrderReport && !hasChairman && !hasChairmanView) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض تفاصيل أمر الصرف" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      // جلب طلب الصرف المرتبط
      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, order.disbursementRequestId));

      // جلب المشروع وتفاصيل العقد والمدفوعات لتقرير أمر الصرف
      let project: any = null;
      let contract: any = null;
      const projId = request?.projectId;
      if (request && projId) {
        const [projectData] = await db
          .select()
          .from(projects)
          .where(eq(projects.id, projId));
        
        if (projectData) {
          // جلب بيانات العقد المرتبط بالطلب أولاً، وإلا جلب عقد المشروع
          let contractId = request.contractId;
          if (!contractId && request.contractPaymentId) {
            const [paymentData] = await db
              .select({ contractId: contractPayments.contractId })
              .from(contractPayments)
              .where(eq(contractPayments.id, request.contractPaymentId));
            if (paymentData) {
              contractId = paymentData.contractId;
            }
          }

          if (contractId) {
            [contract] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.id, contractId));
          }
          if (!contract && projectData?.id) {
            [contract] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.projectId, projectData.id))
              .orderBy(desc(contractsEnhanced.createdAt))
              .limit(1);
          }

          let contractAmount = 0;
          let fundingAmount = 0;
          let fundingSource = "لا يوجد";

          // جلب تفاصيل المالية من قسم المالية للمشروع كأولوية قصوى
          const [financialDetail] = await db
            .select()
            .from(projectFinancialDetails)
            .where(eq(projectFinancialDetails.projectId, projectData.id));

          if (financialDetail) {
            let parsedDetailSources: any[] = [];
            if (financialDetail.supportSourcesJson) {
              try {
                const parsed = JSON.parse(financialDetail.supportSourcesJson);
                if (Array.isArray(parsed) && parsed.length > 0) {
                  parsedDetailSources = parsed.filter((s: any) => (s.entity && s.entity.trim() !== "") || (s.customEntity && s.customEntity.trim() !== ""));
                }
              } catch (e) {}
            }
            if (parsedDetailSources.length > 0) {
              const names = parsedDetailSources.map((s: any) => {
                const name = s.entity === "other" || s.entity === "اخرى" ? (s.customEntity || "اخرى") : (s.entity || s.customEntity);
                if (parsedDetailSources.length > 1 && s.amount) {
                  return `${name} (${Number(s.amount).toLocaleString()} ريال)`;
                }
                return name;
              }).filter(Boolean);
              if (names.length > 0) {
                fundingSource = names.join("، ");
              }
              const sumDetailAmt = parsedDetailSources.reduce((sum: number, s: any) => sum + Number(s.amount || 0), 0);
              if (sumDetailAmt > 0) {
                fundingAmount = sumDetailAmt;
              }
            } else if (financialDetail.supportEntity && financialDetail.supportEntity.trim() !== "") {
              const entityName = financialDetail.supportEntity === "other" || financialDetail.supportEntity === "اخرى" 
                ? (financialDetail.customSupportEntity || "أخرى") 
                : financialDetail.supportEntity;
              fundingSource = entityName;
              if (Number(financialDetail.supportAmount || 0) > 0) {
                fundingAmount = Number(financialDetail.supportAmount);
              }
            }
          }

          if (contract) {
            contractAmount = Number(contract.contractAmount || 0);
            if (fundingAmount === 0) {
              fundingAmount = Number(contract.supportedAmount || 0);
            }
            
            if (fundingSource === "لا يوجد" && contract.supportingEntity) {
              try {
                const str = contract.supportingEntity.trim();
                const parsedEntities = str.startsWith("[") ? JSON.parse(str) : str;
                if (Array.isArray(parsedEntities) && parsedEntities.length > 0) {
                  const filtered = parsedEntities.filter((e: any) => (e.entity && e.entity.trim() !== "") || (e.customEntity && e.customEntity.trim() !== ""));
                  const names = filtered
                    .map((e: any) => {
                      const name = e.entity === "other" || e.entity === "اخرى" ? (e.customEntity || "اخرى") : (e.entity || e.customEntity);
                      if (filtered.length > 1 && e.amount) {
                        return `${name} (${Number(e.amount).toLocaleString()} ريال)`;
                      }
                      return name;
                    })
                    .filter(Boolean);
                  if (names.length > 0) {
                    fundingSource = names.join("، ");
                  }
                  const sumJsonAmounts = filtered.reduce((sum: number, e: any) => sum + Number(e.amount || 0), 0);
                  if (sumJsonAmounts > 0 && fundingAmount === 0) {
                    fundingAmount = sumJsonAmounts;
                  }
                } else if (typeof contract.supportingEntity === "string" && contract.supportingEntity.trim() && contract.supportingEntity !== '[{"entity":"","customEntity":"","amount":0}]') {
                  fundingSource = contract.supportingEntity;
                }
              } catch (e) {
                if (typeof contract.supportingEntity === "string" && contract.supportingEntity.trim() && contract.supportingEntity !== '[{"entity":"","customEntity":"","amount":0}]') {
                  fundingSource = contract.supportingEntity;
                }
              }
            } else if (fundingSource === "لا يوجد" && contract.supportType) {
              fundingSource = contract.supportType;
            }

            if (fundingAmount === 0 && contractAmount > 0) {
              fundingAmount = contractAmount;
            }
          }

          if ((!fundingSource || fundingSource === "لا يوجد") && (request?.fundingSourceName || (projectData as any)?.donorName)) {
            fundingSource = request?.fundingSourceName || (projectData as any)?.donorName || "لا يوجد";
          }

          // حساب إجمالي المدفوع من واقع أوامر الصرف المعتمدة أو المنفذة للمشروع
          const [paidResult] = await db
            .select({ total: sql<number>`COALESCE(SUM(${disbursementOrders.amount}), 0)` })
            .from(disbursementOrders)
            .innerJoin(
              disbursementRequests,
              eq(disbursementOrders.disbursementRequestId, disbursementRequests.id)
            )
            .where(
              and(
                eq(disbursementRequests.projectId, projectData.id),
                inArray(disbursementOrders.status, ["approved", "executed"]),
                ne(disbursementOrders.id, order.id)
              )
            );

          let totalPaid = Number(paidResult?.total || 0);
          if (order.status !== "rejected") {
            totalPaid += Number(order.amount);
          }

          const remainingAmount = contractAmount - totalPaid;

          project = {
            ...projectData,
            contractAmount,
            fundingAmount,
            fundingSource,
            totalPaid,
            remainingAmount,
            managementPercentage: contract ? Number((contract as any).managementPercentage || 0) : 0,
          };
        }
      }

      // جلب بيانات الحسابين المثبتين للإدارة المالية والمدير التنفيذي
      const [financialUser] = await db
        .select({
          id: users.id,
          name: users.name,
          role: users.role,
          signatureName: users.signatureName,
          signatureDepartment: users.signatureDepartment,
          signatureUrl: users.signatureUrl,
        })
        .from(users)
        .where(eq(users.email, "solayani@manarah.org.sa"));

      const [executiveDirectorUser] = await db
        .select({
          id: users.id,
          name: users.name,
          role: users.role,
          signatureName: users.signatureName,
          signatureDepartment: users.signatureDepartment,
          signatureUrl: users.signatureUrl,
        })
        .from(users)
        .where(eq(users.email, "ceo@manarah.org.sa"));

      // جلب بيانات مُنفذ الاستثناء الحية (لتحديث خانة التوقيع عند تغيير البيانات من البروفايل)
      let liveExceptionApproverData: any = null;
      if (order.isException && order.exceptionApprovedBy) {
        const [exceptionApprover] = await db
          .select({
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            name: users.name,
          })
          .from(users)
          .where(eq(users.id, order.exceptionApprovedBy));
        if (exceptionApprover) {
          liveExceptionApproverData = exceptionApprover;
        }
      }

      const resolvedBeneficiaryName = (order.beneficiaryName && order.beneficiaryName !== project?.name)
        ? order.beneficiaryName
        : (contract?.secondPartyName || order.beneficiaryName);
      const resolvedBeneficiaryAccountName = order.beneficiaryAccountName || contract?.secondPartyAccountName || contract?.secondPartyName || resolvedBeneficiaryName;
      const resolvedBeneficiaryBank = order.beneficiaryBank || contract?.secondPartyBankName || null;
      const resolvedBeneficiaryIban = order.beneficiaryIban || contract?.secondPartyIban || null;

      let repliedByUser: any = null;
      if (order.executiveNotesRepliedBy) {
        const [replier] = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            role: users.role,
          })
          .from(users)
          .where(eq(users.id, order.executiveNotesRepliedBy));
        repliedByUser = replier || null;
      }

      const linkedProgressReport = await resolveLinkedProgressReport(db, request);

      // بناء كائنات التوقيع المستندة إلى الـ Snapshot المخزن في السجل
      const resolvedCreatorName = order.creatorSignatureName || financialUser?.signatureName || financialUser?.name || "مُعد الأمر";
      const resolvedCreatorDept = order.creatorSignatureDepartment || financialUser?.signatureDepartment || "الإدارة المالية";
      const resolvedCreatorSigUrl = (order.creatorSignatureUrl !== null && order.creatorSignatureUrl !== undefined)
        ? order.creatorSignatureUrl
        : (financialUser?.signatureUrl || null);

      const resolvedExecName = (order as any).executiveDirectorSignatureName || executiveDirectorUser?.signatureName || executiveDirectorUser?.name || "م. عبدالهادي آل فائق";
      const resolvedExecDept = (order as any).executiveDirectorSignatureDepartment || executiveDirectorUser?.signatureDepartment || "المدير التنفيذي";
      const resolvedExecSigUrl = ((order as any).executiveDirectorSignatureUrl !== null && (order as any).executiveDirectorSignatureUrl !== undefined)
        ? (order as any).executiveDirectorSignatureUrl
        : (executiveDirectorUser?.signatureUrl || null);

      return {
        ...order,
        creatorSignatureName: resolvedCreatorName,
        creatorSignatureDepartment: resolvedCreatorDept,
        creatorSignatureUrl: resolvedCreatorSigUrl,
        executiveDirectorSignatureName: resolvedExecName,
        executiveDirectorSignatureDepartment: resolvedExecDept,
        executiveDirectorSignatureUrl: resolvedExecSigUrl,
        beneficiaryName: resolvedBeneficiaryName,
        beneficiaryAccountName: resolvedBeneficiaryAccountName,
        beneficiaryBank: resolvedBeneficiaryBank,
        beneficiaryIban: resolvedBeneficiaryIban,
        contract,
        disbursementRequest: request ? { ...request, linkedProgressReport } : null,
        linkedProgressReport,
        project,
        createdByUser: financialUser || null,
        approvedByUser: executiveDirectorUser || null,
        financialUser: financialUser || null,
        executiveDirectorUser: executiveDirectorUser || null,
        repliedByUser,
        executiveNotesRepliedByName: repliedByUser?.name || null,
        // بيانات مُنفذ الاستثناء
        liveExceptionApproverName: liveExceptionApproverData
          ? (liveExceptionApproverData.signatureName || liveExceptionApproverData.name || null)
          : null,
        liveExceptionApproverDepartment: liveExceptionApproverData
          ? (liveExceptionApproverData.signatureDepartment || null)
          : null,
        liveExceptionApproverSignatureUrl: liveExceptionApproverData
          ? (liveExceptionApproverData.signatureUrl || null)
          : null,
      };
    }),

  // إنشاء أمر صرف
  createOrder: permissionProcedure("disbursements.create")
    .input(
      z.object({
        disbursementRequestId: z.number(),
        beneficiaryName: z.string().min(1, "اسم المستفيد مطلوب"),
        beneficiaryBank: z.string().optional(),
        beneficiaryIban: z.string().optional(),
        paymentMethod: z.enum(["bank_transfer", "check", "custody"]).default("bank_transfer"),
        beneficiaryAccountName: z.string().optional(),
        sadadNumber: z.string().optional(),
        billerCode: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من الصلاحيات
      const allowedRoles = ["super_admin", "system_admin", "financial", "financial_manager"];
      if (!allowedRoles.includes(ctx.user.role)) {
        const hasPerm = await checkPermission(ctx.user.id, "disbursements.create");
        if (!hasPerm) {
          throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إنشاء أمر صرف" });
        }
      }

      // التحقق من طلب الصرف
      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, input.disbursementRequestId));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "طلب الصرف غير موجود" });
      }

      if (request.status !== "approved" && !(request.status === "rejected" && request.rejectionReason === null)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "طلب الصرف غير معتمد" });
      }

      // التحقق من وجود أمر صرف سابق
      const [existingOrder] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.disbursementRequestId, input.disbursementRequestId));

      if (existingOrder) {
        if (existingOrder.status === "rejected") {
          if (existingOrder.sourceType === "mawasim" && hasMawasimBatchPaymentMetadata(request.attachmentsJson)) {
            throw new TRPCError({ code: "CONFLICT", message: "لإعادة إصدار هذه الدفعة، حدّد أوامر الإغلاق المتاحة من برنامج مواسم." });
          }
          // تحديث أمر الصرف الحالي وتغيير حالته إلى "edited"
          await db
            .update(disbursementOrders)
            .set({
              amount: request.amount,
              beneficiaryName: input.beneficiaryName,
              beneficiaryBank: input.beneficiaryBank,
              beneficiaryIban: input.beneficiaryIban,
              beneficiaryAccountName: input.beneficiaryAccountName || null,
              paymentMethod: input.paymentMethod,
              sadadNumber: input.sadadNumber || null,
              billerCode: input.billerCode || null,
              status: "edited" as any,
              rejectedBy: null,
              rejectedAt: null,
              rejectionReason: null,
              rejectedRole: null,
              updatedAt: new Date(),
            })
            .where(eq(disbursementOrders.id, existingOrder.id));

          // تحديث حالة طلب الصرف التابع له إلى "approved" وتصفير سبب الرفض
          await db
            .update(disbursementRequests)
            .set({
              status: "approved",
              rejectionReason: null,
              updatedAt: new Date(),
            })
            .where(eq(disbursementRequests.id, input.disbursementRequestId));

          return { success: true, message: "تم تحديث أمر الصرف بنجاح" };
        } else {
          throw new TRPCError({ code: "CONFLICT", message: "يوجد أمر صرف مرتبط بهذا الطلب بالفعل" });
        }
      }

      const orderNumber = await generateDisbursementOrderNumber(db);

      // استخراج بنود الدفعة من العقد في حال كان طلب الصرف مرتبطاً بعقد
      let contractPaymentItemsJson: string | null = null;
      let linkedRequestId: number | null = null;

      if (request.contractId) {
        try {
          const [c] = await db
            .select({
              id: contractsEnhanced.id,
              requestId: contractsEnhanced.requestId,
              contractNumber: contractsEnhanced.contractNumber,
              paymentScheduleJson: contractsEnhanced.paymentScheduleJson,
            })
            .from(contractsEnhanced)
            .where(eq(contractsEnhanced.id, request.contractId))
            .limit(1);

          if (c) {
            if (c.requestId) linkedRequestId = c.requestId;
            if (c.paymentScheduleJson) {
              const schedule = typeof c.paymentScheduleJson === "string" ? JSON.parse(c.paymentScheduleJson) : c.paymentScheduleJson;
              if (Array.isArray(schedule) && schedule.length > 0) {
                let matchedPayment = schedule.find((sp: any) => String(sp.id) === String(request.contractPaymentId) || sp.name === request.title);
                if (!matchedPayment && request.contractPaymentId) {
                  const [cp] = await db
                    .select()
                    .from(contractPayments)
                    .where(eq(contractPayments.id, request.contractPaymentId))
                    .limit(1);
                  if (cp) {
                    matchedPayment = schedule[cp.phaseOrder] || schedule.find((sp: any) => sp.name === cp.phaseName);
                  }
                }
                if (!matchedPayment && schedule.length === 1) {
                  matchedPayment = schedule[0];
                }
                if (matchedPayment?.items && Array.isArray(matchedPayment.items) && matchedPayment.items.length > 0) {
                  contractPaymentItemsJson = JSON.stringify(matchedPayment.items);
                }
              }
            }
          }
        } catch (e) {
          console.error("Error resolving contract payment items for disbursement order:", e);
        }
      }

      if (!linkedRequestId && request.projectId) {
        try {
          const [p] = await db
            .select({ requestId: projects.requestId })
            .from(projects)
            .where(eq(projects.id, request.projectId))
            .limit(1);
          if (p?.requestId) linkedRequestId = p.requestId;
        } catch (e) {}
      }

      const [result] = await db.insert(disbursementOrders).values({
        orderNumber,
        disbursementRequestId: input.disbursementRequestId,
        amount: request.amount,
        beneficiaryName: input.beneficiaryName,
        beneficiaryBank: input.beneficiaryBank,
        beneficiaryIban: input.beneficiaryIban,
        beneficiaryAccountName: input.beneficiaryAccountName || null,
        paymentMethod: input.paymentMethod,
        sadadNumber: input.sadadNumber || null,
        billerCode: input.billerCode || null,
        sourceType: request.contractId ? "contract" : undefined,
        itemsJson: contractPaymentItemsJson,
        requestId: linkedRequestId,
        status: "pending",
        createdBy: ctx.user.id,
        creatorSignatureName: (ctx.user as any)?.signatureName || ctx.user.name,
        creatorSignatureDepartment: (ctx.user as any)?.signatureDepartment || "الإدارة المالية",
        creatorSignatureUrl: (ctx.user as any)?.showSignatureInDocuments !== false && ((ctx.user as any)?.showSignatureInDocuments as any) !== 0 ? ((ctx.user as any)?.signatureUrl || null) : null,
      });

      await notifyDisbursementOrderCreation(
        Number(result.insertId),
        orderNumber,
        request.requestNumber,
        request.amount,
        request.projectId
      );

      // إرسال إشعار للمدير العام لاعتماد أمر الصرف
      const managers = await db
        .select({ id: users.id })
        .from(users)
        .where(and(
          sql`${users.role} IN ('super_admin', 'system_admin', 'general_manager')`,
          isNull(users.deletedAt)
        ));

      // جلب بيانات المشروع
      const project = request.projectId
        ? (await db
            .select({ name: projects.name })
            .from(projects)
            .where(eq(projects.id, request.projectId)))[0]
        : null;

      for (const manager of managers) {
        await createNotification({
          userId: manager.id,
          title: "أمر صرف جديد يحتاج اعتماد",
          message: `تم إنشاء أمر صرف رقم ${orderNumber} للمشروع ${project?.name || "غير محدد"} بمبلغ ${Number(request.amount).toLocaleString("ar-SA")} ريال. يرجى الاعتماد.`,
          type: "warning",
          relatedType: "disbursement_order",
          relatedId: Number(result.insertId),
        });
      }

      return {
        success: true,
        id: result.insertId,
        orderNumber,
        message: "تم إنشاء أمر الصرف بنجاح",
      };
    }),

  // استرجاع أوامر الشراء وخطابات المسؤولية المجتمعية المعتمدة لإنشاء أوامر صرف لها
  getApprovedProcurementOrders: protectedProcedure
    .query(async () => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const requestsWithMosque = await db
        .select({
          request: mosqueRequests,
          mosque: mosques,
        })
        .from(mosqueRequests)
        .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
        .where(isNotNull(mosqueRequests.programData))
        .orderBy(desc(mosqueRequests.createdAt));

      // جلب بنود جداول الكميات لجميع الطلبات لربطها بالبنود المخصصة
      const allBoqItems = await db
        .select({
          id: quantitySchedules.id,
          requestId: quantitySchedules.requestId,
          itemName: quantitySchedules.itemName,
          itemDescription: quantitySchedules.itemDescription,
          unit: quantitySchedules.unit,
          quantity: quantitySchedules.quantity,
          unitPrice: quantitySchedules.unitPrice,
          totalPrice: quantitySchedules.totalPrice,
        })
        .from(quantitySchedules);

      const boqByRequest = new Map<number, any[]>();
      allBoqItems.forEach((b) => {
        if (!b.requestId) return;
        const current = boqByRequest.get(b.requestId) || [];
        current.push(b);
        boqByRequest.set(b.requestId, current);
      });

      // جلب أوامر الصرف المسجلة لمطابقة الربط
      const existingDisbOrders = await db
        .select({
          id: disbursementOrders.id,
          orderNumber: disbursementOrders.orderNumber,
          purchaseOrderNumber: disbursementOrders.purchaseOrderNumber,
          csrLetterNumber: disbursementOrders.csrLetterNumber,
          status: disbursementOrders.status,
          amount: disbursementOrders.amount,
          adminFees: disbursementOrders.adminFees,
          executedAt: disbursementOrders.executedAt,
        })
        .from(disbursementOrders);

      const disbByPo = new Map<string, any>();
      const disbByCsr = new Map<string, any>();
      existingDisbOrders.forEach((d) => {
        if (d.purchaseOrderNumber) disbByPo.set(d.purchaseOrderNumber.trim(), d);
        if (d.csrLetterNumber) disbByCsr.set(d.csrLetterNumber.trim(), d);
      });

      // جلب الموردين المسجلين
      const registeredSuppliers = await db.select().from(suppliers);
      const supplierMap = new Map<string, any>();
      registeredSuppliers.forEach((s) => {
        if (s.name) supplierMap.set(s.name.trim().toLowerCase(), s);
        if (s.id) supplierMap.set(`id_${s.id}`, s);
      });

      const results: any[] = [];

      for (const row of requestsWithMosque) {
        const req = row.request;
        const mosque = row.mosque;

        let pData: any = req.programData;
        while (typeof pData === "string") {
          try {
            pData = JSON.parse(pData);
          } catch {
            break;
          }
        }
        if (!pData || typeof pData !== "object") continue;

        const sedanaProc = pData.sedanaProcurement || {};
        const allocations = sedanaProc.itemsAllocation || {};
        const itemSuppMap = sedanaProc.itemSupplierMap || {};
        const suppliersAlloc = sedanaProc.suppliersAllocation || {};
        const reqBoq = boqByRequest.get(req.id) || [];

        // دالة مساعدة لاستخراج البنود لمسار محدد (أمر شراء أو خطاب)
        const getItemsForMethod = (method: string, explicitItems?: any[]) => {
          if (Array.isArray(explicitItems) && explicitItems.length > 0) {
            return explicitItems.map((it: any, idx: number) => {
              const boq = reqBoq.find((b) => String(b.id) === String(it.id));
              const suppData = itemSuppMap[it.id] || {};
              const qty = parseFloat(it.quantity || "1");
              const price = parseFloat(it.unitPrice || suppData.unitPrice || boq?.unitPrice || "0");
              const total = it.totalPrice && parseFloat(it.totalPrice) > 0 ? parseFloat(it.totalPrice) : qty * price;
              return {
                id: String(it.id || idx + 1),
                itemName: it.itemName || boq?.itemName || `صنف ${idx + 1}`,
                description: it.description || boq?.itemDescription || "",
                quantity: qty,
                unit: it.unit || boq?.unit || "وحدة",
                unitPrice: price,
                totalPrice: total,
              };
            });
          }

          const allocatedIds = Object.keys(allocations).filter((k) => allocations[k] === method);
          if (allocatedIds.length === 0) return [];

          return allocatedIds.map((itemId, idx) => {
            const boq = reqBoq.find((b) => String(b.id) === String(itemId));
            const suppData = itemSuppMap[itemId] || {};
            const qty = parseFloat(boq?.quantity || "1");
            const price = parseFloat(suppData.unitPrice || boq?.unitPrice || "0");
            const total = suppData.totalPrice ? parseFloat(suppData.totalPrice) : (boq?.totalPrice ? parseFloat(boq.totalPrice) : qty * price);

            return {
              id: String(itemId),
              itemName: boq?.itemName || `صنف ${idx + 1}`,
              description: boq?.itemDescription || "",
              quantity: qty,
              unit: boq?.unit || "وحدة",
              unitPrice: price,
              totalPrice: total,
            };
          });
        };

        // دالة مساعدة لجلب بيانات المورد
        const getSupplierForMethod = (method: string, defaultName?: string, explicitSupId?: number, explicitItems?: any[]) => {
          let supName = defaultName || "";
          let supId = explicitSupId;

          if (!supId && Array.isArray(explicitItems)) {
            for (const it of explicitItems) {
              if (itemSuppMap[it.id]?.supplierId) {
                supId = itemSuppMap[it.id].supplierId;
                if (!supName) supName = itemSuppMap[it.id].supplierName;
                break;
              }
            }
          }

          if (!supName) {
            const allocatedIds = Object.keys(allocations).filter((k) => allocations[k] === method);
            for (const id of allocatedIds) {
              if (itemSuppMap[id]?.supplierName) {
                supName = itemSuppMap[id].supplierName;
                supId = itemSuppMap[id].supplierId;
                break;
              }
            }
          }

          if (!supName) {
            for (const sKey of Object.keys(suppliersAlloc)) {
              if (suppliersAlloc[sKey]?.method === method && suppliersAlloc[sKey]?.supplierName) {
                supName = suppliersAlloc[sKey].supplierName;
                supId = suppliersAlloc[sKey].supplierId;
                break;
              }
            }
          }

          const regSup = supId 
            ? supplierMap.get(`id_${supId}`) 
            : (supName ? supplierMap.get(supName.trim().toLowerCase()) : null);

          return {
            name: supName || regSup?.name || (method === "purchase_order" ? "المورد المعتمد" : "الجهة المانحة"),
            bankName: regSup?.bankName || "",
            iban: regSup?.iban || "",
            accountName: regSup?.bankAccountName || supName,
            commercialRegister: regSup?.commercialRegister || "",
            phone: regSup?.phone || "",
          };
        };

        const isExecutionOrBeyond = req.currentStage === "execution" || req.currentStage === "handover" || req.currentStage === "closed";

        // 1. أوامر الشراء المعتمدة
        const pos: any[] = Array.isArray(sedanaProc.purchaseOrders) ? [...sedanaProc.purchaseOrders] : [];
        if (sedanaProc.activePurchaseOrder && !pos.some((p) => p.orderNumber === sedanaProc.activePurchaseOrder.orderNumber)) {
          pos.push(sedanaProc.activePurchaseOrder);
        }

        const allocatedPoIds = Object.keys(allocations).filter((k) => allocations[k] === "purchase_order");
        if (pos.length === 0 && allocatedPoIds.length > 0) {
          pos.push({
            orderNumber: `PO-${req.id}-${new Date().getFullYear()}`,
            orderDate: req.createdAt ? new Date(req.createdAt).toISOString().split("T")[0] : "",
            status: isExecutionOrBeyond ? "approved" : "draft",
          });
        }

        for (const po of pos) {
          const poStatus = po.status || (isExecutionOrBeyond ? "approved" : "draft");
          if (poStatus !== "approved" && poStatus !== "ready") continue;

          const poItems = getItemsForMethod("purchase_order", po.items);
          if (poItems.length === 0) continue;

          const itemsTotal = poItems.reduce((sum: number, it: any) => sum + (it.totalPrice || 0), 0);
          const supInfo = getSupplierForMethod("purchase_order", po.supplierName, po.supplierId);
          const poNumber = po.orderNumber || `PO-${req.id}-${new Date().getFullYear()}`;
          const linkedDisb = disbByPo.get(poNumber?.trim());

          results.push({
            type: "purchase_order",
            typeLabel: "أمر شراء معتمد (سدانة)",
            orderNumber: poNumber,
            orderDate: po.orderDate || (req.createdAt ? new Date(req.createdAt).toISOString().split("T")[0] : ""),
            requestId: req.id,
            requestNumber: req.requestNumber,
            mosqueId: mosque?.id || null,
            mosqueName: mosque?.name || "المسجد",
            mosqueCity: mosque?.city || "",
            supplierName: supInfo.name,
            supplierBank: supInfo.bankName,
            supplierIban: supInfo.iban,
            supplierAccountName: supInfo.accountName,
            supplierCommercialRegister: supInfo.commercialRegister,
            supplierPhone: supInfo.phone,
            notes: po.notes || "",
            description: po.description || po.notes || "",
            requestWorkDescription: pData.workDescription || pData.description || "",
            items: poItems,
            itemsCount: poItems.length,
            itemsTotal,
            disbursementOrder: linkedDisb || null,
          });
        }

        // 2. خطابات المسؤولية المجتمعية المعتمدة
        const csrs: any[] = Array.isArray(sedanaProc.csrLetters) ? [...sedanaProc.csrLetters] : [];
        if (sedanaProc.activeCsrLetter && !csrs.some((c) => c.letterNumber === sedanaProc.activeCsrLetter.letterNumber)) {
          csrs.push(sedanaProc.activeCsrLetter);
        }

        const allocatedCsrIds = Object.keys(allocations).filter((k) => allocations[k] === "csr_letter");
        if (csrs.length === 0 && allocatedCsrIds.length > 0) {
          csrs.push({
            letterNumber: `CSR-${req.id}-${new Date().getFullYear()}`,
            letterDate: req.createdAt ? new Date(req.createdAt).toISOString().split("T")[0] : "",
            status: isExecutionOrBeyond ? "approved" : "draft",
          });
        }

        for (const csr of csrs) {
          const csrStatus = csr.status || (isExecutionOrBeyond ? "approved" : "draft");
          if (csrStatus !== "approved" && csrStatus !== "ready") continue;

          const csrItems = getItemsForMethod("csr_letter", csr.items);
          if (csrItems.length === 0) continue;

          const itemsTotal = csrItems.reduce((sum: number, it: any) => sum + (it.totalPrice || 0), 0);
          const supInfo = getSupplierForMethod("csr_letter", csr.recipientName, csr.supplierId, csr.items);
          const letterNumber = csr.letterNumber || `CSR-${req.id}-${new Date().getFullYear()}`;
          const linkedDisb = disbByCsr.get(letterNumber?.trim());

          results.push({
            type: "csr_letter",
            typeLabel: "خطاب مسؤولية مجتمعية معتمد",
            orderNumber: letterNumber,
            orderDate: csr.letterDate || (req.createdAt ? new Date(req.createdAt).toISOString().split("T")[0] : ""),
            requestId: req.id,
            requestNumber: req.requestNumber,
            mosqueId: mosque?.id || null,
            mosqueName: mosque?.name || "المسجد",
            mosqueCity: mosque?.city || "",
            supplierName: supInfo.name,
            supplierBank: supInfo.bankName,
            supplierIban: supInfo.iban,
            supplierAccountName: supInfo.accountName,
            supplierCommercialRegister: supInfo.commercialRegister,
            supplierPhone: supInfo.phone,
            notes: csr.notes || "",
            description: csr.description || csr.notes || "",
            requestWorkDescription: pData.workDescription || pData.description || "",
            items: csrItems,
            itemsCount: csrItems.length,
            itemsTotal,
            disbursementOrder: linkedDisb || null,
          });
        }
      }

      return results;
    }),

  // إنشاء أمر صرف مباشر بدون طلب مسبق (يدعم أيضاً أمر صرف من أمر شراء أو خطاب مسؤولية مجتمعية)
  createDirectOrder: protectedProcedure
    .input(
      z.object({
        projectId: z.number().optional().nullable(),
        contractId: z.number().optional().nullable(),
        contractPaymentId: z.number().optional().nullable(),
        paymentId: z.number().optional().nullable(),
        requestId: z.number().optional().nullable(),
        purchaseOrderNumber: z.string().optional().nullable(),
        csrLetterNumber: z.string().optional().nullable(),
        sourceType: z.string().optional().nullable(),
        itemsJson: z.string().optional().nullable(),
        itemsTotal: z.number().optional().nullable(),
        adminFees: z.number().optional().nullable(),
        title: z.string().min(1, "عنوان الطلب مطلوب"),
        description: z.string().optional(),
        amount: z.number().positive("المبلغ يجب أن يكون أكبر من صفر"),
        dateMiladi: z.string().optional(),
        attachments: z.array(z.object({
          name: z.string(),
          url: z.string(),
          type: z.string().optional(),
        })).optional(),
        beneficiaryName: z.string().min(1, "اسم المستفيد مطلوب"),
        beneficiaryBank: z.string().optional(),
        beneficiaryIban: z.string().optional(),
        beneficiaryAccountName: z.string().optional(),
        paymentMethod: z.string().optional(),
        sadadNumber: z.string().optional(),
        billerCode: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const hasCreatePerm = await checkPermission(ctx.user.id, "disbursements.create");
      const hasCreateDirectPerm = await checkPermission(ctx.user.id, "disbursement_orders.create_direct");
      const hasCreateCustomPerm = await checkPermission(ctx.user.id, "disbursements.create_custom");
      const hasSedanaDirectPerm = await checkPermission(ctx.user.id, "orders_and_letters.disbursement_orders_create_direct");
      const hasPoDisbursementPerm = await checkPermission(ctx.user.id, "purchase_orders.create_disbursement");
      const hasCsrDisbursementPerm = await checkPermission(ctx.user.id, "csr_letters.create_disbursement");
      const hasOrdersAndLettersPoDisbursementPerm = await checkPermission(ctx.user.id, "orders_and_letters.purchase_orders_create_disbursement");

      if (!hasCreatePerm && !hasCreateDirectPerm && !hasCreateCustomPerm && !hasSedanaDirectPerm && !hasPoDisbursementPerm && !hasCsrDisbursementPerm && !hasOrdersAndLettersPoDisbursementPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لإنشاء أمر صرف مباشر",
        });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      let creatorSignatureName = "";
      let creatorSignatureDepartment = "";
      const [userSignData] = await db
        .select({ signatureName: users.signatureName, signatureDepartment: users.signatureDepartment })
        .from(users)
        .where(eq(users.id, ctx.user.id));
      if (userSignData) {
        creatorSignatureName = userSignData.signatureName || "";
        creatorSignatureDepartment = userSignData.signatureDepartment || "";
      }

      const requestNumber = await generateDisbursementRequestNumber(db, true);

      const [reqResult] = await db.insert(disbursementRequests).values({
        requestNumber,
        projectId: input.projectId || null,
        contractId: input.contractId || null,
        contractPaymentId: input.contractPaymentId || null,
        paymentId: input.paymentId || null,
        title: input.title,
        description: input.description || null,
        amount: input.amount.toString(),
        adminFees: input.adminFees !== undefined && input.adminFees !== null ? input.adminFees.toString() : "0.00",
        paymentType: "progress",
        dateMiladi: input.dateMiladi ? new Date(input.dateMiladi) : null,
        attachmentsJson: input.attachments ? JSON.stringify(input.attachments) : null,
        status: "approved", // معتمد مباشرة
        requestedBy: ctx.user.id,
        creatorSignatureName,
        creatorSignatureDepartment,
        isDirect: true,
      });

      const disbursementRequestId = Number(reqResult.insertId);

      const orderNumber = await generateDisbursementOrderNumber(db);

      const resolvedSourceType = input.sourceType || (input.purchaseOrderNumber ? "purchase_order" : (input.csrLetterNumber ? "csr_letter" : "direct"));

      const [orderResult] = await db.insert(disbursementOrders).values({
        orderNumber,
        disbursementRequestId,
        amount: input.amount.toString(),
        beneficiaryName: input.beneficiaryName,
        beneficiaryBank: input.beneficiaryBank || null,
        beneficiaryIban: input.beneficiaryIban || null,
        beneficiaryAccountName: input.beneficiaryAccountName || null,
        paymentMethod: input.paymentMethod || "bank_transfer",
        sadadNumber: input.sadadNumber || null,
        billerCode: input.billerCode || null,
        purchaseOrderNumber: input.purchaseOrderNumber || null,
        csrLetterNumber: input.csrLetterNumber || null,
        sourceType: resolvedSourceType,
        itemsJson: input.itemsJson || null,
        itemsTotal: input.itemsTotal !== undefined && input.itemsTotal !== null ? input.itemsTotal.toString() : null,
        adminFees: input.adminFees !== undefined && input.adminFees !== null ? input.adminFees.toString() : "0.00",
        requestId: input.requestId || null,
        status: "pending",
        createdBy: ctx.user.id,
      });

      const orderId = Number(orderResult.insertId);

      try {
        await notifyDisbursementOrderCreation(
          orderId,
          orderNumber,
          requestNumber,
          input.amount.toString(),
          input.projectId || null
        );

        // إرسال إشعار للمدير العام لاعتماد أمر الصرف
        const managers = await db
          .select({ id: users.id })
          .from(users)
          .where(and(
            sql`${users.role} IN ('super_admin', 'system_admin', 'general_manager')`,
            isNull(users.deletedAt)
          ));

        // جلب بيانات المشروع
        const project = input.projectId
          ? (await db
              .select({ name: projects.name })
              .from(projects)
              .where(eq(projects.id, input.projectId)))[0]
          : null;

        for (const manager of managers) {
          await createNotification({
            userId: manager.id,
            title: "أمر صرف جديد يحتاج اعتماد",
            message: `تم إنشاء أمر صرف مباشر جديد رقم ${orderNumber} للمشروع ${project?.name || "غير محدد"} بمبلغ ${Number(input.amount).toLocaleString("ar-SA")} ريال. يرجى الاعتماد.`,
            type: "warning",
            relatedType: "disbursement_order",
            relatedId: orderId,
          });
        }
      } catch (err) {
        console.error("Error sending notifications for direct order creation:", err);
      }

      return {
        success: true,
        id: orderId,
        orderNumber,
        message: "تم إنشاء أمر الصرف بنجاح",
      };
    }),

  // اعتماد أمر صرف
  approveOrder: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const hasBoardChairmanOrderPerm = 
        ctx.user.role === "board_chairman" ||
        await checkPermission(ctx.user.id, "board_chairman") ||
        await checkPermission(ctx.user.id, "board_chairman_view") ||
        await checkPermission(ctx.user.id, "board_leadership.board_chairman") ||
        await checkPermission(ctx.user.id, "board_leadership.board_chairman_view") ||
        await checkPermission(ctx.user.id, "board.board_chairman") ||
        await checkPermission(ctx.user.id, "board.board_chairman_view");

      const allowedRoles = ["super_admin", "system_admin", "general_manager", "board_chairman", "financial", "financial_manager"];
      if (!allowedRoles.includes(ctx.user.role) && !hasBoardChairmanOrderPerm) {
        const { calculateUserPermissions } = await import("../permissions");
        const userPermissions = await calculateUserPermissions(ctx.user.id);
        if (
          !userPermissions.includes("financial.approve") && 
          !userPermissions.includes("disbursement_orders.approve") && 
          !userPermissions.includes("board_chairman") &&
          !userPermissions.includes("board_chairman_view")
        ) {
          throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية اعتماد أمر الصرف" });
        }
      }

      const userEmail = ctx.user.email;
      const hasApprovePermOrder = 
        await checkPermission(ctx.user.id, "disbursement_orders.approve") ||
        await checkPermission(ctx.user.id, "disbursement_orders.sign") ||
        await checkPermission(ctx.user.id, "disbursements.approve") ||
        await checkPermission(ctx.user.id, "disbursements.sign");

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status === "approved") {
        const { calculateUserPermissions } = await import("../permissions");
        const boardPermissions = await calculateUserPermissions(ctx.user.id);
        if (!boardPermissions.includes("board_chairman") || !boardPermissions.includes("board_leadership.bank_transfers_approve")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية الاعتماد من صاحب الصلاحية" });
        }
      }

      // 1. إذا كان أمر الصرف معتمداً مسبقاً (approved)، ورئيس مجلس الإدارة أو الأدمن يعتمده في لوحة القيادة -> يصبح منفذاً (executed)
      if (order.status === "approved") {
        if (!hasBoardChairmanOrderPerm && !["super_admin", "system_admin", "board_chairman"].includes(ctx.user.role)) {
          throw new TRPCError({ code: "FORBIDDEN", message: "فقط رئيس مجلس الإدارة يمتلك صلاحية التحويل البنكي والتنفيذ لأوامر الصرف المعتمدة" });
        }

        await db.transaction(async (tx) => {
          await lockFund(tx);
          if (order.sourceType === "mawasim") {
            const [current] = await tx.select({ status: disbursementOrders.status }).from(disbursementOrders)
              .where(eq(disbursementOrders.id, order.id)).for("update");
            if (current?.status !== "approved") throw new TRPCError({ code: "CONFLICT", message: "تغيّرت حالة أمر الصرف. حدّث القائمة." });
          }
          const [request] = await tx.select().from(disbursementRequests)
            .where(eq(disbursementRequests.id, order.disbursementRequestId)).limit(1);
          if (request?.contractPaymentId) {
            await tx.select({ id: contractPayments.id }).from(contractPayments)
              .where(eq(contractPayments.id, request.contractPaymentId)).for("update");
          }
          if (request) await postFundDisbursement(tx, order, request, ctx.user.id);
          await tx.update(disbursementOrders)
            .set({
              status: "executed" as any, approvedBy: ctx.user.id, approvedAt: new Date(),
              executedBy: ctx.user.id, executedAt: new Date(), approvalNotes: input.notes, updatedAt: new Date(),
            })
            .where(eq(disbursementOrders.id, input.id));
          if (request) await tx.update(disbursementRequests).set({ status: "paid" })
            .where(eq(disbursementRequests.id, request.id));
        });

        return {
          success: true,
          status: "executed",
          message: "تم الاعتماد والتحويل البنكي المباشر لأمر الصرف بنجاح",
        };
      }

      // 2. المرحلة الأولى: حساب الإدارة المالية (pending / draft / edited -> pending_executive)
      if (order.status === "pending" || order.status === "draft" || order.status === "edited") {
        const isFinancialUser = userEmail === "solayani@manarah.org.sa" || ["financial", "financial_manager", "super_admin", "system_admin"].includes(ctx.user.role) || hasApprovePermOrder;
        if (!isFinancialUser) {
          throw new TRPCError({ 
            code: "FORBIDDEN", 
            message: "فقط حساب الإدارة المالية (solayani@manarah.org.sa) يمتلك صلاحية اعتماد المرحلة الأولى لأوامر الصرف" 
          });
        }

        const [finUser] = await db
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id));

        const fName = finUser?.signatureName || finUser?.name || "سليمان عليان العلياني";
        const fDept = finUser?.signatureDepartment || "الإدارة المالية";
        const fSigUrl = finUser?.showSignatureInDocuments !== false && (finUser?.showSignatureInDocuments as any) !== 0
          ? (finUser?.signatureUrl || null)
          : null;

        const [transition] = await db
          .update(disbursementOrders)
          .set({
            status: "pending_executive" as any,
            createdBy: ctx.user.id,
            financialApprovedAt: new Date(),
            approvalNotes: input.notes,
            creatorSignatureName: fName,
            creatorSignatureDepartment: fDept,
            creatorSignatureUrl: fSigUrl,
            updatedAt: new Date(),
          })
          .where(and(eq(disbursementOrders.id, input.id), eq(disbursementOrders.status, order.status)));
        if (!transition.affectedRows) throw new TRPCError({ code: "CONFLICT", message: "تغيّرت حالة أمر الصرف. حدّث القائمة." });

        return {
          success: true,
          status: "pending_executive",
          message: "تم اعتماد المرحلة الأولى من أمر الصرف بنجاح، والأمر الآن بانتظار اعتماد المدير التنفيذي",
        };
      }

      // 3. المرحلة الثانية: حساب المدير التنفيذي (pending_executive -> approved)
      if (order.status === "pending_executive") {
        const isExecUser = userEmail === "ceo@manarah.org.sa" || ["general_manager", "executive_director", "super_admin", "system_admin"].includes(ctx.user.role) || (ctx.user as any)?.customRole?.nameAr === "المدير التنفيذي" || hasApprovePermOrder;
        if (!isExecUser) {
          throw new TRPCError({ 
            code: "FORBIDDEN", 
            message: "فقط حساب المدير التنفيذي (ceo@manarah.org.sa) يمتلك صلاحية اعتماد المرحلة الثانية لأوامر الصرف" 
          });
        }

        const [execUser] = await db
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id));

        const exOrderName = execUser?.signatureName || execUser?.name || "م. عبدالهادي آل فائق";
        const exOrderDept = execUser?.signatureDepartment || "المدير التنفيذي";
        const exOrderSigUrl = execUser?.showSignatureInDocuments !== false && (execUser?.showSignatureInDocuments as any) !== 0
          ? (execUser?.signatureUrl || null)
          : null;

        const [transition] = await db
          .update(disbursementOrders)
          .set({
            status: "approved" as any,
            approvedBy: ctx.user.id,
            approvedAt: new Date(),
            approvalNotes: input.notes,
            executiveDirectorSignatureName: exOrderName,
            executiveDirectorSignatureDepartment: exOrderDept,
            executiveDirectorSignatureUrl: exOrderSigUrl,
            updatedAt: new Date(),
          })
          .where(and(eq(disbursementOrders.id, input.id), eq(disbursementOrders.status, order.status)));
        if (!transition.affectedRows) throw new TRPCError({ code: "CONFLICT", message: "تغيّرت حالة أمر الصرف. حدّث القائمة." });
      }

      // تحديث قيمة الدفعة المجدولة في العقد وطلب الصرف إذا كان المبلغ الموافق عليه في أمر الصرف أقل من مبلغ الدفعة الأصلي
      const [orderWithRequest] = await db
        .select({
          orderAmount: disbursementOrders.amount,
          contractPaymentId: disbursementRequests.contractPaymentId,
          paymentId: disbursementRequests.paymentId,
          requestId: disbursementRequests.id,
          requestNumber: disbursementRequests.requestNumber,
          projectId: disbursementRequests.projectId,
        })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .where(eq(disbursementOrders.id, input.id));

      if (orderWithRequest && orderWithRequest.contractPaymentId) {
        const [contractPayment] = await db
          .select()
          .from(contractPayments)
          .where(eq(contractPayments.id, orderWithRequest.contractPaymentId));

        if (contractPayment) {
          const cpAmount = Number(contractPayment.amount);
          const approvedAmount = Number(orderWithRequest.orderAmount);
          if (approvedAmount < cpAmount) {
            // تحديث قيمة الدفعة في العقد لتكون مساوية للمبلغ المعتمد الفعلي
            await db
              .update(contractPayments)
              .set({
                amount: orderWithRequest.orderAmount,
                updatedAt: new Date(),
              })
              .where(eq(contractPayments.id, orderWithRequest.contractPaymentId));

            // تحديث قيمة طلب الصرف كذلك
            await db
              .update(disbursementRequests)
              .set({
                amount: orderWithRequest.orderAmount,
                updatedAt: new Date(),
              })
              .where(eq(disbursementRequests.id, orderWithRequest.requestId as number));
          }

          // تحديث حالة دفعة العقد إلى مستحقة عند اعتماد أمر الصرف (تصبح مسددة فقط عند التنفيذ الفعلي للصرف)
          await db
            .update(contractPayments)
            .set({
              status: "due",
              updatedAt: new Date(),
            })
            .where(eq(contractPayments.id, orderWithRequest.contractPaymentId));
        }
      }

      if (orderWithRequest && orderWithRequest.paymentId) {
        const [manualPayment] = await db
          .select()
          .from(payments)
          .where(eq(payments.id, orderWithRequest.paymentId));

        if (manualPayment) {
          const mpAmount = Number(manualPayment.amount);
          const approvedAmount = Number(orderWithRequest.orderAmount);
          if (approvedAmount < mpAmount) {
            // تحديث قيمة الدفعة اليدوية لتكون مساوية للمبلغ المعتمد الفعلي
            await db
              .update(payments)
              .set({
                amount: orderWithRequest.orderAmount,
                updatedAt: new Date(),
              })
              .where(eq(payments.id, orderWithRequest.paymentId));

            // تحديث قيمة طلب الصرف كذلك
            await db
              .update(disbursementRequests)
              .set({
                amount: orderWithRequest.orderAmount,
                updatedAt: new Date(),
              })
              .where(eq(disbursementRequests.id, orderWithRequest.requestId as number));
          }

          // تحديث حالة الدفعة اليدوية إلى معتمدة عند اعتماد أمر الصرف
          await db
            .update(payments)
            .set({
              status: "approved",
              updatedAt: new Date(),
            })
            .where(eq(payments.id, orderWithRequest.paymentId));
        }
      }

      if (orderWithRequest) {
        let reqNum = orderWithRequest.requestNumber || "";
        let projId = orderWithRequest.projectId;
        if (reqNum.startsWith("DRD-")) {
          reqNum = "";
        }
        await notifyDisbursementOrderApproval(
          input.id,
          order.orderNumber,
          reqNum,
          orderWithRequest.orderAmount,
          projId
        );
      }

      // إرسال إشعار للإدارة المالية لتنفيذ أمر الصرف
      const financialUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "financial"));

      for (const user of financialUsers) {
        await createNotification({
          userId: user.id,
          title: "أمر صرف معتمد - جاهز للتنفيذ",
          message: `تم اعتماد أمر الصرف رقم ${order.orderNumber} بمبلغ ${Number(order.amount).toLocaleString("ar-SA")} ريال. يرجى تنفيذ الدفع.`,
          type: "success",
          relatedType: "disbursement_order",
          relatedId: input.id,
        });
      }

      return { success: true, message: "تم اعتماد أمر الصرف بنجاح" };
    }),

  // جلب سجل الملاحظات والردود غير المحدودة لأمر الصرف
  getOrderNotes: protectedProcedure
    .input(z.object({ orderId: z.number(), side: z.enum(["board", "finance"]).optional() }))
    .query(async ({ input, ctx }) => {
      const isBoardNotesView = input.side === "board" || (input.side === undefined && ["board_chairman", "board_chairman_view", "super_admin", "system_admin"].includes(ctx.user.role));
      if (isBoardNotesView) {
        const { calculateUserPermissions } = await import("../permissions");
        const boardPermissions = await calculateUserPermissions(ctx.user.id);
        if (!boardPermissions.includes("board_chairman") || !boardPermissions.includes("board_leadership.bank_transfers_notes")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية إضافة ومتابعة الملاحظات" });
        }
      }
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [order] = await db
        .select({
          id: disbursementOrders.id,
          orderNumber: disbursementOrders.orderNumber,
          status: disbursementOrders.status,
          amount: disbursementOrders.amount,
          beneficiaryName: disbursementOrders.beneficiaryName,
          executiveNotes: disbursementOrders.executiveNotes,
          executiveNotesReply: disbursementOrders.executiveNotesReply,
          executiveNotesRepliedBy: disbursementOrders.executiveNotesRepliedBy,
          executiveNotesRepliedAt: disbursementOrders.executiveNotesRepliedAt,
          lastNoteSide: disbursementOrders.lastNoteSide,
          notesCount: disbursementOrders.notesCount,
        })
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.orderId))
        .limit(1);

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      const notes = await db
        .select({
          id: disbursementOrderNotes.id,
          orderId: disbursementOrderNotes.orderId,
          userId: disbursementOrderNotes.userId,
          userName: disbursementOrderNotes.userName,
          userRole: disbursementOrderNotes.userRole,
          side: disbursementOrderNotes.side,
          content: disbursementOrderNotes.content,
          createdAt: disbursementOrderNotes.createdAt,
          dbUserName: users.name,
          dbUserRole: users.role,
        })
        .from(disbursementOrderNotes)
        .leftJoin(users, eq(disbursementOrderNotes.userId, users.id))
        .where(eq(disbursementOrderNotes.orderId, input.orderId))
        .orderBy(asc(disbursementOrderNotes.createdAt), asc(disbursementOrderNotes.id));

      const formattedNotes = notes.map((n) => ({
        id: n.id,
        orderId: n.orderId,
        userId: n.userId,
        userName: n.userName || n.dbUserName || (n.side === "board" ? "صاحب الصلاحية" : "الإدارة المالية"),
        userRole: n.userRole || n.dbUserRole || (n.side === "board" ? "board_chairman" : "financial"),
        side: (n.side || "board") as "board" | "finance",
        content: n.content,
        createdAt: n.createdAt ? new Date(n.createdAt).toISOString() : new Date().toISOString(),
      }));

      // في حال كانت السجلات فارغة وكان هناك ملاحظة سابقة في الجدول الأساسي
      if (formattedNotes.length === 0 && order.executiveNotes) {
        let repliedUserName = "الإدارة المالية";
        if (order.executiveNotesRepliedBy) {
          const [replier] = await db
            .select({ name: users.name })
            .from(users)
            .where(eq(users.id, order.executiveNotesRepliedBy));
          if (replier?.name) repliedUserName = replier.name;
        }

        formattedNotes.push({
          id: -1,
          orderId: order.id,
          userId: null,
          userName: "صاحب الصلاحية",
          userRole: "board_chairman",
          side: "board" as const,
          content: order.executiveNotes,
          createdAt: new Date().toISOString(),
        });

        if (order.executiveNotesReply) {
          formattedNotes.push({
            id: -2,
            orderId: order.id,
            userId: order.executiveNotesRepliedBy,
            userName: repliedUserName,
            userRole: "financial",
            side: "finance" as const,
            content: order.executiveNotesReply,
            createdAt: order.executiveNotesRepliedAt ? new Date(order.executiveNotesRepliedAt).toISOString() : new Date().toISOString(),
          });
        }
      }

      return {
        order,
        notes: formattedNotes,
      };
    }),

  // إضافة ملاحظات أو ردود غير محدودة لأمر الصرف (تواصل متبادل مستمر بين المجلس والمالية)
  addOrderNote: protectedProcedure
    .input(
      z.object({
        orderId: z.number(),
        content: z.string().min(1, "نص الملاحظة أو الرد مطلوب"),
        side: z.enum(["board", "finance"]).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.orderId))
        .limit(1);

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status === "executed" || order.status === "rejected") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن إضافة ملاحظات أو ردود بعد تنفيذ أو رفض أمر الصرف" });
      }

      const content = input.content.trim();
      if (!content) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن إرسال نص فارغ" });
      }

      const isBoardRole = ["board_chairman", "board_chairman_view", "super_admin", "system_admin"].includes(ctx.user.role);
      const side = input.side || (isBoardRole ? "board" : "finance");
      if (side === "board") {
        const { calculateUserPermissions } = await import("../permissions");
        const boardPermissions = await calculateUserPermissions(ctx.user.id);
        if (!boardPermissions.includes("board_chairman") || !boardPermissions.includes("board_leadership.bank_transfers_notes")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية إضافة ومتابعة الملاحظات" });
        }
      }

      const senderName = ctx.user.name || (side === "board" ? "صاحب الصلاحية" : "المسؤول");
      const senderRole = ctx.user.role || (side === "board" ? "board_chairman" : "financial");

      // إدراج الملاحظة / الرد في السجل الدائم
      await db.insert(disbursementOrderNotes).values({
        orderId: input.orderId,
        userId: ctx.user.id,
        userName: senderName,
        userRole: senderRole,
        side: side,
        content: content,
        createdAt: new Date(),
      });

      const [countRes] = await db
        .select({ count: count() })
        .from(disbursementOrderNotes)
        .where(eq(disbursementOrderNotes.orderId, input.orderId));
      const newCount = Number(countRes?.count || 1);

      // تحديث بيانات أمر الصرف للعرض السريع والتوافق
      if (side === "board") {
        await db
          .update(disbursementOrders)
          .set({
            executiveNotes: content,
            lastNoteSide: "board",
            notesCount: newCount,
            updatedAt: new Date(),
          })
          .where(eq(disbursementOrders.id, input.orderId));
      } else {
        await db
          .update(disbursementOrders)
          .set({
            executiveNotesReply: content,
            executiveNotesRepliedBy: ctx.user.id,
            executiveNotesRepliedAt: new Date(),
            lastNoteSide: "finance",
            notesCount: newCount,
            updatedAt: new Date(),
          })
          .where(eq(disbursementOrders.id, input.orderId));
      }

      return {
        success: true,
        message: side === "board" ? "تم إرسال الملاحظات والتوجيهات بنجاح" : "تم إرسال الرد بنجاح",
      };
    }),

  // تحديث أو إضافة ملاحظات وتوجيهات رئيس المجلس لأمر الصرف (غير محدود)
  updateOrderNotes: protectedProcedure
    .input(
      z.object({
        orderId: z.number(),
        notes: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const { calculateUserPermissions } = await import("../permissions");
      const boardPermissions = await calculateUserPermissions(ctx.user.id);
      if (!boardPermissions.includes("board_chairman") || !boardPermissions.includes("board_leadership.bank_transfers_notes")) {
        throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية إضافة ومتابعة الملاحظات" });
      }
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.orderId))
        .limit(1);

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status === "executed" || order.status === "rejected") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن تعديل الملاحظات بعد تنفيذ أو رفض أمر الصرف" });
      }

      const noteText = input.notes.trim();
      if (!noteText) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "نص الملاحظة لا يمكن أن يكون فارغاً" });
      }

      const senderName = ctx.user.name || "صاحب الصلاحية";
      const senderRole = ctx.user.role || "board_chairman";

      // حفظ الملاحظة في السجل الدائم
      await db.insert(disbursementOrderNotes).values({
        orderId: input.orderId,
        userId: ctx.user.id,
        userName: senderName,
        userRole: senderRole,
        side: "board",
        content: noteText,
        createdAt: new Date(),
      });

      const [countRes] = await db
        .select({ count: count() })
        .from(disbursementOrderNotes)
        .where(eq(disbursementOrderNotes.orderId, input.orderId));
      const newCount = Number(countRes?.count || 1);

      await db
        .update(disbursementOrders)
        .set({
          executiveNotes: noteText,
          lastNoteSide: "board",
          notesCount: newCount,
          updatedAt: new Date(),
        })
        .where(eq(disbursementOrders.id, input.orderId));

      return { success: true, message: "تم حفظ وإرسال الملاحظات بنجاح" };
    }),

  // الرد على ملاحظات وتوجيهات رئيس المجلس لأمر الصرف (غير محدود وبدون قيود المرة الواحدة)
  replyToOrderNotes: protectedProcedure
    .input(
      z.object({
        orderId: z.number(),
        reply: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.orderId))
        .limit(1);

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status === "executed" || order.status === "rejected") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن الرد على الملاحظات بعد تنفيذ أو رفض أمر الصرف" });
      }

      const replyText = input.reply.trim();
      if (!replyText) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "نص الرد لا يمكن أن يكون فارغاً" });
      }

      const senderName = ctx.user.name || "الإدارة المالية";
      const senderRole = ctx.user.role || "financial";

      // حفظ الرد في السجل الدائم دون أي تقييد لعدد الردود
      await db.insert(disbursementOrderNotes).values({
        orderId: input.orderId,
        userId: ctx.user.id,
        userName: senderName,
        userRole: senderRole,
        side: "finance",
        content: replyText,
        createdAt: new Date(),
      });

      const [countRes] = await db
        .select({ count: count() })
        .from(disbursementOrderNotes)
        .where(eq(disbursementOrderNotes.orderId, input.orderId));
      const newCount = Number(countRes?.count || 1);

      await db
        .update(disbursementOrders)
        .set({
          executiveNotesReply: replyText,
          executiveNotesRepliedBy: ctx.user.id,
          executiveNotesRepliedAt: new Date(),
          lastNoteSide: "finance",
          notesCount: newCount,
          updatedAt: new Date(),
        })
        .where(eq(disbursementOrders.id, input.orderId));

      return { success: true, message: "تم إرسال الرد على الملاحظات بنجاح" };
    }),

  getOrderBoqSettlement: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const canEdit = await checkPermission(ctx.user.id, "disbursements.create");
      if (!isAdmin && !canEdit && !(await checkPermission(ctx.user.id, "disbursement_orders.view")) &&
        !(await checkPermission(ctx.user.id, "disbursements.view"))) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض تفاصيل أمر الصرف." });
      }
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });
      return { rows: await getOrderBoqAllocations(db, input.id), canEdit };
    }),

  saveOrderBoqSettlement: permissionProcedure("disbursements.create")
    .input(z.object({ id: z.number().int().positive(), rows: boqAllocationsSchema }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });
      await db.transaction(async tx => {
        const allowed = await getOrderBoqAllocations(tx, input.id, true);
        if (!allowed) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "تسجيل الكميات متاح لأمر صرف منفّذ مرتبط بدفعة لها بنود كميات." });
        }
        for (const row of input.rows) {
          const item = allowed.find(candidate => candidate.quantityScheduleId === row.quantityScheduleId);
          if (!item || boqQuantityUnits(row.quantity)! > boqQuantityUnits(item.limit)!) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "الكمية المسددة تتجاوز الكمية المتبقية المسجلة في الدفعة أو تشير إلى بند غير مرتبط بها." });
          }
        }
        await tx.update(disbursementOrders).set({ boqSettlements: input.rows.length ? input.rows : null })
          .where(eq(disbursementOrders.id, input.id));
      });
      return { success: true };
    }),

  // تنفيذ أمر صرف (الدفع الفعلي)
  executeOrder: permissionProcedure("disbursements.create")
    .input(
      z.object({
        id: z.number(),
        transactionReference: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const allowedRoles = ["super_admin", "system_admin", "financial", "financial_manager"];
      if (!allowedRoles.includes(ctx.user.role)) {
        const hasPerm = await checkPermission(ctx.user.id, "disbursements.create");
        if (!hasPerm) {
          throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية تنفيذ أمر الصرف" });
        }
      }

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status !== "approved") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "أمر الصرف غير معتمد" });
      }

      await db.transaction(async (tx) => {
        await lockFund(tx);
        if (order.sourceType === "mawasim") {
          const [current] = await tx.select({ status: disbursementOrders.status }).from(disbursementOrders)
            .where(eq(disbursementOrders.id, order.id)).for("update");
          if (current?.status !== "approved") throw new TRPCError({ code: "CONFLICT", message: "تغيّرت حالة أمر الصرف. حدّث القائمة." });
        }
        const [fundedRequest] = await tx.select().from(disbursementRequests)
          .where(eq(disbursementRequests.id, order.disbursementRequestId)).limit(1);
        if (fundedRequest?.contractPaymentId) {
          await tx.select({ id: contractPayments.id }).from(contractPayments)
            .where(eq(contractPayments.id, fundedRequest.contractPaymentId)).for("update");
        }
        if (fundedRequest) await postFundDisbursement(tx, order, fundedRequest, ctx.user.id);
        await tx.update(disbursementOrders)
          .set({ status: "executed", executedBy: ctx.user.id, executedAt: new Date(), transactionReference: input.transactionReference })
          .where(eq(disbursementOrders.id, input.id));
        await tx.update(disbursementRequests).set({ status: "paid" })
          .where(eq(disbursementRequests.id, order.disbursementRequestId));
      });

      // تحديث حالة دفعة العقد إن وجدت
      const [request] = await db
        .select()
        .from(disbursementRequests)
        .where(eq(disbursementRequests.id, order.disbursementRequestId));

      if (request?.contractPaymentId) {
        await db
          .update(contractPayments)
          .set({
            status: "paid",
            paidAt: new Date(),
            paidBy: ctx.user.id,
          })
          .where(eq(contractPayments.id, request.contractPaymentId));
      }

      if (request?.paymentId) {
        await db
          .update(payments)
          .set({
            status: "paid",
            paidAt: new Date(),
          })
          .where(eq(payments.id, request.paymentId));
      }

      // تحديث التكلفة الفعلية للمشروع
      const pId = request?.projectId;
      if (pId) {
        await db
          .update(projects)
          .set({
            actualCost: sql`CAST(COALESCE(${projects.actualCost}, 0) + ${request.amount} AS DECIMAL(15,2))`,
            updatedAt: new Date(),
          })
          .where(eq(projects.id, pId));
      }

      // تحديث وإغلاق فرصة التبرع والطلب المرتبط تلقائياً عند الصرف
      if (request?.attachmentsJson) {
        try {
          const attachments = typeof request.attachmentsJson === "string"
            ? JSON.parse(request.attachmentsJson)
            : request.attachmentsJson;
          if (Array.isArray(attachments)) {
            const infoAttachment = attachments.find((a: any) => a.name === "custom_supplier_info" && a.type === "metadata");
            if (infoAttachment && infoAttachment.url) {
              const meta = typeof infoAttachment.url === "string" ? JSON.parse(infoAttachment.url) : infoAttachment.url;
              if (meta?.donationOpportunityId) {
                await db
                  .update(donationOpportunities)
                  .set({
                    status: "completed",
                    collectedAmount: sql`targetAmount`,
                    updatedAt: new Date(),
                  })
                  .where(eq(donationOpportunities.id, Number(meta.donationOpportunityId)));
              }
              if (meta?.mosqueRequestId) {
                await db
                  .update(mosqueRequests)
                  .set({
                    currentStage: "closed",
                    status: "completed",
                    updatedAt: new Date(),
                  })
                  .where(eq(mosqueRequests.id, Number(meta.mosqueRequestId)));
                await triggerBeneficiarySatisfactionSurvey(Number(meta.mosqueRequestId));
              }
            }
          }
        } catch (e) {
          console.error("Error updating linked donation opportunity status on order execution:", e);
        }
      }

      // إشعار المسؤول بصرف العهدة في حال كان أمر الصرف مرتبطاً بعهدة مالية
      try {
        const [linkedCustody] = await db
          .select({
            id: custodyRequests.id,
            requestNumber: custodyRequests.requestNumber,
            userId: custodyRequests.userId,
            amount: custodyRequests.amount,
          })
          .from(custodyRequests)
          .where(eq(custodyRequests.disbursementOrderId, order.id))
          .limit(1);

        if (linkedCustody) {
          const formattedAmount = Number(order.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          await createNotification({
            userId: linkedCustody.userId,
            title: "تنفيذ صرف العهدة المالية",
            message: `تم تنفيذ وصرف العهدة المالية رقم "${linkedCustody.requestNumber}" (أمر صرف رقم "${order.orderNumber}") بمبلغ ${formattedAmount} ريال بنجاح`,
            type: "system",
            relatedType: "custody_request",
            relatedId: linkedCustody.id,
            triggerId: "custody_order_executed",
          }).catch(() => {});
        }
      } catch (err) {
        console.warn("Failed to notify custody requester on order execution:", err);
      }

      return { success: true, message: "تم تنفيذ أمر الصرف بنجاح" };
    }),

  // رفض أمر صرف
  rejectOrder: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        reason: z.string().min(1, "سبب الرفض مطلوب"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const [orderData] = await db
        .select({ status: disbursementOrders.status })
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!orderData) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }
      if (orderData.status === "executed") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "استخدم مسار إلغاء اعتماد أمر الصرف المنفذ" });
      }

      if (orderData.status === "approved") {
        const { calculateUserPermissions } = await import("../permissions");
        const boardPermissions = await calculateUserPermissions(ctx.user.id);
        if (!boardPermissions.includes("board_chairman") || !boardPermissions.includes("board_leadership.bank_transfers_reject")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "لا تملك صلاحية رفض الطلب" });
        }
      }

      const userEmail = ctx.user.email;
      const isChairmanUser = 
        ctx.user.role === "board_chairman" || 
        ["super_admin", "system_admin"].includes(ctx.user.role) ||
        await checkPermission(ctx.user.id, "board_chairman") ||
        await checkPermission(ctx.user.id, "board_chairman_view") ||
        await checkPermission(ctx.user.id, "board_leadership.board_chairman") ||
        await checkPermission(ctx.user.id, "board_leadership.board_chairman_view");

      if (!isChairmanUser) {
        if (orderData.status === "pending" || orderData.status === "draft" || orderData.status === "edited") {
          if (userEmail !== "solayani@manarah.org.sa") {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "فقط حساب الإدارة المالية (solayani@manarah.org.sa) يمتلك صلاحية رفض أمر الصرف في هذه المرحلة",
            });
          }
        } else if (orderData.status === "pending_executive") {
          if (userEmail !== "ceo@manarah.org.sa") {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "فقط حساب المدير التنفيذي (ceo@manarah.org.sa) يمتلك صلاحية رفض أمر الصرف في هذه المرحلة",
            });
          }
        }
      }

      const [order] = await db
        .select({
          orderNumber: disbursementOrders.orderNumber,
          amount: disbursementOrders.amount,
          disbursementRequestId: disbursementOrders.disbursementRequestId,
          requestNumber: disbursementRequests.requestNumber,
          projectId: disbursementRequests.projectId,
        })
        .from(disbursementOrders)
        .leftJoin(disbursementRequests, eq(disbursementOrders.disbursementRequestId, disbursementRequests.id))
        .where(eq(disbursementOrders.id, input.id));

      // تحديد دور الجهة الرافضة (المسؤول المالي، المدير التنفيذي، أو رئيس مجلس الإدارة)
      let rejectedRole = "board_chairman";
      if (orderData.status === "pending" || orderData.status === "draft" || orderData.status === "edited") {
        rejectedRole = "financial";
      } else if (orderData.status === "pending_executive") {
        rejectedRole = "executive_director";
      } else if (orderData.status === "approved" || isChairmanUser) {
        rejectedRole = "board_chairman";
      }

      const [transition] = await db
        .update(disbursementOrders)
        .set({
          status: "rejected",
          rejectedBy: ctx.user.id,
          rejectedAt: new Date(),
          rejectionReason: input.reason,
          rejectedRole,
        })
        .where(and(eq(disbursementOrders.id, input.id), orderData.status === null
          ? isNull(disbursementOrders.status) : eq(disbursementOrders.status, orderData.status)));
      if (!transition.affectedRows) throw new TRPCError({ code: "CONFLICT", message: "تغيّرت حالة أمر الصرف. حدّث القائمة." });

      if (order && order.disbursementRequestId) {
        const [req] = await db
          .select({ contractPaymentId: disbursementRequests.contractPaymentId, paymentId: disbursementRequests.paymentId })
          .from(disbursementRequests)
          .where(eq(disbursementRequests.id, order.disbursementRequestId));

        await db
          .update(disbursementRequests)
          .set({
            status: "rejected",
            rejectedBy: ctx.user.id,
            rejectedAt: new Date(),
            rejectionReason: input.reason,
          })
          .where(eq(disbursementRequests.id, order.disbursementRequestId));

        if (req?.contractPaymentId) {
          await db
            .update(contractPayments)
            .set({
              status: "pending",
              paidAt: null,
              paidBy: null,
              updatedAt: new Date(),
            })
            .where(eq(contractPayments.id, req.contractPaymentId));
        }

        if (req?.paymentId) {
          await db
            .update(payments)
            .set({
              status: "pending",
              paidAt: null,
              updatedAt: new Date(),
            })
            .where(eq(payments.id, req.paymentId));
        }
      }

      if (order) {
        await notifyDisbursementOrderRejection(
          input.id,
          order.orderNumber,
          order.requestNumber || "",
          order.amount,
          order.projectId,
          input.reason
        );
      }

      return { success: true, message: "تم رفض أمر الصرف" };
    }),

  // طلب إلغاء اعتماد أمر صرف منفذ
  requestCancelExecutedOrder: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        cancellationType: z.enum(["order_only", "both"]),
        reason: z.string().min(1, "سبب الإلغاء مطلوب"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const hasPerm =
        (await checkPermission(ctx.user.id, "disbursement_orders.cancel_executed")) ||
        (await checkPermission(ctx.user.id, "orders_and_letters.disbursement_orders_cancel_executed"));
      if (!hasPerm) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إلغاء اعتماد أوامر الصرف المنفذة" });
      }

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status !== "executed") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "يمكن فقط طلب إلغاء الاعتماد لأوامر الصرف المنفذة" });
      }

      if (order.cancellationRequested) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "تم إرسال طلب إلغاء اعتماد هذا الأمر مسبقاً وهو بانتظار التأكيد" });
      }

      await db
        .update(disbursementOrders)
        .set({
          cancellationRequested: true,
          cancellationType: input.cancellationType,
          cancellationReason: input.reason,
          cancellationRequestedBy: ctx.user.id,
          cancellationRequestedAt: new Date(),
        })
        .where(eq(disbursementOrders.id, input.id));

      return { success: true, message: "تم إرسال طلب إلغاء الاعتماد بنجاح، بانتظار تأكيد المدير التنفيذي" };
    }),

  // تأكيد إلغاء اعتماد أمر الصرف المنفذ بواسطة المدير التنفيذي
  confirmCancelExecutedOrder: protectedProcedure
    .input(
      z.object({
        id: z.number(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const isExecutiveDirector =
        !["super_admin", "system_admin"].includes(ctx.user.role) &&
        (
          ctx.user.email?.toLowerCase().trim() === "ceo@manarah.org.sa" ||
          ctx.user.role === "executive_director" ||
          ctx.user.role === "general_manager" ||
          (ctx.user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
          (ctx.user as any)?.customRole?.nameAr === "الرئيس التنفيذي"
        );

      if (!isExecutiveDirector) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "فقط المدير التنفيذي يمتلك صلاحية تأكيد إلغاء اعتماد أوامر الصرف المنفذة",
        });
      }

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status !== "executed") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "أمر الصرف ليس بحالة منفذ" });
      }

      if (!order.cancellationRequested) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يوجد طلب إلغاء اعتماد معلق لهذا الأمر" });
      }

      // Reverse the fund debit together with the order state change.
      await db.transaction(async (tx) => {
        await lockFund(tx);
        const [request] = await tx.select().from(disbursementRequests)
          .where(eq(disbursementRequests.id, order.disbursementRequestId)).limit(1);
        if (request?.fundRestrictionType) {
          await tx.insert(fundMovements).values({
            eventKey: `disbursement:${order.id}:reversal`, movementType: "disbursement_reversal",
            amount: order.amount, restrictionType: request.fundRestrictionType,
            donationPurposeId: request.fundPurposeId, donationPurposeName: request.fundPurposeName,
            restrictedProjectId: request.fundRestrictedProjectId, projectId: request.projectId,
            requestId: request.id, disbursementOrderId: order.id,
            notes: order.cancellationReason || "إلغاء أمر الصرف المنفذ", createdById: ctx.user.id,
          });
          await tx.update(disbursementRequests).set({
            status: order.cancellationType === "both" ? "rejected" : "approved",
            rejectedBy: order.cancellationType === "both" ? ctx.user.id : null,
            rejectedAt: order.cancellationType === "both" ? new Date() : null,
            rejectionReason: order.cancellationType === "both" ? order.cancellationReason : null,
          }).where(eq(disbursementRequests.id, request.id));
        }
        await tx.update(disbursementOrders).set({
          status: "rejected", rejectedBy: ctx.user.id, rejectedAt: new Date(),
          rejectionReason: order.cancellationReason, rejectedRole: "executive_director",
          cancellationRequested: false, cancellationConfirmedBy: ctx.user.id,
          cancellationConfirmedAt: new Date(),
        }).where(eq(disbursementOrders.id, input.id));
      });

      // 2. معالجة طلب الصرف المرتبط ودفعات العقود وتكلفة المشروع
      if (order.disbursementRequestId) {
        const [request] = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.id, order.disbursementRequestId));

        if (request) {
          const reqStatus = order.cancellationType === "both" ? "rejected" : "approved";
          await db
            .update(disbursementRequests)
            .set({
              status: reqStatus,
              rejectedBy: order.cancellationType === "both" ? ctx.user.id : null,
              rejectedAt: order.cancellationType === "both" ? new Date() : null,
              rejectionReason: order.cancellationType === "both" ? order.cancellationReason : null,
            })
            .where(eq(disbursementRequests.id, order.disbursementRequestId));

          // إعادة حالة دفعة العقد إن وجدت
          if (request.contractPaymentId) {
            await db
              .update(contractPayments)
              .set({
                status: "pending",
                paidAt: null,
                paidBy: null,
                updatedAt: new Date(),
              })
              .where(eq(contractPayments.id, request.contractPaymentId));
          }

          // إعادة حالة الدفعة العادية إن وجدت
          if (request.paymentId) {
            await db
              .update(payments)
              .set({
                status: "pending",
                paidAt: null,
                updatedAt: new Date(),
              })
              .where(eq(payments.id, request.paymentId));
          }

          // إعادة خصم تكلفة المشروع
          if (request.projectId) {
            await db
              .update(projects)
              .set({
                actualCost: sql`GREATEST(0, CAST(COALESCE(${projects.actualCost}, 0) - ${request.amount} AS DECIMAL(15,2)))`,
                updatedAt: new Date(),
              })
              .where(eq(projects.id, request.projectId));
          }
        }
      }

      return { success: true, message: "تم إلغاء اعتماد أمر الصرف بنجاح" };
    }),

  // رفض طلب إلغاء اعتماد أمر الصرف بواسطة المدير التنفيذي
  rejectCancelExecutedOrder: protectedProcedure
    .input(
      z.object({
        id: z.number(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const isExecutiveDirector =
        !["super_admin", "system_admin"].includes(ctx.user.role) &&
        (
          ctx.user.email?.toLowerCase().trim() === "ceo@manarah.org.sa" ||
          ctx.user.role === "executive_director" ||
          ctx.user.role === "general_manager" ||
          (ctx.user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
          (ctx.user as any)?.customRole?.nameAr === "الرئيس التنفيذي"
        );

      if (!isExecutiveDirector) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "فقط المدير التنفيذي يمتلك صلاحية رفض طلب إلغاء اعتماد أوامر الصرف",
        });
      }

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.id));

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (!order.cancellationRequested) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يوجد طلب إلغاء اعتماد معلق لهذا الأمر" });
      }

      await db
        .update(disbursementOrders)
        .set({
          cancellationRequested: false,
          cancellationType: null,
          cancellationReason: null,
          cancellationRequestedBy: null,
          cancellationRequestedAt: null,
        })
        .where(eq(disbursementOrders.id, input.id));

      return { success: true, message: "تم رفض طلب إلغاء الاعتماد والإبقاء على أمر الصرف منفذاً" };
    }),

  // جلب طلبات الصرف للمشروع
  getRequestsByProject: permissionProcedure("disbursements.view")
    .input(z.object({ projectId: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const requests = await db
        .select({
          id: disbursementRequests.id,
          requestNumber: disbursementRequests.requestNumber,
          title: disbursementRequests.title,
          amount: disbursementRequests.amount,
          paymentType: disbursementRequests.paymentType,
          status: disbursementRequests.status,
          requestedAt: disbursementRequests.requestedAt,
          approvedAt: disbursementRequests.approvedAt,
          contractPaymentId: disbursementRequests.contractPaymentId,
          paymentId: disbursementRequests.paymentId,
        })
        .from(disbursementRequests)
        .where(and(
          eq(disbursementRequests.projectId, input.projectId),
          eq(disbursementRequests.isDirect, false)
        ))
        .orderBy(desc(disbursementRequests.createdAt));

      return { requests };
    }),

  // جلب المشاريع مع بيانات العقد والمورد لنموذج طلب الصرف
  getProjectsWithContractDetails: permissionProcedure("disbursements.view").query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

    // جلب المشاريع التي لها عقود معتمدة أو نشطة
    const projectsWithContracts = await db
      .select({
        // بيانات المشروع
        projectId: projects.id,
        projectNumber: projects.projectNumber,
        projectName: projects.name,
        projectDescription: projects.description,
        projectBudget: projects.budget,
        projectActualCost: projects.actualCost,
        projectStatus: projects.status,
        // بيانات العقد
        contractId: contractsEnhanced.id,
        contractNumber: contractsEnhanced.contractNumber,
        contractTitle: contractsEnhanced.contractTitle,
        contractAmount: contractsEnhanced.contractAmount,
        contractStatus: contractsEnhanced.status,
        // بيانات المورد
        supplierId: contractsEnhanced.supplierId,
        supplierName: contractsEnhanced.secondPartyName,
        supplierBank: contractsEnhanced.secondPartyBankName,
        supplierIban: contractsEnhanced.secondPartyIban,
        supplierAccountName: contractsEnhanced.secondPartyAccountName,
        supplierPhone: contractsEnhanced.secondPartyPhone,
        supplierEmail: contractsEnhanced.secondPartyEmail,
      })
      .from(projects)
      .innerJoin(contractsEnhanced, eq(projects.id, contractsEnhanced.projectId))
      .where(
        sql`${contractsEnhanced.status} IN ('approved', 'active')`
      )
      .orderBy(desc(projects.createdAt));

    // حساب إجمالي المصروف لكل مشروع
    const projectsWithTotals = await Promise.all(
      projectsWithContracts.map(async (project) => {
        // حساب إجمالي المصروف من طلبات الصرف المدفوعة
        const [paidResult] = await db
          .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
          .from(disbursementRequests)
          .where(
            and(
              eq(disbursementRequests.projectId, project.projectId),
              eq(disbursementRequests.status, "paid")
            )
          );

        const totalPaid = Number(paidResult?.total || 0);
        const contractAmount = Number(project.contractAmount || 0);
        const remainingAmount = contractAmount - totalPaid;

        return {
          ...project,
          totalPaid,
          remainingAmount,
        };
      })
    );

    return { projects: projectsWithTotals };
  }),

  // التقرير المالي الشامل
  getFinancialReport: protectedProcedure
    .input(
      z.object({
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        projectId: z.number().optional(),
        groupBy: z.enum(["project", "month", "fundingSource"]).default("project"),
      }).optional()
    )
    .query(async ({ input, ctx }) => {
      const financialReportPerms = [
        "financial_reports.projects",
        "financial_reports.disbursements",
        "financial_reports.contracts",
        "financial_reports.disbursement_orders",
        "financial_reports.receipt_vouchers",
        "financial_reports.export",
        "financial_reports",
        "financial_report"
      ];
      let hasFinancialReportAccess = false;
      for (const perm of financialReportPerms) {
        if (await checkPermission(ctx.user.id, perm)) {
          hasFinancialReportAccess = true;
          break;
        }
      }
      const hasDashboardView = ctx.user.role === "dashboard_viewer" || 
                               await checkPermission(ctx.user.id, "information_dashboard.view") || 
                               await checkPermission(ctx.user.id, "information_dashboard") ||
                               await checkPermission(ctx.user.id, "analytics_hub.financial_report");

      if (!hasFinancialReportAccess && !hasDashboardView) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لعرض التقرير المالي" });
      }

      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // إجمالي المصروفات حسب المشروع (طلبات الصرف + الدفعات اليدوية)
      const projectRequests = db
        .select({
          projectId: disbursementRequests.projectId,
          amount: disbursementRequests.amount,
          status: disbursementRequests.status,
        })
        .from(disbursementRequests);

      const projectManualPayments = db
        .select({
          projectId: payments.projectId,
          amount: payments.amount,
          status: payments.status,
        })
        .from(payments);

      const allProjectFinancials = sql`(${projectRequests} UNION ALL ${projectManualPayments})`;

            const byProject = await db
        .select({
          projectId: projects.id,
          projectName: projects.name,
          projectNumber: projects.projectNumber,
          totalRequested: sql<number>`
            COALESCE((
              SELECT SUM(CAST(amount AS DECIMAL(15,2)))
              FROM (${allProjectFinancials}) as f
              WHERE f.projectId = projects.id
            ), 0)
          `,
          approvedCount: sql<number>`
            COALESCE((
              SELECT SUM(CASE WHEN status IN ('approved', 'paid') THEN 1 ELSE 0 END)
              FROM (${allProjectFinancials}) as f
              WHERE f.projectId = projects.id
            ), 0)
          `,
          paidCount: sql<number>`
            COALESCE((
              SELECT SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END)
              FROM (${allProjectFinancials}) as f
              WHERE f.projectId = projects.id
            ), 0)
          `,
          totalPaid: sql<number>`
            COALESCE((
              SELECT SUM(CASE WHEN status = 'paid' THEN CAST(amount AS DECIMAL(15,2)) ELSE 0 END)
              FROM (${allProjectFinancials}) as f
              WHERE f.projectId = projects.id
            ), 0)
          `,
          contractAmount: sql<number>`
            COALESCE((
              SELECT CAST(contractAmount AS DECIMAL(15,2))
              FROM contracts_enhanced
              WHERE projectId = projects.id AND status != 'cancelled'
              ORDER BY contracts_enhanced.id DESC
              LIMIT 1
            ), 0)
          `,
          managementPercentage: sql<number>`
            COALESCE(
              (
                SELECT 
                  CASE 
                    WHEN pfd.adminFeeType = 'percentage' AND CAST(pfd.adminFeeValue AS DECIMAL(5,2)) > 0 
                      THEN CAST(pfd.adminFeeValue AS DECIMAL(5,2))
                    WHEN pfd.adminFeeType = 'fixed' AND (CAST(pfd.adminFeeAmount AS DECIMAL(15,2)) > 0 OR CAST(pfd.adminFeeValue AS DECIMAL(15,2)) > 0)
                      THEN ROUND(
                        (COALESCE(NULLIF(CAST(pfd.adminFeeAmount AS DECIMAL(15,2)), 0), CAST(pfd.adminFeeValue AS DECIMAL(15,2))) / 
                         NULLIF(COALESCE((
                           SELECT CAST(contractAmount AS DECIMAL(15,2))
                           FROM contracts_enhanced
                           WHERE projectId = projects.id AND status != 'cancelled'
                           ORDER BY contracts_enhanced.id DESC
                           LIMIT 1
                         ), 0), 0)) * 100, 
                        2
                      )
                    ELSE NULL
                  END
                FROM project_financial_details pfd
                WHERE pfd.projectId = projects.id
                LIMIT 1
              ),
              (
                SELECT CAST(managementPercentage AS DECIMAL(5,2))
                FROM contracts_enhanced
                WHERE projectId = projects.id AND status != 'cancelled'
                ORDER BY contracts_enhanced.id DESC
                LIMIT 1
              ),
              0
            )
          `,
          associationValue: sql<number>`
            COALESCE(
              (
                SELECT 
                  CASE 
                    WHEN pfd.adminFeeType = 'fixed' AND CAST(pfd.adminFeeAmount AS DECIMAL(15,2)) > 0 
                      THEN CAST(pfd.adminFeeAmount AS DECIMAL(15,2))
                    WHEN pfd.adminFeeType = 'fixed' AND CAST(pfd.adminFeeValue AS DECIMAL(15,2)) > 0 
                      THEN CAST(pfd.adminFeeValue AS DECIMAL(15,2))
                    WHEN pfd.adminFeeType = 'percentage' AND CAST(pfd.adminFeeValue AS DECIMAL(5,2)) > 0 
                      THEN (
                        COALESCE((
                          SELECT CAST(contractAmount AS DECIMAL(15,2))
                          FROM contracts_enhanced
                          WHERE projectId = projects.id AND status != 'cancelled'
                          ORDER BY contracts_enhanced.id DESC
                          LIMIT 1
                        ), 0) * CAST(pfd.adminFeeValue AS DECIMAL(5,2)) / 100
                      )
                    ELSE NULL
                  END
                FROM project_financial_details pfd
                WHERE pfd.projectId = projects.id
                LIMIT 1
              ),
              (
                SELECT CAST(contractAmount AS DECIMAL(15,2)) * CAST(managementPercentage AS DECIMAL(5,2)) / 100
                FROM contracts_enhanced
                WHERE projectId = projects.id AND status != 'cancelled'
                ORDER BY contracts_enhanced.id DESC
                LIMIT 1
              ),
              0
            )
          `,
        })
        .from(projects)
        .orderBy(desc(projects.id));

      // إجمالي المصروفات حسب الشهر
      const monthRequests = db
        .select({
          month: sql<string>`DATE_FORMAT(${disbursementRequests.createdAt}, '%Y-%m')`.as('month'),
          amount: disbursementRequests.amount,
          status: disbursementRequests.status,
        })
        .from(disbursementRequests);

      const monthManual = db
        .select({
          month: sql<string>`DATE_FORMAT(${payments.createdAt}, '%Y-%m')`.as('month'),
          amount: payments.amount,
          status: payments.status,
        })
        .from(payments);

      const allMonthlyFinancials = sql`(${monthRequests} UNION ALL ${monthManual})`;

            const byMonth = await (db
        .select({
          month: sql<string>`f.month`,
          totalRequested: sql<number>`COALESCE(SUM(CAST(f.amount AS DECIMAL(15,2))), 0)`,
          requestCount: sql<number>`COUNT(*)`,
          totalPaid: sql<number>`COALESCE(SUM(CASE WHEN f.status = 'paid' THEN CAST(f.amount AS DECIMAL(15,2)) ELSE 0 END), 0)`,
        })
        .from(sql`${allMonthlyFinancials} as f`)
        .groupBy(sql`f.month`) as any)
        .orderBy(desc(sql`f.month`));

      // إجمالي المصروفات حسب نوع الدفعة
      const typeRequests = db
        .select({
          paymentType: disbursementRequests.paymentType,
          amount: disbursementRequests.amount,
          status: disbursementRequests.status,
        })
        .from(disbursementRequests);

      const typeManual = db
        .select({
          paymentType: payments.paymentType,
          amount: payments.amount,
          status: payments.status,
        })
        .from(payments);

      const allTypeFinancials = sql`(${typeRequests} UNION ALL ${typeManual})`;

            const byFundingSource = await (db
        .select({
          fundingSource: sql<string>`f.paymentType`,
          totalRequested: sql<number>`COALESCE(SUM(CAST(f.amount AS DECIMAL(15,2))), 0)`,
          requestCount: sql<number>`COUNT(*)`,
          totalPaid: sql<number>`COALESCE(SUM(CASE WHEN f.status = 'paid' THEN CAST(f.amount AS DECIMAL(15,2)) ELSE 0 END), 0)`,
        })
        .from(sql`${allTypeFinancials} as f`)
        .groupBy(sql`f.paymentType`) as any)
        .orderBy(desc(sql`COALESCE(SUM(CAST(f.amount AS DECIMAL(15,2))), 0)`));

      // إجمالي أوامر الصرف حسب الحالة (معتمد، قيد الاعتماد، مرفوض، تم التعديل، منفذ)
      const ordersByStatus = await db
        .select({
          status: disbursementOrders.status,
          count: sql<number>`COUNT(*)`,
          totalAmount: sql<number>`COALESCE(SUM(${disbursementOrders.amount}), 0)`,
        })
        .from(disbursementOrders)
        .where(inArray(disbursementOrders.status, ['approved', 'pending', 'rejected', 'edited', 'executed', 'pending_executive']))
        .groupBy(disbursementOrders.status);

      // إجماليات عامة (مصفاة حسب الحالات النشطة: قيد الاعتماد، معتمد، مرفوض)
      const [totals] = await db
        .select({
          totalRequests: sql<number>`COUNT(*)`,
          totalRequestedAmount: sql<number>`COALESCE(SUM(${disbursementRequests.amount}), 0)`,
          totalPaidAmount: sql<number>`COALESCE(SUM(CASE WHEN ${disbursementRequests.status} = 'paid' THEN ${disbursementRequests.amount} ELSE 0 END), 0)`,
          pendingAmount: sql<number>`COALESCE(SUM(CASE WHEN ${disbursementRequests.status} IN ('pending', 'approved') THEN ${disbursementRequests.amount} ELSE 0 END), 0)`,
        })
        .from(disbursementRequests)
        .where(inArray(disbursementRequests.status, ['pending', 'approved', 'rejected']));

      const [manualTotals] = await db
        .select({
          totalPaidAmount: sql<number>`COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0)`,
        })
        .from(payments);

      const [orderTotals] = await db
        .select({
          totalOrders: sql<number>`COUNT(*)`,
          totalOrderAmount: sql<number>`COALESCE(SUM(${disbursementOrders.amount}), 0)`,
          executedAmount: sql<number>`COALESCE(SUM(CASE WHEN ${disbursementOrders.status} IN ('executed', 'paid') THEN ${disbursementOrders.amount} ELSE 0 END), 0)`,
        })
        .from(disbursementOrders)
        .where(inArray(disbursementOrders.status, ['approved', 'pending', 'rejected', 'edited', 'executed', 'pending_executive']));

      // إجماليات العقود (مع استبعاد حالة "نشط")
      const [contractTotals] = await db
        .select({
          totalContracts: sql<number>`COUNT(*)`,
          totalContractAmount: sql<number>`COALESCE(SUM(CAST(${contractsEnhanced.contractAmount} AS DECIMAL(15,2))), 0)`,
          activeContracts: sql<number>`SUM(CASE WHEN ${contractsEnhanced.status} = 'approved' THEN 1 ELSE 0 END)`,
        })
        .from(contractsEnhanced)
        .where(ne(contractsEnhanced.status, 'active'));
      // ملخص العقود مع نسبة الصرف
      const contractsSummary = await db
        .select({
          contractId: contractsEnhanced.id,
          contractNumber: contractsEnhanced.contractNumber,
          contractTitle: contractsEnhanced.contractTitle,
          contractAmount: contractsEnhanced.contractAmount,
          contractStatus: contractsEnhanced.status,
          projectId: projects.id,
          projectName: projects.name,
          supplierName: contractsEnhanced.secondPartyName,
        })
        .from(contractsEnhanced)
        .leftJoin(projects, eq(contractsEnhanced.projectId, projects.id))
        .where(ne(contractsEnhanced.status, 'active'))
        .orderBy(desc(contractsEnhanced.createdAt))
        .limit(20);
      // حساب المصروف لكل عقد
      const contractsWithDisbursements = await Promise.all(
        contractsSummary.map(async (contract) => {
          const [paidDisb] = await db
            .select({ total: sql<number>`COALESCE(SUM(CAST(${disbursementRequests.amount} AS DECIMAL(15,2))), 0)` })
            .from(disbursementRequests)
            .where(and(
              eq(disbursementRequests.contractId, contract.contractId),
              eq(disbursementRequests.status, "paid")
            ));

          const [paidManual] = await db
            .select({ total: sql<number>`COALESCE(SUM(CAST(amount AS DECIMAL(15,2))), 0)` })
            .from(payments)
            .where(and(
              eq(payments.contractId, contract.contractId),
              eq(payments.status, "paid")
            ));

          const contractAmount = Number(contract.contractAmount || 0);
          const totalPaid = Number(paidDisb?.total || 0) + Number(paidManual?.total || 0);
          return {
            ...contract,
            contractAmount,
            totalPaid,
            remainingAmount: contractAmount - totalPaid,
            disbursementPercentage: contractAmount > 0 ? Math.round((totalPaid / contractAmount) * 100) : 0,
          };
        })
      );

      // إحصائيات العقود للرسم البياني (مع استبعاد حالة "نشط")
      const contractsTimeline = await db
        .select({
          date: sql<string>`DATE_FORMAT(${contractsEnhanced.createdAt}, '%Y-%m-%d')`,
          count: sql<number>`COUNT(*)`
        })
        .from(contractsEnhanced)
        .where(ne(contractsEnhanced.status, 'active'))
        .groupBy(sql`DATE(${contractsEnhanced.createdAt})`)
        .orderBy(sql`DATE(${contractsEnhanced.createdAt})`)
        .limit(30);

      const contractsByStatus = await db
        .select({
          status: contractsEnhanced.status,
          count: sql<number>`COUNT(*)`
        })
        .from(contractsEnhanced)
        .where(ne(contractsEnhanced.status, 'active'))
        .groupBy(contractsEnhanced.status);

      // إحصائيات طلبات الصرف للرسم البياني (فقط الحالات: قيد الاعتماد، معتمد، مرفوض)
      const requestsTimeline = await db
        .select({
          date: sql<string>`DATE_FORMAT(${disbursementRequests.createdAt}, '%Y-%m-%d')`,
          count: sql<number>`COUNT(*)`
        })
        .from(disbursementRequests)
        .where(inArray(disbursementRequests.status, ['pending', 'approved', 'rejected']))
        .groupBy(sql`DATE(${disbursementRequests.createdAt})`)
        .orderBy(sql`DATE(${disbursementRequests.createdAt})`)
        .limit(30);

      const requestsByStatus = await db
        .select({
          status: disbursementRequests.status,
          count: sql<number>`COUNT(*)`
        })
        .from(disbursementRequests)
        .where(inArray(disbursementRequests.status, ['pending', 'approved', 'rejected']))
        .groupBy(disbursementRequests.status);

      // إحصائيات أوامر الصرف للرسم البياني (الحالات: معتمد، قيد الاعتماد، مرفوض، تم التعديل، منفذ)
      const ordersTimeline = await db
        .select({
          date: sql<string>`DATE_FORMAT(${disbursementOrders.createdAt}, '%Y-%m-%d')`,
          count: sql<number>`COUNT(*)`
        })
        .from(disbursementOrders)
        .where(inArray(disbursementOrders.status, ['approved', 'pending', 'rejected', 'edited', 'executed', 'pending_executive']))
        .groupBy(sql`DATE(${disbursementOrders.createdAt})`)
        .orderBy(sql`DATE(${disbursementOrders.createdAt})`)
        .limit(30);

      return {
        byProject,
        byMonth,
        byFundingSource,
        ordersByStatus,
        contractsSummary: contractsWithDisbursements,
        contractsTimeline,
        contractsByStatus,
        requestsTimeline,
        requestsByStatus,
        ordersTimeline,
        summary: {
          totalRequests: totals?.totalRequests || 0,
          totalRequestedAmount: Number(totals?.totalRequestedAmount || 0),
          totalPaidAmount: Number(totals?.totalPaidAmount || 0) + Number(manualTotals?.totalPaidAmount || 0),
          pendingAmount: Number(totals?.pendingAmount || 0),
          totalOrders: orderTotals?.totalOrders || 0,
          totalOrderAmount: Number(orderTotals?.totalOrderAmount || 0),
          executedAmount: Number(orderTotals?.executedAmount || 0),
          totalContracts: contractTotals?.totalContracts || 0,
          totalContractAmount: Number(contractTotals?.totalContractAmount || 0),
          activeContracts: contractTotals?.activeContracts || 0,
        },
      };
    }),

  // إحصائيات طلبات الصرف
  getStats: permissionProcedure(["disbursements.view", "information_dashboard.view", "information_dashboard"]).query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

    const [pendingRequests] = await db
      .select({ count: sql<number>`count(*)` })
      .from(disbursementRequests)
      .where(and(
        eq(disbursementRequests.status, "pending"),
        eq(disbursementRequests.isDirect, false)
      ));

    const [approvedRequests] = await db
      .select({ count: sql<number>`count(*)` })
      .from(disbursementRequests)
      .where(and(
        eq(disbursementRequests.status, "approved"),
        eq(disbursementRequests.isDirect, false)
      ));

    const [pendingOrders] = await db
      .select({ count: sql<number>`count(*)` })
      .from(disbursementOrders)
      .where(or(
        eq(disbursementOrders.status, "pending"),
        eq(disbursementOrders.status, "edited")
      ));

    const [totalPaidDisb] = await db
      .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
      .from(disbursementRequests)
      .where(or(
        eq(disbursementRequests.status, "paid"),
        eq(disbursementRequests.status, "approved")
      ));

    const [totalPaidManual] = await db
      .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
      .from(payments)
      .where(or(
        eq(payments.status, "paid"),
        eq(payments.status, "approved")
      ));

    // إجمالي طلبات الصرف
    const [totalRequestsRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(disbursementRequests)
      .where(eq(disbursementRequests.isDirect, false));

    // إجمالي أوامر الصرف
    const [totalOrdersRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(disbursementOrders);

    // أوامر الصرف المنفذة (المصروف الفعلي وإجمالي المبالغ)
    const [executedOrdersRow] = await db
      .select({ 
        count: sql<number>`count(*)`,
        totalAmount: sql<number>`COALESCE(SUM(amount), 0)`
      })
      .from(disbursementOrders)
      .where(eq(disbursementOrders.status, "executed"));

    // طلبات الصرف المرفوضة
    const [rejectedRequestsRow] = await db
      .select({ 
        count: sql<number>`count(*)`,
        totalAmount: sql<number>`COALESCE(SUM(amount), 0)`
      })
      .from(disbursementRequests)
      .where(eq(disbursementRequests.status, "rejected"));

    // أوامر الصرف المرفوضة / الملغية
    const [rejectedOrdersRow] = await db
      .select({ 
        count: sql<number>`count(*)`,
        totalAmount: sql<number>`COALESCE(SUM(amount), 0)`
      })
      .from(disbursementOrders)
      .where(eq(disbursementOrders.status, "rejected"));

    // العقود المعتمدة (يشمل approved و active و completed)
    const [approvedContractsRow] = await db
      .select({ 
        count: sql<number>`count(*)`,
        totalAmount: sql<number>`COALESCE(SUM(CAST(contractAmount AS DECIMAL(15,2))), 0)`
      })
      .from(contractsEnhanced)
      .where(inArray(contractsEnhanced.status, ["approved", "active", "completed"]));

    // أوامر / سندات الصرف المعتمدة (يشمل approved و executed)
    const [approvedOrdersRow] = await db
      .select({ 
        count: sql<number>`count(*)`,
        totalAmount: sql<number>`COALESCE(SUM(amount), 0)`
      })
      .from(disbursementOrders)
      .where(inArray(disbursementOrders.status, ["approved", "executed"]));

    // طلبات بمرحلة عروض الأسعار (التقييم المالي واعتماد العرض)
    const [quotationsRequestsRow] = await db
      .select({ count: sql<number>`count(*)` })
      .from(mosqueRequests)
      .where(
        inArray(mosqueRequests.currentStage, [
          "financial_eval_and_approval",
          "financial_eval" as any,
        ])
      );

    // سندات القبض المعتمدة
    const [approvedReceiptVouchersRow] = await db
      .select({ 
        count: sql<number>`count(*)`,
        totalAmount: sql<number>`COALESCE(SUM(amount), 0)`
      })
      .from(receiptVouchers)
      .where(eq(receiptVouchers.status, "approved" as any));

    return {
      pendingRequests: pendingRequests?.count || 0,
      approvedRequests: approvedRequests?.count || 0,
      rejectedRequests: Number(rejectedRequestsRow?.count || 0),
      rejectedRequestsAmount: Number(rejectedRequestsRow?.totalAmount || 0),
      pendingOrders: pendingOrders?.count || 0,
      rejectedOrders: Number(rejectedOrdersRow?.count || 0),
      rejectedOrdersAmount: Number(rejectedOrdersRow?.totalAmount || 0),
      totalPaid: Number(executedOrdersRow?.totalAmount || 0),
      totalRequests: totalRequestsRow?.count || 0,
      totalOrders: totalOrdersRow?.count || 0,
      executedOrders: executedOrdersRow?.count || 0,
      // المؤشرات المضافة للوحة الإدارة المالية
      approvedContractsCount: Number(approvedContractsRow?.count || 0),
      approvedContractsAmount: Number(approvedContractsRow?.totalAmount || 0),
      approvedOrdersCount: Number(approvedOrdersRow?.count || 0),
      approvedOrdersAmount: Number(approvedOrdersRow?.totalAmount || 0),
      approvedReceiptVouchersCount: Number(approvedReceiptVouchersRow?.count || 0),
      approvedReceiptVouchersAmount: Number(approvedReceiptVouchersRow?.totalAmount || 0),
      cancelledOrdersCount: Number(rejectedOrdersRow?.count || 0),
      cancelledOrdersAmount: Number(rejectedOrdersRow?.totalAmount || 0),
      quotationsRequestsCount: Number(quotationsRequestsRow?.count || 0),
    };
  }),

  // الحصول على ملخص الحركة المالية
  getFinancialSummary: permissionProcedure("disbursements.view")
    .input(
      z.object({
        projectId: z.number().optional(),
      }).optional()
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const { projectId } = input || {};

      // إجمالي المبلغ المعتمد (من العقود)
      const contractConditions = projectId ? eq(contractsEnhanced.projectId, projectId) : undefined;
      const [totalApprovedResult] = await db
        .select({ total: sql<number>`COALESCE(SUM(${contractsEnhanced.contractAmount}), 0)` })
        .from(contractsEnhanced)
        .where(and(
          eq(contractsEnhanced.status, "active"),
          contractConditions
        ));

      const totalApproved = Number(totalApprovedResult?.total || 0);

      // إجمالي المبلغ المصروف (طلبات الصرف + الدفعات اليدوية)
      const paidConditions = [
        eq(disbursementRequests.status, "paid"),
        projectId ? eq(disbursementRequests.projectId, projectId) : undefined,
      ].filter(Boolean);

      const [totalPaidDisbursements] = await db
        .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
        .from(disbursementRequests)
        .where(paidConditions.length > 0 ? and(...paidConditions) : undefined);

      const manualPaidConditions = [
        eq(payments.status, "paid"),
        projectId ? eq(payments.projectId, projectId) : undefined,
      ].filter(Boolean);

      const [totalPaidManual] = await db
        .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
        .from(payments)
        .where(manualPaidConditions.length > 0 ? and(...manualPaidConditions) : undefined);

      const totalPaid = Number(totalPaidDisbursements?.total || 0) + Number(totalPaidManual?.total || 0);

      // إجمالي المبلغ المتبقي
      const totalRemaining = totalApproved - totalPaid;

      // عدد الطلبات قيد المراجعة
      const pendingConditions = [
        eq(disbursementRequests.status, "pending"),
        projectId ? eq(disbursementRequests.projectId, projectId) : undefined,
      ].filter(Boolean);

      const [pendingResult] = await db
        .select({ 
          count: sql<number>`COUNT(*)`,
          total: sql<number>`COALESCE(SUM(amount), 0)`,
        })
        .from(disbursementRequests)
        .where(pendingConditions.length > 0 ? and(...pendingConditions) : undefined);

      const pendingRequests = Number(pendingResult?.count || 0);
      const pendingAmount = Number(pendingResult?.total || 0);

      // تفاصيل الدفعات حسب النوع
      const paymentTypes = ["advance", "progress", "final", "retention"] as const;
      const paymentBreakdown: Record<string, number> = {};

      for (const type of paymentTypes) {
        // دفعات طلبات الصرف
        const typeConditions = [
          eq(disbursementRequests.status, "paid"),
          eq(disbursementRequests.paymentType, type),
          projectId ? eq(disbursementRequests.projectId, projectId) : undefined,
        ].filter(Boolean);

        const [typeResult] = await db
          .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
          .from(disbursementRequests)
          .where(typeConditions.length > 0 ? and(...typeConditions) : undefined);

        // الدفعات اليدوية
        const manualTypeConditions = [
          eq(payments.status, "paid"),
          eq(payments.paymentType, type),
          projectId ? eq(payments.projectId, projectId) : undefined,
        ].filter(Boolean);

        const [manualTypeResult] = await db
          .select({ total: sql<number>`COALESCE(SUM(amount), 0)` })
          .from(payments)
          .where(manualTypeConditions.length > 0 ? and(...manualTypeConditions) : undefined);

        paymentBreakdown[type] = Number(typeResult?.total || 0) + Number(manualTypeResult?.total || 0);
      }

      return {
        totalApproved,
        totalPaid,
        totalRemaining,
        paidPercentage: totalApproved > 0 ? (totalPaid / totalApproved) * 100 : 0,
        pendingRequests,
        pendingAmount,
        advancePayment: paymentBreakdown.advance,
        progressPayments: paymentBreakdown.progress,
        finalPayment: paymentBreakdown.final,
        retentionAmount: paymentBreakdown.retention,
      };
    }),
  // تحديث إظهار/إخفاء توقيع طلب الصرف
  updateRequestSignatureVisibility: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        showCreatorSignature: z.boolean().optional(),
        showExecutiveDirectorSignature: z.boolean().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const updateData: Record<string, any> = {};
      if (typeof input.showCreatorSignature === "boolean") {
        updateData.showCreatorSignature = input.showCreatorSignature;
      }
      if (typeof input.showExecutiveDirectorSignature === "boolean") {
        updateData.showExecutiveDirectorSignature = input.showExecutiveDirectorSignature;
      }

      await db
        .update(disbursementRequests)
        .set(updateData)
        .where(eq(disbursementRequests.id, input.id));

      return { success: true };
    }),

  // تحديث إظهار/إخفاء توقيع أمر الصرف
  updateOrderSignatureVisibility: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        showCreatorSignature: z.boolean().optional(),
        showExecutiveDirectorSignature: z.boolean().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      const updateData: Record<string, any> = {};
      if (typeof input.showCreatorSignature === "boolean") {
        updateData.showCreatorSignature = input.showCreatorSignature;
      }
      if (typeof input.showExecutiveDirectorSignature === "boolean") {
        updateData.showExecutiveDirectorSignature = input.showExecutiveDirectorSignature;
      }

      await db
        .update(disbursementOrders)
        .set(updateData)
        .where(eq(disbursementOrders.id, input.id));

      return { success: true };
    }),

  // إرسال تذكير بالاعتماد لأمر الصرف (موجه حصرياً لرئيس مجلس الإدارة بالقنوات المحددة)
  sendApprovalReminder: protectedProcedure
    .input(
      z.object({
        orderId: z.number(),
        customMessage: z.string().optional(),
        source: z.enum(["board_executive", "disbursement_orders"]).optional().default("disbursement_orders"),
        channels: z
          .object({
            inApp: z.boolean().default(true),
            sms: z.boolean().default(false),
            email: z.boolean().default(false),
          })
          .optional()
          .default({ inApp: true, sms: false, email: false }),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة" });

      // التحقق من الصلاحيات
      const hasOrderRemind =
        (await checkPermission(ctx.user.id, "orders_and_letters.disbursement_orders_remind")) ||
        (await checkPermission(ctx.user.id, "disbursement_orders.remind"));
      if (!hasOrderRemind) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إرسال تذكير بالاعتماد لأمر الصرف" });
      }

      const [order] = await db
        .select()
        .from(disbursementOrders)
        .where(eq(disbursementOrders.id, input.orderId))
        .limit(1);

      if (!order) {
        throw new TRPCError({ code: "NOT_FOUND", message: "أمر الصرف غير موجود" });
      }

      if (order.status === "executed" || order.status === "rejected") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "لا يمكن إرسال تذكير لأمر صرف تم تنفيذه أو رفضه" });
      }

      const defaultMessage = `نود تذكيركم بوجود أمر صرف رقم "${order.orderNumber}" بمبلغ ${Number(order.amount).toLocaleString("ar-SA")} ريال بانتظار اعتمادكم الكريم.`;
      const finalMessage = input.customMessage?.trim() || defaultMessage;

      // استهداف المسؤول الذي دوره "رئيس مجلس إدارة" فقط وحصرياً في النظام
      const eligibleUsers = await db
        .select({ id: users.id, name: users.name, role: users.role, email: users.email, phone: users.phone })
        .from(users)
        .where(
          and(
            isNull(users.deletedAt),
            eq(users.role, "board_chairman")
          )
        );

      if (eligibleUsers.length === 0) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "لم يتم العثور على مسؤول برتبة رئيس مجلس الإدارة في النظام لإرسال التذكير إليه",
        });
      }

      const channels = input.channels || { inApp: true, sms: false, email: false };
      const selectedChannelsList: string[] = [];
      if (channels.inApp) selectedChannelsList.push("داخل الموقع");
      if (channels.email) selectedChannelsList.push("البريد الإلكتروني");
      if (channels.sms) selectedChannelsList.push("الرسائل النصية SMS");

      for (const targetUser of eligibleUsers) {
        // 1. إشعار داخل الموقع
        if (channels.inApp) {
          await db.insert(notifications).values({
            userId: targetUser.id,
            type: "warning",
            title: "تذكير باعتماد أمر صرف",
            message: finalMessage,
            relatedType: "disbursement_order",
            relatedId: order.id,
            isRead: false,
          });
        }

        // 2. إرسال بريد إلكتروني
        if (channels.email && targetUser.email) {
          try {
            await sendEmailNotification(
              targetUser.email,
              `تذكير باعتماد أمر صرف رقم (${order.orderNumber})`,
              finalMessage
            );
          } catch (e) {
            console.error("Email reminder error:", e);
          }
        }

        // 3. إرسال رسالة نصية قصيرة SMS
        if (channels.sms && targetUser.phone) {
          try {
            const smsText = `تذكير باعتماد أمر صرف رقم (${order.orderNumber})\n${finalMessage}`;
            await sendSms(targetUser.phone, smsText);
          } catch (e) {
            console.error("SMS reminder error:", e);
          }
        }
      }

      return {
        success: true,
        sentCount: eligibleUsers.length,
        channels: selectedChannelsList,
        message: `تم إرسال التذكير لرئيس مجلس الإدارة بنجاح عبر (${selectedChannelsList.join("، ") || "القنوات المحددة"})`,
      };
    }),
});

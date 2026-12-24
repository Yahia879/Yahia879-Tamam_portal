import {
  requireQuotationAccess,
  requireQuotationRecordAccess,
  requireRelatedQuotationRead,
} from "../quotationAccess";
import { z } from "zod";
import { QUOTATION_UNIT_MAX_LENGTH } from "../../shared/quotationUnits";
import { protectedProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { getBoqPaymentCoverage, hasProjectPayment, validateBoqAllocationTotals } from "../boqPayments";
import { formatBoqQuantity } from "../../shared/boqPayments";
import { projectAccess } from "../../shared/projectPermissions";
import {
  projects,
  projectMosques,
  projectPhases,
  contracts,
  contractsEnhanced,
  payments,
  quantitySchedules,
  quotations,
  suppliers,
  mosqueRequests,
  users,
  mosques,
  projectNumberSequence,
  contractPayments,
  disbursementRequests,
  disbursementOrders,
  requestEvaluations,
  projectFinancialDetails,
  projectChangeOrders,
  receiptVouchers,
  fundMovements,
  userPermissions,
  requestNumberSequence,
  requestHistory,
  auditLogs,
  progressReports,
  categories,
} from "../../drizzle/schema";
import {
  changeOrderPercentage,
  priceChangeOrderItems,
} from "../../shared/projectChangeOrders";
import {
  eq,
  desc,
  asc,
  and,
  sql,
  inArray,
  notInArray,
  or,
  ne,
  like,
  isNull,
  isNotNull,
} from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { checkPermission } from "../permissions";
import {
  notifyProjectManagerAssigned,
  notifyQuotationCreation,
  notifyQuotationApproval,
} from "./notifications";
import { numberToArabicText } from "../../shared/tafqeet";
import {
  lockFund,
  postVoucherDeposit,
  reverseVoucherDeposit,
  updateProjectAndSettleSurplus,
  postCompletedProjectSurplus,
} from "../fund";

// توليد رقم مشروع بمنهجية سنوية فريدة وآمنة تمنع أي تكرار
export async function generateProjectNumber(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>
): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `PRJ-${currentYear}-`;

  // 1. جلب آخر تسلسل مسجل في جدول التسلسل السنوي
  const [existing] = await db
    .select()
    .from(projectNumberSequence)
    .where(eq(projectNumberSequence.year, currentYear));
  let lastSeq = existing ? existing.lastSequence : 0;

  // 2. فحص أرقام المشاريع الموجودة بالفعل في جدول projects لنفس السنة لضمان عدم وجود أي تعارض
  const existingProjects = await db
    .select({ projectNumber: projects.projectNumber })
    .from(projects)
    .where(like(projects.projectNumber, `${prefix}%`));

  const existingNumbers = new Set(existingProjects.map(p => p.projectNumber));

  // الرقم التالي يبدأ مباشرة من آخر تسلسل مسجل + 1
  let nextSeq = lastSeq + 1;
  let candidateNumber = `${prefix}${String(nextSeq).padStart(4, "0")}`;

  // في حال كان الرقم مستخدماً، نزيد حتى نجد أول رقم متاح
  while (existingNumbers.has(candidateNumber)) {
    nextSeq++;
    candidateNumber = `${prefix}${String(nextSeq).padStart(4, "0")}`;
  }

  // تحديث أو إنشاء سجل التسلسل
  if (existing) {
    await db
      .update(projectNumberSequence)
      .set({ lastSequence: nextSeq })
      .where(eq(projectNumberSequence.year, currentYear));
  } else {
    await db
      .insert(projectNumberSequence)
      .values({ year: currentYear, lastSequence: nextSeq });
  }

  return candidateNumber;
}

// دالة إنشاء مشروع تلقائياً لطلب سدانة وربط كافة مراحله وبنوده
export async function createProjectForSedanaRequest(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  requestId: number,
  customName?: string | null
): Promise<number | null> {
  // التحقق أولاً من عدم وجود مشروع مرتبط بالطلب مسبقاً
  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.requestId, requestId))
    .limit(1);

  if (existing) {
    // التأكد من ربط جداول الكميات بالمشروع وتحديث الميزانية
    await db
      .update(quantitySchedules)
      .set({ projectId: existing.id })
      .where(
        and(
          eq(quantitySchedules.requestId, requestId),
          isNull(quantitySchedules.projectId)
        )
      );

    const [boqSumRow] = await db
      .select({
        total: sql<string>`COALESCE(SUM(CAST(${quantitySchedules.totalPrice} AS DECIMAL(15,2))), 0)`,
      })
      .from(quantitySchedules)
      .where(
        or(
          eq(quantitySchedules.requestId, requestId),
          eq(quantitySchedules.projectId, existing.id)
        )
      );

    if (boqSumRow?.total && parseFloat(boqSumRow.total) > 0) {
      await db
        .update(projects)
        .set({ budget: boqSumRow.total })
        .where(eq(projects.id, existing.id));
    }

    return existing.id;
  }

  // جلب بيانات طلب سدانة
  const [req] = await db
    .select({
      id: mosqueRequests.id,
      requestNumber: mosqueRequests.requestNumber,
      programType: mosqueRequests.programType,
      currentStage: mosqueRequests.currentStage,
      status: mosqueRequests.status,
      mosqueId: mosqueRequests.mosqueId,
      descriptiveName: mosqueRequests.descriptiveName,
      programData: mosqueRequests.programData,
      mosqueName: mosques.name,
    })
    .from(mosqueRequests)
    .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
    .where(eq(mosqueRequests.id, requestId))
    .limit(1);

  if (!req || req.programType !== "sedana") {
    return null;
  }

  const projectNumber = await generateProjectNumber(db);

  let pName = customName || req.descriptiveName;
  if (!pName) {
    let mName = req.mosqueName;
    if (!mName && req.programData) {
      try {
        let pData: any = req.programData;
        while (typeof pData === "string") {
          pData = JSON.parse(pData);
        }
        if (pData?.customMosqueName) mName = pData.customMosqueName;
      } catch {}
    }
    pName = mName
      ? `مشروع سدانة - ${mName}`
      : `مشروع سدانة (${req.requestNumber})`;
  }

  // تحديد الحالة ونسبة الإنجاز والمرحلة النشطة بناءً على المرحلة الحالية للطلب
  let projectStatus:
    | "planning"
    | "in_progress"
    | "on_hold"
    | "completed"
    | "cancelled" = "planning";
  let completionPercentage = 17;
  let activePhaseOrder = 2; // 1 = planning, 2 = boq, 3 = quotation, 4 = contracting, 5 = execution/payments, 6 = review/close

  switch (req.currentStage) {
    case "submitted":
    case "boq_preparation":
      projectStatus = "planning";
      completionPercentage = 17;
      activePhaseOrder = 2;
      break;
    case "financial_eval_and_approval":
      projectStatus = "in_progress";
      completionPercentage = 33;
      activePhaseOrder = 3;
      break;
    case "contracting":
      projectStatus = "in_progress";
      completionPercentage = 50;
      activePhaseOrder = 4;
      break;
    case "execution":
      projectStatus = "in_progress";
      completionPercentage = 67;
      activePhaseOrder = 5;
      break;
    case "handover":
      projectStatus = "in_progress";
      completionPercentage = 83;
      activePhaseOrder = 6;
      break;
    case "closed":
      projectStatus = "completed";
      completionPercentage = 100;
      activePhaseOrder = 7;
      break;
    default:
      projectStatus = "planning";
      completionPercentage = 17;
      activePhaseOrder = 2;
  }

  const [insertedProj] = await db.insert(projects).values({
    projectNumber,
    requestId: req.id,
    name: pName,
    description: `مشروع سدانة لتشغيل ورعاية المساجد وتوريد الاحتياجات الدورية - ${req.requestNumber}`,
    status: projectStatus,
    completionPercentage,
    programType: "sedana",
  });

  const projectId = Number(insertedProj.insertId);

  // إنشاء المراحل الست القياسية
  const defaultPhases = [
    { phaseName: "المرحلة الأولى : الإنشاء والتخطيط", phaseOrder: 1 },
    { phaseName: "المرحلة الثانية : إعداد جدول الكميات", phaseOrder: 2 },
    { phaseName: "المرحلة الثالثة : اعتماد عرض السعر المناسب", phaseOrder: 3 },
    { phaseName: "المرحلة الرابعة : التعاقد", phaseOrder: 4 },
    { phaseName: "المرحلة الخامسة : صرف المدفوعات", phaseOrder: 5 },
    { phaseName: "المرحلة السادسة : المراجعة والإغلاق", phaseOrder: 6 },
  ];

  for (const phase of defaultPhases) {
    let pStatus: "pending" | "in_progress" | "completed" = "pending";
    let pComp = 0;
    if (phase.phaseOrder < activePhaseOrder) {
      pStatus = "completed";
      pComp = 100;
    } else if (phase.phaseOrder === activePhaseOrder) {
      pStatus = "in_progress";
      pComp = 0;
    } else {
      pStatus = "pending";
      pComp = 0;
    }

    await db.insert(projectPhases).values({
      projectId,
      phaseName: phase.phaseName,
      phaseOrder: phase.phaseOrder,
      completionPercentage: pComp,
      status: pStatus,
    });
  }

  // ربط بنود جدول الكميات التابعة للطلب بهذا المشروع
  await db
    .update(quantitySchedules)
    .set({ projectId })
    .where(eq(quantitySchedules.requestId, requestId));

  // احتساب وتحديث الميزانية من جدول الكميات
  const [newBoqSumRow] = await db
    .select({
      total: sql<string>`COALESCE(SUM(CAST(${quantitySchedules.totalPrice} AS DECIMAL(15,2))), 0)`,
    })
    .from(quantitySchedules)
    .where(
      or(
        eq(quantitySchedules.requestId, requestId),
        eq(quantitySchedules.projectId, projectId)
      )
    );

  if (newBoqSumRow?.total && parseFloat(newBoqSumRow.total) > 0) {
    await db
      .update(projects)
      .set({ budget: newBoqSumRow.total })
      .where(eq(projects.id, projectId));
  }

  // ربط العقود التابعة للطلب بهذا المشروع
  await db
    .update(contractsEnhanced)
    .set({ projectId })
    .where(eq(contractsEnhanced.requestId, requestId));

  return projectId;
}

// دالة إنشاء رقم طلب فريد للمشروع المباشر
async function generateRequestNumberForProject(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  programType: string = "bunyan"
): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = programType.substring(0, 3).toUpperCase();

  const [existing] = await db
    .select()
    .from(requestNumberSequence)
    .where(eq(requestNumberSequence.year, currentYear));

  let sequence: number;
  if (existing) {
    sequence = existing.lastSequence + 1;
    await db
      .update(requestNumberSequence)
      .set({ lastSequence: sequence })
      .where(eq(requestNumberSequence.year, currentYear));
  } else {
    sequence = 1;
    await db.insert(requestNumberSequence).values({
      year: currentYear,
      lastSequence: sequence,
    });
  }
  return `REQ-${currentYear}-${prefix}-${String(sequence).padStart(4, "0")}`;
}

// إعادة تسلسل أرقام سندات القبض لجميع السندات بالترتيب REC-51, REC-52, ... حسب تاريخ/ترتيب الإنشاء (الترقيم يبدأ من 51)
async function resequenceVoucherNumbers(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>
): Promise<string> {
  const START_NUMBER = 51;
  const vouchers = await db
    .select({
      id: receiptVouchers.id,
      voucherNumber: receiptVouchers.voucherNumber,
    })
    .from(receiptVouchers)
    .orderBy(asc(receiptVouchers.id));

  const needsResequence = vouchers.some(
    (v, index) => v.voucherNumber !== `REC-${index + START_NUMBER}`
  );

  if (needsResequence && vouchers.length > 0) {
    const timestamp = Date.now();
    for (let i = 0; i < vouchers.length; i++) {
      await db
        .update(receiptVouchers)
        .set({ voucherNumber: `TEMP-SEQ-${vouchers[i].id}-${timestamp}` })
        .where(eq(receiptVouchers.id, vouchers[i].id));
    }
    for (let i = 0; i < vouchers.length; i++) {
      await db
        .update(receiptVouchers)
        .set({ voucherNumber: `REC-${i + START_NUMBER}` })
        .where(eq(receiptVouchers.id, vouchers[i].id));
    }
  }

  return `REC-${vouchers.length + START_NUMBER}`;
}

// توليد رقم عقد فريد
function generateContractNumber(): string {
  const prefix = "CON";
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
}

// توليد رقم دفعة فريد
function generatePaymentNumber(): string {
  const prefix = "PAY";
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
}

// توليد رقم عرض سعر فريد
function generateQuotationNumber(): string {
  const prefix = "QUO";
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${timestamp}-${random}`;
}

async function requireEligibleProjectManager(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, managerId: number) {
  const [candidate] = await db.select({ id: users.id, status: users.status, deletedAt: users.deletedAt })
    .from(users).where(eq(users.id, managerId)).limit(1);
  const { calculateUserPermissions } = await import("../permissions");
  if (!candidate || candidate.status !== "active" || candidate.deletedAt ||
      !projectAccess(await calculateUserPermissions(managerId)).canAssignAsManager) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "المستخدم المحدد لا يملك صلاحية التعيين كمدير للمشاريع" });
  }
}

export const projectsRouter = router({
  // الحصول على جميع المشاريع (للتوافق مع الكود القديم)
  getAll: protectedProcedure
    .input(
      z
        .object({
          search: z.string().optional(),
          status: z
            .enum([
              "planning",
              "in_progress",
              "on_hold",
              "completed",
              "cancelled",
            ])
            .optional(),
          excludeClosedRequests: z.boolean().optional(),
          limit: z.number().min(1).max(1000).default(100),
          offset: z.number().min(0).default(0),
        })
        .optional()
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);

      const isAdmin = [
        "super_admin",
        "system_admin",
        "projects_office",
        "financial",
        "financial_manager",
      ].includes(ctx.user.role);
      if (
        !isAdmin &&
        !userPermissions.includes("projects") &&
        !userPermissions.includes("projects.view") &&
        !userPermissions.includes("projects.view_details") &&
        !userPermissions.includes("projects.financials") &&
        !userPermissions.includes("progress_reports.view") &&
        !userPermissions.includes("progress_invoices.view") &&
        !userPermissions.includes("disbursements.view") &&
        !userPermissions.includes("receipt_vouchers") &&
        !userPermissions.includes("receipt_vouchers.view") &&
        !userPermissions.includes("receipt_vouchers.create") &&
        !userPermissions.includes("financial_report") &&
        !userPermissions.includes("financial_approval") &&
        !userPermissions.includes("disbursement_requests") &&
        !userPermissions.includes("contracts")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لعرض سجل المشاريع",
        });
      }

      const filters = [];
      if (input?.status) {
        filters.push(eq(projects.status, input.status));
      }

      if (input?.excludeClosedRequests) {
        filters.push(
          or(
            isNull(projects.requestId),
            and(
              ne(mosqueRequests.currentStage, "closed"),
              ne(mosqueRequests.status, "completed"),
              or(
                isNull(mosqueRequests.closureStatus),
                ne(mosqueRequests.closureStatus, "confirmed")
              )
            )
          )
        );
      }

      if (input?.search && input.search.trim()) {
        const searchPattern = `%${input.search.trim().toLowerCase()}%`;
        filters.push(
          or(
            like(sql`LOWER(${projects.projectNumber})`, searchPattern),
            like(sql`LOWER(${projects.name})`, searchPattern),
            like(
              sql`LOWER(COALESCE(${projects.description}, ''))`,
              searchPattern
            ),
            like(sql`LOWER(COALESCE(${mosques.name}, ''))`, searchPattern),
            like(sql`LOWER(COALESCE(${mosques.city}, ''))`, searchPattern)
          )
        );
      }

      if (ctx.user?.role === "project_manager") {
        filters.push(eq(projects.managerId, ctx.user.id));
      }

      const projectsList = await db
        .select({
          id: projects.id,
          projectNumber: projects.projectNumber,
          name: projects.name,
          description: projects.description,
          status: projects.status,
          budget:
            sql<string>`COALESCE(${projects.budget}, (SELECT SUM(CAST(totalPrice AS DECIMAL(15,2))) FROM quantity_schedules WHERE projectId = ${projects.id}))`.as(
              "budget"
            ),
          actualCost: projects.actualCost,
          startDate: projects.startDate,
          expectedEndDate: projects.expectedEndDate,
          completionPercentage: projects.completionPercentage,
          plannedProgress: projects.plannedProgress,
          milestones: projects.milestones,
          createdAt: projects.createdAt,
          requestId: projects.requestId,
          managerId: projects.managerId,
          managerName: users.name,
          requestStage: mosqueRequests.currentStage,
          requestStatus: mosqueRequests.status,
          requestClosureStatus: mosqueRequests.closureStatus,
          technicalEvalDecision: mosqueRequests.technicalEvalDecision,
          programType:
            sql<string>`COALESCE(${projects.programType}, ${mosqueRequests.programType})`.as(
              "programType"
            ),
          mosqueName: mosques.name,
          city: mosques.city,
          district: mosques.district,
        })
        .from(projects)
        .leftJoin(users, eq(projects.managerId, users.id))
        .leftJoin(mosqueRequests, eq(projects.requestId, mosqueRequests.id))
        .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
        .where(filters.length > 0 ? and(...filters) : undefined)
        .orderBy(desc(projects.createdAt))
        .limit(input?.limit || 50)
        .offset(input?.offset || 0);

      // جلب المرحلة النشطة لكل مشروع (أول مرحلة غير مكتملة)
      const projectIds = projectsList.map(p => p.id);
      let phasesMap: Record<number, string> = {};
      if (projectIds.length > 0) {
        const allPhases = await db
          .select({
            projectId: projectPhases.projectId,
            phaseName: projectPhases.phaseName,
            status: projectPhases.status,
            phaseOrder: projectPhases.phaseOrder,
          })
          .from(projectPhases)
          .where(inArray(projectPhases.projectId, projectIds))
          .orderBy(projectPhases.phaseOrder);

        // لكل مشروع، نجد أول مرحلة غير مكتملة
        for (const phase of allPhases) {
          if (!phasesMap[phase.projectId] && phase.status !== "completed") {
            // إزالة مقدمة "المرحلة X : " للحصول على المسمى فقط
            phasesMap[phase.projectId] = phase.phaseName.replace(
              /^المرحلة .* : /,
              ""
            );
          }
        }
      }

      return projectsList.map(p => ({
        ...p,
        currentPhaseName: phasesMap[p.id] || null,
      }));
    }),

  // البحث والفلترة في المشاريع مع Pagination
  search: protectedProcedure
    .input(
      z.object({
        search: z.string().optional(),
        status: z.string().optional(),
        type: z.string().optional(), // 'all' | 'multi' | 'single'
        page: z.number().default(1),
        limit: z.number().default(20),
      })
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      if (!projectAccess(userPermissions).canView) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      const conditions = [];

      if (ctx.user?.role === "project_manager") {
        conditions.push(eq(projects.managerId, ctx.user.id));
      }
      if (input.type && input.type !== "all") {
        if (input.type === "multi") {
          conditions.push(eq(projects.isMultiMosque, true));
        } else if (input.type === "sedana") {
          conditions.push(
            or(
              eq(projects.programType, "sedana"),
              eq(mosqueRequests.programType, "sedana")
            )!
          );
        } else if (input.type === "single") {
          conditions.push(
            and(
              or(
                eq(projects.isMultiMosque, false),
                sql`${projects.isMultiMosque} IS NULL`
              )!,
              or(
                and(
                  ne(
                    sql`COALESCE(${projects.programType}, ${mosqueRequests.programType})`,
                    "sedana"
                  ),
                  sql`COALESCE(${projects.programType}, ${mosqueRequests.programType}) IS NOT NULL`
                ),
                sql`COALESCE(${projects.programType}, ${mosqueRequests.programType}) IS NULL`
              )!
            )!
          );
        }
      }
      if (input.status && input.status !== "all") {
        if (
          [
            "planning",
            "in_progress",
            "on_hold",
            "completed",
            "cancelled",
          ].includes(input.status)
        ) {
          conditions.push(eq(projects.status, input.status as any));
        } else {
          // فلترة حسب المرحلة الحالية للمشروع
          const phaseName = input.status;
          conditions.push(sql`EXISTS (
            SELECT 1 FROM project_phases 
            WHERE projectId = ${projects.id} 
            AND status != 'completed' 
            AND phaseName LIKE ${`%${phaseName}%`}
            AND phaseOrder = (
              SELECT MIN(phaseOrder) FROM project_phases 
              WHERE projectId = ${projects.id} AND status != 'completed'
            )
          )`);
        }
      }
      if (input.search) {
        const s = input.search.trim().toLowerCase();
        const isSearchingSedana = s.includes("سدانة") || s.includes("sedana");
        const searchConditions = [
          sql`${projects.name} LIKE ${`%${input.search}%`}`,
          sql`${projects.projectNumber} LIKE ${`%${input.search}%`}`,
          sql`${mosqueRequests.requestNumber} LIKE ${`%${input.search}%`}`,
        ];
        if (isSearchingSedana) {
          searchConditions.push(
            or(
              eq(projects.programType, "sedana"),
              eq(mosqueRequests.programType, "sedana")
            )!
          );
        }
        conditions.push(or(...searchConditions)!);
      }

      const offset = (input.page - 1) * input.limit;

      const projectsList = await db
        .select({
          id: projects.id,
          projectNumber: projects.projectNumber,
          name: projects.name,
          description: projects.description,
          isMultiMosque: projects.isMultiMosque,
          programType:
            sql<string>`COALESCE(${projects.programType}, ${mosqueRequests.programType})`.as(
              "programType"
            ),
          status: projects.status,
          budget:
            sql<string>`COALESCE(${projects.budget}, (SELECT SUM(CAST(totalPrice AS DECIMAL(15,2))) FROM quantity_schedules WHERE projectId = ${projects.id}))`.as(
              "budget"
            ),
          actualCost: projects.actualCost,
          startDate: projects.startDate,
          expectedEndDate: projects.expectedEndDate,
          actualEndDate: projects.actualEndDate,
          completionPercentage: projects.completionPercentage,
          createdAt: projects.createdAt,
          requestId: projects.requestId,
          requestNumber: mosqueRequests.requestNumber,
          managerId: projects.managerId,
          managerName: users.name,
          requestCurrentStage: mosqueRequests.currentStage,
        })
        .from(projects)
        .leftJoin(users, eq(projects.managerId, users.id))
        .leftJoin(mosqueRequests, eq(projects.requestId, mosqueRequests.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(projects.createdAt))
        .limit(input.limit)
        .offset(offset);

      // الحصول على العدد الإجمالي والإحصائيات المفلترة
      // إجمالي الميزانية يحسب فقط للمشاريع التي وصل طلبها لمرحلة التقييم المالي واعتماد العرض أو بعدها
      let statsQuery = db
        .select({
          total: sql<number>`count(*)`,
          inProgress: sql<number>`SUM(CASE WHEN ${projects.status} != 'completed' THEN 1 ELSE 0 END)`,
          completed: sql<number>`SUM(CASE WHEN ${projects.status} = 'completed' THEN 1 ELSE 0 END)`,
          totalBudget: sql<string>`SUM(CASE WHEN ${mosqueRequests.currentStage} IN ('financial_eval_and_approval', 'contracting', 'execution', 'handover', 'closed') THEN COALESCE(CAST(${projects.budget} AS DECIMAL(15,2)), (SELECT SUM(CAST(totalPrice AS DECIMAL(15,2))) FROM quantity_schedules WHERE projectId = ${projects.id})) ELSE 0 END)`,
        })
        .from(projects)
        .leftJoin(mosqueRequests, eq(projects.requestId, mosqueRequests.id));

      if (conditions.length > 0) {
        statsQuery = statsQuery.where(and(...conditions)) as typeof statsQuery;
      }
      const [statsResult] = await statsQuery;
      const total = statsResult?.total || 0;
      const filteredStats = {
        total: statsResult?.total || 0,
        inProgress: statsResult?.inProgress || 0,
        completed: statsResult?.completed || 0,
        totalBudget: statsResult?.totalBudget || "0",
      };

      // جلب المرحلة النشطة لكل مشروع
      const projectIds = projectsList.map(p => p.id);
      let phasesMap: Record<number, string> = {};
      if (projectIds.length > 0) {
        const allPhases = await db
          .select({
            projectId: projectPhases.projectId,
            phaseName: projectPhases.phaseName,
            status: projectPhases.status,
          })
          .from(projectPhases)
          .where(inArray(projectPhases.projectId, projectIds))
          .orderBy(projectPhases.phaseOrder);

        for (const phase of allPhases) {
          if (!phasesMap[phase.projectId] && phase.status !== "completed") {
            phasesMap[phase.projectId] = phase.phaseName.replace(
              /^المرحلة .* : /,
              ""
            );
          }
        }
      }

      return {
        projects: projectsList.map(p => ({
          ...p,
          currentPhaseName: phasesMap[p.id] || null,
        })),
        total,
        stats: filteredStats,
      };
    }),

  // الحصول على مشروع بالتفاصيل
  getById: protectedProcedure
    .input(z.object({ id: z.number(), lightweight: z.boolean().optional(), scope: z.literal("project_page").optional() }))
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      if (input.scope === "project_page" && !projectAccess(userPermissions).canOpenProject) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية عرض تفاصيل المشروع" });
      }
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      if (
        !isAdmin &&
        !userPermissions.includes("projects.view") &&
        !userPermissions.includes("projects.view_details") &&
        !userPermissions.includes("projects.financials") &&
        !userPermissions.includes("boq.view") &&
        !userPermissions.includes("boq") &&
        !userPermissions.includes("progress_reports.view") &&
        !userPermissions.includes("progress_invoices.view") &&
        !userPermissions.includes("disbursements.view") &&
        !userPermissions.includes("disbursements.approve") &&
        !userPermissions.includes("disbursements.sign") &&
        !userPermissions.includes("disbursement_orders.view") &&
        !userPermissions.includes("disbursement_orders.approve") &&
        !userPermissions.includes("disbursement_orders.sign") &&
        !userPermissions.includes("board_chairman") &&
        !userPermissions.includes("board_chairman_view") &&
        !userPermissions.includes("board_leadership.board_chairman_view") &&
        !userPermissions.includes("board.board_chairman_view") &&
        ![
          "board_chairman",
          "general_manager",
          "executive_director",
          "financial_manager",
        ].includes(ctx.user.role)
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لعرض تفاصيل هذا المشروع",
        });
      }

      let [project] = await db
        .select({
          id: projects.id,
          projectNumber: projects.projectNumber,
          name: projects.name,
          description: projects.description,
          donorName: projects.donorName,
          isMultiMosque: projects.isMultiMosque,
          status: projects.status,
          budget: projects.budget,
          actualCost: projects.actualCost,
          startDate: projects.startDate,
          expectedEndDate: projects.expectedEndDate,
          completionPercentage: projects.completionPercentage,
          plannedProgress: projects.plannedProgress,
          milestones: projects.milestones,
          createdAt: projects.createdAt,
          updatedAt: projects.updatedAt,
          requestId: projects.requestId,
          programType: projects.programType,
          managerId: projects.managerId,
          managerName: users.name,
        })
        .from(projects)
        .leftJoin(users, eq(projects.managerId, users.id))
        .where(eq(projects.id, input.id));

      // إذا لم يُعثر على المشروع بالمعرّف المباشر، نحاول البحث عنه عبر رقم الطلب requestId
      if (!project) {
        [project] = await db
          .select({
            id: projects.id,
            projectNumber: projects.projectNumber,
            name: projects.name,
            description: projects.description,
            donorName: projects.donorName,
            isMultiMosque: projects.isMultiMosque,
            status: projects.status,
            budget: projects.budget,
            actualCost: projects.actualCost,
            startDate: projects.startDate,
            expectedEndDate: projects.expectedEndDate,
            completionPercentage: projects.completionPercentage,
            plannedProgress: projects.plannedProgress,
            milestones: projects.milestones,
            createdAt: projects.createdAt,
            updatedAt: projects.updatedAt,
            requestId: projects.requestId,
            programType: projects.programType,
            managerId: projects.managerId,
            managerName: users.name,
          })
          .from(projects)
          .leftJoin(users, eq(projects.managerId, users.id))
          .where(eq(projects.requestId, input.id));
      }

      if (!project) {
        // التحقق مما إذا كان الرقم يتبع لطلب موجود ولكن لم يتحول لمشروع بعد
        const [existingRequest] = await db
          .select({
            id: mosqueRequests.id,
            requestNumber: mosqueRequests.requestNumber,
            currentStage: mosqueRequests.currentStage,
          })
          .from(mosqueRequests)
          .where(eq(mosqueRequests.id, input.id));

        if (existingRequest) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: `الطلب رقم (${existingRequest.requestNumber}) لا يزال في مرحلة (${existingRequest.currentStage}) ولم يتم تحويله إلى مشروع بعد.`,
          });
        }

        throw new TRPCError({
          code: "NOT_FOUND",
          message: "المشروع غير موجود",
        });
      }

      const targetProjectId = project.id;

      // جلب الطلب المرتبط
      const [request] =
        input.lightweight || !project.requestId
          ? [null]
          : await db
              .select({
                id: mosqueRequests.id,
                requestNumber: mosqueRequests.requestNumber,
                programType: mosqueRequests.programType,
                currentStage: mosqueRequests.currentStage,
                status: mosqueRequests.status,
                closureStatus: mosqueRequests.closureStatus,
                approvedBudget: mosqueRequests.approvedBudget,
                mosqueName: mosques.name,
                mosqueCity: mosques.city,
                programData: mosqueRequests.programData,
              })
              .from(mosqueRequests)
              .leftJoin(mosques, eq(mosqueRequests.mosqueId, mosques.id))
              .where(eq(mosqueRequests.id, project.requestId!));

      // بالنسبة لمشروع سدانة: الميزانية والتكلفة الفعلية هما مجموع عروض الأسعار المعتمدة بعد أن يصبح الطلب في مرحلة اعتماد نوع التوريد
      const isSedana =
        project.programType === "sedana" || request?.programType === "sedana";
      if (isSedana && request) {
        const isContractingOrBeyond = [
          "contracting",
          "execution",
          "handover",
          "closed",
        ].includes(request.currentStage);
        if (isContractingOrBeyond) {
          let approvedCost = "";
          if (
            request.approvedBudget &&
            parseFloat(request.approvedBudget) > 0
          ) {
            approvedCost = request.approvedBudget;
          } else {
            let pData: any = request.programData;
            while (typeof pData === "string") {
              try {
                pData = JSON.parse(pData);
              } catch {
                break;
              }
            }
            if (pData?.actualMosqueCost && Number(pData.actualMosqueCost) > 0) {
              approvedCost = String(pData.actualMosqueCost);
            } else if (pData?.baseCost && Number(pData.baseCost) > 0) {
              approvedCost = String(pData.baseCost);
            }
          }

          if (
            approvedCost &&
            (project.budget !== approvedCost ||
              project.actualCost !== approvedCost)
          ) {
            await db
              .update(projects)
              .set({
                budget: approvedCost,
                actualCost: approvedCost,
                updatedAt: new Date(),
              })
              .where(eq(projects.id, project.id));
            project.budget = approvedCost;
            project.actualCost = approvedCost;
          }
        }
      }

      // جلب مراحل المشروع
      const phases = input.lightweight
        ? []
        : await db
            .select()
            .from(projectPhases)
            .where(eq(projectPhases.projectId, targetProjectId))
            .orderBy(projectPhases.phaseOrder);

      // جلب ملاحظات التقييم الفني من الطلب المرتبط
      const evaluations =
        input.lightweight || !project.requestId
          ? []
          : await db
              .select({
                id: requestEvaluations.id,
                decision: requestEvaluations.decision,
                justification: requestEvaluations.justification,
                notes: requestEvaluations.notes,
                createdAt: requestEvaluations.createdAt,
                userName: users.name,
              })
              .from(requestEvaluations)
              .leftJoin(users, eq(requestEvaluations.userId, users.id))
              .where(eq(requestEvaluations.requestId, project.requestId!))
              .orderBy(desc(requestEvaluations.createdAt));

      // جلب العقود (من جدول contracts_enhanced)
      const projectContracts = await db
        .select({
          id: contractsEnhanced.id,
          contractNumber: contractsEnhanced.contractNumber,
          contractType: contractsEnhanced.contractType,
          amount: contractsEnhanced.contractAmount,
          status: contractsEnhanced.status,
          startDate: contractsEnhanced.startDate,
          endDate: contractsEnhanced.endDate,
          supplierName: contractsEnhanced.secondPartyName,
          paymentScheduleJson: contractsEnhanced.paymentScheduleJson,
        })
        .from(contractsEnhanced)
        .where(
          or(
            eq(contractsEnhanced.projectId, targetProjectId),
            project.requestId
              ? eq(contractsEnhanced.requestId, project.requestId)
              : sql`1=0`
          )
        );

      // فك ترميز paymentScheduleJson لضمان عدم وجود تسلسل JSON مكرر وتحديد نظام الدفع
      projectContracts.forEach((c: any) => {
        let val = c.paymentScheduleJson;
        while (typeof val === "string") {
          try {
            val = JSON.parse(val);
          } catch {
            break;
          }
        }
        c.paymentScheduleJson = val;
        if (
          val &&
          typeof val === "object" &&
          !Array.isArray(val) &&
          val.paymentSystem
        ) {
          c.paymentSystem = val.paymentSystem;
        }
      });

      const contractIds = projectContracts.map(c => c.id);

      // جلب دفعات العقود مرتبة تصاعدياً
      const allContractPayments =
        contractIds.length > 0
          ? await db
              .select()
              .from(contractPayments)
              .where(inArray(contractPayments.contractId, contractIds))
              .orderBy(contractPayments.phaseOrder)
          : [];

      // طلبات الصندوق مستقلة عن دفعات العقد، حتى إن كانت مقيدة بالمشروع نفسه.
      const projectDisbursements = await db
        .select()
        .from(disbursementRequests)
        .where(
          and(
            isNull(disbursementRequests.fundRestrictionType),
            contractIds.length > 0
              ? or(
                  eq(disbursementRequests.projectId, targetProjectId),
                  inArray(disbursementRequests.contractId, contractIds)
                )
              : eq(disbursementRequests.projectId, targetProjectId)
          )
        )
        .orderBy(desc(disbursementRequests.createdAt));

      // جلب تقارير الإنجاز لهذا المشروع
      const projectProgressReports = await db
        .select()
        .from(progressReports)
        .where(eq(progressReports.projectId, targetProjectId))
        .orderBy(desc(progressReports.createdAt));

      // جلب أوامر الصرف المرتبطة بطلبات الصرف لهذا المشروع
      const disbIds = projectDisbursements.map(d => d.id);
      const projectOrders =
        disbIds.length > 0
          ? await db
              .select()
              .from(disbursementOrders)
              .where(inArray(disbursementOrders.disbursementRequestId, disbIds))
          : [];

      // جلب الدفعات اليدوية
      const manualPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.projectId, targetProjectId))
        .orderBy(desc(payments.createdAt));

      // جلب أوامر التغيير النشطة لتمييز الدفعات المرتبطة بأمر تغيير
      const projectCoRows = await db
        .select({
          id: projectChangeOrders.id,
          orderNumber: projectChangeOrders.orderNumber,
          paymentId: projectChangeOrders.paymentId,
          contractPaymentId: projectChangeOrders.contractPaymentId,
          disbursementRequestId: projectChangeOrders.disbursementRequestId,
        })
        .from(projectChangeOrders)
        .where(
          and(
            eq(projectChangeOrders.projectId, targetProjectId),
            ne(projectChangeOrders.status, "rejected")
          )
        );

      const toLocalDateString = (d: any): string => {
        if (!d)
          return new Intl.DateTimeFormat("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date());
        if (typeof d === "string") {
          const match = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (match) return `${match[1]}-${match[2]}-${match[3]}`;
        }
        const dateObj = new Date(d);
        if (isNaN(dateObj.getTime()))
          return new Intl.DateTimeFormat("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date());
        const year = dateObj.getFullYear();
        const month = String(dateObj.getMonth() + 1).padStart(2, "0");
        const day = String(dateObj.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
      };

      // حساب أقل مرحلة (الدفعة الأولى) لكل عقد
      const minPhaseOrderByContract: Record<number, number> = {};
      allContractPayments.forEach(cp => {
        if (
          minPhaseOrderByContract[cp.contractId] === undefined ||
          cp.phaseOrder < minPhaseOrderByContract[cp.contractId]
        ) {
          minPhaseOrderByContract[cp.contractId] = cp.phaseOrder;
        }
      });

      // توحيد الدفعات
      const unifiedPayments: any[] = [];

      // 1. إضافة دفعات العقود المجدولة
      allContractPayments.forEach(cp => {
        const isAdvance =
          cp.phaseOrder === minPhaseOrderByContract[cp.contractId] ||
          (cp.phaseName &&
            (cp.phaseName.includes("مقدمة") ||
              cp.phaseName.includes("المقدمة")));

        const cleanId = String(cp.id);
        const agreedAmount = parseFloat(String(cp.amount || "0"));

        const disbsForPayment = projectDisbursements.filter(
          d =>
            d.contractPaymentId === cp.id ||
            (isAdvance &&
              (d.paymentType === "advance" || (d as any).isAdvancePayment))
        );
        const disbIdsForPayment = disbsForPayment.map(d => d.id);
        const ordersForPayment = projectOrders.filter(o =>
          disbIdsForPayment.includes(o.disbursementRequestId)
        );
        const executedOrders = ordersForPayment.filter(
          o => o.status === "executed"
        );

        let paidAmount = 0;
        if (executedOrders.length > 0) {
          paidAmount = executedOrders.reduce(
            (sum, o) => sum + parseFloat(String(o.amount || "0")),
            0
          );
        } else if (cp.status === "paid") {
          paidAmount = agreedAmount;
        } else if (disbsForPayment.some(d => d.status === "paid")) {
          paidAmount = disbsForPayment
            .filter(d => d.status === "paid")
            .reduce((sum, d) => sum + parseFloat(String(d.amount || "0")), 0);
        } else if ((cp as any).paidAmount) {
          paidAmount = parseFloat(String((cp as any).paidAmount || "0"));
        }

        const isFullyPaid =
          cp.status === "paid" ||
          (paidAmount >= agreedAmount && agreedAmount > 0);
        const isPartiallyPaid = !isFullyPaid && paidAmount > 0;

        let paymentStatus = "pending";
        let paidAtDate = null;

        if (isFullyPaid) {
          paymentStatus = "paid";
          paidAtDate =
            executedOrders[0]?.executedAt ||
            cp.paidAt ||
            disbsForPayment[0]?.dateMiladi;
        } else if (isPartiallyPaid) {
          paymentStatus = "partially_paid";
          paidAtDate =
            executedOrders[0]?.executedAt ||
            cp.paidAt ||
            disbsForPayment[0]?.dateMiladi;
        } else if (
          ordersForPayment.some(o => o.status === "approved") ||
          disbsForPayment.some(
            d =>
              d.status === "approved" ||
              d.status === "pending" ||
              d.status === "pending_executive"
          ) ||
          (cp as any).status === "due"
        ) {
          paymentStatus = "due";
        } else {
          paymentStatus = "pending";
        }

        const linkedDisb = disbsForPayment[0] || null;
        const linkedOrder = executedOrders[0] || ordersForPayment[0] || null;
        const rawDate =
          linkedOrder?.executedAt ||
          linkedDisb?.dateMiladi ||
          cp.dueDate ||
          cp.createdAt;

        // التحقق مما إذا كان قد تم إنشاء طلب صرف قائم لهذه الدفعة
        const hasDisb = projectDisbursements.some(d => {
          if (d.status === "rejected") return false;
          if (d.contractPaymentId && String(d.contractPaymentId) === cleanId)
            return true;
          if (
            isAdvance &&
            (d.paymentType === "advance" || (d as any).isAdvancePayment)
          )
            return true;
          return false;
        });

        // التحقق مما إذا كان قد تم إنشاء تقرير إنجاز قائم لهذه الدفعة
        const hasReport = projectProgressReports.some(r => {
          if (r.status === "rejected" || r.status === "revoked") return false;
          const ws = r.workSummary || "";
          if (
            ws.includes(`[معرف الدفعة: cp-${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: ${cleanId}]`)
          ) {
            return true;
          }
          const paymentTitle = `تقرير إنجاز - ${cp.phaseName || `الدفعة ${cp.phaseOrder + 1}`}`;
          if (r.title === paymentTitle) return true;
          if (
            cp.phaseName &&
            cp.phaseName.trim() !== "" &&
            r.title.includes(cp.phaseName.trim())
          ) {
            return true;
          }
          return false;
        });

        // استخراج أصناف الدفعة من جدول دفعات العقد paymentScheduleJson أو أمر الصرف
        let paymentItems: any[] = [];
        const parentContract = projectContracts.find(
          c => c.id === cp.contractId
        );
        if (parentContract?.paymentScheduleJson) {
          try {
            const rawSched =
              typeof parentContract.paymentScheduleJson === "string"
                ? JSON.parse(parentContract.paymentScheduleJson)
                : parentContract.paymentScheduleJson;
            const sched = Array.isArray(rawSched)
              ? rawSched
              : rawSched?.schedule || [];
            if (Array.isArray(sched)) {
              const matchedSched = sched.find(
                (s: any, idx: number) =>
                  s.id === `cp-${cp.id}` ||
                  s.id === cp.id ||
                  s.name === cp.phaseName ||
                  idx === cp.phaseOrder
              );
              if (Array.isArray(matchedSched?.items)) {
                paymentItems = matchedSched.items;
              }
            }
          } catch (e) {
            console.error(
              "Error parsing paymentScheduleJson for cp in getById:",
              e
            );
          }
        }

        if (paymentItems.length === 0 && linkedOrder?.itemsJson) {
          try {
            const parsed =
              typeof linkedOrder.itemsJson === "string"
                ? JSON.parse(linkedOrder.itemsJson)
                : linkedOrder.itemsJson;
            if (Array.isArray(parsed)) paymentItems = parsed;
          } catch (e) {}
        }

        const matchedCoCp = projectCoRows.find(
          co => co.contractPaymentId === cp.id
        );

        unifiedPayments.push({
          id: `cp-${cp.id}`,
          paymentNumber: `PLAN-${cp.id}`,
          paymentType: isAdvance ? "advance" : "progress",
          phaseOrder: cp.phaseOrder,
          amount: agreedAmount,
          agreedAmount: agreedAmount,
          paidAmount: paidAmount,
          status: paymentStatus,
          description: cp.phaseName,
          date: toLocalDateString(rawDate),
          paidAt: paidAtDate ? toLocalDateString(paidAtDate) : null,
          source: "contract",
          workDescription: cp.notes,
          completionPercentage:
            cp.completionPercentage !== null &&
            cp.completionPercentage !== undefined
              ? cp.completionPercentage
              : null,
          contractId: cp.contractId,
          hasDisbursementRequest: hasDisb,
          hasProgressReport: hasReport,
          items: paymentItems,
          isChangeOrder: Boolean(matchedCoCp),
          changeOrderId: matchedCoCp?.id ?? null,
          changeOrderNumber: matchedCoCp?.orderNumber ?? null,
        });
      });

      // 2. إضافة الدفعات اليدوية
      manualPayments.forEach(p => {
        const cleanId = String(p.id);
        const agreedAmount = parseFloat(String(p.amount || "0"));

        const disbsForManual = projectDisbursements.filter(
          d => d.paymentId === p.id
        );
        const disbIdsForManual = disbsForManual.map(d => d.id);
        const ordersForManual = projectOrders.filter(o =>
          disbIdsForManual.includes(o.disbursementRequestId)
        );
        const executedOrders = ordersForManual.filter(
          o => o.status === "executed"
        );

        let paidAmount = 0;
        if (executedOrders.length > 0) {
          paidAmount = executedOrders.reduce(
            (sum, o) => sum + parseFloat(String(o.amount || "0")),
            0
          );
        } else if (p.status === "paid") {
          paidAmount = agreedAmount;
        } else if (disbsForManual.some(d => d.status === "paid")) {
          paidAmount = disbsForManual
            .filter(d => d.status === "paid")
            .reduce((sum, d) => sum + parseFloat(String(d.amount || "0")), 0);
        }

        const isFullyPaid =
          p.status === "paid" ||
          (paidAmount >= agreedAmount && agreedAmount > 0);
        const isPartiallyPaid = !isFullyPaid && paidAmount > 0;

        let paymentStatus = "pending";
        let paidAtDate = null;

        if (isFullyPaid) {
          paymentStatus = "paid";
          paidAtDate =
            executedOrders[0]?.executedAt ||
            p.paidAt ||
            disbsForManual[0]?.dateMiladi;
        } else if (isPartiallyPaid) {
          paymentStatus = "partially_paid";
          paidAtDate =
            executedOrders[0]?.executedAt ||
            p.paidAt ||
            disbsForManual[0]?.dateMiladi;
        } else if (
          ordersForManual.some(o => o.status === "approved") ||
          disbsForManual.some(
            d =>
              d.status === "approved" ||
              d.status === "pending" ||
              d.status === "pending_executive"
          ) ||
          (p as any).status === "due"
        ) {
          paymentStatus = "due";
        } else {
          paymentStatus = "pending";
        }

        const linkedDisb = disbsForManual[0] || null;
        const linkedOrder = executedOrders[0] || ordersForManual[0] || null;
        const rawDate =
          linkedOrder?.executedAt || linkedDisb?.dateMiladi || p.createdAt;

        const hasDisb = projectDisbursements.some(d => {
          if (d.status === "rejected") return false;
          if (d.paymentId && String(d.paymentId) === cleanId) return true;
          return false;
        });

        const hasReport = projectProgressReports.some(r => {
          if (r.status === "rejected" || r.status === "revoked") return false;
          const ws = r.workSummary || "";
          if (
            ws.includes(`[معرف الدفعة: manual-${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: ${cleanId}]`)
          ) {
            return true;
          }
          const paymentTitle = `تقرير إنجاز - ${p.description || p.paymentNumber}`;
          if (r.title === paymentTitle) return true;
          if (
            p.description &&
            p.description.trim() !== "" &&
            r.title.includes(p.description.trim())
          ) {
            return true;
          }
          return false;
        });

        let manualItems: any[] = [];
        if (p.contractId) {
          const parentContract = projectContracts.find(
            c => c.id === p.contractId
          );
          if (parentContract?.paymentScheduleJson) {
            try {
              const rawSched =
                typeof parentContract.paymentScheduleJson === "string"
                  ? JSON.parse(parentContract.paymentScheduleJson)
                  : parentContract.paymentScheduleJson;
              const sched = Array.isArray(rawSched)
                ? rawSched
                : rawSched?.schedule || [];
              if (Array.isArray(sched)) {
                const matchedSched = sched.find(
                  (s: any) =>
                    s.id === `manual-${p.id}` ||
                    s.paymentId === p.id ||
                    s.name === p.description
                );
                if (Array.isArray(matchedSched?.items)) {
                  manualItems = matchedSched.items;
                }
              }
            } catch (e) {}
          }
        }

        if (manualItems.length === 0 && linkedOrder?.itemsJson) {
          try {
            const parsed =
              typeof linkedOrder.itemsJson === "string"
                ? JSON.parse(linkedOrder.itemsJson)
                : linkedOrder.itemsJson;
            if (Array.isArray(parsed)) manualItems = parsed;
          } catch (e) {}
        }

        const matchedCoManual = projectCoRows.find(
          co =>
            (p.changeOrderId !== null &&
              p.changeOrderId !== undefined &&
              co.id === p.changeOrderId) ||
            co.paymentId === p.id
        );

        unifiedPayments.push({
          id: `manual-${p.id}`,
          paymentNumber: p.paymentNumber,
          amount: agreedAmount,
          agreedAmount: agreedAmount,
          paidAmount: paidAmount,
          status: paymentStatus,
          description: p.description || linkedDisb?.title,
          date: toLocalDateString(rawDate),
          paidAt: paidAtDate ? toLocalDateString(paidAtDate) : null,
          source: "manual",
          workDescription: linkedDisb?.description || p.description,
          completionPercentage:
            p.completionPercentage !== null &&
            p.completionPercentage !== undefined
              ? p.completionPercentage
              : null,
          hasDisbursementRequest: hasDisb,
          hasProgressReport: hasReport,
          items: manualItems,
          isChangeOrder: Boolean(matchedCoManual),
          changeOrderId: matchedCoManual?.id ?? null,
          changeOrderNumber: matchedCoManual?.orderNumber ?? null,
        });
      });

      // 3. إضافة طلبات الصرف والمستخلصات المرفوعة مباشرة (غير المرتبطة بـ contractPayment أو payment)
      const unlinkedDisbs = projectDisbursements.filter(
        d =>
          d.status !== "rejected" &&
          !allContractPayments.some(cp => cp.id === d.contractPaymentId) &&
          !manualPayments.some(mp => mp.id === d.paymentId)
      );

      unlinkedDisbs.forEach(d => {
        const cleanId = String(d.id);
        const agreedAmount = parseFloat(String(d.amount || "0"));

        const ordersForDisb = projectOrders.filter(
          o => o.disbursementRequestId === d.id
        );
        const executedOrders = ordersForDisb.filter(
          o => o.status === "executed"
        );

        let paidAmount = 0;
        if (executedOrders.length > 0) {
          paidAmount = executedOrders.reduce(
            (sum, o) => sum + parseFloat(String(o.amount || "0")),
            0
          );
        } else if (d.status === "paid") {
          paidAmount = agreedAmount;
        }

        const isFullyPaid =
          d.status === "paid" ||
          (paidAmount >= agreedAmount && agreedAmount > 0);
        const isPartiallyPaid = !isFullyPaid && paidAmount > 0;

        let paymentStatus = "pending";
        let paidAtDate = null;

        if (isFullyPaid) {
          paymentStatus = "paid";
          paidAtDate =
            executedOrders[0]?.executedAt || d.dateMiladi || d.createdAt;
        } else if (isPartiallyPaid) {
          paymentStatus = "partially_paid";
          paidAtDate =
            executedOrders[0]?.executedAt || d.dateMiladi || d.createdAt;
        } else if (
          ordersForDisb.some(o => o.status === "approved") ||
          d.status === "approved" ||
          d.status === "pending" ||
          d.status === "pending_executive"
        ) {
          paymentStatus = "due";
        } else {
          paymentStatus = d.status || "pending";
        }

        const rawDate =
          executedOrders[0]?.executedAt || d.dateMiladi || d.createdAt;

        const hasReport = projectProgressReports.some(r => {
          if (r.status === "rejected" || r.status === "revoked") return false;
          const ws = r.workSummary || "";
          if (
            ws.includes(`[معرف المستخلص: disb-${cleanId}]`) ||
            ws.includes(`[معرف المستخلص: ${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: disb-${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: ${cleanId}]`)
          ) {
            return true;
          }
          const expectedTitle = `تقرير إنجاز - ${d.title || d.requestNumber}`;
          return r.title === expectedTitle;
        });

        const isProgressDisb = Boolean(
          d.title?.startsWith("طلب صرف") ||
            d.description?.includes("تقرير إنجاز") ||
            d.description?.includes("[معرف المستخلص:") ||
            d.description?.includes("[معرف الدفعة:")
        );

        const linkedDisbReqs = projectDisbursements.filter(
          other =>
            other.id !== d.id &&
            (other.description?.includes(`[معرف المستخلص: disb-${cleanId}]`) ||
              other.description?.includes(`[معرف المستخلص: ${cleanId}]`) ||
              other.description?.includes(`[معرف الدفعة: disb-${cleanId}]`) ||
              other.description?.includes(`[معرف الدفعة: ${cleanId}]`))
        );
        const hasLinkedDisbursement = linkedDisbReqs.length > 0;

        let effectiveAgreedAmount = agreedAmount;
        if (effectiveAgreedAmount === 0 && hasLinkedDisbursement) {
          effectiveAgreedAmount = parseFloat(
            String(linkedDisbReqs[0].amount || "0")
          );
        }

        const matchedCoDisb = projectCoRows.find(
          co => co.disbursementRequestId === d.id
        );

        unifiedPayments.push({
          id: `disb-${d.id}`,
          paymentNumber: d.requestNumber,
          paymentType: d.paymentType || "progress",
          amount: effectiveAgreedAmount,
          agreedAmount: effectiveAgreedAmount,
          paidAmount: paidAmount,
          status: paymentStatus,
          description: d.title || d.description || `مستخلص ${d.requestNumber}`,
          date: toLocalDateString(rawDate),
          paidAt: paidAtDate ? toLocalDateString(paidAtDate) : null,
          source: isProgressDisb ? "disbursement" : "milestone",
          workDescription: (d as any).workDescription || d.description,
          completionPercentage:
            d.completionPercentage !== null &&
            d.completionPercentage !== undefined
              ? d.completionPercentage
              : null,
          contractId: d.contractId || undefined,
          hasDisbursementRequest: isProgressDisb || hasLinkedDisbursement,
          hasProgressReport: hasReport,
          items: [],
          isChangeOrder: Boolean(matchedCoDisb),
          changeOrderId: matchedCoDisb?.id ?? null,
          changeOrderNumber: matchedCoDisb?.orderNumber ?? null,
        });
      });

      // فرز كافة الدفعات زمنياً تصاعدياً حسب التاريخ
      unifiedPayments.sort((a, b) => {
        const dateA = a.paidAt || a.date || "";
        const dateB = b.paidAt || b.date || "";
        const cmp = dateA.localeCompare(dateB);
        if (cmp !== 0) return cmp;
        return (a.phaseOrder ?? 999) - (b.phaseOrder ?? 999);
      });

      // جلب جداول الكميات
      const boq = await db
        .select()
        .from(quantitySchedules)
        .where(eq(quantitySchedules.projectId, targetProjectId));

      // جلب عروض الأسعار
      const projectQuotations = await db
        .select({
          id: quotations.id,
          quotationNumber: quotations.quotationNumber,
          totalAmount: quotations.totalAmount,
          status: quotations.status,
          validUntil: quotations.validUntil,
          supplierName: suppliers.name,
          createdAt: quotations.createdAt,
        })
        .from(quotations)
        .leftJoin(suppliers, eq(quotations.supplierId, suppliers.id))
        .where(eq(quotations.projectId, targetProjectId));

      // جلب المساجد المشمولة في حالة المشاريع المباشرة لعدة مساجد
      const linkedMosques = await db
        .select({
          id: projectMosques.id,
          mosqueId: projectMosques.mosqueId,
          allocatedBudget: projectMosques.allocatedBudget,
          notes: projectMosques.notes,
          mosqueName: mosques.name,
          mosqueCity: mosques.city,
          mosqueDistrict: mosques.district,
          imamName: mosques.imamName,
          imamPhone: mosques.imamPhone,
        })
        .from(projectMosques)
        .leftJoin(mosques, eq(projectMosques.mosqueId, mosques.id))
        .where(eq(projectMosques.projectId, targetProjectId));

      // تحليل programData للطلب
      let parsedProgramData: any = null;
      if (request?.programData) {
        if (typeof request.programData === "string") {
          try {
            parsedProgramData = JSON.parse(request.programData);
          } catch {
            parsedProgramData = null;
          }
        } else if (typeof request.programData === "object") {
          parsedProgramData = request.programData;
        }
      }

      // فحص هل تم التعاقد مع أي مورد في مشاريع سدانة
      // في سدانة: إذا لم يتم التعاقد مع أي مورد (تم اختيار أوامر شراء أو خطابات مسؤولية أو لا توجد عقود)، تختفي تبويبات العقود والدفعات
      let hasSedanaContract = true;
      const isSedanaProject =
        project.programType === "sedana" || request?.programType === "sedana";
      if (isSedanaProject) {
        if (projectContracts.length > 0) {
          hasSedanaContract = true;
        } else {
          const sedanaProc = parsedProgramData?.sedanaProcurement;
          if (sedanaProc) {
            const suppliersAlloc = sedanaProc.suppliersAllocation || {};
            const itemsAlloc = sedanaProc.itemsAllocation || {};
            const hasContractInSuppliers = Object.values(suppliersAlloc).some(
              (m: any) => m === "contract"
            );
            const hasContractInItems = Object.values(itemsAlloc).some(
              (m: any) => m === "contract"
            );
            const hasAnyAlloc =
              Object.keys(suppliersAlloc).length > 0 ||
              Object.keys(itemsAlloc).length > 0;
            const hasOtherProc =
              (sedanaProc.purchaseOrders?.length || 0) > 0 ||
              (sedanaProc.csrLetters?.length || 0) > 0;

            if (hasAnyAlloc || hasOtherProc) {
              hasSedanaContract = Boolean(
                hasContractInSuppliers || hasContractInItems
              );
            } else {
              hasSedanaContract = false;
            }
          } else {
            hasSedanaContract = false;
          }
        }
      }

      // مزامنة projectId في جدول الكميات إذا وجد طلب مرتبط وكان projectId شاغراً
      if (project.requestId) {
        await db
          .update(quantitySchedules)
          .set({ projectId: targetProjectId })
          .where(
            and(
              eq(quantitySchedules.requestId, project.requestId),
              isNull(quantitySchedules.projectId)
            )
          );
      }

      // حساب إجمالي جدول الكميات وعكسه على ميزانية المشروع
      const [boqSumRow] = await db
        .select({
          total: sql<string>`COALESCE(SUM(CAST(${quantitySchedules.totalPrice} AS DECIMAL(15,2))), 0)`,
        })
        .from(quantitySchedules)
        .where(
          project.requestId
            ? or(
                eq(quantitySchedules.projectId, targetProjectId),
                eq(quantitySchedules.requestId, project.requestId)
              )
            : eq(quantitySchedules.projectId, targetProjectId)
        );

      const boqTotal = boqSumRow?.total ? parseFloat(boqSumRow.total) : 0;
      if (
        boqTotal > 0 &&
        (!project.budget || parseFloat(project.budget) === 0 || isSedanaProject)
      ) {
        project.budget = boqTotal.toString();
        await db
          .update(projects)
          .set({ budget: boqTotal.toString() })
          .where(eq(projects.id, targetProjectId));
      }

      // فحص طرق التأمين المتبعة (أوامر الشراء والمسؤولية المجتمعية)
      let hasPurchaseOrderMethod = false;
      let hasCsrLetterMethod = false;
      let purchaseOrdersList: any[] = [];
      let csrLettersList: any[] = [];

      const sedanaProc = parsedProgramData?.sedanaProcurement;
      if (sedanaProc) {
        const suppliersAlloc = sedanaProc.suppliersAllocation || {};
        const itemsAlloc = sedanaProc.itemsAllocation || {};

        const hasAllocatedPoSupplier = Object.values(suppliersAlloc).some(
          (m: any) => m === "purchase_order" || m?.method === "purchase_order"
        );
        const hasAllocatedPoItem = Object.values(itemsAlloc).some(
          (m: any) => m === "purchase_order"
        );
        const hasAllocatedCsrSupplier = Object.values(suppliersAlloc).some(
          (m: any) => m === "csr_letter" || m?.method === "csr_letter"
        );
        const hasAllocatedCsrItem = Object.values(itemsAlloc).some(
          (m: any) => m === "csr_letter"
        );

        hasPurchaseOrderMethod =
          hasAllocatedPoSupplier ||
          hasAllocatedPoItem ||
          (Array.isArray(sedanaProc.purchaseOrders) &&
            sedanaProc.purchaseOrders.length > 0) ||
          Boolean(sedanaProc.activePurchaseOrder?.items?.length);

        hasCsrLetterMethod =
          hasAllocatedCsrSupplier ||
          hasAllocatedCsrItem ||
          (Array.isArray(sedanaProc.csrLetters) &&
            sedanaProc.csrLetters.length > 0) ||
          Boolean(sedanaProc.activeCsrLetter?.items?.length);

        if (Array.isArray(sedanaProc.purchaseOrders)) {
          purchaseOrdersList = sedanaProc.purchaseOrders.filter(
            (p: any) => p && Array.isArray(p.items) && p.items.length > 0
          );
        }
        if (
          sedanaProc.activePurchaseOrder &&
          Array.isArray(sedanaProc.activePurchaseOrder.items) &&
          sedanaProc.activePurchaseOrder.items.length > 0 &&
          !purchaseOrdersList.some(
            (p: any) =>
              p.orderNumber === sedanaProc.activePurchaseOrder.orderNumber
          )
        ) {
          purchaseOrdersList.push(sedanaProc.activePurchaseOrder);
        }

        if (Array.isArray(sedanaProc.csrLetters)) {
          csrLettersList = sedanaProc.csrLetters.filter(
            (c: any) => c && Array.isArray(c.items) && c.items.length > 0
          );
        }
        if (
          sedanaProc.activeCsrLetter &&
          Array.isArray(sedanaProc.activeCsrLetter.items) &&
          sedanaProc.activeCsrLetter.items.length > 0 &&
          !csrLettersList.some(
            (c: any) =>
              c.letterNumber === sedanaProc.activeCsrLetter.letterNumber
          )
        ) {
          csrLettersList.push(sedanaProc.activeCsrLetter);
        }
      }

      const isRequestClosed = Boolean(
        request &&
          (request.currentStage === "closed" ||
            request.status === "completed" ||
            request.closureStatus === "confirmed")
      );

      return {
        ...project,
        isRequestClosed,
        request: request
          ? {
              ...request,
              programData: parsedProgramData,
            }
          : null,
        hasSedanaContract,
        hasPurchaseOrderMethod,
        hasCsrLetterMethod,
        purchaseOrders: purchaseOrdersList,
        csrLetters: csrLettersList,
        phases,
        evaluations,
        contracts: input.lightweight ? [] : projectContracts,
        payments: unifiedPayments,
        boq,
        quotations: projectQuotations,
        linkedMosques,
      };
    }),

  // إنشاء مشروع من طلب معتمد
  createFromRequest: protectedProcedure
    .input(
      z.object({
        requestId: z.number(),
        name: z.string().min(1),
        description: z.string().optional(),
        budget: z.number().optional(),
        managerId: z.number().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      // التحقق من وجود الطلب
      const [request] = await db
        .select()
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, input.requestId));

      if (!request) {
        throw new TRPCError({ code: "NOT_FOUND", message: "الطلب غير موجود" });
      }

      // التحقق من عدم وجود مشروع مرتبط بالطلب
      const [existingProject] = await db
        .select()
        .from(projects)
        .where(eq(projects.requestId, input.requestId));

      if (existingProject) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "يوجد مشروع مرتبط بهذا الطلب بالفعل",
        });
      }

      const projectNumber = await generateProjectNumber(db);

      const [newProject] = await db.insert(projects).values({
        projectNumber,
        requestId: input.requestId,
        name: input.name,
        description: input.description,
        budget: input.budget?.toString(),
        managerId: input.managerId,
        status: "planning",
        completionPercentage: 17, // 1/6 تقريبا
      });

      // إنشاء المراحل الافتراضية
      const defaultPhases = [
        { phaseName: "المرحلة الأولى : الإنشاء والتخطيط", phaseOrder: 1 },
        { phaseName: "المرحلة الثانية : إعداد جدول الكميات", phaseOrder: 2 },
        {
          phaseName: "المرحلة الثالثة : اعتماد عرض السعر المناسب",
          phaseOrder: 3,
        },
        { phaseName: "المرحلة الرابعة : التعاقد", phaseOrder: 4 },
        { phaseName: "المرحلة الخامسة : صرف المدفوعات", phaseOrder: 5 },
        { phaseName: "المرحلة السادسة : المراجعة والإغلاق", phaseOrder: 6 },
      ];

      for (const phase of defaultPhases) {
        await db.insert(projectPhases).values({
          projectId: newProject.insertId,
          phaseName: phase.phaseName,
          phaseOrder: phase.phaseOrder,
          completionPercentage: phase.phaseOrder === 1 ? 100 : 0,
          status:
            phase.phaseOrder === 1
              ? "completed"
              : phase.phaseOrder === 2
                ? "in_progress"
                : "pending",
        });
      }

      // تحديث حالة الطلب
      await db
        .update(mosqueRequests)
        .set({ status: "in_progress", currentStage: "execution" })
        .where(eq(mosqueRequests.id, input.requestId));

      // إرسال إشعار لمدير المشروع إذا تم تعيينه عند الإنشاء
      if (input.managerId) {
        try {
          await notifyProjectManagerAssigned(
            newProject.insertId,
            projectNumber,
            input.name,
            input.managerId
          );
        } catch (error) {
          console.error(
            "Failed to send project manager assignment notification on create:",
            error
          );
        }
      }

      return {
        projectId: newProject.insertId,
        projectNumber,
      };
    }),

  // تحديث مشروع
  update: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        name: z.string().optional(),
        description: z.string().optional(),
        status: z
          .enum([
            "planning",
            "in_progress",
            "on_hold",
            "completed",
            "cancelled",
          ])
          .optional(),
        budget: z.number().optional(),
        actualCost: z.number().optional(),
        completionPercentage: z.number().min(0).max(100).optional(),
        managerId: z.number().optional(),
        startDate: z.date().optional(),
        endDate: z.date().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      if (!projectAccess(await calculateUserPermissions(ctx.user.id)).canViewDetails) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      const { id, ...updateData } = input;

      // جلب مدير المشروع الحالي واسم المشروع وتفاصيله قبل التحديث
      const [oldProject] = await db
        .select({
          managerId: projects.managerId,
          name: projects.name,
          projectNumber: projects.projectNumber,
        })
        .from(projects)
        .where(eq(projects.id, id))
        .limit(1);

      if (input.managerId !== undefined && input.managerId !== oldProject?.managerId) {
        await requireEligibleProjectManager(db, input.managerId);
      }

      const updateValues: any = {};
      if (updateData.name) updateValues.name = updateData.name;
      if (updateData.description)
        updateValues.description = updateData.description;
      if (updateData.status) updateValues.status = updateData.status;
      if (updateData.budget !== undefined)
        updateValues.budget = updateData.budget.toString();
      if (updateData.actualCost !== undefined)
        updateValues.actualCost = updateData.actualCost.toString();
      if (updateData.completionPercentage !== undefined)
        updateValues.completionPercentage = updateData.completionPercentage;
      if (updateData.managerId) updateValues.managerId = updateData.managerId;
      if (updateData.startDate) updateValues.startDate = updateData.startDate;
      if (updateData.endDate) updateValues.endDate = updateData.endDate;

      await updateProjectAndSettleSurplus(db, id, updateValues, ctx.user.id);

      // إرسال إشعار لمدير المشروع إذا تم تعيين مدير جديد ومختلف عن السابق
      if (
        updateData.managerId &&
        oldProject &&
        oldProject.managerId !== updateData.managerId
      ) {
        try {
          await notifyProjectManagerAssigned(
            id,
            oldProject.projectNumber,
            oldProject.name,
            updateData.managerId
          );
        } catch (error) {
          console.error(
            "Failed to send project manager assignment notification:",
            error
          );
        }
      }

      return { success: true };
    }),

  // ==================== جداول الكميات (BOQ) ====================

  // إضافة بنود متعددة في جدول الكميات دفعة واحدة
  bulkAddBOQItems: protectedProcedure
    .input(
      z.object({
        requestId: z.number().optional(),
        projectId: z.number().optional(),
        mosqueId: z.number().optional(),
        items: z.array(
          z.object({
            itemName: z.string().min(1),
            itemDescription: z.string().optional(),
            unit: z.string().min(1),
            quantity: z.number().positive(),
            unitPrice: z.number().optional(),
            category: z.string().optional(),
            mosqueId: z.number().optional(),
          })
        ),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const isAuthorizedRole = ["super_admin", "system_admin"].includes(
        ctx.user.role
      );
      const hasPermission =
        (await checkPermission(ctx.user.id, "boq.import")) ||
        (await checkPermission(ctx.user.id, "boq"));
      if (!isAuthorizedRole && !hasPermission) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لاستيراد بنود جدول الكميات",
        });
      }

      // البحث عن مشروع مرتبط بالطلب (إن وُجد)
      let projectId: number | null = input.projectId || null;
      if (!projectId && input.requestId) {
        const [existingProject] = await db
          .select()
          .from(projects)
          .where(eq(projects.requestId, input.requestId))
          .limit(1);

        if (existingProject) {
          projectId = existingProject.id;
        }
      }

      // التحقق من عدم اعتماد أي عرض سعر
      const targetReqId =
        input.requestId ||
        (projectId
          ? (
              await db
                .select({ requestId: projects.requestId })
                .from(projects)
                .where(eq(projects.id, projectId))
                .limit(1)
            )[0]?.requestId
          : null);
      const [acceptedQuotation] = await db
        .select({ id: quotations.id })
        .from(quotations)
        .where(
          and(
            or(
              input.requestId
                ? eq(quotations.requestId, input.requestId)
                : undefined,
              projectId ? eq(quotations.projectId, projectId) : undefined,
              targetReqId ? eq(quotations.requestId, targetReqId) : undefined
            ),
            inArray(quotations.status, ["accepted", "approved"])
          )
        )
        .limit(1);

      if (acceptedQuotation) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن استيراد بنود إلى جدول الكميات بعد اعتماد عرض السعر",
        });
      }

      if (targetReqId) {
        const [req] = await db
          .select({
            currentStage: mosqueRequests.currentStage,
            selectedQuotationId: mosqueRequests.selectedQuotationId,
          })
          .from(mosqueRequests)
          .where(eq(mosqueRequests.id, targetReqId))
          .limit(1);
        if (
          req &&
          (req.selectedQuotationId ||
            ["contracting", "execution", "handover", "closed"].includes(
              req.currentStage
            ))
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "لا يمكن استيراد بنود إلى جدول الكميات بعد اعتماد عرض السعر والانتقال للمراحل التالية",
          });
        }
      }

      if (input.items.length === 0) return { success: true, count: 0 };

      // تحضير القيم للإدخال
      const valuesToInsert = input.items.map(item => {
        const totalPrice = item.unitPrice
          ? item.quantity * item.unitPrice
          : null;
        return {
          projectId: projectId,
          requestId: input.requestId || null,
          mosqueId: item.mosqueId || input.mosqueId || null,
          itemName: item.itemName,
          itemDescription: item.itemDescription,
          unit: item.unit,
          quantity: item.quantity.toString(),
          unitPrice: item.unitPrice?.toString(),
          totalPrice: totalPrice?.toString(),
          category: item.category || "other",
        };
      });

      for (const itemValue of valuesToInsert) {
        const pid = itemValue.projectId ?? null;
        const mid = itemValue.mosqueId ?? null;
        const uPrice = itemValue.unitPrice ?? null;
        const tPrice = itemValue.totalPrice ?? null;
        const desc = itemValue.itemDescription || null;
        const rId = itemValue.requestId ?? null;
        await db.execute(sql`
          INSERT INTO quantity_schedules 
          (requestId, projectId, mosqueId, itemName, itemDescription, unit, quantity, unitPrice, totalPrice, category) 
          VALUES 
          (${rId}, ${pid}, ${mid}, ${itemValue.itemName}, ${desc}, ${itemValue.unit}, ${itemValue.quantity}, ${uPrice}, ${tPrice}, ${itemValue.category})
        `);
      }

      return { success: true, count: valuesToInsert.length, projectId };
    }),

  // إضافة بند في جدول الكميات
  addBOQItem: protectedProcedure
    .input(
      z.object({
        permissionScope: z.enum(["boq", "quotations"]).default("boq"),
        projectId: z.number().optional(),
        requestId: z.number().optional(),
        mosqueId: z.number().optional(),
        boqCode: z.string().optional(),
        boqName: z.string().optional(),
        itemName: z.string().min(1),
        itemDescription: z.string().optional(),
        unit: z.string().min(1),
        quantity: z.number().positive(),
        unitPrice: z.number().optional(),
        category: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      if (input.permissionScope === "quotations") {
        await requireQuotationAccess(
          db,
          ctx.user.id,
          input,
          "boq_add",
          "boq_add"
        );
      } else if (!(await checkPermission(ctx.user.id, "boq.add"))) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية إضافة بنود جدول الكميات",
        });
      }

      // البحث عن مشروع مرتبط بالطلب (إن وُجد)
      let projectId = input.projectId || null;

      if (!projectId && input.requestId) {
        const [existingProject] = await db
          .select()
          .from(projects)
          .where(eq(projects.requestId, input.requestId))
          .limit(1);

        if (existingProject) {
          projectId = existingProject.id;
        }
      }

      // التحقق من عدم اعتماد أي عرض سعر
      const targetReqId =
        input.requestId ||
        (projectId
          ? (
              await db
                .select({ requestId: projects.requestId })
                .from(projects)
                .where(eq(projects.id, projectId))
                .limit(1)
            )[0]?.requestId
          : null);
      const [acceptedQuotation] = await db
        .select({ id: quotations.id })
        .from(quotations)
        .where(
          and(
            or(
              input.requestId
                ? eq(quotations.requestId, input.requestId)
                : undefined,
              projectId ? eq(quotations.projectId, projectId) : undefined,
              targetReqId ? eq(quotations.requestId, targetReqId) : undefined
            ),
            inArray(quotations.status, ["accepted", "approved"])
          )
        )
        .limit(1);

      if (acceptedQuotation) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن إضافة بند إلى جدول الكميات بعد اعتماد عرض السعر",
        });
      }

      if (targetReqId) {
        const [req] = await db
          .select({
            currentStage: mosqueRequests.currentStage,
            selectedQuotationId: mosqueRequests.selectedQuotationId,
          })
          .from(mosqueRequests)
          .where(eq(mosqueRequests.id, targetReqId))
          .limit(1);
        if (
          req &&
          (req.selectedQuotationId ||
            ["contracting", "execution", "handover", "closed"].includes(
              req.currentStage
            ))
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "لا يمكن إضافة بند إلى جدول الكميات بعد اعتماد عرض السعر والانتقال للمراحل التالية",
          });
        }
      }

      const totalPrice = input.unitPrice
        ? input.quantity * input.unitPrice
        : null;

      const [item] = await db.insert(quantitySchedules).values({
        projectId: projectId,
        requestId: input.requestId || null,
        mosqueId: input.mosqueId || null,
        boqCode: input.boqCode,
        boqName: input.boqName,
        itemName: input.itemName,
        itemDescription: input.itemDescription,
        unit: input.unit,
        quantity: input.quantity.toString(),
        unitPrice: input.unitPrice?.toString(),
        totalPrice: totalPrice?.toString(),
        category: input.category,
      });

      return { id: item.insertId, projectId };
    }),

  // تحديث بند في جدول الكميات
  updateBOQItem: protectedProcedure
    .input(
      z.object({
        permissionScope: z.enum(["boq", "quotations"]).default("boq"),
        id: z.number().int().positive(),
        requestId: z.number().int().positive().optional(),
        mosqueId: z.number().optional().nullable(),
        itemName: z.string().optional(),
        itemDescription: z.string().optional(),
        unit: z.string().trim().min(1).max(QUOTATION_UNIT_MAX_LENGTH).optional(),
        quantity: z.number().positive().optional(),
        unitPrice: z.number().optional(),
        category: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { id, requestId, permissionScope, ...updateData } = input;
      const itemScope = and(eq(quantitySchedules.id, id), requestId === undefined ? undefined : eq(quantitySchedules.requestId, requestId));

      // جلب البند الحالي لحساب السعر الإجمالي
      const [currentItem] = await db
        .select()
        .from(quantitySchedules)
        .where(eq(quantitySchedules.id, id));

      if (!currentItem || (requestId !== undefined && currentItem.requestId !== requestId)) {
        throw new TRPCError({ code: "NOT_FOUND", message: "البند غير موجود" });
      }

      const isChangeOrderItem = Boolean(
        currentItem.isChangeOrder || currentItem.changeOrderId
      );
      if (isChangeOrderItem) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن تعديل بند أمر التغيير بعد إضافته",
        });
      }

      if (permissionScope === "quotations") {
        await requireQuotationAccess(
          db,
          ctx.user.id,
          currentItem,
          "boq_edit",
          "boq_edit"
        );
      } else if (
        !(await checkPermission(ctx.user.id, "boq.edit")) &&
        !(
          isChangeOrderItem &&
          ((await checkPermission(ctx.user.id, "projects.view_details")) ||
            (await checkPermission(ctx.user.id, "boq.add")))
        )
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية تعديل جدول الكميات",
        });
      }

      // التحقق من عدم اعتماد أي عرض سعر لهذا الطلب أو المشروع (يُسمح بتعديل وتسعير بنود أوامر التغيير)
      const reqId =
        currentItem.requestId ||
        (currentItem.projectId
          ? (
              await db
                .select({ requestId: projects.requestId })
                .from(projects)
                .where(eq(projects.id, currentItem.projectId))
                .limit(1)
            )[0]?.requestId
          : null);
      const projId =
        currentItem.projectId ||
        (currentItem.requestId
          ? (
              await db
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.requestId, currentItem.requestId))
                .limit(1)
            )[0]?.id
          : null);

      if (!isChangeOrderItem) {
        const [acceptedQuotation] = await db
          .select({ id: quotations.id })
          .from(quotations)
          .where(
            and(
              or(
                reqId ? eq(quotations.requestId, reqId) : undefined,
                projId ? eq(quotations.projectId, projId) : undefined,
                currentItem.requestId
                  ? eq(quotations.requestId, currentItem.requestId)
                  : undefined,
                currentItem.projectId
                  ? eq(quotations.projectId, currentItem.projectId)
                  : undefined
              ),
              inArray(quotations.status, ["accepted", "approved"])
            )
          )
          .limit(1);

        if (acceptedQuotation) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن تعديل جدول الكميات بعد اعتماد عرض السعر",
          });
        }

        if (reqId) {
          const [req] = await db
            .select({
              currentStage: mosqueRequests.currentStage,
              selectedQuotationId: mosqueRequests.selectedQuotationId,
            })
            .from(mosqueRequests)
            .where(eq(mosqueRequests.id, reqId))
            .limit(1);
          if (
            req &&
            (req.selectedQuotationId ||
              ["contracting", "execution", "handover", "closed"].includes(
                req.currentStage
              ))
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "لا يمكن تعديل جدول الكميات بعد اعتماد عرض السعر والانتقال للمراحل التالية",
            });
          }
        }
      }

      const quantity = updateData.quantity ?? parseFloat(currentItem.quantity);
      const unitPrice =
        updateData.unitPrice ??
        (currentItem.unitPrice ? parseFloat(currentItem.unitPrice) : null);
      const totalPrice = unitPrice !== null ? quantity * unitPrice : null;

      const updateValues: any = {};
      if (updateData.mosqueId !== undefined)
        updateValues.mosqueId = updateData.mosqueId;
      if (updateData.itemName) updateValues.itemName = updateData.itemName;
      if (updateData.itemDescription !== undefined)
        updateValues.itemDescription = updateData.itemDescription;
      if (updateData.unit) updateValues.unit = updateData.unit;
      if (updateData.quantity)
        updateValues.quantity = updateData.quantity.toString();
      if (updateData.unitPrice !== undefined)
        updateValues.unitPrice = updateData.unitPrice?.toString();
      const changesOnlyUnit = updateData.unit !== undefined && Object.keys(updateData).length === 1;
      if (!changesOnlyUnit && totalPrice !== null) updateValues.totalPrice = totalPrice.toString();
      if (updateData.category) updateValues.category = updateData.category;

      if (updateData.quantity !== undefined || (updateData.unit && updateData.unit !== currentItem.unit)) {
        await db.transaction(async tx => {
          const [item] = await tx.select().from(quantitySchedules).where(itemScope).for("update");
          if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "البند غير موجود" });
          const quantity = updateData.unit && updateData.unit !== item.unit ? "0" : updateValues.quantity ?? item.quantity;
          await validateBoqAllocationTotals(tx, [{ ...item, quantity }], item);
          await tx.update(quantitySchedules).set(updateValues).where(itemScope);
        });
      } else {
        await db.update(quantitySchedules).set(updateValues).where(itemScope);
      }

      // إذا كان البند مرتبطاً بأمر تغيير، تتم مزامنة قيمة أمر التغيير واعتماده تلقائياً عند تسعير البند
      if (currentItem.changeOrderId) {
        const [changeOrder] = await db
          .select()
          .from(projectChangeOrders)
          .where(eq(projectChangeOrders.id, currentItem.changeOrderId))
          .limit(1);

        if (changeOrder) {
          const coItems = await db
            .select()
            .from(quantitySchedules)
            .where(
              eq(quantitySchedules.changeOrderId, currentItem.changeOrderId)
            );

          const priced = priceChangeOrderItems(
            coItems.map(row => ({
              name: row.itemName,
              description: row.itemDescription || undefined,
              unit: row.unit,
              quantity: Math.max(0.001, Number(row.quantity || 1)),
              unitPrice: Math.max(0, Number(row.unitPrice || 0)),
              category: row.category || undefined,
              mosqueId: row.mosqueId || undefined,
            }))
          );

          const percentage = changeOrderPercentage(
            priced.total,
            Number(changeOrder.originalProjectCost || 0)
          );

          await db
            .update(projectChangeOrders)
            .set({
              itemsJson: JSON.stringify(priced.items),
              amount: priced.total.toFixed(2),
              percentage: percentage.toFixed(6),
              status:
                priced.total > 0 && changeOrder.status === "pending_boq"
                  ? "boq_approved"
                  : changeOrder.status,
              boqApprovedAt:
                priced.total > 0 && !changeOrder.boqApprovedAt
                  ? new Date()
                  : changeOrder.boqApprovedAt,
              boqApprovedBy:
                priced.total > 0 && !changeOrder.boqApprovedBy
                  ? ctx.user.id
                  : changeOrder.boqApprovedBy,
            })
            .where(eq(projectChangeOrders.id, currentItem.changeOrderId));
        }
      }

      return { success: true };
    }),

  // حذف بند من جدول الكميات
  deleteBOQItem: protectedProcedure
    .input(
      z.object({
        permissionScope: z.enum(["boq", "quotations"]).default("boq"),
        id: z.number(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const [currentItem] = await db
        .select()
        .from(quantitySchedules)
        .where(eq(quantitySchedules.id, input.id));

      if (!currentItem) {
        throw new TRPCError({ code: "NOT_FOUND", message: "البند غير موجود" });
      }

      if (input.permissionScope === "quotations") {
        await requireQuotationAccess(
          db,
          ctx.user.id,
          currentItem,
          "boq_delete",
          "boq_delete"
        );
      } else if (!(await checkPermission(ctx.user.id, "boq.delete"))) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية تعديل جدول الكميات",
        });
      }

      const isChangeOrderItem = Boolean(
        currentItem.isChangeOrder || currentItem.changeOrderId
      );
      if (isChangeOrderItem) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "لا يمكن تعديل بند أمر التغيير بعد إضافته",
        });
      }

      // التحقق من عدم اعتماد أي عرض سعر لهذا الطلب أو المشروع
      const reqId =
        currentItem.requestId ||
        (currentItem.projectId
          ? (
              await db
                .select({ requestId: projects.requestId })
                .from(projects)
                .where(eq(projects.id, currentItem.projectId))
                .limit(1)
            )[0]?.requestId
          : null);
      const projId =
        currentItem.projectId ||
        (currentItem.requestId
          ? (
              await db
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.requestId, currentItem.requestId))
                .limit(1)
            )[0]?.id
          : null);

      if (!isChangeOrderItem) {
        const [acceptedQuotation] = await db
          .select({ id: quotations.id })
          .from(quotations)
          .where(
            and(
              or(
                reqId ? eq(quotations.requestId, reqId) : undefined,
                projId ? eq(quotations.projectId, projId) : undefined,
                currentItem.requestId
                  ? eq(quotations.requestId, currentItem.requestId)
                  : undefined,
                currentItem.projectId
                  ? eq(quotations.projectId, currentItem.projectId)
                  : undefined
              ),
              inArray(quotations.status, ["accepted", "approved"])
            )
          )
          .limit(1);

        if (acceptedQuotation) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن حذف بند من جدول الكميات بعد اعتماد عرض السعر",
          });
        }

        if (reqId) {
          const [req] = await db
            .select({
              currentStage: mosqueRequests.currentStage,
              selectedQuotationId: mosqueRequests.selectedQuotationId,
            })
            .from(mosqueRequests)
            .where(eq(mosqueRequests.id, reqId))
            .limit(1);
          if (
            req &&
            (req.selectedQuotationId ||
              ["contracting", "execution", "handover", "closed"].includes(
                req.currentStage
              ))
          ) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "لا يمكن حذف بند من جدول الكميات بعد اعتماد عرض السعر والانتقال للمراحل التالية",
            });
          }
        }
      }

      await db.transaction(async tx => {
        const [item] = await tx.select().from(quantitySchedules).where(eq(quantitySchedules.id, input.id)).for("update");
        if (!item) throw new TRPCError({ code: "NOT_FOUND", message: "البند غير موجود" });
        await validateBoqAllocationTotals(tx, [{ ...item, quantity: "0" }], item);
        await tx.delete(quantitySchedules).where(eq(quantitySchedules.id, input.id));
      });
      return { success: true };
    }),

  // جلب جدول الكميات لمشروع أو طلب
  getBOQ: protectedProcedure
    .input(
      z.object({
        projectId: z.number().optional(),
        requestId: z.number().optional(),
        mosqueId: z.number().optional(),
        includeAllocationLock: z.boolean().optional(),
      })
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      // البحث باستخدام requestId أو projectId مع الدعم المتبادل
      let queryRequestId = input.requestId;
      let queryProjectId = input.projectId;

      if (queryProjectId && !queryRequestId) {
        const [proj] = await db
          .select({ requestId: projects.requestId })
          .from(projects)
          .where(eq(projects.id, queryProjectId))
          .limit(1);
        if (proj?.requestId) {
          queryRequestId = proj.requestId;
        }
      }

      const conditions: any[] = [];
      if (queryRequestId && queryProjectId) {
        conditions.push(
          or(
            eq(quantitySchedules.requestId, queryRequestId),
            eq(quantitySchedules.projectId, queryProjectId)
          )
        );
      } else if (queryRequestId) {
        conditions.push(eq(quantitySchedules.requestId, queryRequestId));
      } else if (queryProjectId) {
        conditions.push(eq(quantitySchedules.projectId, queryProjectId));
      }

      if (input.mosqueId) {
        conditions.push(eq(quantitySchedules.mosqueId, input.mosqueId));
      }

      if (conditions.length === 0) {
        return { items: [], total: 0, byMosque: {} };
      }

      const rawItems = await db
        .select({
          id: quantitySchedules.id,
          requestId: quantitySchedules.requestId,
          projectId: quantitySchedules.projectId,
          mosqueId: quantitySchedules.mosqueId,
          boqCode: quantitySchedules.boqCode,
          boqName: quantitySchedules.boqName,
          itemName: quantitySchedules.itemName,
          itemDescription: quantitySchedules.itemDescription,
          unit: quantitySchedules.unit,
          quantity: quantitySchedules.quantity,
          unitPrice: quantitySchedules.unitPrice,
          totalPrice: quantitySchedules.totalPrice,
          category: quantitySchedules.category,
          changeOrderId: quantitySchedules.changeOrderId,
          isChangeOrder: quantitySchedules.isChangeOrder,
          createdAt: quantitySchedules.createdAt,
          updatedAt: quantitySchedules.updatedAt,
          mosqueName: mosques.name,
          mosqueCity: mosques.city,
        })
        .from(quantitySchedules)
        .leftJoin(mosques, eq(quantitySchedules.mosqueId, mosques.id))
        .where(and(...conditions));
      let itemsList = rawItems;

      // فحص ومزامنة جدول الكميات مع بنود سدانة والكميات المعتمدة للطلب
      if (queryRequestId) {
        const [request] = await db
          .select()
          .from(mosqueRequests)
          .where(eq(mosqueRequests.id, queryRequestId))
          .limit(1);
        if (
          request &&
          (request.programType === "sedana" || request.programData)
        ) {
          let pData: any = {};
          try {
            pData = request.programData;
            while (typeof pData === "string") {
              try {
                pData = JSON.parse(pData);
              } catch {
                break;
              }
            }
          } catch (e) {
            pData = {};
          }

          const basketItems: any[] = pData?.basketItems || [];
          const approvedItems: Record<string, number> =
            pData?.approvedPlan?.approvedItems || {};

          if (Array.isArray(basketItems) && basketItems.length > 0) {
            let boqUpdated = false;

            if (itemsList.length === 0) {
              for (const item of basketItems) {
                const qty =
                  approvedItems[item.id] !== undefined
                    ? approvedItems[item.id]
                    : Number(item.quantity) || 1;
                await db.insert(quantitySchedules).values({
                  requestId: input.requestId,
                  mosqueId: request.mosqueId || null,
                  boqCode: `BOQ-SED-${item.id || Math.random().toString(36).substring(7)}`,
                  boqName: "جدول كميات سدانة السنوي",
                  itemName: item.name || "بند سدانة",
                  itemDescription: `دورية التوريد: ${item.frequency || "سنوي"}`,
                  unit: item.unit || "عدد",
                  quantity: String(qty),
                  unitPrice: "0",
                  totalPrice: "0",
                  category: item.category || "بنود سدانة التشغيلية",
                });
              }
              boqUpdated = true;
            } else {
              // إذا كانت البنود موجودة بالفعل في جدول الكميات، نتحقق من مطابقة الكمية مع الكمية المعتمدة
              for (const item of basketItems) {
                const targetQty =
                  approvedItems[item.id] !== undefined
                    ? approvedItems[item.id]
                    : Number(item.quantity) || 1;

                const existingRow = itemsList.find(
                  b =>
                    b.boqCode === `BOQ-SED-${item.id}` ||
                    b.itemName === item.name
                );

                if (existingRow) {
                  const currentQty = parseFloat(
                    String(existingRow.quantity || 0)
                  );
                  if (currentQty !== targetQty) {
                    const uPrice = Number(existingRow.unitPrice) || 0;
                    await db
                      .update(quantitySchedules)
                      .set({
                        quantity: String(targetQty),
                        totalPrice: String(uPrice * targetQty),
                        updatedAt: new Date(),
                      })
                      .where(eq(quantitySchedules.id, existingRow.id));
                    boqUpdated = true;
                  }
                } else {
                  // إذا وجد بند في السلة ولم يكن مضافاً في جدول الكميات
                  await db.insert(quantitySchedules).values({
                    requestId: input.requestId,
                    mosqueId: request.mosqueId || null,
                    boqCode: `BOQ-SED-${item.id || Math.random().toString(36).substring(7)}`,
                    boqName: "جدول كميات سدانة السنوي",
                    itemName: item.name || "بند سدانة",
                    itemDescription: `دورية التوريد: ${item.frequency || "سنوي"}`,
                    unit: item.unit || "عدد",
                    quantity: String(targetQty),
                    unitPrice: "0",
                    totalPrice: "0",
                    category: item.category || "بنود سدانة التشغيلية",
                  });
                  boqUpdated = true;
                }
              }
            }

            if (boqUpdated) {
              // إعادة جلب البنود المضافة أو المحدثة
              itemsList = await db
                .select({
                  id: quantitySchedules.id,
                  requestId: quantitySchedules.requestId,
                  projectId: quantitySchedules.projectId,
                  mosqueId: quantitySchedules.mosqueId,
                  boqCode: quantitySchedules.boqCode,
                  boqName: quantitySchedules.boqName,
                  itemName: quantitySchedules.itemName,
                  itemDescription: quantitySchedules.itemDescription,
                  unit: quantitySchedules.unit,
                  quantity: quantitySchedules.quantity,
                  unitPrice: quantitySchedules.unitPrice,
                  totalPrice: quantitySchedules.totalPrice,
                  category: quantitySchedules.category,
                  changeOrderId: quantitySchedules.changeOrderId,
                  isChangeOrder: quantitySchedules.isChangeOrder,
                  createdAt: quantitySchedules.createdAt,
                  updatedAt: quantitySchedules.updatedAt,
                  mosqueName: mosques.name,
                  mosqueCity: mosques.city,
                })
                .from(quantitySchedules)
                .leftJoin(mosques, eq(quantitySchedules.mosqueId, mosques.id))
                .where(and(...conditions))
                .orderBy(
                  quantitySchedules.category,
                  quantitySchedules.itemName
                );
            }
          }
        }
      }

      const coverage = await getBoqPaymentCoverage(db, itemsList, { projectId: queryProjectId, requestId: queryRequestId });
      const itemsWithPayments = itemsList.map(item => ({
        ...item,
        allocatedToPayments: formatBoqQuantity(coverage.planned.get(item.id) ?? 0),
        paidQuantity: formatBoqQuantity(coverage.paid.get(item.id) ?? 0),
      }));

      // حساب الإجمالي الكلي
      const total = itemsWithPayments.reduce((sum, item) => {
        return sum + (item.totalPrice ? parseFloat(item.totalPrice) : 0);
      }, 0);

      // تجميع حسب المسجد
      const byMosque: Record<
        number | string,
        {
          mosqueId: number | null;
          mosqueName: string | null;
          items: typeof itemsWithPayments;
          total: number;
        }
      > = {};
      for (const item of itemsWithPayments) {
        const mKey = item.mosqueId ?? "unassigned";
        if (!byMosque[mKey]) {
          byMosque[mKey] = {
            mosqueId: item.mosqueId,
            mosqueName: item.mosqueName || null,
            items: [],
            total: 0,
          };
        }
        byMosque[mKey].items.push(item);
        byMosque[mKey].total += item.totalPrice
          ? parseFloat(item.totalPrice)
          : 0;
      }

      return {
        items: itemsWithPayments, total, byMosque,
        allocationsLocked: input.includeAllocationLock
          ? await hasProjectPayment(db, { projectId: queryProjectId, requestId: queryRequestId })
          : undefined,
      };
    }),

  // ==================== العقود ====================

  // إنشاء عقد
  createContract: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        supplierId: z.number(),
        contractType: z.string(),
        amount: z.number().positive(),
        startDate: z.date().optional(),
        endDate: z.date().optional(),
        terms: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const contractNumber = generateContractNumber();

      const [contract] = await db.insert(contracts).values({
        contractNumber,
        projectId: input.projectId,
        supplierId: input.supplierId,
        contractType: input.contractType,
        amount: input.amount.toString(),
        startDate: input.startDate,
        endDate: input.endDate,
        terms: input.terms,
        status: "draft",
      });

      return { id: contract.insertId, contractNumber };
    }),

  // تحديث عقد
  updateContract: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        contractType: z.string().optional(),
        amount: z.number().positive().optional(),
        status: z
          .enum(["draft", "active", "completed", "terminated"])
          .optional(),
        startDate: z.date().optional(),
        endDate: z.date().optional(),
        terms: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { id, ...updateData } = input;

      const updateValues: any = {};
      if (updateData.contractType)
        updateValues.contractType = updateData.contractType;
      if (updateData.amount) updateValues.amount = updateData.amount.toString();
      if (updateData.status) updateValues.status = updateData.status;
      if (updateData.startDate) updateValues.startDate = updateData.startDate;
      if (updateData.endDate) updateValues.endDate = updateData.endDate;
      if (updateData.terms) updateValues.terms = updateData.terms;

      await db.update(contracts).set(updateValues).where(eq(contracts.id, id));

      return { success: true };
    }),

  // ==================== الدفعات ====================

  // دالة مساعدة للتحقق من عدم تجاوز مبالغ الدفعات للمتبقي من قيمة العقد
  // (تستخدم عند إنشاء دفعة جديدة أو تعديل دفعة قائمة)

  // إنشاء دفعة
  createPayment: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        contractId: z.number().optional(),
        contractPaymentId: z.number().optional(),
        changeOrderId: z.number().int().positive().optional(),
        title: z.string().optional(),
        amount: z.number().positive(),
        paymentType: z.enum(["advance", "progress", "final", "retention"]),
        description: z.string().optional(),
        completionPercentage: z.number().min(0).max(100).optional().nullable(),
        dateMiladi: z.string().optional(),
        items: z.array(z.any()).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const activeChangeOrders = await db
        .select({
          id: projectChangeOrders.id,
          projectId: projectChangeOrders.projectId,
          amount: projectChangeOrders.amount,
          status: projectChangeOrders.status,
          paymentId: projectChangeOrders.paymentId,
          contractPaymentId: projectChangeOrders.contractPaymentId,
          disbursementRequestId: projectChangeOrders.disbursementRequestId,
        })
        .from(projectChangeOrders)
        .where(
          and(
            eq(projectChangeOrders.projectId, input.projectId),
            ne(projectChangeOrders.status, "rejected")
          )
        );

      const existingCoLinkedPayments = await db
        .select({
          id: payments.id,
          amount: payments.amount,
          changeOrderId: payments.changeOrderId,
          status: payments.status,
        })
        .from(payments)
        .where(
          and(
            eq(payments.projectId, input.projectId),
            ne(payments.status, "rejected")
          )
        );

      let targetCoForUpdate: (typeof activeChangeOrders)[number] | undefined;

      if (input.changeOrderId) {
        const targetCo = activeChangeOrders.find(
          co => co.id === input.changeOrderId
        );
        if (!targetCo) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "أمر التغيير غير موجود أو غير معتمد لهذا المشروع",
          });
        }
        if (targetCo.disbursementRequestId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "تم إنشاء طلب صرف من الفائض لأمر التغيير هذا مسبقاً",
          });
        }

        const linkedToTargetCo = existingCoLinkedPayments.filter(
          p => p.changeOrderId === targetCo.id || p.id === targetCo.paymentId
        );
        let alreadyAllocated = linkedToTargetCo.reduce(
          (sum, p) => sum + parseFloat(String(p.amount || "0")),
          0
        );
        if (linkedToTargetCo.length === 0 && targetCo.contractPaymentId) {
          const [matchedCp] = await db
            .select({ amount: contractPayments.amount })
            .from(contractPayments)
            .where(eq(contractPayments.id, targetCo.contractPaymentId))
            .limit(1);
          if (matchedCp) {
            alreadyAllocated = parseFloat(String(matchedCp.amount || "0"));
          }
        }

        const remainingForCo = Math.max(
          0,
          Number(targetCo.amount || 0) - alreadyAllocated
        );
        if (remainingForCo <= 0.05) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "تمت جدولة كامل مبلغ أمر التغيير مسبقاً",
          });
        }
        if (input.amount > remainingForCo + 0.05) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `مبلغ الدفعة (${input.amount.toLocaleString()} ريال) يتجاوز المتبقي من أمر التغيير (${remainingForCo.toLocaleString()} ريال)`,
          });
        }
        targetCoForUpdate = targetCo;
      }

      const coPaymentIds = new Set<number>();
      for (const co of activeChangeOrders) {
        if (co.paymentId) coPaymentIds.add(co.paymentId);
      }
      for (const p of existingCoLinkedPayments) {
        if (p.changeOrderId) coPaymentIds.add(p.id);
      }
      const coContractPaymentIds = new Set(
        activeChangeOrders.map(co => co.contractPaymentId).filter(Boolean)
      );
      const coDisbIds = new Set(
        activeChangeOrders.map(co => co.disbursementRequestId).filter(Boolean)
      );

      // التحقق من أن المبلغ لا يتجاوز الإجمالي المتبقي غير المجدول للعقد (للدفعات غير المرتبطة بأمر تغيير)
      const projectContractsList = await db
        .select({
          id: contractsEnhanced.id,
          amount: contractsEnhanced.contractAmount,
        })
        .from(contractsEnhanced)
        .where(eq(contractsEnhanced.projectId, input.projectId));

      const totalContractAmt = projectContractsList.reduce(
        (sum: number, c: any) => sum + parseFloat(String(c.amount || "0")),
        0
      );

      if (!input.changeOrderId && totalContractAmt > 0) {
        const contractIds = projectContractsList.map((c: any) => c.id);
        const existingCps =
          contractIds.length > 0
            ? await db
                .select()
                .from(contractPayments)
                .where(inArray(contractPayments.contractId, contractIds))
            : [];

        const existingManuals = await db
          .select()
          .from(payments)
          .where(
            and(
              eq(payments.projectId, input.projectId),
              ne(payments.status, "rejected")
            )
          );

        const pDisbs = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.projectId, input.projectId));

        const pDisbIds = pDisbs.map((d: any) => d.id);
        const projectOrders =
          pDisbIds.length > 0
            ? await db
                .select()
                .from(disbursementOrders)
                .where(
                  inArray(disbursementOrders.disbursementRequestId, pDisbIds)
                )
            : [];

        let currentAllocatedSum = 0;

        for (const cp of existingCps) {
          if (coContractPaymentIds.has(cp.id)) continue;
          const isAdvance = cp.phaseOrder === 0;
          const agreedAmount = parseFloat(String(cp.amount || "0"));
          const disbsForPayment = pDisbs.filter(
            (d: any) =>
              d.contractPaymentId === cp.id ||
              (isAdvance && d.paymentType === "advance")
          );
          const disbIdsForPayment = disbsForPayment.map((d: any) => d.id);
          const ordersForPayment = projectOrders.filter((o: any) =>
            disbIdsForPayment.includes(o.disbursementRequestId)
          );
          const executedOrders = ordersForPayment.filter(
            (o: any) => o.status === "executed"
          );

          let paidAmount = 0;
          if (executedOrders.length > 0) {
            paidAmount = executedOrders.reduce(
              (sum: number, o: any) =>
                sum + parseFloat(String(o.amount || "0")),
              0
            );
          } else if (cp.status === "paid") {
            paidAmount = agreedAmount;
          } else if (disbsForPayment.some((d: any) => d.status === "paid")) {
            paidAmount = disbsForPayment
              .filter((d: any) => d.status === "paid")
              .reduce(
                (sum: number, d: any) =>
                  sum + parseFloat(String(d.amount || "0")),
                0
              );
          }

          const isPaid = cp.status === "paid" || paidAmount > 0;
          const effectiveAmount =
            isPaid && paidAmount > 0 ? paidAmount : agreedAmount;
          currentAllocatedSum += effectiveAmount;
        }

        for (const m of existingManuals) {
          if (coPaymentIds.has(m.id)) continue;
          const agreedAmount = parseFloat(String(m.amount || "0"));
          const disbsForM = pDisbs.filter((d: any) => d.paymentId === m.id);
          const disbIdsForM = disbsForM.map((d: any) => d.id);
          const ordersForM = projectOrders.filter((o: any) =>
            disbIdsForM.includes(o.disbursementRequestId)
          );
          const executedOrders = ordersForM.filter(
            (o: any) => o.status === "executed"
          );

          let paidAmount = 0;
          if (executedOrders.length > 0) {
            paidAmount = executedOrders.reduce(
              (sum: number, o: any) =>
                sum + parseFloat(String(o.amount || "0")),
              0
            );
          } else if (m.status === "paid") {
            paidAmount = agreedAmount;
          } else if (disbsForM.some((d: any) => d.status === "paid")) {
            paidAmount = disbsForM
              .filter((d: any) => d.status === "paid")
              .reduce(
                (sum: number, d: any) =>
                  sum + parseFloat(String(d.amount || "0")),
                0
              );
          }

          const isPaid = m.status === "paid" || paidAmount > 0;
          const effectiveAmount =
            isPaid && paidAmount > 0 ? paidAmount : agreedAmount;
          currentAllocatedSum += effectiveAmount;
        }

        const standaloneDisbs = pDisbs.filter(
          (d: any) =>
            !d.contractPaymentId &&
            !d.paymentId &&
            !coDisbIds.has(d.id) &&
            d.status !== "rejected" &&
            d.status !== "cancelled"
        );
        for (const sd of standaloneDisbs) {
          currentAllocatedSum += parseFloat(String(sd.amount || "0"));
        }

        const remainingAllowed = Math.max(
          0,
          totalContractAmt - currentAllocatedSum
        );
        if (input.amount > remainingAllowed + 0.05) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `المبلغ (${input.amount.toLocaleString()} ريال) يتجاوز الإجمالي المتبقي غير المجدول للعقد (${remainingAllowed.toLocaleString()} ريال)`,
          });
        }
      }

      const paymentNumber = generatePaymentNumber();
      const effectiveCompletion = input.changeOrderId
        ? null
        : input.completionPercentage;
      const paymentLabel = input.title || input.description;

      const [payment] = await db.insert(payments).values({
        paymentNumber,
        projectId: input.projectId,
        contractId: input.contractId,
        changeOrderId: input.changeOrderId ?? null,
        amount: input.amount.toString(),
        paymentType: input.paymentType,
        description: paymentLabel,
        completionPercentage: effectiveCompletion,
        status: "pending",
      });

      // إذا كانت الدفعة مرتبطة بدفعة عقد محددة، نحدث تاريخ استحقاقها ونسبة إنجازها
      if (input.contractPaymentId && input.dateMiladi) {
        const updateVals: any = {
          dueDate: input.dateMiladi.includes("T")
            ? new Date(input.dateMiladi)
            : new Date(`${input.dateMiladi}T12:00:00`),
        };
        if (effectiveCompletion !== undefined) {
          updateVals.completionPercentage = effectiveCompletion;
        }
        await db
          .update(contractPayments)
          .set(updateVals)
          .where(eq(contractPayments.id, input.contractPaymentId));
      }

      // إضافة طلب صرف مرتبط بالتاريخ المحدد لتوثيق التاريخ الميلادي للدفعة
      if (input.dateMiladi) {
        await db.insert(disbursementRequests).values({
          requestNumber: `DISB-${paymentNumber}`,
          projectId: input.projectId,
          contractId: input.contractId,
          contractPaymentId: input.contractPaymentId,
          paymentId: payment.insertId,
          title: paymentLabel || "طلب دفعة",
          description: input.description,
          amount: input.amount.toString(),
          paymentType: input.paymentType,
          dateMiladi: input.dateMiladi.includes("T")
            ? new Date(input.dateMiladi)
            : new Date(`${input.dateMiladi}T12:00:00`),
          completionPercentage: effectiveCompletion,
          status: "pending",
        });
      }

      if (input.changeOrderId) {
        await db
          .update(projectChangeOrders)
          .set({
            paymentId: targetCoForUpdate?.paymentId || payment.insertId,
            status: "linked_to_payment",
            fundingSource: "project_payment",
          })
          .where(eq(projectChangeOrders.id, input.changeOrderId));
      }

      // حفظ أصناف الدفعة في العقد المرتبط (للدفعات العادية غير المرتبطة بأوامر التغيير)
      if (!input.changeOrderId && input.items && (input.contractPaymentId || input.contractId)) {
        try {
          let cId = input.contractId;
          if (!cId && input.contractPaymentId) {
            const [cp] = await db
              .select({ contractId: contractPayments.contractId })
              .from(contractPayments)
              .where(eq(contractPayments.id, input.contractPaymentId));
            if (cp) cId = cp.contractId;
          }
          if (cId) {
            const [contract] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.id, cId));
            if (contract && contract.paymentScheduleJson) {
              let schedule =
                typeof contract.paymentScheduleJson === "string"
                  ? JSON.parse(contract.paymentScheduleJson)
                  : contract.paymentScheduleJson;
              if (Array.isArray(schedule)) {
                let targetIdx = -1;
                if (input.contractPaymentId) {
                  targetIdx = schedule.findIndex(
                    (s: any) =>
                      s.id === `cp-${input.contractPaymentId}` ||
                      s.id === input.contractPaymentId
                  );
                }
                if (targetIdx !== -1) {
                  schedule[targetIdx].items = input.items;
                } else {
                  schedule.push({
                    id: `manual-${payment.insertId}`,
                    name: input.description || "دفعة جديدة",
                    amount: input.amount,
                    items: input.items,
                  });
                }
                await db
                  .update(contractsEnhanced)
                  .set({
                    paymentScheduleJson: JSON.stringify(schedule),
                  })
                  .where(eq(contractsEnhanced.id, cId));
              }
            }
          }
        } catch (e) {
          console.error("Error syncing items in createPayment:", e);
        }
      }

      return { id: payment.insertId, paymentNumber };
    }),

  // تحديث حالة الدفعة
  updatePaymentStatus: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum(["pending", "approved", "paid", "rejected"]),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const updateValues: any = { status: input.status };

      if (input.status === "approved") {
        updateValues.approvedBy = ctx.user.id;
      }
      if (input.status === "paid") {
        updateValues.paidAt = new Date();

        // جلب بيانات الدفعة لمعرفة المشروع والمبلغ
        const [payment] = await db
          .select()
          .from(payments)
          .where(eq(payments.id, input.id));

        if (payment && payment.projectId) {
          await db
            .update(projects)
            .set({
              actualCost: sql`CAST(COALESCE(${projects.actualCost}, 0) + ${payment.amount} AS DECIMAL(15,2))`,
              updatedAt: new Date(),
            })
            .where(eq(projects.id, payment.projectId));
        }
      }

      await db
        .update(payments)
        .set(updateValues)
        .where(eq(payments.id, input.id));

      return { success: true };
    }),

  getUnifiedPayment: protectedProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const toLocalDateString = (d: any): string => {
        if (!d)
          return new Intl.DateTimeFormat("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date());
        if (typeof d === "string") {
          const match = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (match) return `${match[1]}-${match[2]}-${match[3]}`;
        }
        const dateObj = new Date(d);
        if (isNaN(dateObj.getTime()))
          return new Intl.DateTimeFormat("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date());
        const year = dateObj.getFullYear();
        const month = String(dateObj.getMonth() + 1).padStart(2, "0");
        const day = String(dateObj.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
      };

      if (input.id.startsWith("disb-")) {
        const actualId = parseInt(input.id.replace("disb-", ""));
        const [disb] = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.id, actualId));
        if (!disb)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الدفعة غير موجودة",
          });

        let disbItems: any[] = [];
        if (disb.contractPaymentId) {
          const [cp] = await db
            .select()
            .from(contractPayments)
            .where(eq(contractPayments.id, disb.contractPaymentId));
          if (cp?.contractId) {
            const [contract] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.id, cp.contractId));
            if (contract?.paymentScheduleJson) {
              try {
                const sched =
                  typeof contract.paymentScheduleJson === "string"
                    ? JSON.parse(contract.paymentScheduleJson)
                    : contract.paymentScheduleJson;
                if (Array.isArray(sched)) {
                  const matched = sched.find(
                    (s: any, idx: number) =>
                      s.id === `cp-${cp.id}` ||
                      s.id === cp.id ||
                      idx === cp.phaseOrder ||
                      s.name === cp.phaseName
                  );
                  if (Array.isArray(matched?.items)) disbItems = matched.items;
                }
              } catch (e) {}
            }
          }
        }

        return {
          id: input.id,
          projectId: disb.projectId,
          contractId: disb.contractId || undefined,
          contractPaymentId: disb.contractPaymentId || undefined,
          title: disb.title || disb.description || "",
          description: disb.description || "",
          amount: parseFloat((disb.amount as string) || "0"),
          dateMiladi: toLocalDateString(disb.dateMiladi),
          completionPercentage:
            disb.completionPercentage !== null &&
            disb.completionPercentage !== undefined
              ? disb.completionPercentage
              : null,
          items: disbItems,
        };
      } else if (input.id.startsWith("manual-")) {
        const actualId = parseInt(input.id.replace("manual-", ""));
        const [payment] = await db
          .select()
          .from(payments)
          .where(eq(payments.id, actualId));
        if (!payment)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الدفعة غير موجودة",
          });

        // البحث عما إذا كان هناك طلب صرف مرتبط بالدفعة اليدوية للحصول على dateMiladi
        const [disb] = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.paymentId, actualId));

        let manualItems: any[] = [];
        if (payment.contractId) {
          const [contract] = await db
            .select()
            .from(contractsEnhanced)
            .where(eq(contractsEnhanced.id, payment.contractId));
          if (contract?.paymentScheduleJson) {
            try {
              const sched =
                typeof contract.paymentScheduleJson === "string"
                  ? JSON.parse(contract.paymentScheduleJson)
                  : contract.paymentScheduleJson;
              if (Array.isArray(sched)) {
                const matched = sched.find(
                  (s: any) =>
                    s.id === `manual-${actualId}` ||
                    s.paymentId === actualId ||
                    s.name === payment.description
                );
                if (Array.isArray(matched?.items)) manualItems = matched.items;
              }
            } catch (e) {}
          }
        }

        const mDisbs = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.paymentId, actualId));
        const mDisbIds = mDisbs.map(d => d.id);
        const mExec =
          mDisbIds.length > 0
            ? await db
                .select()
                .from(disbursementOrders)
                .where(
                  and(
                    inArray(disbursementOrders.disbursementRequestId, mDisbIds),
                    eq(disbursementOrders.status, "executed")
                  )
                )
            : [];
        const mAgreedAmt = parseFloat((payment.amount as string) || "0");
        const mPaidOrdersSum = mExec.reduce(
          (sum, o) => sum + parseFloat(String(o.amount || 0)),
          0
        );
        const mIsPaid =
          payment.status === "paid" ||
          (mExec.length > 0 && mPaidOrdersSum >= mAgreedAmt) ||
          mDisbs.some(d => d.status === "paid");
        const mActualPaid = mIsPaid ? mAgreedAmt : mPaidOrdersSum;

        let matchedCo: any = null;
        let changeOrderOtherAllocatedAmount = 0;
        if (payment.projectId) {
          const projectCos = await db
            .select({
              id: projectChangeOrders.id,
              orderNumber: projectChangeOrders.orderNumber,
              amount: projectChangeOrders.amount,
              paymentId: projectChangeOrders.paymentId,
            })
            .from(projectChangeOrders)
            .where(
              and(
                eq(projectChangeOrders.projectId, payment.projectId),
                ne(projectChangeOrders.status, "rejected")
              )
            );
          matchedCo =
            projectCos.find(
              co =>
                (payment.changeOrderId !== null &&
                  payment.changeOrderId !== undefined &&
                  co.id === payment.changeOrderId) ||
                co.paymentId === payment.id
            ) || null;
          if (matchedCo) {
            const coPayments = await db
              .select({
                id: payments.id,
                amount: payments.amount,
                changeOrderId: payments.changeOrderId,
              })
              .from(payments)
              .where(
                and(
                  eq(payments.projectId, payment.projectId),
                  ne(payments.status, "rejected")
                )
              );
            changeOrderOtherAllocatedAmount = coPayments
              .filter(
                p =>
                  p.id !== payment.id &&
                  (p.changeOrderId === matchedCo.id ||
                    p.id === matchedCo.paymentId)
              )
              .reduce((sum, p) => sum + parseFloat(String(p.amount || 0)), 0);
          }
        }

        return {
          id: input.id,
          projectId: payment.projectId || 0,
          contractId: payment.contractId || undefined,
          paymentId: payment.id,
          title: disb?.title || payment.description || "",
          description: disb?.description || payment.description || "",
          amount: mAgreedAmt,
          agreedAmount: mAgreedAmt,
          paidAmount: mActualPaid,
          status: mIsPaid || mActualPaid > 0 ? "paid" : payment.status,
          isPaid: mIsPaid || mActualPaid > 0,
          dateMiladi: disb?.dateMiladi
            ? toLocalDateString(disb.dateMiladi)
            : toLocalDateString(payment.createdAt),
          completionPercentage:
            payment.completionPercentage !== null &&
            payment.completionPercentage !== undefined
              ? payment.completionPercentage
              : null,
          items: manualItems,
          isChangeOrder: Boolean(matchedCo),
          changeOrderId: matchedCo?.id ?? null,
          changeOrderNumber: matchedCo?.orderNumber ?? null,
          changeOrderAmount: matchedCo ? parseFloat(String(matchedCo.amount || 0)) : null,
          changeOrderOtherAllocatedAmount,
        };
      } else if (input.id.startsWith("cp-")) {
        const actualId = parseInt(input.id.replace("cp-", ""));
        const [cp] = await db
          .select()
          .from(contractPayments)
          .where(eq(contractPayments.id, actualId));
        if (!cp)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الدفعة غير موجودة",
          });

        let projectId = 0;
        let contractId = cp.contractId;
        let cpItems: any[] = [];
        if (contractId) {
          const [contract] = await db
            .select()
            .from(contractsEnhanced)
            .where(eq(contractsEnhanced.id, contractId));
          if (contract) {
            projectId = contract.projectId || 0;
            if (contract.paymentScheduleJson) {
              try {
                const sched =
                  typeof contract.paymentScheduleJson === "string"
                    ? JSON.parse(contract.paymentScheduleJson)
                    : contract.paymentScheduleJson;
                if (Array.isArray(sched)) {
                  const matched = sched.find(
                    (s: any, idx: number) =>
                      s.id === `cp-${actualId}` ||
                      s.id === actualId ||
                      s.phaseOrder === cp.phaseOrder ||
                      idx === cp.phaseOrder ||
                      s.name === cp.phaseName
                  );
                  if (Array.isArray(matched?.items)) {
                    cpItems = matched.items;
                  }
                }
              } catch (e) {}
            }
          }
        }

        const contractDisbs = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.contractPaymentId, actualId));
        const disbIds = contractDisbs.map(d => d.id);
        const executedOrders =
          disbIds.length > 0
            ? await db
                .select()
                .from(disbursementOrders)
                .where(
                  and(
                    inArray(disbursementOrders.disbursementRequestId, disbIds),
                    eq(disbursementOrders.status, "executed")
                  )
                )
            : [];
        const agreedAmt = parseFloat((cp.amount as string) || "0");
        const paidOrdersSum = executedOrders.reduce(
          (sum, o) => sum + parseFloat(String(o.amount || 0)),
          0
        );
        const isPaid =
          cp.status === "paid" ||
          (executedOrders.length > 0 && paidOrdersSum >= agreedAmt) ||
          contractDisbs.some(d => d.status === "paid");
        const actualPaid = isPaid ? agreedAmt : paidOrdersSum;

        return {
          id: input.id,
          projectId,
          contractId,
          contractPaymentId: cp.id,
          title: cp.phaseName || "",
          description: cp.notes || "",
          amount: agreedAmt,
          agreedAmount: agreedAmt,
          paidAmount: actualPaid,
          status: isPaid || actualPaid > 0 ? "paid" : cp.status,
          isPaid: isPaid || actualPaid > 0,
          dateMiladi: toLocalDateString(cp.dueDate || cp.createdAt),
          completionPercentage:
            cp.completionPercentage !== null &&
            cp.completionPercentage !== undefined
              ? cp.completionPercentage
              : null,
          items: cpItems,
        };
      } else if (
        input.id.startsWith("payment-") ||
        input.id.startsWith("milestone-")
      ) {
        const allContracts = await db
          .select()
          .from(contractsEnhanced)
          .where(isNotNull(contractsEnhanced.paymentScheduleJson));
        let foundContract: any = null;
        let foundMilestone: any = null;

        for (const c of allContracts) {
          if (!c.paymentScheduleJson) continue;
          try {
            let parsed =
              typeof c.paymentScheduleJson === "string"
                ? JSON.parse(c.paymentScheduleJson)
                : c.paymentScheduleJson;
            if (typeof parsed === "string") parsed = JSON.parse(parsed);
            const sched = Array.isArray(parsed)
              ? parsed
              : parsed?.schedule || [];
            const m = sched.find(
              (item: any, idx: number) =>
                item.id === input.id ||
                `milestone-${c.id}-${idx}` === input.id ||
                `milestone-${c.id}-${idx + 1}` === input.id
            );
            if (m) {
              foundContract = c;
              foundMilestone = m;
              break;
            }
          } catch (e) {}
        }

        if (!foundContract || !foundMilestone) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "المستخلص غير موجود",
          });
        }

        return {
          id: input.id,
          projectId: foundContract.projectId || 0,
          contractId: foundContract.id,
          title: foundMilestone.name || foundMilestone.phaseName || "مستخلص",
          description: foundMilestone.description || foundMilestone.notes || "",
          amount: parseFloat(
            String(foundMilestone.amount || 0).replace(/,/g, "")
          ),
          dateMiladi: toLocalDateString(
            foundMilestone.dueDate || foundContract.createdAt
          ),
          completionPercentage:
            foundMilestone.completionPercentage !== undefined &&
            foundMilestone.completionPercentage !== null
              ? Number(foundMilestone.completionPercentage)
              : null,
          items: foundMilestone.items || [],
        };
      } else {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "معرف الدفعة غير صالح",
        });
      }
    }),

  updateUnifiedPayment: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        amount: z.number().min(0).default(0),
        title: z.string().optional(),
        description: z.string().optional(),
        dateMiladi: z.string().optional(),
        completionPercentage: z.number().min(0).max(100).optional().nullable(),
        items: z.array(z.any()).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const dateVal = input.dateMiladi
        ? input.dateMiladi.includes("T")
          ? new Date(input.dateMiladi)
          : new Date(`${input.dateMiladi}T12:00:00`)
        : undefined;

      let targetProjectId = 0;
      let disbRec: any = null;
      let manualRec: any = null;
      let cpRec: any = null;

      if (input.id.startsWith("disb-")) {
        const actualId = parseInt(input.id.replace("disb-", ""));
        const [disb] = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.id, actualId));
        if (!disb)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الدفعة غير موجودة",
          });

        const dExec = await db
          .select()
          .from(disbursementOrders)
          .where(
            and(
              eq(disbursementOrders.disbursementRequestId, actualId),
              eq(disbursementOrders.status, "executed")
            )
          );
        if (disb.status === "paid" || dExec.length > 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن تعديل دفعة مسددة نهائياً",
          });
        }
        disbRec = disb;
        targetProjectId = disb.projectId || 0;
      } else if (input.id.startsWith("manual-")) {
        const actualId = parseInt(input.id.replace("manual-", ""));
        const [p] = await db
          .select()
          .from(payments)
          .where(eq(payments.id, actualId));
        if (!p)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الدفعة غير موجودة",
          });

        const mDisbs = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.paymentId, actualId));
        const mDisbIds = mDisbs.map(d => d.id);
        const mExec =
          mDisbIds.length > 0
            ? await db
                .select()
                .from(disbursementOrders)
                .where(
                  and(
                    inArray(disbursementOrders.disbursementRequestId, mDisbIds),
                    eq(disbursementOrders.status, "executed")
                  )
                )
            : [];
        if (
          p.status === "paid" ||
          mExec.length > 0 ||
          mDisbs.some(d => d.status === "paid")
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن تعديل دفعة مسددة نهائياً",
          });
        }
        manualRec = p;
        targetProjectId = p.projectId || 0;
      } else if (input.id.startsWith("cp-")) {
        const actualId = parseInt(input.id.replace("cp-", ""));
        const [cp] = await db
          .select()
          .from(contractPayments)
          .where(eq(contractPayments.id, actualId));
        if (!cp)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "الدفعة غير موجودة",
          });

        const contractDisbs = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.contractPaymentId, actualId));
        const disbIds = contractDisbs.map(d => d.id);
        const executedOrders =
          disbIds.length > 0
            ? await db
                .select()
                .from(disbursementOrders)
                .where(
                  and(
                    inArray(disbursementOrders.disbursementRequestId, disbIds),
                    eq(disbursementOrders.status, "executed")
                  )
                )
            : [];
        const isPaid =
          cp.status === "paid" ||
          executedOrders.length > 0 ||
          contractDisbs.some(d => d.status === "paid");
        if (isPaid) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن تعديل دفعة مسددة نهائياً",
          });
        }
        cpRec = cp;
        if (cp.contractId) {
          const [c] = await db
            .select()
            .from(contractsEnhanced)
            .where(eq(contractsEnhanced.id, cp.contractId));
          if (c) targetProjectId = c.projectId || 0;
        }
      } else if (
        input.id.startsWith("payment-") ||
        input.id.startsWith("milestone-")
      ) {
        const allContracts = await db
          .select()
          .from(contractsEnhanced)
          .where(isNotNull(contractsEnhanced.paymentScheduleJson));
        for (const c of allContracts) {
          if (!c.paymentScheduleJson) continue;
          try {
            let parsed =
              typeof c.paymentScheduleJson === "string"
                ? JSON.parse(c.paymentScheduleJson)
                : c.paymentScheduleJson;
            if (typeof parsed === "string") parsed = JSON.parse(parsed);
            const sched = Array.isArray(parsed)
              ? parsed
              : parsed?.schedule || [];
            const m = sched.find(
              (item: any, idx: number) =>
                item.id === input.id ||
                `milestone-${c.id}-${idx}` === input.id ||
                `milestone-${c.id}-${idx + 1}` === input.id
            );
            if (m) {
              targetProjectId = c.projectId || 0;
              break;
            }
          } catch (e) {}
        }
      } else {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "معرف الدفعة غير صالح",
        });
      }

      // التحقق من أن الدفعة المرتبطة بأمر تغيير لا تتجاوز إجمالي أمر التغيير
      let isEditingChangeOrderPayment = false;
      let projectCosForValidation: Array<{
        id: number;
        amount: string;
        paymentId: number | null;
        contractPaymentId: number | null;
        disbursementRequestId: number | null;
      }> = [];
      if (targetProjectId > 0) {
        projectCosForValidation = await db
          .select({
            id: projectChangeOrders.id,
            amount: projectChangeOrders.amount,
            paymentId: projectChangeOrders.paymentId,
            contractPaymentId: projectChangeOrders.contractPaymentId,
            disbursementRequestId: projectChangeOrders.disbursementRequestId,
          })
          .from(projectChangeOrders)
          .where(
            and(
              eq(projectChangeOrders.projectId, targetProjectId),
              ne(projectChangeOrders.status, "rejected")
            )
          );

        const matchedCo = manualRec
          ? projectCosForValidation.find(
              co =>
                (manualRec.changeOrderId !== null &&
                  manualRec.changeOrderId !== undefined &&
                  co.id === manualRec.changeOrderId) ||
                co.paymentId === manualRec.id
            )
          : cpRec
          ? projectCosForValidation.find(co => co.contractPaymentId === cpRec.id)
          : disbRec
          ? projectCosForValidation.find(
              co =>
                co.disbursementRequestId === disbRec.id ||
                (disbRec.paymentId && co.paymentId === disbRec.paymentId)
            )
          : undefined;

        if (matchedCo) {
          isEditingChangeOrderPayment = true;
          const coPayments = await db
            .select({
              id: payments.id,
              amount: payments.amount,
              changeOrderId: payments.changeOrderId,
            })
            .from(payments)
            .where(
              and(
                eq(payments.projectId, targetProjectId),
                ne(payments.status, "rejected")
              )
            );
          const currentManualId = manualRec?.id ?? disbRec?.paymentId ?? null;
          const otherCoAllocated = coPayments
            .filter(
              p =>
                (currentManualId === null || p.id !== currentManualId) &&
                (p.changeOrderId === matchedCo.id || p.id === matchedCo.paymentId)
            )
            .reduce((sum, p) => sum + parseFloat(String(p.amount || "0")), 0);

          const remainingCoAllowed = Math.max(
            0,
            parseFloat(String(matchedCo.amount || "0")) - otherCoAllocated
          );
          if (input.amount > remainingCoAllowed + 0.05) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `المبلغ (${input.amount.toLocaleString()} ريال) يتجاوز المتبقي المتاح من أمر التغيير (${remainingCoAllowed.toLocaleString()} ريال)`,
            });
          }
        }
      }

      // التحقق من أن المبلغ المعدل لا يتجاوز إجمالي العقد مع بقية الدفعات الأخرى (للدفعات غير المرتبطة بأمر تغيير)
      if (targetProjectId > 0 && !isEditingChangeOrderPayment) {
        const projectContractsList = await db
          .select({
            id: contractsEnhanced.id,
            amount: contractsEnhanced.contractAmount,
          })
          .from(contractsEnhanced)
          .where(eq(contractsEnhanced.projectId, targetProjectId));

        const totalContractAmt = projectContractsList.reduce(
          (sum: number, c: any) => sum + parseFloat(String(c.amount || "0")),
          0
        );

        if (totalContractAmt > 0) {
          const coPaymentIds = new Set(
            projectCosForValidation.map(co => co.paymentId).filter(Boolean)
          );
          const coContractPaymentIds = new Set(
            projectCosForValidation.map(co => co.contractPaymentId).filter(Boolean)
          );
          const coDisbIds = new Set(
            projectCosForValidation.map(co => co.disbursementRequestId).filter(Boolean)
          );
          const contractIds = projectContractsList.map((c: any) => c.id);
          const existingCps =
            contractIds.length > 0
              ? await db
                  .select()
                  .from(contractPayments)
                  .where(inArray(contractPayments.contractId, contractIds))
              : [];

          const existingManuals = await db
            .select()
            .from(payments)
            .where(
              and(
                eq(payments.projectId, targetProjectId),
                ne(payments.status, "rejected")
              )
            );

          const pDisbs = await db
            .select()
            .from(disbursementRequests)
            .where(eq(disbursementRequests.projectId, targetProjectId));

          const pDisbIds = pDisbs.map((d: any) => d.id);
          const projectOrders =
            pDisbIds.length > 0
              ? await db
                  .select()
                  .from(disbursementOrders)
                  .where(
                    inArray(disbursementOrders.disbursementRequestId, pDisbIds)
                  )
              : [];

          let otherAllocatedSum = 0;

          let editingCpId: number | null = null;
          let editingPaymentId: number | null = null;
          let editingDisbId: number | null = null;

          if (input.id.startsWith("cp-")) {
            editingCpId = cpRec.id;
          } else if (input.id.startsWith("manual-")) {
            editingPaymentId = manualRec.id;
          } else if (input.id.startsWith("disb-")) {
            editingDisbId = disbRec.id;
            if (disbRec?.contractPaymentId)
              editingCpId = disbRec.contractPaymentId;
            if (disbRec?.paymentId) editingPaymentId = disbRec.paymentId;
          }

          for (const cp of existingCps) {
            if (coContractPaymentIds.has(cp.id)) continue;
            if (editingCpId !== null && cp.id === editingCpId) continue;

            const isAdvance = cp.phaseOrder === 0;
            const agreedAmount = parseFloat(String(cp.amount || "0"));
            const disbsForPayment = pDisbs.filter(
              (d: any) =>
                d.contractPaymentId === cp.id ||
                (isAdvance && d.paymentType === "advance")
            );
            const disbIdsForPayment = disbsForPayment.map((d: any) => d.id);
            const ordersForPayment = projectOrders.filter((o: any) =>
              disbIdsForPayment.includes(o.disbursementRequestId)
            );
            const executedOrders = ordersForPayment.filter(
              (o: any) => o.status === "executed"
            );

            let paidAmount = 0;
            if (executedOrders.length > 0) {
              paidAmount = executedOrders.reduce(
                (sum: number, o: any) =>
                  sum + parseFloat(String(o.amount || "0")),
                0
              );
            } else if (cp.status === "paid") {
              paidAmount = agreedAmount;
            } else if (disbsForPayment.some((d: any) => d.status === "paid")) {
              paidAmount = disbsForPayment
                .filter((d: any) => d.status === "paid")
                .reduce(
                  (sum: number, d: any) =>
                    sum + parseFloat(String(d.amount || "0")),
                  0
                );
            }

            const isPaid = cp.status === "paid" || paidAmount > 0;
            const effectiveAmount =
              isPaid && paidAmount > 0 ? paidAmount : agreedAmount;
            otherAllocatedSum += effectiveAmount;
          }

          for (const m of existingManuals) {
            if (m.changeOrderId || coPaymentIds.has(m.id)) continue;
            if (editingPaymentId !== null && m.id === editingPaymentId)
              continue;

            const agreedAmount = parseFloat(String(m.amount || "0"));
            const disbsForM = pDisbs.filter((d: any) => d.paymentId === m.id);
            const disbIdsForM = disbsForM.map((d: any) => d.id);
            const ordersForM = projectOrders.filter((o: any) =>
              disbIdsForM.includes(o.disbursementRequestId)
            );
            const executedOrders = ordersForM.filter(
              (o: any) => o.status === "executed"
            );

            let paidAmount = 0;
            if (executedOrders.length > 0) {
              paidAmount = executedOrders.reduce(
                (sum: number, o: any) =>
                  sum + parseFloat(String(o.amount || "0")),
                0
              );
            } else if (m.status === "paid") {
              paidAmount = agreedAmount;
            } else if (disbsForM.some((d: any) => d.status === "paid")) {
              paidAmount = disbsForM
                .filter((d: any) => d.status === "paid")
                .reduce(
                  (sum: number, d: any) =>
                    sum + parseFloat(String(d.amount || "0")),
                  0
                );
            }

            const isPaid = m.status === "paid" || paidAmount > 0;
            const effectiveAmount =
              isPaid && paidAmount > 0 ? paidAmount : agreedAmount;
            otherAllocatedSum += effectiveAmount;
          }

          const standaloneDisbs = pDisbs.filter(
            (d: any) =>
              !d.contractPaymentId &&
              !d.paymentId &&
              !coDisbIds.has(d.id) &&
              d.status !== "rejected" &&
              d.status !== "cancelled"
          );
          for (const sd of standaloneDisbs) {
            if (editingDisbId !== null && sd.id === editingDisbId) continue;
            otherAllocatedSum += parseFloat(String(sd.amount || "0"));
          }

          const remainingAllowed = Math.max(
            0,
            totalContractAmt - otherAllocatedSum
          );
          if (input.amount > remainingAllowed + 0.05) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `المبلغ (${input.amount.toLocaleString()} ريال) يتجاوز الإجمالي المتبقي المتاح لهذه الدفعة (${remainingAllowed.toLocaleString()} ريال)`,
            });
          }
        }
      }

      if (input.id.startsWith("disb-")) {
        const actualId = disbRec.id;
        const updateValues: any = { amount: input.amount.toString() };
        if (input.title !== undefined) updateValues.title = input.title;
        if (input.description !== undefined)
          updateValues.description = input.description;
        if (dateVal !== undefined) updateValues.dateMiladi = dateVal;
        if (input.completionPercentage !== undefined)
          updateValues.completionPercentage = input.completionPercentage;

        await db
          .update(disbursementRequests)
          .set(updateValues)
          .where(eq(disbursementRequests.id, actualId));

        if (disbRec.contractPaymentId) {
          const cpUpdate: any = { amount: input.amount.toString() };
          if (dateVal !== undefined) cpUpdate.dueDate = dateVal;
          if (input.title !== undefined) cpUpdate.phaseName = input.title;
          if (input.completionPercentage !== undefined)
            cpUpdate.completionPercentage = input.completionPercentage;
          await db
            .update(contractPayments)
            .set(cpUpdate)
            .where(eq(contractPayments.id, disbRec.contractPaymentId));
        } else if (disbRec.paymentId) {
          const mUpdate: any = { amount: input.amount.toString() };
          if (input.title !== undefined) mUpdate.description = input.title;
          if (input.completionPercentage !== undefined)
            mUpdate.completionPercentage = input.completionPercentage;
          await db
            .update(payments)
            .set(mUpdate)
            .where(eq(payments.id, disbRec.paymentId));
        }
      } else if (input.id.startsWith("manual-")) {
        const actualId = manualRec.id;
        const updateValues: any = { amount: input.amount.toString() };
        if (input.title !== undefined) updateValues.description = input.title;
        if (input.completionPercentage !== undefined)
          updateValues.completionPercentage = input.completionPercentage;
        await db
          .update(payments)
          .set(updateValues)
          .where(eq(payments.id, actualId));

        const [existingDisb] = await db
          .select()
          .from(disbursementRequests)
          .where(eq(disbursementRequests.paymentId, actualId));
        if (existingDisb) {
          const disbUpdate: any = { amount: input.amount.toString() };
          if (dateVal !== undefined) disbUpdate.dateMiladi = dateVal;
          if (input.title !== undefined) disbUpdate.title = input.title;
          if (input.description !== undefined)
            disbUpdate.description = input.description;
          if (input.completionPercentage !== undefined)
            disbUpdate.completionPercentage = input.completionPercentage;
          await db
            .update(disbursementRequests)
            .set(disbUpdate)
            .where(eq(disbursementRequests.id, existingDisb.id));
        } else if (dateVal !== undefined) {
          await db.insert(disbursementRequests).values({
            requestNumber: `DISB-${manualRec.paymentNumber}`,
            projectId: manualRec.projectId,
            contractId: manualRec.contractId,
            paymentId: manualRec.id,
            title: input.title || manualRec.description || "طلب دفعة",
            description: input.description || manualRec.description,
            amount: input.amount.toString(),
            paymentType: manualRec.paymentType || "progress",
            dateMiladi: dateVal,
            completionPercentage:
              input.completionPercentage !== undefined
                ? input.completionPercentage
                : manualRec.completionPercentage,
            status: "pending",
          });
        }

        // مزامنة التعديل على paymentScheduleJson للعقد المرتبط إن وجد (فقط للدفعات غير المرتبطة بأمر تغيير)
        if (!isEditingChangeOrderPayment) {
        try {
          const [p] = await db
            .select()
            .from(payments)
            .where(eq(payments.id, actualId));
          const targetContractId = p?.contractId;
          if (targetContractId) {
            const [contract] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.id, targetContractId));
            if (contract && contract.paymentScheduleJson) {
              let schedule =
                typeof contract.paymentScheduleJson === "string"
                  ? JSON.parse(contract.paymentScheduleJson)
                  : contract.paymentScheduleJson;
              if (Array.isArray(schedule)) {
                const targetIdx = schedule.findIndex(
                  (s: any) =>
                    s.id === `manual-${actualId}` ||
                    s.paymentId === actualId ||
                    s.name === p.description
                );
                if (targetIdx !== -1) {
                  schedule[targetIdx].amount = input.amount;
                  if (input.title) {
                    schedule[targetIdx].name = input.title;
                    schedule[targetIdx].phaseName = input.title;
                  }
                  if (input.description)
                    schedule[targetIdx].description = input.description;
                  if (input.completionPercentage !== undefined)
                    schedule[targetIdx].completionPercentage =
                      input.completionPercentage;
                  if (dateVal && input.dateMiladi)
                    schedule[targetIdx].dueDate = input.dateMiladi;
                  if (input.items !== undefined)
                    schedule[targetIdx].items = input.items;
                  await db
                    .update(contractsEnhanced)
                    .set({
                      paymentScheduleJson: JSON.stringify(schedule),
                    })
                    .where(eq(contractsEnhanced.id, targetContractId));
                }
              }
            }
          }
        } catch (e) {
          console.error(
            "Error syncing paymentScheduleJson for manual payment:",
            e
          );
        }
        }
      } else if (input.id.startsWith("cp-")) {
        const actualId = cpRec.id;
        const updateValues: any = { amount: input.amount.toString() };
        if (input.title !== undefined) updateValues.phaseName = input.title;
        if (dateVal !== undefined) {
          updateValues.dueDate = dateVal;
        }
        if (input.description !== undefined) {
          updateValues.notes = input.description;
        }
        if (input.completionPercentage !== undefined) {
          updateValues.completionPercentage = input.completionPercentage;
        }
        await db
          .update(contractPayments)
          .set(updateValues)
          .where(eq(contractPayments.id, actualId));

        const disbUpdate: any = { amount: input.amount.toString() };
        if (dateVal !== undefined) disbUpdate.dateMiladi = dateVal;
        if (input.title !== undefined) disbUpdate.title = input.title;
        if (input.description !== undefined)
          disbUpdate.description = input.description;
        if (input.completionPercentage !== undefined)
          disbUpdate.completionPercentage = input.completionPercentage;
        await db
          .update(disbursementRequests)
          .set(disbUpdate)
          .where(eq(disbursementRequests.contractPaymentId, actualId));

        // مزامنة التعديل فوراً مع العقد في paymentScheduleJson وإعادة حساب التكلفة الفعلية (مع استبعاد دفعات أوامر التغيير)
        try {
          if (cpRec.contractId && !isEditingChangeOrderPayment) {
            const coCpSet = new Set(
              projectCosForValidation
                .map(co => co.contractPaymentId)
                .filter((cpid): cpid is number => typeof cpid === "number" && cpid > 0)
            );
            const allCps = (
              await db
                .select()
                .from(contractPayments)
                .where(eq(contractPayments.contractId, cpRec.contractId))
                .orderBy(contractPayments.phaseOrder)
            ).filter(p => !coCpSet.has(p.id));

            const cDisbs = await db
              .select()
              .from(disbursementRequests)
              .where(eq(disbursementRequests.contractId, cpRec.contractId));
            const cDisbIds = cDisbs.map(d => d.id);
            const cOrders =
              cDisbIds.length > 0
                ? await db
                    .select()
                    .from(disbursementOrders)
                    .where(
                      inArray(
                        disbursementOrders.disbursementRequestId,
                        cDisbIds
                      )
                    )
                : [];

            const isCpPaid = (p: any) => {
              if (p.status === "paid") return true;
              const pDisbs = cDisbs.filter(d => d.contractPaymentId === p.id);
              const pIds = pDisbs.map(d => d.id);
              const exec = cOrders.filter(
                o =>
                  pIds.includes(o.disbursementRequestId) &&
                  o.status === "executed"
              );
              return exec.length > 0 || pDisbs.some(d => d.status === "paid");
            };

            const [existingContract] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.id, cpRec.contractId));
            let existingSchedule: any[] = [];
            let existingPaymentSystem = "installments";
            if (existingContract?.paymentScheduleJson) {
              try {
                const parsed =
                  typeof existingContract.paymentScheduleJson === "string"
                    ? JSON.parse(existingContract.paymentScheduleJson)
                    : existingContract.paymentScheduleJson;
                if (Array.isArray(parsed)) {
                  existingSchedule = parsed;
                } else if (parsed && typeof parsed === "object") {
                  existingSchedule = Array.isArray(parsed.schedule)
                    ? parsed.schedule
                    : [];
                  if (parsed.paymentSystem)
                    existingPaymentSystem = parsed.paymentSystem;
                }
              } catch (e) {}
            }

            const syncedSchedule = allCps.map((p, idx) => {
              const paid = isCpPaid(p);
              const matchedExisting = Array.isArray(existingSchedule)
                ? existingSchedule.find(
                    (s: any) =>
                      s.id === `cp-${p.id}` ||
                      s.id === `payment-${p.id}` ||
                      s.id === p.id ||
                      idx === s.phaseOrder
                  )
                : null;

              return {
                id: `payment-${p.id}`,
                name: p.phaseName,
                phaseName: p.phaseName,
                amount: parseFloat(String(p.amount)),
                agreedAmount: parseFloat(String(p.amount)),
                paidAmount: paid ? parseFloat(String(p.amount)) : 0,
                status: paid ? "paid" : p.status,
                isPaid: paid,
                dueDate: p.dueDate
                  ? new Intl.DateTimeFormat("en-CA", {
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                    }).format(new Date(p.dueDate))
                  : "",
                notes: p.notes,
                description: p.notes,
                completionPercentage: p.completionPercentage,
                items: Array.isArray(matchedExisting?.items)
                  ? matchedExisting.items
                  : [],
              };
            });

            await db
              .update(contractsEnhanced)
              .set({
                paymentScheduleJson: JSON.stringify({
                  paymentSystem: existingPaymentSystem,
                  schedule: syncedSchedule,
                }),
              })
              .where(eq(contractsEnhanced.id, cpRec.contractId));

            const [c] = await db
              .select()
              .from(contractsEnhanced)
              .where(eq(contractsEnhanced.id, cpRec.contractId));
            if (c?.projectId) {
              const [res] = await db
                .select({
                  total: sql<string>`SUM(CAST(contractAmount AS DECIMAL(15,2)))`,
                })
                .from(contractsEnhanced)
                .where(eq(contractsEnhanced.projectId, c.projectId));
              let changeOrdersTotal = 0;
              try {
                const [coRes] = await db
                  .select({
                    total: sql<string>`COALESCE(SUM(CAST(amount AS DECIMAL(15,2))), 0)`,
                  })
                  .from(projectChangeOrders)
                  .where(
                    and(
                      eq(projectChangeOrders.projectId, c.projectId),
                      ne(projectChangeOrders.status, "rejected")
                    )
                  );
                changeOrdersTotal = parseFloat(coRes?.total || "0");
              } catch {
                changeOrdersTotal = 0;
              }
              const total = parseFloat(res?.total || "0") + changeOrdersTotal;
              await db
                .update(projects)
                .set({ actualCost: total.toString() })
                .where(eq(projects.id, c.projectId));
            }
          }
        } catch (e) {
          console.error("Error syncing paymentScheduleJson for cp payment:", e);
        }
      } else if (
        input.id.startsWith("payment-") ||
        input.id.startsWith("milestone-")
      ) {
        const allContracts = await db
          .select()
          .from(contractsEnhanced)
          .where(isNotNull(contractsEnhanced.paymentScheduleJson));
        for (const c of allContracts) {
          if (!c.paymentScheduleJson) continue;
          try {
            let parsed =
              typeof c.paymentScheduleJson === "string"
                ? JSON.parse(c.paymentScheduleJson)
                : c.paymentScheduleJson;
            if (typeof parsed === "string") parsed = JSON.parse(parsed);
            const sched = Array.isArray(parsed)
              ? parsed
              : parsed?.schedule || [];
            const mIdx = sched.findIndex(
              (item: any, idx: number) =>
                item.id === input.id ||
                `milestone-${c.id}-${idx}` === input.id ||
                `milestone-${c.id}-${idx + 1}` === input.id
            );
            if (mIdx !== -1) {
              sched[mIdx] = {
                ...sched[mIdx],
                name:
                  input.title !== undefined ? input.title : sched[mIdx].name,
                phaseName:
                  input.title !== undefined
                    ? input.title
                    : sched[mIdx].phaseName,
                description:
                  input.description !== undefined
                    ? input.description
                    : sched[mIdx].description,
                completionPercentage:
                  input.completionPercentage !== undefined
                    ? input.completionPercentage
                    : sched[mIdx].completionPercentage,
                dueDate:
                  input.dateMiladi !== undefined
                    ? input.dateMiladi
                    : sched[mIdx].dueDate,
                amount:
                  input.amount !== undefined
                    ? input.amount
                    : sched[mIdx].amount || 0,
              };
              const isObj = !Array.isArray(parsed) && Boolean(parsed?.schedule);
              const newJson = isObj ? { ...parsed, schedule: sched } : sched;
              await db
                .update(contractsEnhanced)
                .set({
                  paymentScheduleJson: JSON.stringify(newJson),
                  updatedAt: new Date(),
                })
                .where(eq(contractsEnhanced.id, c.id));
              break;
            }
          } catch (e) {}
        }
      }

      return { success: true };
    }),

  // ==================== عروض الأسعار ====================

  // إنشاء عرض سعر
  createQuotation: protectedProcedure
    .input(
      z.object({
        entryMethod: z.enum(["manual", "template", "link"]).default("manual"),
        projectId: z.number().optional(),
        requestId: z.number().optional(),
        supplierId: z.number(),
        totalAmount: z.number().min(0),
        finalAmount: z.number().min(0).optional(),
        validUntil: z.date().optional(),
        items: z
          .array(
            z.object({
              boqItemId: z.number().optional(),
              itemName: z.string(),
              quantity: z.number(),
              unit: z.string().trim().max(QUOTATION_UNIT_MAX_LENGTH).optional(),
              unitPrice: z.number(),
              totalPrice: z.number(),
            })
          )
          .optional(),
        notes: z.string().optional(),
        // حقول الضريبة
        includesTax: z.boolean().optional(),
        taxRate: z.number().min(0).max(100).nullable().optional(),
        taxAmount: z.number().nullable().optional(),
        // حقول الخصم
        discountType: z.enum(["percentage", "fixed"]).nullable().optional(),
        discountValue: z.number().nullable().optional(),
        discountAmount: z.number().nullable().optional(),
        documentUrl: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const isLink =
        !!input.documentUrl && input.totalAmount === 0 && !input.items?.length;
      const method = isLink ? "link" : input.entryMethod;
      if (
        method === "link" &&
        (!isLink ||
          (input.finalAmount ?? 0) !== 0 ||
          !/^https?:\/\//i.test(input.documentUrl ?? ""))
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "بيانات الرابط غير صالحة",
        });
      }
      const action =
        method === "link"
          ? "link_add"
          : method === "template"
            ? "template_upload"
            : "add";
      await requireQuotationAccess(db, ctx.user.id, input, action, "add");

      const quotationNumber = generateQuotationNumber();

      const result = await db.insert(quotations).values({
        quotationNumber,
        projectId: input.projectId,
        requestId: input.requestId,
        supplierId: input.supplierId,
        totalAmount: input.totalAmount.toString(),
        finalAmount:
          input.finalAmount?.toString() || input.totalAmount.toString(),
        validUntil: input.validUntil,
        notes: input.notes,
        status: "pending" as const,
        includesTax: input.includesTax || false,
        taxRate: input.taxRate?.toString() || null,
        taxAmount: input.taxAmount?.toString() || null,
        discountType: input.discountType || null,
        discountValue: input.discountValue?.toString() || null,
        discountAmount: input.discountAmount?.toString() || null,
        documentUrl: input.documentUrl || null,
        items: input.items || null,
      } as any);

      const quotationId = result[0].insertId;
      await notifyQuotationCreation(
        quotationId,
        quotationNumber,
        input.requestId || null,
        input.projectId || null,
        input.supplierId
      );

      return { id: quotationId, quotationNumber };
    }),

  // جلب عروض الأسعار للطلب
  getQuotationsByRequest: protectedProcedure
    .input(
      z.object({
        requestId: z.number(),
        permissionScope: z
          .enum(["quotations", "related_record"])
          .default("related_record"),
      })
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      if (input.permissionScope === "quotations")
        await requireQuotationAccess(db, ctx.user.id, input, "view");
      else await requireRelatedQuotationRead(db, ctx.user.id, input);

      const quotationsList = await db
        .select({
          id: quotations.id,
          quotationNumber: quotations.quotationNumber,
          totalAmount: quotations.totalAmount,
          finalAmount: quotations.finalAmount,
          includesTax: quotations.includesTax,
          taxRate: quotations.taxRate,
          taxAmount: quotations.taxAmount,
          discountType: quotations.discountType,
          discountValue: quotations.discountValue,
          discountAmount: quotations.discountAmount,
          negotiatedAmount: quotations.negotiatedAmount,
          approvedAmount: quotations.approvedAmount,
          status: quotations.status,
          validUntil: quotations.validUntil,
          notes: quotations.notes,
          supplierId: quotations.supplierId,
          supplierName: suppliers.name,
          documentUrl: quotations.documentUrl,
          items: quotations.items,
          createdAt: quotations.createdAt,
        })
        .from(quotations)
        .leftJoin(suppliers, eq(quotations.supplierId, suppliers.id))
        .where(
          or(
            eq(quotations.requestId, input.requestId),
            sql`quotations.projectId IN (SELECT id FROM projects WHERE requestId = ${input.requestId})`
          )
        )
        .orderBy(desc(quotations.createdAt));

      return { quotations: quotationsList };
    }),

  // إحصائيات أعداد عروض الأسعار المجمعة لكل طلب
  getQuotationsCountsByRequest: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db) return {};

    const rows = await db
      .select({
        reqId: sql<number>`COALESCE(${quotations.requestId}, ${projects.requestId})`,
        status: quotations.status,
        supplierName: suppliers.name,
        quotationId: quotations.id,
      })
      .from(quotations)
      .leftJoin(projects, eq(quotations.projectId, projects.id))
      .leftJoin(suppliers, eq(quotations.supplierId, suppliers.id));

    const counts: Record<
      number,
      { total: number; hasApproved: boolean; winningSupplier?: string }
    > = {};
    const countedQuotationIdsByReq = new Map<number, Set<number>>();

    rows.forEach(r => {
      const targetReqId = r.reqId;
      if (!targetReqId) return;

      const s = countedQuotationIdsByReq.get(targetReqId) || new Set<number>();
      if (!s.has(r.quotationId)) {
        s.add(r.quotationId);
        countedQuotationIdsByReq.set(targetReqId, s);

        if (!counts[targetReqId]) {
          counts[targetReqId] = { total: 0, hasApproved: false };
        }
        counts[targetReqId].total += 1;
        if (r.status === "accepted" || r.status === "approved") {
          counts[targetReqId].hasApproved = true;
          if (r.supplierName) {
            counts[targetReqId].winningSupplier = r.supplierName;
          }
        }
      }
    });

    return counts;
  }),

  // تحديث حالة عرض السعر
  updateQuotationStatus: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum([
          "pending",
          "negotiating",
          "accepted",
          "rejected",
          "expired",
        ]),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const quotation = await requireQuotationRecordAccess(
        db,
        ctx.user.id,
        input.id,
        "approve"
      );

      await db
        .update(quotations)
        .set({ status: input.status })
        .where(eq(quotations.id, input.id));

      if (input.status === "accepted") {
        await notifyQuotationApproval(
          quotation.id,
          quotation.quotationNumber,
          quotation.requestId,
          quotation.projectId,
          quotation.supplierId,
          quotation.approvedAmount ||
            quotation.finalAmount ||
            quotation.totalAmount
        );
      }

      return { success: true };
    }),

  // بدء التفاوض على عرض السعر
  startNegotiation: protectedProcedure
    .input(
      z.object({
        id: z.number(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      await requireQuotationRecordAccess(
        db,
        ctx.user.id,
        input.id,
        "approve",
        "recommend"
      );

      await db
        .update(quotations)
        .set({
          status: "negotiating",
          negotiatedBy: ctx.user.id,
          negotiatedAt: new Date(),
        })
        .where(eq(quotations.id, input.id));

      return { success: true };
    }),

  // حفظ نتيجة التفاوض
  saveNegotiationResult: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        negotiatedAmount: z.number(),
        negotiationNotes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      await requireQuotationRecordAccess(
        db,
        ctx.user.id,
        input.id,
        "approve",
        "recommend"
      );

      await db
        .update(quotations)
        .set({
          negotiatedAmount: input.negotiatedAmount.toString(),
          negotiationNotes: input.negotiationNotes || null,
          negotiatedBy: ctx.user.id,
          negotiatedAt: new Date(),
        })
        .where(eq(quotations.id, input.id));

      return { success: true };
    }),

  // اعتماد عرض السعر بعد التفاوض
  approveQuotationAfterNegotiation: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        useNegotiatedAmount: z.boolean().default(true), // استخدام المبلغ بعد التفاوض
        approvedAmount: z.string().optional(), // المبلغ المعتمد مباشرة
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const quotation = await requireQuotationRecordAccess(
        db,
        ctx.user.id,
        input.id,
        "approve"
      );

      // تحديد المبلغ المعتمد
      let approvedAmount: string;
      if (input.approvedAmount) {
        approvedAmount = input.approvedAmount;
      } else if (input.useNegotiatedAmount && quotation.negotiatedAmount) {
        approvedAmount = quotation.negotiatedAmount;
      } else {
        approvedAmount = quotation.finalAmount || quotation.totalAmount;
      }

      await db
        .update(quotations)
        .set({
          status: "accepted",
          approvedAmount: approvedAmount,
          notes: input.notes || null,
        })
        .where(eq(quotations.id, input.id));

      await notifyQuotationApproval(
        quotation.id,
        quotation.quotationNumber,
        quotation.requestId,
        quotation.projectId,
        quotation.supplierId,
        approvedAmount
      );

      return {
        success: true,
        approvedAmount: parseFloat(approvedAmount),
      };
    }),

  // اعتماد عروض أسعار متعددة الموردين بحسب البنود (سدانة وكافة البرامج)
  approveSedanaMultiVendorQuotations: protectedProcedure
    .input(
      z.object({
        requestId: z.number(),
        itemVendorSelections: z.array(
          z.object({
            boqItemId: z.number(),
            quotationId: z.number(),
            unitPrice: z.number(),
            totalPrice: z.number(),
            supplierName: z.string().optional(),
          })
        ),
        approvalNotes: z.string().optional(),
        advanceStage: z.boolean().optional().default(false),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      await requireQuotationAccess(db, ctx.user.id, input, "approve");

      const quotationIds = Array.from(
        new Set(input.itemVendorSelections.map(s => s.quotationId))
      );

      // الحصول على المشروع المرتبط بالطلب إن وجد لضمان شمولية البحث والتحديث
      const [proj] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.requestId, input.requestId))
        .limit(1);
      const projId = proj?.id;

      const quotesWhereCondition = projId
        ? or(
            eq(quotations.requestId, input.requestId),
            eq(quotations.projectId, projId)
          )
        : eq(quotations.requestId, input.requestId);

      // 1. تحديث حالات عروض الأسعار بدقة: المختارة تصبح accepted وغير المختارة تعود إلى pending
      if (quotationIds.length > 0) {
        await db
          .update(quotations)
          .set({ status: "accepted" })
          .where(
            and(quotesWhereCondition, inArray(quotations.id, quotationIds))
          );

        await db
          .update(quotations)
          .set({ status: "pending" })
          .where(
            and(quotesWhereCondition, notInArray(quotations.id, quotationIds))
          );
      }

      // 2. تحديث جدول الكميات للطلب وعكس الأسعار الجديدة
      let totalApprovedBaseCost = 0;
      const selectedBoqIds = input.itemVendorSelections.map(s => s.boqItemId);

      const boqWhereCondition = projId
        ? or(
            eq(quantitySchedules.requestId, input.requestId),
            eq(quantitySchedules.projectId, projId)
          )
        : eq(quantitySchedules.requestId, input.requestId);

      for (const sel of input.itemVendorSelections) {
        totalApprovedBaseCost += sel.totalPrice;
        await db
          .update(quantitySchedules)
          .set({
            unitPrice: sel.unitPrice.toString(),
            totalPrice: sel.totalPrice.toString(),
            updatedAt: new Date(),
          })
          .where(
            and(eq(quantitySchedules.id, sel.boqItemId), boqWhereCondition)
          );
      }

      // تصفير أسعار أي بنود لم تعد معتمدة في هذا التحديث
      if (selectedBoqIds.length > 0) {
        await db
          .update(quantitySchedules)
          .set({
            unitPrice: "0",
            totalPrice: "0",
            updatedAt: new Date(),
          })
          .where(
            and(
              boqWhereCondition,
              notInArray(quantitySchedules.id, selectedBoqIds)
            )
          );
      }

      // جلب بيانات عروض الأسعار كاملة لربط معرفات الموردين وأسمائهم
      const allReqQuotes = await db
        .select({
          id: quotations.id,
          quotationNumber: quotations.quotationNumber,
          supplierId: quotations.supplierId,
          supplierName: suppliers.name,
        })
        .from(quotations)
        .leftJoin(suppliers, eq(quotations.supplierId, suppliers.id))
        .where(quotesWhereCondition);

      const quoteMap = new Map(allReqQuotes.map(q => [q.id, q]));

      const enrichedSelections = input.itemVendorSelections.map(sel => {
        const q = quoteMap.get(sel.quotationId);
        return {
          ...sel,
          supplierId: q?.supplierId || (sel as any).supplierId,
          supplierName:
            q?.supplierName ||
            sel.supplierName ||
            `مورد عرض #${q?.quotationNumber || sel.quotationId}`,
        };
      });

      // 3. تحديث التكلفة الفعلية والترسية وخريطة الموردين للطلب في programData
      const [request] = await db
        .select()
        .from(mosqueRequests)
        .where(eq(mosqueRequests.id, input.requestId))
        .limit(1);
      if (request) {
        let pData: any = {};
        try {
          pData = request.programData;
          while (typeof pData === "string") {
            pData = JSON.parse(pData);
          }
        } catch (_) {
          pData = {};
        }
        if (!pData || typeof pData !== "object" || Array.isArray(pData)) {
          pData = {};
        }
        pData.actualMosqueCost = totalApprovedBaseCost;
        pData.baseCost = totalApprovedBaseCost;
        pData.awardedItemVendors = enrichedSelections;

        // مزامنة فورية مع sedanaProcurement لضمان ظهور الموردين والبنود المحدثة في صفحة اعتماد التوريد والعقود
        const sedanaProc = pData.sedanaProcurement || {};
        const newItemSupplierMap: Record<string, any> = {};

        enrichedSelections.forEach(sel => {
          newItemSupplierMap[sel.boqItemId] = {
            supplierId: sel.supplierId,
            supplierName: sel.supplierName,
            quotationId: sel.quotationId,
            unitPrice: sel.unitPrice,
            totalPrice: sel.totalPrice,
          };
        });

        // تنظيف تخصيص الموردين السابقين الذين لم تعد لديهم أي بنود
        const validSupplierKeys = new Set<string>();
        enrichedSelections.forEach(sel => {
          if (sel.supplierId) validSupplierKeys.add(`sup_${sel.supplierId}`);
          if (sel.supplierName)
            validSupplierKeys.add(`name_${sel.supplierName}`);
        });

        const updatedSuppliersAlloc: Record<string, string> = {};
        if (sedanaProc.suppliersAllocation) {
          for (const [key, val] of Object.entries(
            sedanaProc.suppliersAllocation
          )) {
            if (validSupplierKeys.has(key)) {
              updatedSuppliersAlloc[key] = val as string;
            }
          }
        }

        // تنظيف تخصيص البنود غير المعتمدة
        const updatedItemsAlloc: Record<string, string> = {};
        if (sedanaProc.itemsAllocation) {
          for (const [key, val] of Object.entries(sedanaProc.itemsAllocation)) {
            if (newItemSupplierMap[key]) {
              updatedItemsAlloc[key] = val as string;
            }
          }
        }

        pData.sedanaProcurement = {
          ...sedanaProc,
          itemSupplierMap: newItemSupplierMap,
          suppliersAllocation: updatedSuppliersAlloc,
          itemsAllocation: updatedItemsAlloc,
          updatedAt: new Date().toISOString(),
        };

        const primaryQuote = quoteMap.get(quotationIds[0]);

        const updateData: any = {
          programData: pData,
          approvedBudget: totalApprovedBaseCost.toString(),
          updatedAt: new Date(),
        };

        if (primaryQuote) {
          updateData.selectedQuotationId = primaryQuote.quotationNumber;
        }

        // عند اعتماد وترسية عروض الأسعار لطلبات سدانة أو عند طلب الانتقال للمرحلة التالية
        const shouldAdvanceToContracting =
          input.advanceStage || request.programType === "sedana";
        if (shouldAdvanceToContracting) {
          if (
            request.currentStage === "financial_eval_and_approval" ||
            [
              "submitted",
              "initial_review",
              "technical_eval",
              "boq_preparation",
            ].includes(request.currentStage)
          ) {
            updateData.currentStage = "contracting";
            updateData.status = "approved";
            updateData.approvedAt = new Date();
          } else if (request.currentStage === "contracting") {
            updateData.status = "approved";
          }
        }

        await db
          .update(mosqueRequests)
          .set(updateData)
          .where(eq(mosqueRequests.id, input.requestId));

        // تحديث الميزانية والتكلفة الفعلية في المشروع المرتبط إن وجد
        if (proj) {
          const isAdvancingFromFinancial =
            input.advanceStage &&
            request.currentStage === "financial_eval_and_approval";
          await db
            .update(projects)
            .set({
              budget: totalApprovedBaseCost.toString(),
              actualCost: totalApprovedBaseCost.toString(),
              ...(isAdvancingFromFinancial
                ? { completionPercentage: 50, status: "in_progress" as const }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(projects.id, proj.id));

          if (isAdvancingFromFinancial) {
            await db
              .update(projectPhases)
              .set({ status: "completed", completionPercentage: 100 })
              .where(
                and(
                  eq(projectPhases.projectId, proj.id),
                  eq(projectPhases.phaseOrder, 3)
                )
              );

            await db
              .update(projectPhases)
              .set({ status: "in_progress" })
              .where(
                and(
                  eq(projectPhases.projectId, proj.id),
                  eq(projectPhases.phaseOrder, 4)
                )
              );
          }
        }

        // إضافة سجل في تاريخ الطلب
        const notes = input.approvalNotes
          ? `تحديث واعتماد وترسية عروض الأسعار: ${totalApprovedBaseCost.toLocaleString("ar-SA")} ريال (${quotationIds.length} مورد). ${input.approvalNotes}`
          : `تحديث واعتماد وترسية عروض الأسعار: ${totalApprovedBaseCost.toLocaleString("ar-SA")} ريال (${quotationIds.length} مورد)`;

        await db.insert(requestHistory).values({
          requestId: input.requestId,
          userId: ctx.user.id,
          fromStage: request.currentStage,
          toStage: shouldAdvanceToContracting
            ? updateData.currentStage || "contracting"
            : request.currentStage,
          fromStatus: request.status,
          toStatus: shouldAdvanceToContracting ? "approved" : request.status,
          action: "financial_approval",
          notes,
        });

        // إرسال إشعارات اعتماد العروض للموردين
        for (const qId of quotationIds) {
          const [q] = await db
            .select()
            .from(quotations)
            .where(eq(quotations.id, qId))
            .limit(1);
          if (q) {
            await notifyQuotationApproval(
              q.id,
              q.quotationNumber,
              q.requestId,
              q.projectId,
              q.supplierId,
              (q.finalAmount || q.totalAmount || "0").toString()
            );
          }
        }
      }

      return {
        success: true,
        totalApprovedBaseCost,
        approvedQuotationsCount: quotationIds.length,
      };
    }),

  // ==================== الموردين ====================

  // جلب جميع الموردين
  getSuppliers: protectedProcedure
    .input(
      z
        .object({
          type: z
            .enum(["contractor", "supplier", "service_provider"])
            .optional(),
          status: z.enum(["active", "inactive", "blacklisted"]).optional(),
        })
        .optional()
    )
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const filters = [];
      if (input?.type) {
        filters.push(eq(suppliers.type, input.type));
      }
      if (input?.status) {
        filters.push(eq(suppliers.status, input.status));
      }

      const suppliersList = await db
        .select()
        .from(suppliers)
        .where(filters.length > 0 ? and(...filters) : undefined)
        .orderBy(suppliers.name);

      return suppliersList;
    }),

  // إنشاء مورد
  createSupplier: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
        type: z.enum(["contractor", "supplier", "service_provider"]),
        contactPerson: z.string().min(1),
        phone: z.string().min(1),
        email: z.string().email(),
        commercialRegister: z.string().min(1),
        address: z.string().optional(),
        taxNumber: z.string().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const [supplier] = await db.insert(suppliers).values({
        name: input.name,
        type: input.type,
        contactPerson: input.contactPerson,
        phone: input.phone,
        email: input.email,
        commercialRegister: input.commercialRegister,
        address: input.address,
        taxNumber: input.taxNumber,
        notes: input.notes,
        status: "active",
      });

      return { id: supplier.insertId };
    }),

  // تحديث مورد
  updateSupplier: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        name: z.string().optional(),
        type: z.enum(["contractor", "supplier", "service_provider"]).optional(),
        contactPerson: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().email().optional(),
        address: z.string().optional(),
        commercialRegister: z.string().optional(),
        taxNumber: z.string().optional(),
        rating: z.number().min(1).max(5).optional(),
        status: z.enum(["active", "inactive", "blacklisted"]).optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { id, ...updateData } = input;

      await db.update(suppliers).set(updateData).where(eq(suppliers.id, id));

      return { success: true };
    }),

  // ==================== مراحل المشروع ====================

  // تحديث مرحلة
  updatePhase: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        status: z.enum(["pending", "in_progress", "completed"]).optional(),
        completionPercentage: z.number().min(0).max(100).optional(),
        startDate: z.date().optional(),
        endDate: z.date().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      return db.transaction(async tx => {
        await lockFund(tx);
        const { id, ...updateData } = input;

        await tx
          .update(projectPhases)
          .set(updateData)
          .where(eq(projectPhases.id, id));

        // جلب معرف المشروع المرتبط بالمرحلة
        const [phase] = await tx
          .select({
            projectId: projectPhases.projectId,
            phaseOrder: projectPhases.phaseOrder,
            phaseName: projectPhases.phaseName,
          })
          .from(projectPhases)
          .where(eq(projectPhases.id, id));

        if (phase && phase.projectId) {
          // إذا تم إكمال المرحلة الرابعة (التعاقد)، نقوم باعتماد العقد تلقائياً
          if (phase.phaseOrder === 4 && updateData.status === "completed") {
            console.log(
              `[updatePhase] Phase 4 completed for project ${phase.projectId}. Approving contract...`
            );
            await tx
              .update(contractsEnhanced)
              .set({
                status: "approved",
                approvedAt: new Date(),
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(contractsEnhanced.projectId, phase.projectId),
                  or(
                    eq(contractsEnhanced.status, "draft"),
                    eq(contractsEnhanced.status, "pending_approval")
                  )
                )
              );
          }

          // جلب جميع مراحل المشروع لحساب الإجمالي
          const phases = await tx
            .select()
            .from(projectPhases)
            .where(eq(projectPhases.projectId, phase.projectId));

          if (phases.length > 0) {
            const totalCompletion = phases.reduce(
              (sum, p) => sum + (p.completionPercentage || 0),
              0
            );
            const projectPercentage = Math.round(
              totalCompletion / phases.length
            );

            await tx
              .update(projects)
              .set({ completionPercentage: projectPercentage })
              .where(eq(projects.id, phase.projectId));
            await postCompletedProjectSurplus(tx, phase.projectId, ctx.user.id);
          }
        }

        return { success: true };
      });
    }),

  // ==================== الإحصائيات ====================

  // إحصائيات المشاريع
  getStats: protectedProcedure.query(async () => {
    const db = await getDb();
    if (!db)
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "قاعدة البيانات غير متاحة",
      });

    const [stats] = await db
      .select({
        total: sql<number>`COUNT(*)`,
        planning: sql<number>`SUM(CASE WHEN status = 'planning' THEN 1 ELSE 0 END)`,
        inProgress: sql<number>`SUM(CASE WHEN status != 'completed' THEN 1 ELSE 0 END)`,
        completed: sql<number>`SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END)`,
        onHold: sql<number>`SUM(CASE WHEN status = 'on_hold' THEN 1 ELSE 0 END)`,
        totalBudget: sql<string>`SUM(CAST(budget AS DECIMAL(15,2)))`,
        totalActualCost: sql<string>`SUM(CAST(actualCost AS DECIMAL(15,2)))`,
      })
      .from(projects);

    return stats;
  }),

  // جلب المشروع المرتبط بطلب
  getByRequestId: protectedProcedure
    .input(z.object({ requestId: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const project = await db
        .select()
        .from(projects)
        .where(eq(projects.requestId, input.requestId))
        .limit(1);

      if (project.length === 0) return null;
      const proj = project[0];

      // جلب العقود (من جدول contracts_enhanced)
      const projectContracts = await db
        .select({
          id: contractsEnhanced.id,
          contractNumber: contractsEnhanced.contractNumber,
          contractType: contractsEnhanced.contractType,
          amount: contractsEnhanced.contractAmount,
          status: contractsEnhanced.status,
          startDate: contractsEnhanced.startDate,
          endDate: contractsEnhanced.endDate,
          supplierName: contractsEnhanced.secondPartyName,
          paymentScheduleJson: contractsEnhanced.paymentScheduleJson,
          managementPercentage: contractsEnhanced.managementPercentage,
        })
        .from(contractsEnhanced)
        .where(
          or(
            eq(contractsEnhanced.projectId, proj.id),
            proj.requestId
              ? eq(contractsEnhanced.requestId, proj.requestId)
              : sql`1=0`
          )
        );

      projectContracts.forEach((c: any) => {
        let val = c.paymentScheduleJson;
        while (typeof val === "string") {
          try {
            val = JSON.parse(val);
          } catch {
            break;
          }
        }
        c.paymentScheduleJson = val;
        if (
          val &&
          typeof val === "object" &&
          !Array.isArray(val) &&
          val.paymentSystem
        ) {
          c.paymentSystem = val.paymentSystem;
        }
      });

      const contractIds = projectContracts.map(c => c.id);

      // جلب دفعات العقود
      const allContractPayments =
        contractIds.length > 0
          ? await db
              .select()
              .from(contractPayments)
              .where(inArray(contractPayments.contractId, contractIds))
          : [];

      // استبعاد طلبات الصندوق من جدول دفعات المشروع ومجاميع العقد.
      const projectDisbursements = await db
        .select()
        .from(disbursementRequests)
        .where(
          and(
            isNull(disbursementRequests.fundRestrictionType),
            contractIds.length > 0
              ? or(
                  eq(disbursementRequests.projectId, proj.id),
                  inArray(disbursementRequests.contractId, contractIds)
                )
              : eq(disbursementRequests.projectId, proj.id)
          )
        )
        .orderBy(desc(disbursementRequests.createdAt));

      // جلب تقارير الإنجاز لهذا المشروع
      const projectProgressReports = await db
        .select()
        .from(progressReports)
        .where(eq(progressReports.projectId, proj.id))
        .orderBy(desc(progressReports.createdAt));

      // جلب أوامر الصرف المرتبطة بطلبات الصرف لهذا المشروع
      const disbIds = projectDisbursements.map(d => d.id);
      const projectOrders =
        disbIds.length > 0
          ? await db
              .select()
              .from(disbursementOrders)
              .where(inArray(disbursementOrders.disbursementRequestId, disbIds))
          : [];

      // جلب الدفعات اليدوية
      const manualPayments = await db
        .select()
        .from(payments)
        .where(eq(payments.projectId, proj.id))
        .orderBy(desc(payments.createdAt));

      // توحيد الدفعات
      const unifiedPayments: any[] = [];

      // 1. إضافة دفعات العقود المجدولة
      allContractPayments.forEach(cp => {
        const isAdvance =
          cp.phaseOrder === 1 ||
          (cp.phaseName &&
            (cp.phaseName.includes("مقدمة") ||
              cp.phaseName.includes("المقدمة")));
        const cleanId = String(cp.id);

        const linkedDisb = projectDisbursements.find(
          d =>
            d.contractPaymentId === cp.id ||
            (isAdvance &&
              (d.paymentType === "advance" || (d as any).isAdvancePayment))
        );
        const linkedOrder = linkedDisb
          ? projectOrders.find(o => o.disbursementRequestId === linkedDisb.id)
          : null;
        const rawDate =
          linkedOrder?.executedAt ||
          linkedDisb?.dateMiladi ||
          cp.dueDate ||
          cp.createdAt;

        let paymentStatus = "pending";
        let paidAtDate = null;

        if ((linkedOrder as any)?.status === "executed") {
          paymentStatus = "paid";
          paidAtDate = linkedOrder?.executedAt || cp.paidAt;
        } else if (
          cp.status === "paid" &&
          (!linkedDisb || (linkedDisb as any).status === "paid") &&
          (!linkedOrder || (linkedOrder as any).status === "executed")
        ) {
          paymentStatus = "paid";
          paidAtDate = cp.paidAt;
        } else if (
          (linkedOrder as any)?.status === "approved" ||
          (linkedDisb as any)?.status === "approved" ||
          (linkedDisb as any)?.status === "pending" ||
          (linkedDisb as any)?.status === "pending_executive" ||
          (cp as any).status === "due"
        ) {
          paymentStatus = "due";
        } else {
          paymentStatus = cp.status === "paid" ? "paid" : "pending";
        }

        const hasDisb = projectDisbursements.some(d => {
          if (d.status === "rejected") return false;
          if (d.contractPaymentId && String(d.contractPaymentId) === cleanId)
            return true;
          if (
            isAdvance &&
            (d.paymentType === "advance" || (d as any).isAdvancePayment)
          )
            return true;
          return false;
        });

        const hasReport = projectProgressReports.some(r => {
          if (r.status === "rejected" || r.status === "revoked") return false;
          const ws = r.workSummary || "";
          if (
            ws.includes(`[معرف الدفعة: cp-${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: ${cleanId}]`)
          ) {
            return true;
          }
          const paymentTitle = `تقرير إنجاز - ${cp.phaseName || `الدفعة ${cp.phaseOrder}`}`;
          if (r.title === paymentTitle) return true;
          if (
            cp.phaseName &&
            cp.phaseName.trim() !== "" &&
            r.title.includes(cp.phaseName.trim())
          ) {
            return true;
          }
          return false;
        });

        unifiedPayments.push({
          id: `cp-${cp.id}`,
          paymentNumber: `PLAN-${cp.id}`,
          paymentType: isAdvance ? "advance" : "progress",
          amount: cp.amount,
          status: paymentStatus,
          description: cp.phaseName,
          date: rawDate,
          paidAt: paidAtDate,
          source: "contract",
          workDescription: cp.notes,
          completionPercentage:
            cp.completionPercentage !== null &&
            cp.completionPercentage !== undefined
              ? cp.completionPercentage
              : null,
          hasDisbursementRequest: hasDisb,
          hasProgressReport: hasReport,
        });
      });

      // 2. إضافة الدفعات اليدوية
      manualPayments.forEach(p => {
        const cleanId = String(p.id);

        const linkedDisb = projectDisbursements.find(d => d.paymentId === p.id);
        const linkedOrder = linkedDisb
          ? projectOrders.find(o => o.disbursementRequestId === linkedDisb.id)
          : null;
        const rawDate =
          linkedOrder?.executedAt || linkedDisb?.dateMiladi || p.createdAt;

        let paymentStatus = "pending";
        let paidAtDate = null;

        if ((linkedOrder as any)?.status === "executed") {
          paymentStatus = "paid";
          paidAtDate = linkedOrder?.executedAt || p.paidAt;
        } else if (
          p.status === "paid" &&
          (!linkedDisb || (linkedDisb as any).status === "paid") &&
          (!linkedOrder || (linkedOrder as any).status === "executed")
        ) {
          paymentStatus = "paid";
          paidAtDate = p.paidAt;
        } else if (
          (linkedOrder as any)?.status === "approved" ||
          (linkedDisb as any)?.status === "approved" ||
          (linkedDisb as any)?.status === "pending" ||
          (linkedDisb as any)?.status === "pending_executive" ||
          (p as any).status === "due"
        ) {
          paymentStatus = "due";
        } else {
          paymentStatus = p.status === "paid" ? "paid" : "pending";
        }

        const hasDisb = projectDisbursements.some(d => {
          if (d.status === "rejected") return false;
          if (d.paymentId && String(d.paymentId) === cleanId) return true;
          return false;
        });

        const hasReport = projectProgressReports.some(r => {
          if (r.status === "rejected" || r.status === "revoked") return false;
          const ws = r.workSummary || "";
          if (
            ws.includes(`[معرف الدفعة: manual-${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: ${cleanId}]`)
          ) {
            return true;
          }
          const paymentTitle = `تقرير إنجاز - ${p.description || p.paymentNumber}`;
          if (r.title === paymentTitle) return true;
          if (
            p.description &&
            p.description.trim() !== "" &&
            r.title.includes(p.description.trim())
          ) {
            return true;
          }
          return false;
        });

        unifiedPayments.push({
          id: `manual-${p.id}`,
          paymentNumber: p.paymentNumber,
          paymentType: p.paymentType,
          amount: p.amount,
          status: paymentStatus,
          description: p.description,
          date: rawDate,
          paidAt: paidAtDate,
          source: "manual",
          workDescription: p.description,
          completionPercentage:
            p.completionPercentage !== null &&
            p.completionPercentage !== undefined
              ? p.completionPercentage
              : null,
          hasDisbursementRequest: hasDisb,
          hasProgressReport: hasReport,
        });
      });

      // 3. إضافة طلبات الصرف والمستخلصات المرفوعة مباشرة (غير المرتبطة بـ contractPayment أو payment)
      const unlinkedDisbs = projectDisbursements.filter(
        d =>
          d.status !== "rejected" &&
          !allContractPayments.some(cp => cp.id === d.contractPaymentId) &&
          !manualPayments.some(mp => mp.id === d.paymentId)
      );

      unlinkedDisbs.forEach(d => {
        const cleanId = String(d.id);
        const agreedAmount = parseFloat(String(d.amount || "0"));

        const ordersForDisb = projectOrders.filter(
          o => o.disbursementRequestId === d.id
        );
        const executedOrders = ordersForDisb.filter(
          o => o.status === "executed"
        );

        let paidAmount = 0;
        if (executedOrders.length > 0) {
          paidAmount = executedOrders.reduce(
            (sum, o) => sum + parseFloat(String(o.amount || "0")),
            0
          );
        } else if (d.status === "paid") {
          paidAmount = agreedAmount;
        }

        const isFullyPaid =
          d.status === "paid" ||
          (paidAmount >= agreedAmount && agreedAmount > 0);
        const isPartiallyPaid = !isFullyPaid && paidAmount > 0;

        let paymentStatus = "pending";
        let paidAtDate = null;

        if (isFullyPaid) {
          paymentStatus = "paid";
          paidAtDate =
            executedOrders[0]?.executedAt || d.dateMiladi || d.createdAt;
        } else if (isPartiallyPaid) {
          paymentStatus = "partially_paid";
          paidAtDate =
            executedOrders[0]?.executedAt || d.dateMiladi || d.createdAt;
        } else if (
          ordersForDisb.some(o => o.status === "approved") ||
          d.status === "approved" ||
          d.status === "pending" ||
          d.status === "pending_executive"
        ) {
          paymentStatus = "due";
        } else {
          paymentStatus = d.status || "pending";
        }

        const rawDate =
          executedOrders[0]?.executedAt || d.dateMiladi || d.createdAt;

        const hasReport = projectProgressReports.some(r => {
          if (r.status === "rejected" || r.status === "revoked") return false;
          const ws = r.workSummary || "";
          if (
            ws.includes(`[معرف المستخلص: disb-${cleanId}]`) ||
            ws.includes(`[معرف المستخلص: ${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: disb-${cleanId}]`) ||
            ws.includes(`[معرف الدفعة: ${cleanId}]`)
          ) {
            return true;
          }
          const expectedTitle = `تقرير إنجاز - ${d.title || d.requestNumber}`;
          return r.title === expectedTitle;
        });

        const isProgressDisb = Boolean(
          d.title?.startsWith("طلب صرف") ||
            d.description?.includes("تقرير إنجاز") ||
            d.description?.includes("[معرف المستخلص:") ||
            d.description?.includes("[معرف الدفعة:")
        );

        const linkedDisbReqs = projectDisbursements.filter(
          other =>
            other.id !== d.id &&
            (other.description?.includes(`[معرف المستخلص: disb-${cleanId}]`) ||
              other.description?.includes(`[معرف المستخلص: ${cleanId}]`) ||
              other.description?.includes(`[معرف الدفعة: disb-${cleanId}]`) ||
              other.description?.includes(`[معرف الدفعة: ${cleanId}]`))
        );
        const hasLinkedDisbursement = linkedDisbReqs.length > 0;

        let effectiveAgreedAmount = agreedAmount;
        if (effectiveAgreedAmount === 0 && hasLinkedDisbursement) {
          effectiveAgreedAmount = parseFloat(
            String(linkedDisbReqs[0].amount || "0")
          );
        }

        unifiedPayments.push({
          id: `disb-${d.id}`,
          paymentNumber: d.requestNumber,
          paymentType: d.paymentType || "progress",
          amount: effectiveAgreedAmount,
          agreedAmount: effectiveAgreedAmount,
          paidAmount: paidAmount,
          status: paymentStatus,
          description: d.title || d.description || `مستخلص ${d.requestNumber}`,
          date: rawDate,
          paidAt: paidAtDate,
          source: isProgressDisb ? "disbursement" : "milestone",
          workDescription: (d as any).workDescription || d.description,
          completionPercentage:
            d.completionPercentage !== null &&
            d.completionPercentage !== undefined
              ? d.completionPercentage
              : null,
          contractId: d.contractId || undefined,
          hasDisbursementRequest: isProgressDisb || hasLinkedDisbursement,
          hasProgressReport: hasReport,
          items: [],
        });
      });

      return {
        ...proj,
        contracts: projectContracts,
        payments: unifiedPayments,
      };
    }),

  // تحديث نسبة الإنجاز المخطط والمعالم الرئيسية للمشروع
  updateProgressAndMilestones: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        plannedProgress: z.number().min(0).max(100).optional(),
        completionPercentage: z.number().min(0).max(100).optional(),
        actualStartDate: z.string().optional(),
        milestones: z
          .array(
            z.object({
              title: z.string(),
              dueDate: z.string().optional(),
              actualStartDate: z.string().optional(),
              status: z.string().optional(),
              targetProgress: z.number().min(0).max(100).optional(),
              notes: z.string().optional(),
            })
          )
          .optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const updateData: any = {};
      if (input.plannedProgress !== undefined) {
        updateData.plannedProgress = input.plannedProgress;
      }
      if (input.completionPercentage !== undefined) {
        updateData.completionPercentage = input.completionPercentage;
      }
      if (
        input.actualStartDate !== undefined &&
        input.actualStartDate.trim() !== ""
      ) {
        updateData.startDate = new Date(input.actualStartDate);
      }
      if (input.milestones !== undefined) {
        updateData.milestones = JSON.stringify(input.milestones);
      }

      await updateProjectAndSettleSurplus(
        db,
        input.id,
        updateData,
        ctx.user.id
      );
      return { success: true };
    }),

  // ==================== تفاصيل البيانات المالية والدعم للمشروع ====================
  getFinancialData: protectedProcedure
    .input(z.object({ projectId: z.number(), scope: z.literal("project").optional() }))
    .query(async ({ input, ctx }) => {
      const { calculateUserPermissions } = await import("../permissions");
      const permissions = await calculateUserPermissions(ctx.user.id);
      const canReadFinancials = projectAccess(permissions).canViewFinancials;
      const relatedRead = ["contracts.view", "contracts.create", "contracts.edit", "disbursements.view", "disbursements.create", "disbursements.create_project_linked", "receipt_vouchers.view", "receipt_vouchers.create_project"].some(permission => permissions.includes(permission));
      if (!canReadFinancials && (input.scope === "project" || !relatedRead)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية عرض مالية المشروع" });
      }
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const [financialDetail] = await db
        .select()
        .from(projectFinancialDetails)
        .where(eq(projectFinancialDetails.projectId, input.projectId));

      const [project] = await db
        .select()
        .from(projects)
        .where(eq(projects.id, input.projectId));

      if (!project)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "المشروع غير موجود",
        });

      // جلب جميع عروض الأسعار المتاحة للمشروع
      const allQuotations = await db
        .select({
          id: quotations.id,
          quotationNumber: quotations.quotationNumber,
          totalAmount: quotations.totalAmount,
          finalAmount: quotations.finalAmount,
          negotiatedAmount: quotations.negotiatedAmount,
          approvedAmount: quotations.approvedAmount,
          status: quotations.status,
          createdAt: quotations.createdAt,
          supplierId: quotations.supplierId,
          supplierName: suppliers.name,
          supplierCommercialRegister: suppliers.commercialRegister,
          supplierPhone: suppliers.phone,
          supplierEmail: suppliers.email,
        })
        .from(quotations)
        .leftJoin(suppliers, eq(quotations.supplierId, suppliers.id))
        .where(
          or(
            eq(quotations.projectId, input.projectId),
            project.requestId
              ? eq(quotations.requestId, project.requestId)
              : sql`1=0`
          )
        );

      // جلب العقد المرتبط بالمشروع إن وجد لاستخراج قيمة العقد والأجور الإدارية للجمعية والمورد المتعاقد معه
      const [contract] = await db
        .select({
          id: contractsEnhanced.id,
          contractNumber: contractsEnhanced.contractNumber,
          contractTitle: contractsEnhanced.contractTitle,
          contractAmount: contractsEnhanced.contractAmount,
          managementPercentage: contractsEnhanced.managementPercentage,
          status: contractsEnhanced.status,
          supportingEntity: contractsEnhanced.supportingEntity,
          supportType: contractsEnhanced.supportType,
          supportedAmount: contractsEnhanced.supportedAmount,
          supplierId: contractsEnhanced.supplierId,
          secondPartyName: contractsEnhanced.secondPartyName,
          startDate: contractsEnhanced.startDate,
          endDate: contractsEnhanced.endDate,
          createdAt: contractsEnhanced.createdAt,
        })
        .from(contractsEnhanced)
        .where(
          or(
            eq(contractsEnhanced.projectId, input.projectId),
            project.requestId
              ? eq(contractsEnhanced.requestId, project.requestId)
              : sql`1=0`
          )
        )
        .orderBy(desc(contractsEnhanced.createdAt))
        .limit(1);

      // تحديد عرض السعر المعتمد:
      // 1. إذا وُجد عقد مرتبط وله مورد، يُعتمد عرض السعر المقبول/المعتمد لذلك المورد أولاً
      // 2. أو العرض المحدد مسبقاً في approvedQuotationId (إن لم يكن هناك عقد لمورد مختلف)
      // 3. أو العرض الذي حالته approved أو accepted
      // 4. أول عرض متاح كخيار أخير
      let approvedQuotation = null;
      if (contract?.supplierId) {
        approvedQuotation =
          allQuotations.find(
            q =>
              q.supplierId === contract.supplierId &&
              (q.status === "accepted" || q.status === "approved")
          ) ||
          allQuotations.find(q => q.supplierId === contract.supplierId) ||
          null;
      }
      if (!approvedQuotation && financialDetail?.approvedQuotationId) {
        approvedQuotation =
          allQuotations.find(
            q => q.id === financialDetail.approvedQuotationId
          ) || null;
      }
      if (!approvedQuotation) {
        approvedQuotation =
          allQuotations.find(
            q => q.status === "approved" || q.status === "accepted"
          ) ||
          allQuotations[0] ||
          null;
      }

      // جلب سندات القبض
      await resequenceVoucherNumbers(db);
      const vouchers = await db
        .select({
          id: receiptVouchers.id,
          voucherNumber: receiptVouchers.voucherNumber,
          projectId: receiptVouchers.projectId,
          category: receiptVouchers.category,
          donationPurposeId: receiptVouchers.donationPurposeId,
          donationPurposeName: receiptVouchers.donationPurposeName,
          amount: receiptVouchers.amount,
          receiptDate: receiptVouchers.receiptDate,
          payerName: receiptVouchers.payerName,
          paymentMethod: receiptVouchers.paymentMethod,
          referenceNumber: receiptVouchers.referenceNumber,
          bankName: receiptVouchers.bankName,
          attachmentUrl: receiptVouchers.attachmentUrl,
          notes: receiptVouchers.notes,
          status: receiptVouchers.status,
          rejectionReason: receiptVouchers.rejectionReason,
          createdAt: receiptVouchers.createdAt,
          createdById: receiptVouchers.createdById,
          creatorName: users.name,
        })
        .from(receiptVouchers)
        .leftJoin(users, eq(receiptVouchers.createdById, users.id))
        .where(eq(receiptVouchers.projectId, input.projectId))
        .orderBy(desc(receiptVouchers.receiptDate));

      // جلب طلبات الصرف غير المرفوضة للمشروع لحساب مبالغ التمويل من الحساب العام للجمعية (دين على الداعم)
      const projectDisbursements = await db
        .select()
        .from(disbursementRequests)
        .where(
          and(
            eq(disbursementRequests.projectId, input.projectId),
            ne(disbursementRequests.status, "rejected")
          )
        );

      let autoAssociationFunding = 0;
      const associationFundedRequests: Array<{
        id: number;
        requestNumber: string;
        title: string | null;
        amount: number;
        coveredAmount: number;
        dateMiladi: string | null;
        status: string | null;
      }> = [];

      for (const req of projectDisbursements) {
        const desc = req.description || "";
        const attachments = req.attachmentsJson || "";
        let isGenAccount =
          desc.includes("الحساب العام للجمعية") ||
          desc.includes("تم التوجيه بالصرف من الحساب العام");
        let coveredAmount = 0;

        if (attachments.includes("general_account_coverage")) {
          isGenAccount = true;
          try {
            const parsed = JSON.parse(attachments);
            const genItem = Array.isArray(parsed)
              ? parsed.find(
                  (item: any) => item.name === "general_account_coverage"
                )
              : null;
            if (genItem && genItem.url) {
              const info = JSON.parse(genItem.url);
              coveredAmount = parseFloat(info.funderDeficit || "0");
            }
          } catch (e) {
            // fallback
          }
        }

        if (!coveredAmount && isGenAccount) {
          const match = desc.match(/العجز البالغ\s*\(?([0-9.,]+)/);
          if (match) {
            coveredAmount = parseFloat(match[1].replace(/,/g, "")) || 0;
          } else {
            coveredAmount = parseFloat(req.amount || "0");
          }
        }

        if (isGenAccount && coveredAmount > 0) {
          autoAssociationFunding += coveredAmount;
          associationFundedRequests.push({
            id: req.id,
            requestNumber: req.requestNumber,
            title: req.title,
            amount: parseFloat(req.amount || "0"),
            coveredAmount,
            dateMiladi: req.dateMiladi ? req.dateMiladi.toString() : null,
            status: req.status,
          });
        }
      }

      const manualAssociationFunding = parseFloat(
        financialDetail?.associationFundingAmount || "0"
      );
      const totalAssociationFunding =
        manualAssociationFunding > 0
          ? manualAssociationFunding
          : autoAssociationFunding;

      // جلب أوامر التغيير النشطة (غير المرفوضة) للمشروع لحساب إجمالي مبالغ أوامر التغيير
      const projectOrders = await db
        .select({
          id: projectChangeOrders.id,
          orderNumber: projectChangeOrders.orderNumber,
          title: projectChangeOrders.title,
          amount: projectChangeOrders.amount,
          status: projectChangeOrders.status,
          createdAt: projectChangeOrders.createdAt,
          disbursementRequestId: projectChangeOrders.disbursementRequestId,
          disbursementStatus: disbursementRequests.status,
        })
        .from(projectChangeOrders)
        .leftJoin(
          disbursementRequests,
          eq(projectChangeOrders.disbursementRequestId, disbursementRequests.id)
        )
        .where(
          and(
            eq(projectChangeOrders.projectId, input.projectId),
            ne(projectChangeOrders.status, "rejected")
          )
        );

      const activeOrders = projectOrders.filter(
        o => o.status !== "rejected" && o.disbursementStatus !== "rejected"
      );

      const changeOrdersTotal = activeOrders.reduce(
        (sum, o) => sum + (parseFloat(o.amount?.toString() || "0") || 0),
        0
      );

      return {
        financialDetail: financialDetail || null,
        contract: contract || null,
        approvedQuotation: approvedQuotation || null,
        allQuotations,
        receiptVouchers: vouchers,
        changeOrders: activeOrders,
        changeOrdersTotal,
        associationFunding: {
          totalAmount: totalAssociationFunding,
          autoCalculatedAmount: autoAssociationFunding,
          manualAmount: manualAssociationFunding,
          notes: financialDetail?.associationFundingNotes || "",
          debtStatus:
            "دين / مستحق على الداعم يجب تسديده للجمعية فور تحصيل باقي الدعم",
          requests: associationFundedRequests,
        },
      };
    }),

  upsertFinancialDetails: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        approvedQuotationId: z.number().nullable().optional(),
        supportEntity: z.string().optional(),
        customSupportEntity: z.string().optional(),
        supportAmount: z.number().optional(),
        adminFeeType: z.enum(["percentage", "fixed"]).optional(),
        adminFeeValue: z.number().optional(),
        adminFeeAmount: z.number().optional(),
        associationFundingAmount: z.number().optional(),
        associationFundingNotes: z.string().optional(),
        supportSources: z
          .array(
            z.object({
              entity: z.string(),
              customEntity: z.string().optional(),
              amount: z.number(),
              notes: z.string().optional(),
            })
          )
          .optional(),
        supportSourcesJson: z.string().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      if (!projectAccess(userPermissions).canEditSupportAndFees) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }

      const [existing] = await db
        .select()
        .from(projectFinancialDetails)
        .where(eq(projectFinancialDetails.projectId, input.projectId));

      const supportSourcesJson = input.supportSources
        ? JSON.stringify(input.supportSources)
        : (input.supportSourcesJson ?? null);

      const calculatedTotalSupport =
        input.supportSources && input.supportSources.length > 0
          ? input.supportSources.reduce(
              (sum, item) => sum + (item.amount || 0),
              0
            )
          : input.supportAmount;

      const primarySupportEntity =
        input.supportSources && input.supportSources.length > 0
          ? input.supportSources.length === 1
            ? input.supportSources[0].entity
            : "عدة داعمين"
          : (input.supportEntity ?? "");

      const primaryCustomSupportEntity =
        input.supportSources && input.supportSources.length === 1
          ? (input.supportSources[0].customEntity ?? "")
          : (input.customSupportEntity ?? "");

      const feeAmount =
        input.adminFeeType === "fixed"
          ? (input.adminFeeValue ?? input.adminFeeAmount ?? 0)
          : (input.adminFeeAmount ?? 0);

      const values: any = {
        projectId: input.projectId,
        approvedQuotationId: input.approvedQuotationId ?? null,
        supportEntity: primarySupportEntity,
        customSupportEntity: primaryCustomSupportEntity,
        supportAmount: calculatedTotalSupport?.toString() ?? "0.00",
        adminFeeType: input.adminFeeType ?? "percentage",
        adminFeeValue: input.adminFeeValue?.toString() ?? "0.00",
        adminFeeAmount: feeAmount?.toString() ?? "0.00",
        associationFundingAmount:
          input.associationFundingAmount?.toString() ?? "0.00",
        associationFundingNotes: input.associationFundingNotes ?? "",
        supportSourcesJson: supportSourcesJson,
        notes: input.notes ?? "",
      };

      if (existing) {
        await db
          .update(projectFinancialDetails)
          .set(values)
          .where(eq(projectFinancialDetails.id, existing.id));
      } else {
        await db.insert(projectFinancialDetails).values(values);
      }

      // مزامنة الأجور الإدارية ونسبة الجمعية في أي عقد مرتبط بالمشروع
      const [project] = await db
        .select({ id: projects.id, requestId: projects.requestId })
        .from(projects)
        .where(eq(projects.id, input.projectId));

      const linkedContracts = await db
        .select()
        .from(contractsEnhanced)
        .where(
          or(
            eq(contractsEnhanced.projectId, input.projectId),
            project?.requestId
              ? eq(contractsEnhanced.requestId, project.requestId)
              : sql`1=0`
          )
        );

      if (linkedContracts && linkedContracts.length > 0) {
        for (const c of linkedContracts) {
          const contractAmt = parseFloat(c.contractAmount || "0");
          let newManagementPct = 0;
          if (input.adminFeeType === "percentage") {
            newManagementPct = input.adminFeeValue ?? 0;
          } else {
            const fixedAmt = feeAmount;
            newManagementPct =
              contractAmt > 0
                ? parseFloat(((fixedAmt / contractAmt) * 100).toFixed(2))
                : 0;
          }

          const contractUpdates: any = {
            managementPercentage: newManagementPct.toFixed(2),
            updatedAt: new Date(),
          };

          if (input.supportSources && input.supportSources.length > 0) {
            contractUpdates.supportingEntity = supportSourcesJson;
            contractUpdates.supportedAmount =
              calculatedTotalSupport?.toString() ?? c.supportedAmount;
          }

          await db
            .update(contractsEnhanced)
            .set(contractUpdates)
            .where(eq(contractsEnhanced.id, c.id));
        }
      }

      return { success: true };
    }),

  getAllReceiptVouchers: protectedProcedure
    .input(
      z
        .object({
          projectId: z.number().optional(),
          status: z.string().optional(),
          search: z.string().optional(),
        })
        .optional()
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      if (
        !userPermissions.includes("receipt_vouchers.view") &&
        !userPermissions.includes("receipt_vouchers") &&
        !userPermissions.includes("financial_reports.receipt_vouchers") &&
        !userPermissions.includes("financial_reports") &&
        !userPermissions.includes("financial_report")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لعرض سندات القبض",
        });
      }
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      await resequenceVoucherNumbers(db);

      const filters: any[] = [];
      if (input?.projectId) {
        filters.push(eq(receiptVouchers.projectId, input.projectId));
      }
      if (input?.status && input.status !== "all") {
        filters.push(eq(receiptVouchers.status, input.status));
      }

      const rows = await db
        .select({
          id: receiptVouchers.id,
          voucherNumber: receiptVouchers.voucherNumber,
          projectId: receiptVouchers.projectId,
          category: receiptVouchers.category,
          donationPurposeName: receiptVouchers.donationPurposeName,
          amount: receiptVouchers.amount,
          receiptDate: receiptVouchers.receiptDate,
          payerName: receiptVouchers.payerName,
          paymentMethod: receiptVouchers.paymentMethod,
          referenceNumber: receiptVouchers.referenceNumber,
          bankName: receiptVouchers.bankName,
          attachmentUrl: receiptVouchers.attachmentUrl,
          notes: receiptVouchers.notes,
          status: receiptVouchers.status,
          rejectionReason: receiptVouchers.rejectionReason,
          isException: receiptVouchers.isException,
          exceptionApprovedBy: receiptVouchers.exceptionApprovedBy,
          exceptionApprovedAt: receiptVouchers.exceptionApprovedAt,
          exceptionReason: receiptVouchers.exceptionReason,
          approvedBy: receiptVouchers.approvedBy,
          approvedAt: receiptVouchers.approvedAt,
          createdAt: receiptVouchers.createdAt,
          projectName: projects.name,
          projectNumber: projects.projectNumber,
        })
        .from(receiptVouchers)
        .leftJoin(projects, eq(receiptVouchers.projectId, projects.id))
        .where(filters.length > 0 ? and(...filters) : undefined)
        .orderBy(desc(receiptVouchers.createdAt));

      if (input?.search && input.search.trim() !== "") {
        const searchLower = input.search.trim().toLowerCase();
        return rows.filter(
          r =>
            (r.voucherNumber &&
              r.voucherNumber.toLowerCase().includes(searchLower)) ||
            (r.payerName && r.payerName.toLowerCase().includes(searchLower)) ||
            (r.projectName &&
              r.projectName.toLowerCase().includes(searchLower)) ||
            (r.projectNumber &&
              r.projectNumber.toLowerCase().includes(searchLower)) ||
            (r.referenceNumber &&
              r.referenceNumber.toLowerCase().includes(searchLower)) ||
            (r.notes && r.notes.toLowerCase().includes(searchLower))
        );
      }

      return rows;
    }),

  createReceiptVoucher: protectedProcedure
    .input(
      z.object({
        source: z.literal("project_financials").optional(),
        projectId: z.number().optional().nullable(),
        category: z
          .enum(["project_linked", "restricted", "unrestricted"])
          .optional(),
        donationPurposeId: z.number().int().positive().optional(),
        amount: z.number().positive("يرجى إدخال مبلغ صحيح أكبر من 0"),
        receiptDate: z.string().min(1, "يرجى تحديد تاريخ القبض"),
        payerName: z.string().optional(),
        paymentMethod: z.string().optional(),
        referenceNumber: z.string().optional(),
        bankName: z.string().optional(),
        attachmentUrl: z.string().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);

      if (input.source === "project_financials" && !projectAccess(userPermissions).canAddReceiptVoucher) {
        throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية إضافة سند من مالية المشروع" });
      }

      const category = input.projectId
        ? "project_linked"
        : input.category || "unrestricted";
      if ((category === "project_linked") !== Boolean(input.projectId)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "نوع السند لا يطابق ربط المشروع",
        });
      }

      const hasCategoryPerm =
        (category === "project_linked" &&
          (userPermissions.includes("receipt_vouchers.create_project") ||
            userPermissions.includes("projects.add_receipt_voucher"))) ||
        (category === "restricted" &&
          userPermissions.includes("receipt_vouchers.create_restricted")) ||
        (category === "unrestricted" &&
          userPermissions.includes("receipt_vouchers.create_unrestricted"));

      if (!hasCategoryPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لتسجيل سند قبض من هذا النوع",
        });
      }

      const voucherNumber = await resequenceVoucherNumbers(db);
      let purpose: typeof categories.$inferSelect | undefined;
      if (category === "restricted") {
        if (!input.donationPurposeId)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "مصرف التبرع مطلوب",
          });
        [purpose] = await db
          .select()
          .from(categories)
          .where(
            and(
              eq(categories.id, input.donationPurposeId),
              eq(categories.type, "donation_purposes"),
              eq(categories.isActive, true)
            )
          )
          .limit(1);
        if (!purpose)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "مصرف التبرع غير صالح",
          });
      }

      await db.insert(receiptVouchers).values({
        voucherNumber,
        projectId:
          input.projectId && input.projectId > 0 ? input.projectId : null,
        category,
        donationPurposeId: purpose?.id || null,
        donationPurposeName: purpose?.nameAr || null,
        amount: input.amount.toString(),
        receiptDate: new Date(input.receiptDate),
        payerName: input.payerName || "",
        paymentMethod: input.paymentMethod || "bank_transfer",
        referenceNumber: input.referenceNumber || "",
        bankName: input.bankName || "",
        attachmentUrl: input.attachmentUrl || "",
        notes: input.notes || "",
        status: "pending_approval",
        createdById: ctx.user.id,
      });

      return { success: true, voucherNumber };
    }),

  transferProjectSurplusToReceiptVoucher: protectedProcedure
    .input(
      z.object({
        projectId: z.number(),
        targetType: z.enum(["restricted", "unrestricted"]),
        donationPurpose: z.string().optional(),
        amount: z.number(),
        receiptDate: z.string(),
        payerName: z.string(),
        paymentMethod: z.string().optional(),
        referenceNumber: z.string().optional(),
        bankName: z.string().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(() => {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "استخدم تحويل الفائض إلى الصندوق من صفحة مالية المشروع",
      });
    }),

  updateReceiptVoucher: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        amount: z.number().positive("يرجى إدخال مبلغ صحيح أكبر من 0"),
        receiptDate: z.string().min(1, "يرجى تحديد تاريخ القبض"),
        payerName: z.string().optional(),
        paymentMethod: z.string().optional(),
        referenceNumber: z.string().optional(),
        bankName: z.string().optional(),
        attachmentUrl: z.string().optional(),
        notes: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      const userPermissions = await calculateUserPermissions(ctx.user.id);
      if (
        !userPermissions.includes("receipt_vouchers.edit") &&
        !userPermissions.includes("receipt_vouchers")
      ) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية لتعديل سند القبض",
        });
      }

      const [existingVoucher] = await db
        .select()
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));
      if (!existingVoucher) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "سند القبض غير موجود",
        });
      }

      if (existingVoucher.status === "approved") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "لا يمكن تعديل سند القبض المعتمد، يرجى إلغاء الاعتماد أولاً مع تدوين المبررات",
        });
      }

      await db
        .update(receiptVouchers)
        .set({
          amount: input.amount.toString(),
          receiptDate: new Date(input.receiptDate),
          payerName: input.payerName || "",
          paymentMethod: input.paymentMethod || "bank_transfer",
          referenceNumber: input.referenceNumber || "",
          bankName: input.bankName || "",
          attachmentUrl: input.attachmentUrl || "",
          notes: input.notes || "",
          status:
            existingVoucher.status === "approval_revoked"
              ? "pending_approval"
              : existingVoucher.status,
          updatedAt: new Date(),
        })
        .where(eq(receiptVouchers.id, input.id));

      return { success: true };
    }),

  deleteReceiptVoucher: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const [existingVoucher] = await db
        .select()
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));
      if (existingVoucher && existingVoucher.status === "approved") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "لا يمكن حذف سند القبض المعتمد، يرجى إلغاء الاعتماد أولاً مع كتابة المبررات",
        });
      }

      const [fundEntry] = await db
        .select({ id: fundMovements.id })
        .from(fundMovements)
        .where(eq(fundMovements.voucherId, input.id))
        .limit(1);
      if (fundEntry) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "لا يمكن حذف سند قبض له حركات محفوظة في الصندوق",
        });
      }

      await db.delete(receiptVouchers).where(eq(receiptVouchers.id, input.id));
      return { success: true };
    }),

  approveReceiptVoucher: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      if (ctx.user.email !== "solayani@manarah.org.sa") {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "عذراً، اعتماد سند القبض مخصص حصرياً للمسؤول المالي (solayani@manarah.org.sa)",
        });
      }

      const [voucher] = await db
        .select()
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));
      if (!voucher)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "سند القبض غير موجود",
        });

      if (voucher.status === "approval_revoked") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "عذراً، لا يمكن إعادة اعتماد سند قبض تم إلغاء اعتماده بمبررات",
        });
      }

      await db.transaction(async tx => {
        await lockFund(tx);
        const [currentVoucher] = await tx
          .select()
          .from(receiptVouchers)
          .where(eq(receiptVouchers.id, input.id))
          .limit(1);
        if (!currentVoucher || currentVoucher.status === "approval_revoked") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن اعتماد سند أُلغي اعتماده",
          });
        }
        const [appUser] = await tx
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id))
          .limit(1);

        const appName =
          appUser?.signatureName || appUser?.name || ctx.user.name;
        const appDept = appUser?.signatureDepartment || "الإدارة المالية";
        const appSigUrl =
          appUser?.showSignatureInDocuments !== false &&
          (appUser?.showSignatureInDocuments as any) !== 0
            ? appUser?.signatureUrl || null
            : null;

        await tx
          .update(receiptVouchers)
          .set({
            status: "approved",
            rejectionReason: null,
            approvedBy: ctx.user.id,
            approvedAt: new Date(),
            updatedAt: new Date(),
            signatureName: appName,
            signatureDepartment: appDept,
            signatureUrl: appSigUrl,
            showSignatureInDocuments:
              appUser?.showSignatureInDocuments !== false &&
              (appUser?.showSignatureInDocuments as any) !== 0,
          })
          .where(eq(receiptVouchers.id, input.id));
        await postVoucherDeposit(
          tx,
          { ...currentVoucher, status: "approved" },
          ctx.user.id
        );
      });

      await resequenceVoucherNumbers(db);

      return { success: true };
    }),

  revokeReceiptVoucherApproval: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        revocationReason: z.string().min(1, "يرجى إدخال مبررات إلغاء الاعتماد"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const hasExceptionPerm = await checkPermission(
        ctx.user.id,
        "receipt_vouchers.exception_approve"
      );
      const isFaaa8User = ctx.user.email === "solayani@manarah.org.sa";

      if (!isFaaa8User && !hasExceptionPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "عذراً، إلغاء اعتماد سند القبض يتطلب صلاحية استثناء اعتماد السند أو المسؤول المالي",
        });
      }

      const [voucher] = await db
        .select()
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));
      if (!voucher)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "سند القبض غير موجود",
        });

      await db.transaction(async tx => {
        await lockFund(tx);
        const [currentVoucher] = await tx
          .select()
          .from(receiptVouchers)
          .where(eq(receiptVouchers.id, input.id))
          .limit(1);
        if (!currentVoucher)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "سند القبض غير موجود",
          });
        if (currentVoucher.status === "approved")
          await reverseVoucherDeposit(
            tx,
            currentVoucher,
            ctx.user.id,
            input.revocationReason.trim()
          );
        await tx
          .update(receiptVouchers)
          .set({
            status: "approval_revoked",
            rejectionReason: input.revocationReason.trim(),
            updatedAt: new Date(),
          })
          .where(eq(receiptVouchers.id, input.id));
      });

      return { success: true };
    }),

  rejectReceiptVoucher: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        rejectionReason: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const hasExceptionPerm = await checkPermission(
        ctx.user.id,
        "receipt_vouchers.exception_approve"
      );
      const isFaaa8User = ctx.user.email === "solayani@manarah.org.sa";

      if (!isFaaa8User && !hasExceptionPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "عذراً، رفض سند القبض يتطلب صلاحية استثناء اعتماد السند أو المسؤول المالي",
        });
      }

      const [voucher] = await db
        .select()
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));
      if (!voucher)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "سند القبض غير موجود",
        });

      if (voucher.status === "approval_revoked") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "عذراً، لا يمكن رفض سند قبض تم إلغاء اعتماده بمبررات",
        });
      }

      await db.transaction(async tx => {
        await lockFund(tx);
        const [currentVoucher] = await tx
          .select()
          .from(receiptVouchers)
          .where(eq(receiptVouchers.id, input.id))
          .limit(1);
        if (!currentVoucher || currentVoucher.status === "approval_revoked") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "لا يمكن رفض سند أُلغي اعتماده",
          });
        }
        if (currentVoucher.status === "approved")
          await reverseVoucherDeposit(
            tx,
            currentVoucher,
            ctx.user.id,
            input.rejectionReason?.trim() || "مرفوض"
          );
        await tx
          .update(receiptVouchers)
          .set({
            status: "rejected",
            rejectionReason: input.rejectionReason?.trim() || "مرفوض",
            updatedAt: new Date(),
          })
          .where(eq(receiptVouchers.id, input.id));
      });

      return { success: true };
    }),

  exceptionApproveReceiptVoucher: protectedProcedure
    .input(
      z.object({
        id: z.number(),
        reason: z
          .string()
          .min(1, "يرجى إدخال سبب أو مبررات استثناء اعتماد السند"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const hasExceptionPerm = await checkPermission(
        ctx.user.id,
        "receipt_vouchers.exception_approve"
      );

      if (!hasExceptionPerm) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "ليس لديك صلاحية استثناء اعتماد سند القبض",
        });
      }

      const [voucher] = await db
        .select()
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));
      if (!voucher)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "سند القبض غير موجود",
        });

      if (voucher.status === "approved") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "سند القبض معتمد بالفعل",
        });
      }

      await db.transaction(async tx => {
        await lockFund(tx);
        const [currentVoucher] = await tx
          .select()
          .from(receiptVouchers)
          .where(eq(receiptVouchers.id, input.id))
          .limit(1);
        if (!currentVoucher || currentVoucher.status === "approved") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "سند القبض معتمد بالفعل أو غير موجود",
          });
        }
        const [excUser] = await tx
          .select({
            name: users.name,
            signatureName: users.signatureName,
            signatureDepartment: users.signatureDepartment,
            signatureUrl: users.signatureUrl,
            showSignatureInDocuments: users.showSignatureInDocuments,
          })
          .from(users)
          .where(eq(users.id, ctx.user.id))
          .limit(1);

        const excName =
          excUser?.signatureName || excUser?.name || ctx.user.name;
        const excDept = excUser?.signatureDepartment || "معتمد الاستثناء";
        const excSigUrl =
          excUser?.showSignatureInDocuments !== false &&
          (excUser?.showSignatureInDocuments as any) !== 0
            ? excUser?.signatureUrl || null
            : null;

        await tx
          .update(receiptVouchers)
          .set({
            status: "approved",
            isException: 1,
            exceptionApprovedBy: ctx.user.id,
            exceptionApprovedAt: new Date(),
            exceptionReason: input.reason.trim(),
            approvedBy: ctx.user.id,
            approvedAt: new Date(),
            rejectionReason: null,
            updatedAt: new Date(),
            signatureName: excName,
            signatureDepartment: excDept,
            signatureUrl: excSigUrl,
            showSignatureInDocuments:
              excUser?.showSignatureInDocuments !== false &&
              (excUser?.showSignatureInDocuments as any) !== 0,
          })
          .where(eq(receiptVouchers.id, input.id));
        await postVoucherDeposit(
          tx,
          { ...currentVoucher, status: "approved" },
          ctx.user.id
        );
      });

      await resequenceVoucherNumbers(db);

      return { success: true, message: "تم اعتماد سند القبض بالاستثناء بنجاح" };
    }),

  getReceiptVoucherById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      await resequenceVoucherNumbers(db);

      const [voucher] = await db
        .select({
          id: receiptVouchers.id,
          voucherNumber: receiptVouchers.voucherNumber,
          projectId: receiptVouchers.projectId,
          category: receiptVouchers.category,
          donationPurposeName: receiptVouchers.donationPurposeName,
          amount: receiptVouchers.amount,
          receiptDate: receiptVouchers.receiptDate,
          payerName: receiptVouchers.payerName,
          paymentMethod: receiptVouchers.paymentMethod,
          referenceNumber: receiptVouchers.referenceNumber,
          bankName: receiptVouchers.bankName,
          attachmentUrl: receiptVouchers.attachmentUrl,
          notes: receiptVouchers.notes,
          status: receiptVouchers.status,
          rejectionReason: receiptVouchers.rejectionReason,
          isException: receiptVouchers.isException,
          exceptionApprovedBy: receiptVouchers.exceptionApprovedBy,
          exceptionApprovedAt: receiptVouchers.exceptionApprovedAt,
          exceptionReason: receiptVouchers.exceptionReason,
          approvedBy: receiptVouchers.approvedBy,
          approvedAt: receiptVouchers.approvedAt,
          signatureName: receiptVouchers.signatureName,
          signatureDepartment: receiptVouchers.signatureDepartment,
          signatureUrl: receiptVouchers.signatureUrl,
          showSignatureInDocuments: receiptVouchers.showSignatureInDocuments,
          createdAt: receiptVouchers.createdAt,
          createdById: receiptVouchers.createdById,
        })
        .from(receiptVouchers)
        .where(eq(receiptVouchers.id, input.id));

      if (!voucher) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "سند القبض غير موجود",
        });
      }

      let project:
        | { id: number; name: string; projectNumber: string | null }
        | undefined = undefined;
      if (voucher.projectId) {
        const [foundProject] = await db
          .select({
            id: projects.id,
            name: projects.name,
            projectNumber: projects.projectNumber,
          })
          .from(projects)
          .where(eq(projects.id, voucher.projectId));
        project = foundProject;
      }

      // التوقيع يظهر بالتقرير فقط وحصرياً إذا كان السند معتمداً (status === 'approved')
      let signerUser = null;
      if (voucher.status === "approved") {
        // الأولوية دائماً لـ Snapshot التوقيع المحفوظ في السجل
        if (voucher.signatureName || voucher.signatureUrl) {
          signerUser = {
            id: voucher.approvedBy || voucher.exceptionApprovedBy || 0,
            name: voucher.signatureName,
            signatureName: voucher.signatureName,
            signatureDepartment:
              voucher.signatureDepartment ||
              (voucher.isException ? "معتمد الاستثناء" : "الإدارة المالية"),
            signatureUrl:
              voucher.showSignatureInDocuments !== false &&
              (voucher.showSignatureInDocuments as any) !== 0
                ? voucher.signatureUrl
                : null,
            showSignatureInDocuments: voucher.showSignatureInDocuments,
          };
        } else if (voucher.isException && voucher.exceptionApprovedBy) {
          const approverList = await db
            .select({
              id: users.id,
              name: users.name,
              email: users.email,
              signatureUrl: users.signatureUrl,
              signatureName: users.signatureName,
              signatureDepartment: users.signatureDepartment,
              showSignatureInDocuments: users.showSignatureInDocuments,
            })
            .from(users)
            .where(eq(users.id, voucher.exceptionApprovedBy))
            .limit(1);

          signerUser = approverList.length > 0 ? approverList[0] : null;
        }

        if (!signerUser) {
          const signerUserList = await db
            .select({
              id: users.id,
              name: users.name,
              email: users.email,
              signatureUrl: users.signatureUrl,
              signatureName: users.signatureName,
              signatureDepartment: users.signatureDepartment,
              showSignatureInDocuments: users.showSignatureInDocuments,
            })
            .from(users)
            .where(eq(users.email, "solayani@manarah.org.sa"))
            .limit(1);

          signerUser = signerUserList.length > 0 ? signerUserList[0] : null;
        }
      }

      return {
        ...voucher,
        project,
        signerUser,
      };
    }),

  // إنشاء مشروع مباشر لعدة مساجد
  createMultiMosqueProject: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1, "اسم المشروع مطلوب"),
        description: z.string().optional(),
        donorName: z.string().optional().nullable(),
        managerId: z.number().min(1, "يرجى اختيار مدير المشروع"),
        budget: z.number().optional().nullable(),
        durationDays: z.number().optional().nullable(),
        startDate: z.string().optional(),
        expectedEndDate: z.string().optional(),
        mosques: z
          .array(
            z.object({
              mosqueId: z.number(),
              allocatedBudget: z.number().optional(),
              notes: z.string().optional(),
            })
          )
          .min(1, "يجب اختيار مسجد واحد على الأقل للمشروع المباشر"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "قاعدة البيانات غير متاحة",
        });

      const { calculateUserPermissions } = await import("../permissions");
      if (!projectAccess(await calculateUserPermissions(ctx.user.id)).canCreate) {
        throw new TRPCError({ code: "FORBIDDEN" });
      }
      await requireEligibleProjectManager(db, input.managerId);

      const projectNumber = await generateProjectNumber(db);

      let calculatedStartDate = input.startDate
        ? new Date(input.startDate)
        : new Date();
      let calculatedEndDate = input.expectedEndDate
        ? new Date(input.expectedEndDate)
        : null;
      if (!calculatedEndDate && input.durationDays && input.durationDays > 0) {
        calculatedEndDate = new Date(
          calculatedStartDate.getTime() +
            input.durationDays * 24 * 60 * 60 * 1000
        );
      }

      // 1. إنشاء طلب تلقائي في جدول الطلبات باسم المشروع وبمرحلة إعداد جداول الكميات
      const requestNumber = await generateRequestNumberForProject(db, "bunyan");
      const [reqResult] = await db.insert(mosqueRequests).values({
        requestNumber,
        mosqueId: input.mosques[0]?.mosqueId || null,
        userId: ctx.user.id,
        programType: "bunyan",
        currentStage: "boq_preparation",
        status: "in_progress",
        priority: "normal",
        assignedTo: input.managerId,
        currentResponsible: input.managerId,
        currentResponsibleDepartment: "إدارة المشاريع",
        reviewCompleted: true,
        technicalEvalDecision: "convert_to_project",
        technicalEvalJustification:
          "تم اعتماد وإنشاء المشروع المباشر بمرحلة إعداد جداول الكميات",
        descriptiveName: null,
        requestTrack: "standard",
        estimatedCost:
          input.budget !== undefined && input.budget !== null
            ? input.budget.toString()
            : null,
        approvedBudget:
          input.budget !== undefined && input.budget !== null
            ? input.budget.toString()
            : null,
        programData: {
          isMultiMosque: true,
          projectName: input.name,
          description: input.description || null,
          durationDays: input.durationDays || null,
          mosqueCount: input.mosques.length,
          mosques: input.mosques,
        },
      });

      const requestId = Number(reqResult.insertId);

      // إضافة سجل تاريخ الطلب
      await db.insert(requestHistory).values({
        requestId,
        userId: ctx.user.id,
        toStage: "boq_preparation",
        toStatus: "in_progress",
        action: "project_created_direct",
        notes: `تم إنشاء المشروع المباشر (${input.name}) ونقله تلقائياً لمرحلة إعداد جداول الكميات`,
      });

      // إضافة سجل التدقيق
      await db.insert(auditLogs).values({
        userId: ctx.user.id,
        action: "project_created_direct",
        entityType: "request",
        entityId: requestId,
        newValues: {
          requestNumber,
          projectName: input.name,
          managerId: input.managerId,
        },
      });

      // 2. إنشاء المشروع المباشر لعدة مساجد وربطه بالطلب المنشأ
      const [projResult] = await db.insert(projects).values({
        projectNumber,
        requestId,
        name: input.name,
        description: input.description || null,
        donorName: input.donorName || null,
        isMultiMosque: true,
        managerId: input.managerId || null,
        status: "planning", // يمثل مرحلة "إعداد جدول الكميات" boq_preparation
        budget:
          input.budget !== undefined && input.budget !== null
            ? input.budget.toString()
            : null,
        startDate: calculatedStartDate,
        expectedEndDate: calculatedEndDate,
        completionPercentage: 0,
      });

      const projectId = Number(projResult.insertId);

      // 3. ربط المساجد بالمشروع في جدول project_mosques
      for (const m of input.mosques) {
        await db.insert(projectMosques).values({
          projectId,
          mosqueId: m.mosqueId,
          allocatedBudget: m.allocatedBudget
            ? m.allocatedBudget.toString()
            : null,
          notes: m.notes || null,
        });
      }

      // 4. إنشاء مراحل المشروع الخمس فورياً تبدأ مباشرة من "إعداد جدول الكميات" وتتخطى الطلبات الأولية
      const defaultPhases = [
        {
          phaseName: "المرحلة الأولى : إعداد جدول الكميات",
          phaseOrder: 1,
          status: "in_progress",
          completionPercentage: 0,
        },
        {
          phaseName: "المرحلة الثانية : التقييم المالي واعتماد العرض المناسب",
          phaseOrder: 2,
          status: "pending",
          completionPercentage: 0,
        },
        {
          phaseName: "المرحلة الثالثة : التعاقد لتنفيذ أعمال المسجد",
          phaseOrder: 3,
          status: "pending",
          completionPercentage: 0,
        },
        {
          phaseName: "المرحلة الرابعة : التنفيذ وصرف مدفوعات العقد",
          phaseOrder: 4,
          status: "pending",
          completionPercentage: 0,
        },
        {
          phaseName: "المرحلة الخامسة : المراجعة والاستلام النهائي والإغلاق",
          phaseOrder: 5,
          status: "pending",
          completionPercentage: 0,
        },
      ];

      for (const phase of defaultPhases) {
        await db.insert(projectPhases).values({
          projectId,
          phaseName: phase.phaseName,
          phaseOrder: phase.phaseOrder,
          status: phase.status as any,
          completionPercentage: phase.completionPercentage,
          description:
            phase.phaseOrder === 1
              ? "إعداد جدول الكميات والشروط للمساجد المشمولة"
              : undefined,
        });
      }

      if (input.managerId) {
        try {
          await notifyProjectManagerAssigned(
            projectId,
            projectNumber,
            input.name,
            input.managerId
          );
        } catch (error) {
          console.error(
            "Failed to send project manager assignment notification on multi-project create:",
            error
          );
        }
      }

      return {
        success: true,
        projectId,
        projectNumber,
        requestId,
        requestNumber,
        message: "تم إنشاء مشروع لعدة مساجد والطلب التلقائي بنجاح",
      };
    }),
});

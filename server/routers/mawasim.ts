import { TRPCError } from "@trpc/server";
import { and, desc, eq, getTableColumns, inArray, isNotNull, isNull, like, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { z } from "zod";
import { recordHandledException } from "../_core/runtime-log";
import { mawasimExceptions, mawasimGrants, mawasimRequests, mawasimSeasons } from "../../drizzle/mawasim";
import { disbursementOrders, disbursementRequests, employees, mosques, roles, suppliers, userRoleAssignments, users } from "../../drizzle/schema";
import {
  areAllApprovedItemsClosed, getSeasonalPerformedQuantities, canRevokeSeasonalApproval, carpetArea, evaluateMawasimExceptionState,
  filterAndSortSeasonalRequests, formatSeasonalTimeSlot, getAvailableSeasonalExtraCategories, getExtraServiceApprovalStatus, getSeasonalWorkOrderHours, hasLegacySeasonalAppointment,
  getPendingApprovalSummary, getSeasonalCity, getSeasonalGovernorate, getSeasonalMosqueProfileUpdates,
  isActiveSeasonalRequestStatus, isSeasonalCapacityExhausted,
  MAWASIM_APPROVAL_NOTIFICATION_TEMPLATE, MAWASIM_APPROVAL_REVOKED_TEMPLATE, MAWASIM_APPROVAL_REVOKED_TRIGGER, MAWASIM_APPROVAL_TRIGGER,
  MAWASIM_NOTIFICATION_RELATED_TYPE,
  MAWASIM_RESCHEDULE_TEMPLATE, MAWASIM_RESCHEDULE_TRIGGER, MAWASIM_SCHEDULE_TRIGGER,
  MAWASIM_PERMISSION_IDS, MAWASIM_REQUEST_ACTION_PERMISSIONS, mayApplyForSeason, mergeSeasonalExtraServices, prayerMeasurementsSchema, seasonalClosureItemSchema,
  seasonalExtraServiceItemSchema, seasonalExtraServicesSchema, seasonalMosqueLimit, seasonalMosqueSnapshotSchema, seasonalWorkOrderClosureSchema,
  seasonalQuantitiesSchema, seasonalServiceIds, seasonalServices,
  seasonalSettingsSchema, seasonalTimeSlotIds, summarizeSeasonalByGovernorateCity,
  summarizeSeasonalCapacity, summarizeSeasonalExtraExpenses, unpricedSeasonalServices,
  type SeasonalExtraServiceItem, type SeasonalQuantities, type SeasonalRequestLimits, type SeasonalService,
  type SeasonalServiceApprovals, type SeasonalWorkOrder,
} from "../../shared/mawasim";
import { calculateMawasimClosureAmountSar, directMawasimItems, mawasimBatchService, mawasimClosureUnitPriceSar, settlementDraftSchema } from "../../shared/mawasimPayments";
import { MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION, MAWASIM_CREATE_DISBURSEMENTS_PERMISSION } from "../../shared/mawasimPermissions";
import { protectedProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { checkPermission } from "../permissions";
import { createNotification, notifyDisbursementOrderCreation, sendEmailNotification } from "./notifications";
import type { TrpcContext } from "../_core/context";
import { assignMawasimWorkOrders, listMawasimAssignmentOptions, listMyMawasimAssignments, mawasimWorkOrderSchedule, previewMawasimAssignment } from "../modules/mawasim/assignment.service";
import { assignmentOptionsSchema, assignmentPreviewSchema, createAssignmentSchema, mergeRequestOrdersSchema, savedAssignmentReportSchema, workOrderGroupsSchema } from "../modules/mawasim/assignment.validation";
import { createMawasimAssignmentReport, readMawasimAssignmentReport } from "../modules/mawasim/assignment-report.service";
import { listMawasimWorkOrderGroups, mergeMawasimRequestOrders } from "../modules/mawasim/grouped-orders.service";
import {
  allocateMawasimWater, assertMawasimSettlementTotals, hasMawasimWaterPurchases, insertMawasimPayment, listMawasimPaymentSuppliers, listMawasimSettlementCandidates, listMawasimWaterPurchases,
  markMawasimSettlement, mawasimBatchFilterSchema, mawasimBatchInputSchema, mawasimWaterPurchaseSchema, prepareMawasimSettlement,
  readMawasimPaymentSupplier, readMawasimWaterBalance, recordMawasimWaterPurchase, resolveMawasimSettlementPayee, toSettlementDraft,
} from "../services/mawasimPayments";

const id = z.number().int().positive();
const seasonInput = z.object({ seasonId: id });
const staffQueryInput = z.object({
  seasonId: id.optional(),
  search: z.string().trim().max(120).optional(),
  status: z.enum(["all", "submitted", "scheduled", "approved", "completed", "rejected"]).optional(),
  governorate: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  sortBy: z.enum(["newest", "governorate_asc", "governorate_desc", "city_asc", "city_desc"]).optional(),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
const requestInput = z.object({ seasonId: id, requestId: id });
const disbursementSourceInput = requestInput.extend({ workOrderId: z.string().trim().min(1).max(64) });
const approvedMosque = eq(mosques.approvalStatus, "approved");
const mosqueFields = {
  id: mosques.id, name: mosques.name, city: mosques.city, district: mosques.district,
  address: mosques.address, capacity: mosques.capacity, area: mosques.area, hasPrayerHall: mosques.hasPrayerHall,
  menLengthCm: mosques.menLengthCm, menWidthCm: mosques.menWidthCm,
  womenLengthCm: mosques.womenLengthCm, womenWidthCm: mosques.womenWidthCm,
};
const { menPhoto, womenPhoto, ...requestFields } = getTableColumns(mawasimRequests);
const usageFields = {
  status: mawasimRequests.status, requested: mawasimRequests.requested,
  approved: mawasimRequests.approved, execution: mawasimRequests.execution, workOrders: mawasimRequests.workOrders,
};

async function database() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "قاعدة البيانات غير متاحة." });
  return db;
}
type Db = Awaited<ReturnType<typeof database>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function denied(): never {
  throw new TRPCError({ code: "FORBIDDEN", message: "ليس لديك صلاحية لهذا الإجراء في برنامج مواسم." });
}
function invalid(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}
function notFound(): never {
  throw new TRPCError({ code: "NOT_FOUND", message: "لم يُعثر على السجل في برنامج مواسم." });
}

function formatApprovedService(label: string, quantity: number, unit: string) {
  return `${label}: ${quantity.toLocaleString("ar-SA", { maximumSignificantDigits: 21 })} ${unit}`;
}

async function userCanCreate(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.create").catch(() => false);
}

async function userCanManage(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.manage").catch(() => false);
}

async function userCanViewRequests(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  const checks = await Promise.all(
    ["mawasim.view_requests", ...MAWASIM_REQUEST_ACTION_PERMISSIONS].map(permission =>
      checkPermission(user.id, permission).catch(() => false),
    ),
  );
  return checks.some(Boolean);
}

async function userCanApproveRequests(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.approve_requests").catch(() => false);
}

async function userCanRevokeApproval(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.revoke_approval").catch(() => false);
}

async function userCanScheduleExecution(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.schedule_execution").catch(() => false);
}

async function userCanIssueClosingOrder(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.issue_closing_order").catch(() => false);
}

async function assertDisbursementPermissions(user: NonNullable<TrpcContext["user"]>, entryPoint?: "direct") {
  const permission = entryPoint === "direct" ? MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION : MAWASIM_CREATE_DISBURSEMENTS_PERMISSION;
  if (!(await checkPermission(user.id, permission))) {
    throw new TRPCError({ code: "FORBIDDEN", message: entryPoint === "direct"
      ? "يلزم تفعيل صلاحية إنشاء أمر صرف لمواسم من صفحة أوامر الصرف."
      : "يلزم تفعيل صلاحية إنشاء أوامر صرف في برنامج مواسم." });
  }
}

async function assertWaterPurchasePermissions(user: NonNullable<TrpcContext["user"]>) {
  const [canCreate, canView] = await Promise.all([
    checkPermission(user.id, "disbursement_orders.create_direct").catch(() => false),
    checkPermission(user.id, "disbursement_orders.view").catch(() => false),
  ]);
  if (!canCreate || !canView) {
    throw new TRPCError({ code: "FORBIDDEN", message: "إصدار أمر صرف من برنامج مواسم يتطلب صلاحيتي إنشاء أمر صرف مخصص وعرض أوامر الصرف." });
  }
}

function getPayableWorkOrder(workOrders: SeasonalWorkOrder[], workOrderId: string, extras: SeasonalExtraServiceItem[] | null) {
  const index = workOrders.findIndex(order => order.id === workOrderId);
  const workOrder = workOrders[index] ?? notFound();
  const { closure } = workOrder;
  if (workOrder.status !== "completed" || !closure) {
    invalid("يجب إغلاق أمر العمل ورفع تقرير الإغلاق الفعلي قبل إصدار أمر الصرف.");
  }
  if (closure.disbursementOrderId) {
    invalid(`تم إصدار أمر صرف مسبقاً لهذا التقرير برقم ${closure.disbursementOrderNumber ?? closure.disbursementOrderId}.`);
  }
  const items = directMawasimItems(closure, extras);
  if (items.length === 0 && closure.items.some(item => mawasimBatchService(item, extras))) {
    invalid("تُسوّى خدمات السقيا والغسيل من دفعات الموسم أو رصيد السقيا المسبق.");
  }
  const totalAmountSar = items.length === closure.items.length ? closure.totalAmountSar
    : Number(items.reduce((sum, item) => sum + item.actualAmountSar, 0).toFixed(2));
  if (totalAmountSar <= 0) {
    invalid("إجمالي المبلغ الفعلي في تقرير الإغلاق يجب أن يكون أكبر من صفر لإصدار أمر صرف.");
  }
  return { workOrder, closure: { ...closure, items, totalAmountSar }, index };
}

function mawasimDisbursementDetails(seasonTitle: string, mosqueName: string, order: SeasonalWorkOrder, closure: NonNullable<SeasonalWorkOrder["closure"]>) {
  const itemsSummary = closure.items
    .map(item => `${item.label}: الفعلي ${item.actualQuantity} ${item.unit} (المعتمد ${item.approvedQuantity} ${item.unit}) — ${item.actualAmountSar.toLocaleString("en-US")} ريال`)
    .join(" | ");
  return {
    mainProjectName: "برنامج مواسم",
    customProjectName: `${seasonTitle} - ${mosqueName}`,
    title: `أمر صرف برنامج مواسم - ${mosqueName} (${order.orderNumber})`.slice(0, 255),
    description: `صرف مستحقات تنفيذ أعمال برنامج مواسم (${seasonTitle}) لمسجد ${mosqueName} بموجب تقرير إغلاق أمر العمل ${order.orderNumber}: ${itemsSummary}${closure.notes ? ` — ملاحظات: ${closure.notes}` : ""}`.slice(0, 4000),
    amount: closure.totalAmountSar,
  };
}

async function notifyMawasimPayment(db: Db, outcome: { id: number; orderNumber: string; requestNumber: string; amount: number }, details: string) {
  try {
    await notifyDisbursementOrderCreation(outcome.id, outcome.orderNumber, outcome.requestNumber, outcome.amount.toFixed(2), null);
    const managers = await db.select({ id: users.id }).from(users).where(and(
      inArray(users.role, ["super_admin", "system_admin", "general_manager"]), isNull(users.deletedAt),
    ));
    for (const manager of managers) {
      await createNotification({
        userId: manager.id, title: "أمر صرف جديد من برنامج مواسم",
        message: `تم إصدار أمر صرف رقم ${outcome.orderNumber} بناءً على ${details} بمبلغ ${outcome.amount.toLocaleString("ar-SA")} ريال. يرجى الاعتماد.`,
        type: "warning", relatedType: "disbursement_order", relatedId: outcome.id,
      });
    }
  } catch (error) {
    recordHandledException("notification.mawasim.disbursement", "NOTIFICATION_FAILED", undefined, error);
    console.error("Error sending Mawasim disbursement notifications:", error);
  }
}

async function resolveBeneficiaryRecipientId(
  db: Db,
  applicantId: number | null | undefined,
  mosqueId: number | null | undefined,
): Promise<number | null> {
  if (applicantId) return applicantId;
  if (!mosqueId) return null;
  const [mosqueRow] = await db.select({
    id: mosques.id,
    registeredBy: mosques.registeredBy,
    imamEmail: mosques.imamEmail,
    imamPhone: mosques.imamPhone,
  }).from(mosques).where(eq(mosques.id, mosqueId)).limit(1);
  if (!mosqueRow) return null;
  return (await resolveMosqueRequester(db, mosqueRow))?.id ?? null;
}

async function validateAssigneeEmployee(tx: Tx, assigneeId: number): Promise<{ id: number; name: string }> {
  const [assignee] = await tx.select({
    id: users.id,
    name: users.name,
    role: sql<string>`coalesce(${userRoleAssignments.roleId}, ${users.role})`,
  }).from(users)
    .leftJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
    .where(and(
      eq(users.id, assigneeId),
      eq(users.status, "active"),
      isNull(users.deletedAt),
      ne(users.role, "service_requester"),
    ))
    .limit(1);
  if (!assignee || excludedEmployeeRoleSet.has(assignee.role ?? "")) {
    invalid("اختر موظفاً صالحاً للتكليف بالتنفيذ.");
  }
  return { id: assignee.id, name: assignee.name ?? "" };
}

async function generateMawasimDisbursementRequestNumber(tx: Tx): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `DRD-${currentYear}-`;
  const [lastRequest] = await tx
    .select({ requestNumber: disbursementRequests.requestNumber })
    .from(disbursementRequests)
    .where(like(disbursementRequests.requestNumber, `${prefix}%`))
    .orderBy(desc(disbursementRequests.requestNumber))
    .limit(1);
  let sequence = 1;
  if (lastRequest?.requestNumber) {
    const parts = lastRequest.requestNumber.split("-");
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(lastSeq)) sequence = lastSeq + 1;
  }
  return `${prefix}${String(sequence).padStart(4, "0")}`;
}

async function generateMawasimDisbursementOrderNumber(tx: Tx): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `DO-${currentYear}-`;
  const [lastOrder] = await tx
    .select({ orderNumber: disbursementOrders.orderNumber })
    .from(disbursementOrders)
    .where(like(disbursementOrders.orderNumber, `${prefix}%`))
    .orderBy(desc(disbursementOrders.orderNumber))
    .limit(1);
  let sequence = 1;
  if (lastOrder?.orderNumber) {
    const parts = lastOrder.orderNumber.split("-");
    const lastSeq = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(lastSeq)) sequence = lastSeq + 1;
  }
  return `${prefix}${String(sequence).padStart(4, "0")}`;
}

async function userCanDeleteRequests(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.delete_requests").catch(() => false);
}

async function userCanCreateSeasonalRequest(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "requests.create_seasonal_request").catch(() => false);
}

async function userCanView(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  const results = await Promise.all(
    MAWASIM_PERMISSION_IDS.map(permission => checkPermission(user.id, permission).catch(() => false)),
  );
  return results.some(Boolean);
}

async function userCanCreateOrView(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return (await userCanView(user)) || (await userCanCreateSeasonalRequest(user));
}

async function userCanViewAllSeasons(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.view").catch(() => false);
}

async function userCanViewAssignedSeasons(user: NonNullable<TrpcContext["user"]>): Promise<boolean> {
  return checkPermission(user.id, "mawasim.view_assigned").catch(() => false);
}

async function filterAccessibleSeasons<T extends { managerId: number | null; isOpen: boolean }>(
  user: NonNullable<TrpcContext["user"]>,
  allSeasons: T[],
): Promise<T[]> {
  if (await userCanViewAllSeasons(user)) return allSeasons;
  if (await userCanViewAssignedSeasons(user)) {
    return allSeasons.filter(season => season.managerId === user.id);
  }
  if (await userCanCreateSeasonalRequest(user)) {
    return allSeasons.filter(season => season.isOpen);
  }
  return [];
}

async function assertSeasonAccess(user: NonNullable<TrpcContext["user"]>, season: { managerId: number | null }) {
  if (await userCanViewAllSeasons(user)) return;
  if ((await userCanViewAssignedSeasons(user)) && season.managerId === user.id) return;
  denied();
}

async function paymentSeason(db: Db, seasonId: number, user: NonNullable<TrpcContext["user"]>) {
  const [season] = await db.select({ id: mawasimSeasons.id, title: mawasimSeasons.title, managerId: mawasimSeasons.managerId })
    .from(mawasimSeasons).where(eq(mawasimSeasons.id, seasonId));
  if (!season) notFound();
  await assertSeasonAccess(user, season);
  return season;
}

function settlementDetails(seasonTitle: string, prepared: Awaited<ReturnType<typeof prepareMawasimSettlement>>, beneficiaryName?: string) {
  const services = seasonalServiceIds.filter(service => prepared.quantities[service] !== undefined);
  const labels = services.map(service => seasonalServices[service].label).join("، ");
  const quantities = services.map(service => `${seasonalServices[service].label} (${prepared.quantities[service]! / 100} ${seasonalServices[service].unit})`).join("، ");
  return {
    title: ["دفعة مواسم مجمّعة", labels, beneficiaryName].filter(Boolean).join(" - ").slice(0, 255),
    description: `${seasonTitle} - ${quantities} من ${prepared.reports.length} تقارير إغلاق.`,
    services,
  };
}

const excludedEmployeeRoles = ["service_requester", "imam", "muezzin"] as const;
const excludedEmployeeRoleSet = new Set<string>(excludedEmployeeRoles);

export interface CompanyEmployeeOption {
  id: number;
  name: string;
  email: string | null;
  role: string;
  roleNameAr: string | null;
  position: string | null;
  department: string | null;
}

async function listSeasonsWithManager(db: Db) {
  const managerUsers = alias(users, "seasonManager");
  const rows = await db.select({
    ...getTableColumns(mawasimSeasons),
    managerName: managerUsers.name,
  }).from(mawasimSeasons)
    .leftJoin(managerUsers, eq(managerUsers.id, mawasimSeasons.managerId))
    .orderBy(desc(mawasimSeasons.hijriYear), desc(mawasimSeasons.id));
  return rows.map(row => ({
    ...row,
    managerId: row.managerId ?? null,
    managerName: row.managerName ?? null,
  }));
}

async function listCompanyEmployees(db: Db): Promise<CompanyEmployeeOption[]> {
  const rows = await db.select({
    id: users.id,
    name: users.name,
    email: users.email,
    role: sql<string>`coalesce(${userRoleAssignments.roleId}, ${users.role})`,
    roleNameAr: roles.nameAr,
    position: employees.position,
    department: employees.department,
  }).from(users)
    .leftJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
    .leftJoin(roles, eq(roles.id, sql`coalesce(${userRoleAssignments.roleId}, ${users.role})`))
    .leftJoin(employees, eq(employees.userId, users.id))
    .where(and(
      eq(users.status, "active"),
      isNull(users.deletedAt),
      ne(users.role, "service_requester"),
    ))
    .orderBy(users.name);

  const unique = new Map<number, CompanyEmployeeOption>();
  for (const row of rows) {
    if (unique.has(row.id)) continue;
    const effectiveRole = row.role ?? "";
    if (excludedEmployeeRoleSet.has(effectiveRole)) continue;
    unique.set(row.id, {
      id: row.id,
      name: row.name ?? "",
      email: row.email ?? null,
      role: effectiveRole,
      roleNameAr: row.roleNameAr ?? null,
      position: row.position ?? null,
      department: row.department ?? null,
    });
  }
  return Array.from(unique.values()).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

async function querySeasonRequestsWithDetails(db: Db, seasonId: number, requestId?: number) {
  const applicantUsers = alias(users, "applicantUser");
  const whereClause = and(eq(mawasimRequests.seasonId, seasonId), eq(mawasimRequests.paymentPreview, false),
    requestId != null ? eq(mawasimRequests.id, requestId) : undefined);
  const rawRows = await db.select({
    ...requestFields,
    assignee: users.name,
    applicantName: applicantUsers.name,
    applicantPhone: applicantUsers.phone,
    applicantEmail: applicantUsers.email,
    applicantNationalId: applicantUsers.nationalId,
    applicantCity: applicantUsers.city,
    applicantRequesterType: applicantUsers.requesterType,
    linkedMosqueName: mosques.name,
    governorate: mosques.governorate,
    mosqueCity: mosques.city,
    imamName: mosques.imamName,
    imamPhone: mosques.imamPhone,
    imamEmail: mosques.imamEmail,
    mosqueRegisteredBy: mosques.registeredBy,
    hasPhotos: sql<boolean>`(${mawasimRequests.menPhoto} IS NOT NULL OR ${mawasimRequests.womenPhoto} IS NOT NULL)`,
  }).from(mawasimRequests)
    .leftJoin(users, eq(users.id, mawasimRequests.assignedTo))
    .leftJoin(applicantUsers, eq(applicantUsers.id, mawasimRequests.applicantId))
    .leftJoin(mosques, eq(mosques.id, mawasimRequests.mosqueId))
    .where(whereClause).orderBy(desc(mawasimRequests.id));

  const unresolvedMosques: MosqueLinkInfo[] = rawRows
    .filter(row => !row.applicantName && row.mosqueId != null && (row.mosqueRegisteredBy != null || row.imamEmail || row.imamPhone))
    .map(row => ({
      id: row.mosqueId!,
      registeredBy: row.mosqueRegisteredBy ?? null,
      imamEmail: row.imamEmail ?? null,
      imamPhone: row.imamPhone ?? null,
    }));

  const candidates = unresolvedMosques.length
    ? await queryMosqueRequesterCandidates(db, unresolvedMosques)
    : [];

  return rawRows.map(({ mosqueRegisteredBy: _mrb, ...row }) => {
    const linked = !row.applicantName && row.mosqueId != null && candidates.length
      ? pickLinkedRequesterForMosque({
        id: row.mosqueId,
        registeredBy: _mrb ?? null,
        imamEmail: row.imamEmail ?? null,
        imamPhone: row.imamPhone ?? null,
      }, candidates)
      : null;
    return {
      ...row,
      applicantName: row.applicantName ?? linked?.name ?? null,
      applicantPhone: row.applicantPhone ?? linked?.phone ?? null,
      applicantEmail: row.applicantEmail ?? linked?.email ?? null,
      applicantNationalId: row.applicantNationalId ?? linked?.nationalId ?? null,
      applicantCity: row.applicantCity ?? linked?.city ?? null,
      applicantRequesterType: row.applicantRequesterType ?? linked?.requesterType ?? null,
    };
  });
}

function buildSeasonRequestStats(rows: Array<{ status: string }>) {
  return {
    total: rows.length,
    submitted: rows.filter(row => row.status === "submitted").length,
    scheduled: rows.filter(row => row.status === "scheduled").length,
    approved: rows.filter(row => row.status === "approved").length,
    completed: rows.filter(row => row.status === "completed").length,
    rejected: rows.filter(row => row.status === "rejected").length,
  };
}

function linkedMosquesCondition(user: NonNullable<TrpcContext["user"]>) {
  const conditions = [eq(mosques.registeredBy, user.id)];
  if (user.email?.trim()) conditions.push(eq(mosques.imamEmail, user.email.trim()));
  if (user.phone?.trim()) conditions.push(eq(mosques.imamPhone, user.phone.trim()));
  return or(...conditions);
}

function mosqueLinkedToUser(
  mosque: { registeredBy: number | null; imamEmail: string | null; imamPhone: string | null },
  user: NonNullable<TrpcContext["user"]>,
): boolean {
  if (mosque.registeredBy === user.id) return true;
  const email = user.email?.trim().toLowerCase();
  if (email && mosque.imamEmail?.trim().toLowerCase() === email) return true;
  const phone = user.phone?.trim();
  if (phone && mosque.imamPhone?.trim() === phone) return true;
  return false;
}

const requesterFields = {
  id: users.id,
  name: users.name,
  email: users.email,
  phone: users.phone,
  nationalId: users.nationalId,
  city: users.city,
  requesterType: users.requesterType,
};

type MosqueLinkInfo = {
  id: number;
  registeredBy: number | null;
  imamEmail: string | null;
  imamPhone: string | null;
};

type LinkedRequesterSummary = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  nationalId: string | null;
  city: string | null;
  requesterType: string | null;
};

function isImamOrMuezzin(requesterType: string | null | undefined): boolean {
  return ["imam", "muezzin", "إمام", "مؤذن"].includes(requesterType ?? "");
}

function pickLinkedRequesterForMosque(
  mosque: MosqueLinkInfo,
  candidates: LinkedRequesterSummary[],
): LinkedRequesterSummary | null {
  const email = mosque.imamEmail?.trim().toLowerCase();
  const phone = mosque.imamPhone?.trim();
  let best: LinkedRequesterSummary | null = null;
  let bestScore = 0;

  for (const user of candidates) {
    const matchesImamContact = Boolean(
      (email && user.email?.trim().toLowerCase() === email) ||
      (phone && user.phone?.trim() === phone),
    );
    const matchesRegistrant = mosque.registeredBy !== null && user.id === mosque.registeredBy;
    if (!matchesImamContact && !matchesRegistrant) continue;

    // Prefer the mosque's imam/muezzin over a donor registrant when both exist.
    const imamPriority = isImamOrMuezzin(user.requesterType) ? 2 : 0;
    const contactPriority = matchesImamContact ? 2 : 1;
    const score = imamPriority * 10 + contactPriority;
    if (score > bestScore) {
      bestScore = score;
      best = user;
    }
  }
  return best;
}

async function queryMosqueRequesterCandidates(
  db: Db | Tx,
  mosqueRows: MosqueLinkInfo[],
): Promise<LinkedRequesterSummary[]> {
  const userIds = Array.from(new Set(mosqueRows.map(m => m.registeredBy).filter((v): v is number => v !== null)));
  const emails = Array.from(new Set(mosqueRows.map(m => m.imamEmail?.trim()).filter((v): v is string => Boolean(v))));
  const phones = Array.from(new Set(mosqueRows.map(m => m.imamPhone?.trim()).filter((v): v is string => Boolean(v))));
  const matchConditions = [
    ...(userIds.length ? [inArray(users.id, userIds)] : []),
    ...(emails.length ? [inArray(users.email, emails)] : []),
    ...(phones.length ? [inArray(users.phone, phones)] : []),
  ];
  if (!matchConditions.length) return [];

  return db.select(requesterFields).from(users).where(and(
    eq(users.role, "service_requester"),
    eq(users.status, "active"),
    isNull(users.deletedAt),
    or(...matchConditions),
  ));
}

async function resolveMosqueRequester(
  db: Db | Tx,
  mosque: MosqueLinkInfo,
): Promise<LinkedRequesterSummary | null> {
  const candidates = await queryMosqueRequesterCandidates(db, [mosque]);
  return pickLinkedRequesterForMosque(mosque, candidates);
}

async function attachPreviousSnapshots<T extends { id: number }>(db: Db, rows: T[]) {
  if (!rows.length) return rows.map(row => ({ ...row, previous: undefined }));
  const saved = await db.select({
    mosqueId: mawasimRequests.mosqueId,
    snapshot: mawasimRequests.snapshot,
  }).from(mawasimRequests).where(and(
    inArray(mawasimRequests.mosqueId, rows.map(mosque => mosque.id)),
    eq(mawasimRequests.paymentPreview, false),
    inArray(mawasimRequests.status, ["submitted", "approved", "scheduled", "completed"]),
  )).orderBy(desc(mawasimRequests.createdAt), desc(mawasimRequests.id));
  return rows.map(mosque => {
    const previous = saved.find(item => item.mosqueId === mosque.id)?.snapshot;
    if (!previous || previous.men) return { ...mosque, previous };
    const measurements = saved.find(item => item.mosqueId === mosque.id && item.snapshot.men)?.snapshot;
    return { ...mosque, previous: measurements ? { ...previous, men: measurements.men, women: measurements.women } : previous };
  });
}

const mawasimProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (ctx.user.status !== "active" || ctx.user.deletedAt) denied();
  if (!(await userCanView(ctx.user))) denied();
  return next();
});

const mawasimCreateOrViewProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (ctx.user.status !== "active" || ctx.user.deletedAt) denied();
  if (!(await userCanCreateOrView(ctx.user))) denied();
  return next();
});

async function lockedSeason(tx: Tx, seasonId: number) {
  // Every change to a season's reservations or limits takes this row lock first.
  const [season] = await tx.select().from(mawasimSeasons).where(eq(mawasimSeasons.id, seasonId)).for("update");
  return season ?? notFound();
}
function mergeRequestExtraServices(
  request: Parameters<typeof getAvailableSeasonalExtraCategories>[0],
  additions: SeasonalExtraServiceItem[],
): SeasonalExtraServiceItem[] {
  const availableCategories = new Set(getAvailableSeasonalExtraCategories(request));
  const existingById = new Map((request.extraServices ?? []).map(item => [item.id, item.category]));
  for (const item of additions) {
    if (item.category === "other" || existingById.get(item.id) === item.category) continue;
    if (!availableCategories.delete(item.category)) {
      invalid(`الخدمة ${seasonalServices[item.category].label} موجودة بالفعل في هذا الطلب.`);
    }
  }
  const merged = mergeSeasonalExtraServices(request.extraServices, additions);
  if (merged.length > 20) invalid("الحد الأقصى للخدمات الإضافية في الطلب هو 20 خدمة.");
  return merged;
}

async function lockedRequest(tx: Tx, input: z.infer<typeof requestInput>) {
  const season = await lockedSeason(tx, input.seasonId);
  const [request] = await tx.select(requestFields).from(mawasimRequests).where(and(
    eq(mawasimRequests.id, input.requestId), eq(mawasimRequests.seasonId, season.id),
    eq(mawasimRequests.paymentPreview, false),
  )).for("update");
  if (!request) notFound();
  return { season, request };
}
function usage(db: Db | Tx, seasonId: number) {
  return db.select(usageFields).from(mawasimRequests).where(and(eq(mawasimRequests.seasonId, seasonId), eq(mawasimRequests.paymentPreview, false)));
}

async function findExhaustedSeasonIds(db: Db, seasons: Awaited<ReturnType<typeof listSeasonsWithManager>>) {
  const configuredSeasons = seasons.filter(season =>
    seasonalServiceIds.some(service => season.settings.services[service].enabled),
  );
  if (!configuredSeasons.length) return new Set<number>();

  const reservations = await db.select({ seasonId: mawasimRequests.seasonId, ...usageFields })
    .from(mawasimRequests)
    .where(and(
      inArray(mawasimRequests.seasonId, configuredSeasons.map(season => season.id)),
      eq(mawasimRequests.paymentPreview, false),
      ne(mawasimRequests.status, "rejected"),
      or(isNotNull(mawasimRequests.approved), eq(mawasimRequests.status, "completed")),
    ));
  const reservationsBySeason = new Map<number, typeof reservations>();
  for (const row of reservations) {
    const seasonReservations = reservationsBySeason.get(row.seasonId);
    if (seasonReservations) seasonReservations.push(row);
    else reservationsBySeason.set(row.seasonId, [row]);
  }

  const exhaustedSeasonIds = new Set<number>();
  for (const season of configuredSeasons) {
    const capacity = summarizeSeasonalCapacity(season.settings, reservationsBySeason.get(season.id) ?? []);
    if (isSeasonalCapacityExhausted(season.settings, capacity)) {
      exhaustedSeasonIds.add(season.id);
    }
  }
  return exhaustedSeasonIds;
}

const photo = z.string().max(4_194_330).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
  .refine(value => {
    const [prefix, encoded] = value.split(",");
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.length > 3 * 1024 * 1024) return false;
    if (prefix.includes("jpeg")) return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    if (prefix.includes("png")) return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    return bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
  }, "أرفق صورة JPG أو PNG أو WebP بحجم لا يتجاوز 3 ميجابايت.");

export const mawasimRouter = router({
  portal: protectedProcedure.input(seasonInput.optional()).query(async ({ input, ctx }) => {
    const user = ctx.user;
    if (user.role !== "service_requester" || user.deletedAt) denied();
    const db = await database();
    const seasons = await db.select().from(mawasimSeasons)
      .orderBy(desc(mawasimSeasons.hijriYear), desc(mawasimSeasons.id));
    const seasonSummaries = seasons.map(({ settings: _settings, ...rest }) => rest);
    const hasOpenSeason = seasons.some(item => item.isOpen);
    const linkedMosques = user.status === "active"
      ? await db.select({ id: mosques.id }).from(mosques).where(and(approvedMosque, linkedMosquesCondition(user)))
      : [];
    const linkedMosqueIds = linkedMosques.map(item => item.id);
    const requestConditions = [
      eq(mawasimRequests.applicantId, user.id),
      eq(mawasimRequests.submittedBy, user.id),
      ...(linkedMosqueIds.length
        ? [and(isNull(mawasimRequests.applicantId), inArray(mawasimRequests.mosqueId, linkedMosqueIds))]
        : []),
    ];
    const beneficiaryRequests = await db.select({
      ...requestFields,
      seasonTitle: mawasimSeasons.title,
      hijriYear: mawasimSeasons.hijriYear,
    }).from(mawasimRequests)
      .innerJoin(mawasimSeasons, eq(mawasimSeasons.id, mawasimRequests.seasonId))
      .where(and(eq(mawasimRequests.paymentPreview, false), or(...requestConditions)))
      .orderBy(desc(mawasimRequests.id));
    const allRequests = beneficiaryRequests.map(request => ({
      ...request,
      workOrders: request.workOrders?.filter(order => order.status !== "awaiting_schedule" && order.scheduledFor !== null)
        .map(({ assignment: _assignment, mergedBatch: _mergedBatch, ...order }) => order) ?? null,
    }));
    const [latestException = null] = await db.select()
      .from(mawasimExceptions)
      .where(eq(mawasimExceptions.userId, user.id))
      .orderBy(desc(mawasimExceptions.id))
      .limit(1);
    const activeRequest = allRequests.find(req => isActiveSeasonalRequestStatus(req.status)) ?? null;
    const choice = input
      ? seasons.find(item => item.id === input.seasonId)
      : seasons.find(item => item.isOpen) ?? seasons[0];
    if (!choice) {
      return {
        hasOpenSeason,
        seasons: seasonSummaries,
        season: null,
        eligible: [],
        requests: [],
        allRequests,
        requestableServices: [],
        activeRequest,
        latestException,
      };
    }

    const activeGrants = user.status === "active"
      ? await db.select({ mosqueId: mawasimGrants.mosqueId }).from(mawasimGrants).where(and(
        eq(mawasimGrants.seasonId, choice.id),
        eq(mawasimGrants.userId, user.id),
        eq(mawasimGrants.active, true),
      ))
      : [];
    const canApplyViaOwnership = mayApplyForSeason(user, true, false);
    const ownershipFilter = canApplyViaOwnership ? linkedMosquesCondition(user) : undefined;
    const grantFilter = user.status === "active" && activeGrants.length > 0
      ? inArray(mosques.id, activeGrants.map(grant => grant.mosqueId))
      : undefined;
    const eligibilityFilter = ownershipFilter && grantFilter
      ? or(ownershipFilter, grantFilter)
      : (ownershipFilter ?? grantFilter);
    const registered = eligibilityFilter
      ? await db.select(mosqueFields).from(mosques).where(and(approvedMosque, eligibilityFilter)).orderBy(mosques.name)
      : [];
    const eligible = await attachPreviousSnapshots(db, registered);
    const requests = allRequests.filter(req => req.seasonId === choice.id);
    const requestableServices = summarizeSeasonalCapacity(choice.settings, await usage(db, choice.id))
      .filter(({ service, available }) => choice.settings.services[service].enabled && available > 0)
      .map(({ service }) => service);
    const { settings, ...seasonInfo } = choice;
    const serviceLimits = Object.fromEntries(seasonalServiceIds.map(service => {
      const { enabled, perMosqueLimit } = settings.services[service];
      return [service, { enabled, perMosqueLimit }];
    })) as SeasonalRequestLimits["services"];

    return {
      hasOpenSeason,
      seasons: seasonSummaries,
      season: {
        ...seasonInfo,
        settings: {
          services: serviceLimits,
          largeMosqueWorshippers: settings.largeMosqueWorshippers,
          largeMosqueWaterLimit: settings.largeMosqueWaterLimit,
        },
      },
      eligible,
      requests,
      allRequests,
      requestableServices,
      activeRequest,
      latestException,
    };
  }),

  staff: mawasimCreateOrViewProcedure.input(staffQueryInput.extend({
    hideExhaustedSeasons: z.boolean().optional(),
  }).optional()).query(async ({ input, ctx }) => {
    const db = await database();
    const [allSeasons, companyEmployees] = await Promise.all([
      listSeasonsWithManager(db),
      listCompanyEmployees(db),
    ]);
    const accessibleSeasons = await filterAccessibleSeasons(ctx.user, allSeasons);
    const exhaustedSeasonIds = input?.hideExhaustedSeasons
      ? await findExhaustedSeasonIds(db, accessibleSeasons)
      : undefined;
    const seasons = exhaustedSeasonIds
      ? accessibleSeasons.filter(season => !exhaustedSeasonIds.has(season.id))
      : accessibleSeasons;
    const season = input?.seasonId && !exhaustedSeasonIds?.has(input.seasonId)
      ? seasons.find(item => item.id === input.seasonId)
      : seasons[0];
    const page = input?.page ?? 1;
    const limit = input?.limit ?? 10;
    const emptyExtraExpenses = summarizeSeasonalExtraExpenses([]);
    if (!season) {
      return {
        seasons,
        season: null,
        employees: companyEmployees,
        requests: [],
        capacity: [],
        extraExpenses: emptyExtraExpenses,
        grants: [],
        stats: { total: 0, submitted: 0, scheduled: 0, approved: 0, completed: 0, rejected: 0 },
        locationDistribution: [],
        filterOptions: { governorates: [] as string[], cities: [] as string[] },
        pagination: { page: 1, limit, total: 0, totalPages: 1 },
      };
    }
    const canViewReqs = await userCanViewRequests(ctx.user);
    if (!canViewReqs) {
      const usageRows = await usage(db, season.id);
      const capacity = summarizeSeasonalCapacity(season.settings, usageRows);
      return {
        seasons,
        season,
        employees: companyEmployees,
        requests: [],
        capacity,
        extraExpenses: emptyExtraExpenses,
        grants: [],
        stats: buildSeasonRequestStats(usageRows),
        locationDistribution: [],
        filterOptions: { governorates: [] as string[], cities: [] as string[] },
        pagination: { page: 1, limit, total: 0, totalPages: 1 },
      };
    }
    const allRequests = await querySeasonRequestsWithDetails(db, season.id);
    const capacity = summarizeSeasonalCapacity(season.settings, allRequests);
    const grants = await db.select({
      id: mawasimGrants.id, reason: mawasimGrants.reason, active: mawasimGrants.active,
      mosque: mosques.name, applicant: users.name,
    }).from(mawasimGrants).innerJoin(mosques, eq(mosques.id, mawasimGrants.mosqueId))
      .innerJoin(users, eq(users.id, mawasimGrants.userId)).where(eq(mawasimGrants.seasonId, season.id))
      .orderBy(desc(mawasimGrants.id));

    const governorateSet = new Set<string>();
    for (const row of allRequests) {
      const gov = getSeasonalGovernorate(row);
      if (gov) governorateSet.add(gov);
    }
    const governorates = Array.from(governorateSet).sort((a, b) => a.localeCompare(b, "ar"));
    const effectiveGovernorate =
      input?.governorate && input.governorate !== "all" && governorateSet.has(input.governorate)
        ? input.governorate
        : "all";

    const citySet = new Set<string>();
    for (const row of allRequests) {
      if (effectiveGovernorate !== "all" && getSeasonalGovernorate(row) !== effectiveGovernorate) continue;
      const city = getSeasonalCity(row);
      if (city) citySet.add(city);
    }
    const cities = Array.from(citySet).sort((a, b) => a.localeCompare(b, "ar"));
    const effectiveCity =
      input?.city && input.city !== "all" && citySet.has(input.city)
        ? input.city
        : "all";

    const filtered = filterAndSortSeasonalRequests(allRequests, {
      statusFilter: input?.status ?? "all",
      governorateFilter: effectiveGovernorate,
      cityFilter: effectiveCity,
      searchQuery: input?.search ?? "",
      sortBy: input?.sortBy ?? "newest",
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const requests = filtered.slice((safePage - 1) * limit, safePage * limit);

    return {
      seasons,
      season,
      employees: companyEmployees,
      requests,
      capacity,
      extraExpenses: summarizeSeasonalExtraExpenses(allRequests),
      grants,
      stats: buildSeasonRequestStats(allRequests),
      locationDistribution: summarizeSeasonalByGovernorateCity(allRequests),
      filterOptions: { governorates, cities },
      pagination: { page: safePage, limit, total, totalPages },
    };
  }),

  exportRequests: mawasimCreateOrViewProcedure.input(staffQueryInput.optional()).query(async ({ input, ctx }) => {
    if (!(await userCanViewRequests(ctx.user))) denied();
    const db = await database();
    const allSeasons = await listSeasonsWithManager(db);
    const seasons = await filterAccessibleSeasons(ctx.user, allSeasons);
    const season = input?.seasonId ? seasons.find(item => item.id === input.seasonId) : seasons[0];
    if (!season) return [];

    const allRequests = await querySeasonRequestsWithDetails(db, season.id);

    return filterAndSortSeasonalRequests(allRequests, {
      statusFilter: input?.status ?? "all",
      governorateFilter: input?.governorate || "all",
      cityFilter: input?.city || "all",
      searchQuery: input?.search ?? "",
      sortBy: input?.sortBy ?? "newest",
    });
  }),

  searchMosques: mawasimCreateOrViewProcedure.input(z.object({ search: z.string().trim().max(80).optional() }).optional()).query(async ({ input }) => {
    const db = await database();
    const term = input?.search?.trim() ?? "";
    const rows = await db.select({
      ...mosqueFields,
      registeredBy: mosques.registeredBy,
      imamEmail: mosques.imamEmail,
      imamPhone: mosques.imamPhone,
    }).from(mosques).where(and(
      approvedMosque,
      term ? or(
        like(mosques.name, "%" + term + "%"),
        like(mosques.city, "%" + term + "%"),
        like(mosques.district, "%" + term + "%"),
      ) : undefined,
    )).orderBy(mosques.name).limit(500);
    const withPrevious = await attachPreviousSnapshots(db, rows);
    const candidates = await queryMosqueRequesterCandidates(db, rows);
    return withPrevious.map(({ registeredBy: _rb, imamEmail: _ie, imamPhone: _ip, ...rest }, index) => ({
      ...rest,
      linkedRequester: pickLinkedRequesterForMosque(rows[index], candidates),
    }));
  }),

  photos: mawasimProcedure.input(requestInput).query(async ({ input, ctx }) => {
    if (!(await userCanViewRequests(ctx.user))) denied();
    const db = await database();
    const [season] = await db.select({ id: mawasimSeasons.id, managerId: mawasimSeasons.managerId })
      .from(mawasimSeasons).where(eq(mawasimSeasons.id, input.seasonId));
    if (!season) notFound();
    await assertSeasonAccess(ctx.user, season);
    const [request] = await db.select({ menPhoto, womenPhoto }).from(mawasimRequests).where(and(
      eq(mawasimRequests.id, input.requestId), eq(mawasimRequests.seasonId, input.seasonId),
      eq(mawasimRequests.paymentPreview, false),
    ));
    return request ?? notFound();
  }),

  workOrder: mawasimProcedure.input(requestInput.extend({
    workOrderId: z.string().trim().max(64).optional(),
    forDetails: z.boolean().optional(),
  })).query(async ({ input, ctx }) => {
    if (!(await userCanViewRequests(ctx.user))) denied();
    const db = await database();
    const allSeasons = await listSeasonsWithManager(db);
    const season = allSeasons.find(item => item.id === input.seasonId);
    if (!season) notFound();
    await assertSeasonAccess(ctx.user, season);
    const [request] = await querySeasonRequestsWithDetails(db, season.id, input.requestId);
    if (!request) notFound();
    const selectedWorkOrder = input.workOrderId
      ? (request.workOrders ?? []).find(wo => wo.id === input.workOrderId) ?? null
      : null;
    return { season, request, selectedWorkOrder, employees: input.forDetails ? await listCompanyEmployees(db) : [] };
  }),

  listSuppliers: mawasimProcedure.query(async () => {
    const db = await database();
    return db
      .select({
        id: suppliers.id,
        name: suppliers.name,
        type: suppliers.type,
        phone: suppliers.phone,
        bankName: suppliers.bankName,
        iban: suppliers.iban,
        bankAccountName: suppliers.bankAccountName,
      })
      .from(suppliers)
      .orderBy(suppliers.name)
      .limit(500);
  }),

  saveSeason: mawasimProcedure.input(z.object({
    id: id.optional(), hijriYear: z.number().int().min(1400).max(1600),
    title: z.string().trim().min(3).max(160), managerId: id.nullable().optional(),
    isOpen: z.boolean(), settings: seasonalSettingsSchema,
  })).mutation(async ({ input, ctx }) => {
    if (!input.id) {
      if (!(await userCanCreate(ctx.user))) denied();
    } else {
      if (!(await userCanManage(ctx.user))) denied();
    }
    if (input.isOpen && !seasonalServiceIds.some(service => input.settings.services[service].enabled)) {
      invalid("فعّل خدمة واحدة على الأقل قبل فتح التسجيل.");
    }
    const unpriced = unpricedSeasonalServices(input.settings);
    if (unpriced.length) invalid(`استكمل سعر الوحدة لهذه الخدمات قبل حفظ الموسم (${unpriced.map(service => seasonalServices[service].label).join("، ")}).`);
    const db = await database();
    if (input.managerId != null) {
      const [manager] = await db.select({
        id: users.id,
        role: sql<string>`coalesce(${userRoleAssignments.roleId}, ${users.role})`,
      }).from(users)
        .leftJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
        .where(and(
          eq(users.id, input.managerId),
          eq(users.status, "active"),
          isNull(users.deletedAt),
          ne(users.role, "service_requester"),
        ))
        .limit(1);
      if (!manager || excludedEmployeeRoleSet.has(manager.role ?? "")) {
        invalid("اختر مديراً صالحاً للموسم من قائمة موظفي الشركة.");
      }
    }
    const { id: seasonId, managerId, ...restValues } = input;
    const values = {
      ...restValues,
      ...(managerId !== undefined ? { managerId } : {}),
    };
    return db.transaction(async tx => {
      if (!seasonId) return (await tx.insert(mawasimSeasons).values(values).$returningId())[0];
      const existingSeason = await lockedSeason(tx, seasonId);
      await assertSeasonAccess(ctx.user, existingSeason);
      if (summarizeSeasonalCapacity(values.settings, await usage(tx, seasonId)).some(row => row.limit < row.reserved)) {
        invalid("السعة الجديدة أقل من الكميات المحجوزة أو المنفّذة.");
      }
      await tx.update(mawasimSeasons).set(values).where(eq(mawasimSeasons.id, seasonId));
      return { id: seasonId };
    });
  }),

  grant: mawasimProcedure.input(seasonInput.extend({
    mosqueId: id, email: z.email().max(320), reason: z.string().trim().min(3).max(500),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanManage(ctx.user))) denied();
    const db = await database();
    await db.transaction(async tx => {
      const season = await lockedSeason(tx, input.seasonId);
      await assertSeasonAccess(ctx.user, season);
      const [mosque] = await tx.select({ id: mosques.id }).from(mosques).where(and(eq(mosques.id, input.mosqueId), approvedMosque));
      const [user] = await tx.select({ id: users.id }).from(users).where(and(
        eq(users.email, input.email), eq(users.role, "service_requester"), eq(users.status, "active"), isNull(users.deletedAt),
      ));
      if (!mosque || !user) invalid("اختر مسجدًا معتمدًا وحساب مستفيد نشطًا.");
      await tx.insert(mawasimGrants).values({
        seasonId: input.seasonId, mosqueId: input.mosqueId, userId: user.id, grantedBy: ctx.user.id, reason: input.reason,
      }).onDuplicateKeyUpdate({ set: { active: true, reason: input.reason, grantedBy: ctx.user.id } });
    });
  }),

  revokeGrant: mawasimProcedure.input(seasonInput.extend({ grantId: id })).mutation(async ({ input, ctx }) => {
    if (!(await userCanManage(ctx.user))) denied();
    const db = await database();
    await db.transaction(async tx => {
      const season = await lockedSeason(tx, input.seasonId);
      await assertSeasonAccess(ctx.user, season);
      await tx.update(mawasimGrants).set({ active: false }).where(and(
        eq(mawasimGrants.id, input.grantId), eq(mawasimGrants.seasonId, input.seasonId),
      ));
    });
  }),

  submit: protectedProcedure.input(seasonInput.extend({
    mosqueId: id, snapshot: seasonalMosqueSnapshotSchema, menPhoto: photo.optional(), womenPhoto: photo.optional(),
    requested: seasonalQuantitiesSchema, extraServices: seasonalExtraServicesSchema.optional(), specialRequest: z.string().trim().max(2000).optional(),
    pledge: z.literal(true),
    onBehalf: z.object({
      name: z.string().trim().min(2).max(150), phone: z.string().trim().regex(/^\+?[0-9]{8,15}$/),
      reason: z.string().trim().min(3).max(500), email: z.email().max(320).optional(),
    }).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (ctx.user.status !== "active" || ctx.user.deletedAt) denied();
    const isRequester = ctx.user.role === "service_requester";
    if (isRequester) {
      if (input.onBehalf) denied();
    } else if (!(await userCanCreateOrView(ctx.user))) {
      denied();
    }
    const extraServices = input.extraServices?.length
      ? (isRequester ? input.extraServices.map(item => ({ ...item, costHalalas: 0 })) : input.extraServices)
      : null;
    const { onBehalf, snapshot, menPhoto, womenPhoto } = input;
    const carpet = input.requested.carpet ?? 0;
    if (carpet > 0) {
      if (!snapshot.men) invalid("أدخل قياسات مصلى الرجال لطلب غسيل الفرش.");
      if (carpet !== carpetArea(snapshot.men, snapshot.women)) {
        invalid("مساحة الغسيل المطلوبة يجب أن تطابق أبعاد المصليات المسجلة.");
      }
    }

    const db = await database();
    try {
      const txResult = await db.transaction(async tx => {
        if (isRequester) {
          // The active-request restriction applies across seasons for the same account.
          const [account] = await tx.select({ status: users.status, deletedAt: users.deletedAt }).from(users)
            .where(eq(users.id, ctx.user.id)).limit(1).for("update");
          if (account?.status !== "active" || account.deletedAt) denied();
        }
        const season = await lockedSeason(tx, input.seasonId);
        if (!season.isOpen) invalid("التسجيل لهذا الموسم مغلق.");
        const [mosque] = await tx.select({
          id: mosques.id,
          name: mosques.name,
          city: mosques.city,
          district: mosques.district,
          address: mosques.address,
          capacity: mosques.capacity,
          area: mosques.area,
          hasPrayerHall: mosques.hasPrayerHall,
          menLengthCm: mosques.menLengthCm,
          menWidthCm: mosques.menWidthCm,
          womenLengthCm: mosques.womenLengthCm,
          womenWidthCm: mosques.womenWidthCm,
          registeredBy: mosques.registeredBy,
          imamName: mosques.imamName,
          imamEmail: mosques.imamEmail,
          imamPhone: mosques.imamPhone,
        }).from(mosques).where(and(eq(mosques.id, input.mosqueId), approvedMosque));
        if (!mosque) invalid("اختر مسجدًا معتمدًا.");
        let applicantId: number | null = isRequester ? ctx.user.id : null;
        let resolvedRequester: LinkedRequesterSummary | null = null;
        let exceptionToConsumeId: number | null = null;
        if (isRequester) {
          const ownsMosque = mosqueLinkedToUser(mosque, ctx.user);
          const [grant] = await tx.select({ id: mawasimGrants.id }).from(mawasimGrants).where(and(
            eq(mawasimGrants.seasonId, season.id),
            eq(mawasimGrants.mosqueId, mosque.id),
            eq(mawasimGrants.userId, ctx.user.id),
            eq(mawasimGrants.active, true),
          ));
          if (!mayApplyForSeason(ctx.user, ownsMosque, Boolean(grant))) denied();

          // منع تقديم أكثر من طلب مواسم فعال في نفس الوقت إلا باستثناء معتمد خاص ببرنامج مواسم
          const userLinkedMosques = await tx
            .select({ id: mosques.id })
            .from(mosques)
            .where(and(approvedMosque, linkedMosquesCondition(ctx.user)));
          const userLinkedMosqueIds = userLinkedMosques.map(m => m.id);
          const activeConditions = [
            eq(mawasimRequests.applicantId, ctx.user.id),
            eq(mawasimRequests.submittedBy, ctx.user.id),
            ...(userLinkedMosqueIds.length
              ? [and(isNull(mawasimRequests.applicantId), inArray(mawasimRequests.mosqueId, userLinkedMosqueIds))]
              : []),
          ];
          const existingUserRequests = await tx.select({
            id: mawasimRequests.id,
            status: mawasimRequests.status,
            createdAt: mawasimRequests.createdAt,
            mosqueName: mawasimRequests.mosqueName,
          }).from(mawasimRequests)
            .where(and(eq(mawasimRequests.paymentPreview, false), or(...activeConditions)))
            .orderBy(desc(mawasimRequests.id));
          const latestActive = existingUserRequests.find(req => isActiveSeasonalRequestStatus(req.status)) ?? null;
          if (latestActive) {
            const [latestMawasimException = null] = await tx.select()
              .from(mawasimExceptions)
              .where(eq(mawasimExceptions.userId, ctx.user.id))
              .orderBy(desc(mawasimExceptions.id))
              .limit(1);
            const exceptionEval = evaluateMawasimExceptionState(latestActive, latestMawasimException);
            if (exceptionEval.isBlocked) {
              invalid("لا يمكن تقديم طلب جديد في برنامج مواسم لوجود طلب سابق فعال. يمكنك رفع طلب استثناء خاص ببرنامج مواسم للمراجعة.");
            }
            exceptionToConsumeId = exceptionEval.exceptionForCycle?.id ?? null;
          }
        } else if (onBehalf?.email) {
          const [applicant] = await tx.select({ id: users.id }).from(users).where(and(eq(users.email, onBehalf.email),
            eq(users.role, "service_requester"), eq(users.status, "active"), isNull(users.deletedAt)));
          if (!applicant) invalid("لم يُعثر على حساب مستفيد نشط بهذا البريد.");
          applicantId = applicant.id;
        } else {
          resolvedRequester = await resolveMosqueRequester(tx, mosque);
          applicantId = resolvedRequester?.id ?? null;
        }
        const capacity = summarizeSeasonalCapacity(season.settings, await usage(tx, season.id));
        let selected = 0;
        for (const row of capacity) {
          const amount = input.requested[row.service] ?? 0;
          if (amount === 0) continue;
          selected++;
          if (!season.settings.services[row.service].enabled) {
            invalid("الخدمة " + seasonalServices[row.service].label + " غير مفعّلة في هذا الموسم.");
          }
          if (isRequester && row.available <= 0) {
            invalid(`خدمة ${seasonalServices[row.service].label} غير متاحة للتقديم حاليًا.`);
          }
          if (isRequester && seasonalServices[row.service].unit === "مسجد" && amount !== 1) {
            invalid("خدمة " + seasonalServices[row.service].label + " تُطلب مرة واحدة للمسجد المحدد.");
          }
        }
        if (extraServices?.length) {
          for (const extra of extraServices) {
            if (extra.category === "other") {
              invalid("اختر خدمة من الخدمات غير المفعّلة في هذا الموسم.");
            }
            if (season.settings.services[extra.category].enabled) {
              invalid("الخدمة " + seasonalServices[extra.category].label + " مفعّلة بالفعل ضمن خدمات الموسم.");
            }
          }
        }
        if (!selected && !extraServices?.length) invalid("اختر خدمة واحدة على الأقل أو أضف خدمة إضافية للطلب.");
        const fallbackContact = resolvedRequester
          ? {
            name: resolvedRequester.name,
            phone: resolvedRequester.phone ?? mosque.imamPhone ?? "",
            email: resolvedRequester.email ?? mosque.imamEmail,
          }
          : mosque.imamName?.trim() || mosque.imamPhone?.trim() || mosque.imamEmail?.trim()
            ? {
              name: mosque.imamName?.trim() || mosque.name,
              phone: mosque.imamPhone ?? "",
              email: mosque.imamEmail,
            }
            : { name: ctx.user.name, phone: ctx.user.phone ?? "", email: ctx.user.email };
        const [created] = await tx.insert(mawasimRequests).values({
          seasonId: season.id, mosqueId: mosque.id, applicantId, submittedBy: ctx.user.id, mosqueName: mosque.name,
          snapshot: carpet > 0 ? snapshot : { ...snapshot, men: null, women: null },
          menPhoto: carpet > 0 ? (menPhoto ?? null) : null, womenPhoto: carpet > 0 ? (womenPhoto ?? null) : null,
          requested: input.requested, extraServices, specialRequest: input.specialRequest,
          contact: onBehalf ?? fallbackContact,
        }).$returningId();

        if (exceptionToConsumeId) {
          await tx.update(mawasimExceptions)
            .set({ consumedByRequestId: created.id })
            .where(eq(mawasimExceptions.id, exceptionToConsumeId));
        }

        const mosqueUpdates = getSeasonalMosqueProfileUpdates(mosque, snapshot, carpet > 0);
        if (Object.keys(mosqueUpdates).length > 0) {
          await tx.update(mosques).set(mosqueUpdates).where(eq(mosques.id, mosque.id));
        }

        const contactInfo = onBehalf ?? fallbackContact;
        return {
          created,
          applicantId,
          mosqueName: mosque.name,
          seasonTitle: season.title,
          applicantDisplayName: contactInfo.name?.trim() || ctx.user.name || "طالب الخدمة",
        };
      });

      try {
        if (txResult.applicantId) {
          await createNotification({
            userId: txResult.applicantId,
            type: "success",
            title: "تم استلام طلب برنامج مواسم",
            message: `تم استلام طلبك في برنامج مواسم رقم #${txResult.created.id} لمسجد ${txResult.mosqueName} (${txResult.seasonTitle}) وهو قيد المراجعة.`,
            relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
            relatedId: txResult.created.id,
            triggerId: "beneficiary_mawasim_request_submitted",
          });
        }
        const staffTargets = await listCompanyEmployees(db);
        for (const staff of staffTargets) {
          if (!isRequester && staff.id === ctx.user.id) continue;
          await createNotification({
            userId: staff.id,
            type: "request",
            title: "وصول طلب برنامج موسم",
            message: `وصل طلب جديد في برنامج مواسم رقم #${txResult.created.id} لمسجد ${txResult.mosqueName} (${txResult.seasonTitle}) من ${txResult.applicantDisplayName} وهو بانتظار المراجعة.`,
            relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
            relatedId: txResult.created.id,
            triggerId: "mawasim_request_submitted",
          });
        }
      } catch (notifErr) {
        recordHandledException("notification.mawasim.submit", "NOTIFICATION_FAILED", undefined, notifErr);
        console.error("Error sending Mawasim submit notifications:", notifErr);
      }

      return txResult.created;
    } catch (error) {
      if (isDuplicate(error)) throw new TRPCError({ code: "CONFLICT", message: "يوجد طلب لهذا المسجد في الموسم نفسه." });
      throw error;
    }
  }),

  schedule: mawasimProcedure.input(requestInput.extend({
    scheduledFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "أدخل تاريخ تنفيذ صالحاً."),
    assignedTo: id.nullable().optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    const db = await database();
    await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (!["submitted", "scheduled"].includes(request.status)) {
        invalid("لا يمكن جدولة طلب تم اعتماده أو إغلاقه مسبقاً.");
      }
      if (input.assignedTo != null) {
        const [assignee] = await tx.select({
          id: users.id,
          role: sql<string>`coalesce(${userRoleAssignments.roleId}, ${users.role})`,
        }).from(users)
          .leftJoin(userRoleAssignments, eq(users.id, userRoleAssignments.userId))
          .where(and(
            eq(users.id, input.assignedTo),
            eq(users.status, "active"),
            isNull(users.deletedAt),
            ne(users.role, "service_requester"),
          ))
          .limit(1);
        if (!assignee || excludedEmployeeRoleSet.has(assignee.role ?? "")) {
          invalid("اختر موظفاً صالحاً للتكليف بالتنفيذ.");
        }
      }
      await tx.update(mawasimRequests).set({
        scheduledFor: input.scheduledFor,
        assignedTo: input.assignedTo ?? null,
        status: "scheduled",
      }).where(eq(mawasimRequests.id, request.id));
    });
    return { success: true };
  }),

  review: mawasimProcedure.input(requestInput.extend({
    approved: seasonalQuantitiesSchema.nullable(),
    approvedExtraServiceIds: z.array(z.string().trim().min(1).max(64)).optional(),
    approvedExtraServiceQuantities: z.record(z.string().trim().min(1).max(64), seasonalExtraServiceItemSchema.shape.quantity).optional(),
    extraServices: seasonalExtraServicesSchema.optional(),
    note: z.string().trim().max(2000),
    scheduledFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "أدخل تاريخ تنفيذ صالحاً.").optional(),
    assignedTo: id.nullable().optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanApproveRequests(ctx.user))) denied();
    const db = await database();
    const outcome = await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (input.approved === null) {
        if (!["submitted", "scheduled", "approved"].includes(request.status) || !input.note) {
          invalid("أدخل سبب الاعتذار عن طلب قائم.");
        }
        const changes = { status: "rejected" as const, approved: null, reviewNote: input.note, reviewedBy: ctx.user.id };
        await tx.update(mawasimRequests).set(changes)
          .where(eq(mawasimRequests.id, request.id));
        return {
          action: "rejected" as const,
          requestId: request.id,
          mosqueId: request.mosqueId,
          mosqueName: request.mosqueName,
          applicantId: request.applicantId ?? null,
          reason: input.note.trim(),
          changes,
        };
      }
      if (["rejected", "completed"].includes(request.status)) {
        invalid("لا يمكن اعتماد طلب تم إغلاقه أو الاعتذار عنه مسبقاً.");
      }
      if (input.assignedTo != null) {
        await validateAssigneeEmployee(tx, input.assignedTo);
      }
      if (input.approved.carpet && !request.snapshot.men) {
        invalid("اعتماد غسيل الفرش يتطلب تسجيل قياسات المصلى في الطلب.");
      }

      const prevApproved: SeasonalQuantities = { ...(request.approved ?? {}) };
      const prevServiceApprovals: SeasonalServiceApprovals = {
        services: { ...(request.serviceApprovals?.services ?? {}) },
        extraServices: { ...(request.serviceApprovals?.extraServices ?? {}) },
      };

      const approvedServices: string[] = [];
      const nextApproved: SeasonalQuantities = { ...prevApproved };
      const nowIso = new Date().toISOString();

      const capacityRows = summarizeSeasonalCapacity(season.settings, await usage(tx, season.id));
      for (const row of capacityRows) {
        const inputAmount = input.approved[row.service];
        if (inputAmount === undefined || inputAmount === 0) continue;
        const prevAmount = prevApproved[row.service] ?? 0;
        const delta = inputAmount - prevAmount;
        const requested = request.requested[row.service] ?? 0;
        if (requested === 0 && prevAmount === 0) {
          invalid(`أضف خدمة ${seasonalServices[row.service].label} من نموذج الخدمات الإضافية قبل اعتمادها.`);
        }
        if (delta !== 0 && (request.workOrders ?? []).some(order => (order.status === "completed" || order.closure) && order.services.includes(row.service))) {
          invalid(`لا يمكن تعديل كمية ${seasonalServices[row.service].label} بعد إغلاق أمر العمل.`);
        }
        if (delta > 0 && delta > row.available) {
          invalid("السعة المتاحة لا تكفي لاعتماد " + seasonalServices[row.service].label + ".");
        }
        nextApproved[row.service] = inputAmount;
        prevServiceApprovals.services = prevServiceApprovals.services ?? {};
        prevServiceApprovals.services[row.service] = {
          status: "approved",
          approvedAmount: inputAmount,
          approvedAt: nowIso,
          approvedBy: ctx.user.id,
          approvedByName: ctx.user.name ?? null,
          note: input.note || undefined,
        };
        const { label, unit, scale } = seasonalServices[row.service];
        approvedServices.push(formatApprovedService(label, inputAmount / scale, unit));
      }

      // الحفاظ على حالة "قيد الانتظار/مؤجل" للخدمات المطلوبة التي لم تُعتمد بعد
      for (const service of seasonalServiceIds) {
        if ((request.requested[service] ?? 0) > 0 && !(nextApproved[service] ?? 0)) {
          prevServiceApprovals.services = prevServiceApprovals.services ?? {};
          if (!prevServiceApprovals.services[service]) {
            prevServiceApprovals.services[service] = { status: "pending" };
          }
        }
      }

      const effectiveExtraServices = input.extraServices !== undefined
        ? mergeRequestExtraServices({ ...request, approved: nextApproved }, input.extraServices)
        : (request.extraServices ?? null);
      const extraQuantityChanges = new Map(Object.entries(input.approvedExtraServiceQuantities ?? {}));
      const requestedExtras = (effectiveExtraServices ?? []).map(extra => {
        const quantity = extraQuantityChanges.get(extra.id);
        return quantity === undefined ? extra : { ...extra, quantity };
      });
      const targetExtraIds = input.approvedExtraServiceIds !== undefined
        ? new Set(input.approvedExtraServiceIds)
        : approvedServices.length === 0
          ? new Set(requestedExtras.filter(ex => getExtraServiceApprovalStatus(request, ex.id) === "pending").map(ex => ex.id))
          : new Set<string>();
      const existingExtraIds = new Set((request.extraServices ?? []).map(item => item.id));
      for (const extraId of Array.from(extraQuantityChanges.keys())) {
        if (!existingExtraIds.has(extraId) || !targetExtraIds.has(extraId) ||
            getExtraServiceApprovalStatus(request, extraId) !== "pending" ||
            (request.workOrders ?? []).some(order => order.status !== "cancelled" && order.extraServiceIds?.includes(extraId))) {
          invalid("يمكن تعديل الكمية عند اعتماد خدمة إضافية قائمة بانتظار الاعتماد.");
        }
      }

      if (requestedExtras.length > 0) {
        prevServiceApprovals.extraServices = prevServiceApprovals.extraServices ?? {};
        for (const extra of requestedExtras) {
          if (targetExtraIds.has(extra.id)) {
            prevServiceApprovals.extraServices[extra.id] = {
              status: "approved",
              approvedAt: nowIso,
              approvedBy: ctx.user.id,
              approvedByName: ctx.user.name ?? null,
              note: input.note || undefined,
            };
            approvedServices.push(formatApprovedService(extra.title, extra.quantity, extra.unit));
          } else if (!prevServiceApprovals.extraServices[extra.id]) {
            prevServiceApprovals.extraServices[extra.id] = {
              status: existingExtraIds.has(extra.id) ? getExtraServiceApprovalStatus(request, extra.id) : "pending",
            };
          }
        }
      }

      if (approvedServices.length === 0) {
        invalid("حدد خدمة واحدة على الأقل مع كمية موجبة للاعتماد.");
      }

      const effectiveScheduledFor = input.scheduledFor ?? request.scheduledFor ?? null;
      const hasActiveWorkOrders = (request.workOrders ?? []).some(wo => wo.status === "scheduled");
      const nextStatus = hasActiveWorkOrders ? "scheduled" : "approved";

      const changes = {
        status: nextStatus,
        approved: nextApproved,
        serviceApprovals: prevServiceApprovals,
        ...(input.extraServices !== undefined || extraQuantityChanges.size > 0
          ? { extraServices: requestedExtras.length > 0 ? requestedExtras : null }
          : {}),
        reviewNote: input.note || request.reviewNote,
        reviewedBy: ctx.user.id,
        scheduledFor: effectiveScheduledFor,
        assignedTo: input.assignedTo !== undefined ? input.assignedTo : request.assignedTo,
      } satisfies Partial<typeof mawasimRequests.$inferInsert>;
      await tx.update(mawasimRequests).set(changes).where(eq(mawasimRequests.id, request.id));

      return {
        action: "approved" as const,
        requestId: request.id,
        mosqueId: request.mosqueId,
        mosqueName: request.mosqueName,
        applicantId: request.applicantId ?? null,
        note: input.note,
        scheduledFor: effectiveScheduledFor,
        approvedServices,
        changes,
      };
    });

    try {
      const recipientUserId = await resolveBeneficiaryRecipientId(db, outcome.applicantId, outcome.mosqueId);
      if (recipientUserId) {
        if (outcome.action === "rejected") {
          await createNotification({
            userId: recipientUserId,
            type: "warning",
            title: "الاعتذار عن طلب برنامج مواسم",
            message: `نعتذر عن عدم إمكانية تنفيذ طلب برنامج مواسم رقم #${outcome.requestId} لمسجد ${outcome.mosqueName} بسبب: ${outcome.reason}.`,
            relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
            relatedId: outcome.requestId,
            triggerId: "beneficiary_mawasim_request_rejected",
          });
        } else {
          const variables: Record<string, string> = {
            رقم_الطلب: String(outcome.requestId),
            اسم_المسجد: outcome.mosqueName,
            الخدمات_المعتمدة: outcome.approvedServices.join("، "),
            تفاصيل_الجدولة: outcome.scheduledFor
              ? `موعد التنفيذ المجدول ${outcome.scheduledFor}.`
              : "سيتم إشعارك بموعد التنفيذ فور جدولته.",
            السبب: outcome.note,
            سطر_الملاحظات: outcome.note ? `الملاحظات: ${outcome.note}` : "",
          };
          const renderTemplate = (template: string) => {
            const text = outcome.note ? template : template
              .replace(/(?:الملاحظات|ملاحظات)\s*[:：]\s*\{السبب\}/g, "{سطر_الملاحظات}")
              .replace(/^[ \t]*\{سطر_الملاحظات\}[ \t]*[.،؛]?[ \t]*(?:\r?\n|$)|[ \t]*\{سطر_الملاحظات\}[.،؛]?/gm, "");
            const withServices = text.includes("{الخدمات_المعتمدة}")
              ? text
              : `${text.trimEnd()}\nالخدمات المعتمدة: {الخدمات_المعتمدة}.`;
            return withServices.replace(/\{([^}]+)\}/g, (placeholder, name: string) =>
              Object.hasOwn(variables, name) ? variables[name] : placeholder,
            ).trim();
          };
          await createNotification({
            userId: recipientUserId,
            type: "success",
            title: "اعتماد طلب برنامج مواسم",
            message: renderTemplate(MAWASIM_APPROVAL_NOTIFICATION_TEMPLATE),
            renderTemplate,
            relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
            relatedId: outcome.requestId,
            triggerId: MAWASIM_APPROVAL_TRIGGER,
          });
        }
      }
    } catch (notifErr) {
      recordHandledException("notification.mawasim.review", "NOTIFICATION_FAILED", undefined, notifErr);
      console.error("Error sending Mawasim review notifications:", notifErr);
    }
    return outcome.changes;
  }),

  addExtraServices: mawasimProcedure.input(requestInput.extend({
    extraServices: seasonalExtraServicesSchema.min(1, "أضف خدمة إضافية واحدة على الأقل."),
    approveImmediately: z.boolean().default(false),
    approvedExtraServiceIds: z.array(z.string().trim().min(1).max(64)).optional(),
    note: z.string().trim().max(1000).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanApproveRequests(ctx.user))) denied();
    const db = await database();
    return db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (["rejected", "completed"].includes(request.status)) {
        invalid("لا يمكن إضافة خدمات إضافية لطلب مغلق أو معتذر عنه.");
      }

      const mergedExtras = mergeRequestExtraServices(request, input.extraServices);

      const nextServiceApprovals: SeasonalServiceApprovals = {
        services: { ...(request.serviceApprovals?.services ?? {}) },
        extraServices: { ...(request.serviceApprovals?.extraServices ?? {}) },
      };
      const nowIso = new Date().toISOString();
      const incomingIds = new Set(input.extraServices.map(item => item.id));
      const existingExtraIds = new Set((request.extraServices ?? []).map(item => item.id));
      const approvedIdSet = input.approvedExtraServiceIds !== undefined
        ? new Set(input.approvedExtraServiceIds)
        : input.approveImmediately
          ? incomingIds
          : new Set<string>();
      let approvedAny = false;
      for (const extra of mergedExtras) {
        if (!incomingIds.has(extra.id) && nextServiceApprovals.extraServices?.[extra.id]) continue;
        if (approvedIdSet.has(extra.id)) {
          approvedAny = true;
          nextServiceApprovals.extraServices![extra.id] = {
            status: "approved",
            approvedAt: nowIso,
            approvedBy: ctx.user.id,
            approvedByName: ctx.user.name ?? null,
            note: input.note?.trim() || undefined,
          };
        } else if (!nextServiceApprovals.extraServices![extra.id]) {
          nextServiceApprovals.extraServices![extra.id] = {
            status: existingExtraIds.has(extra.id) ? getExtraServiceApprovalStatus(request, extra.id) : "pending",
          };
        }
      }

      const nextStatus = approvedAny && request.status === "submitted"
        ? ("approved" as const)
        : request.status;
      const changes = {
        status: nextStatus,
        extraServices: mergedExtras,
        serviceApprovals: nextServiceApprovals,
      };
      await tx.update(mawasimRequests).set(changes).where(eq(mawasimRequests.id, request.id));
      return changes;
    });
  }),

  revokeApproval: mawasimProcedure.input(requestInput).mutation(async ({ input, ctx }) => {
    if (!(await userCanRevokeApproval(ctx.user))) denied();
    const db = await database();
    const outcome = await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (!canRevokeSeasonalApproval(request)) {
        invalid("يمكن إلغاء اعتماد الخدمات قبل إصدار أي أمر عمل أو تسجيل التنفيذ فقط.");
      }

      const changes = {
        status: "submitted" as const,
        approved: null,
        serviceApprovals: null,
        reviewedBy: null,
        reviewNote: null,
        scheduledFor: null,
        assignedTo: null,
      };
      await tx.update(mawasimRequests).set(changes).where(eq(mawasimRequests.id, request.id));

      return { request, changes };
    });
    const { request, changes } = outcome;

    try {
      const recipientUserId = await resolveBeneficiaryRecipientId(db, request.applicantId, request.mosqueId);
      if (recipientUserId) {
        await createNotification({
          userId: recipientUserId,
          type: "warning",
          title: "إلغاء اعتماد طلب برنامج مواسم",
          message: MAWASIM_APPROVAL_REVOKED_TEMPLATE.replace(/\{(رقم_الطلب|اسم_المسجد)\}/g, (_, name) =>
            name === "رقم_الطلب" ? String(request.id) : request.mosqueName,
          ),
          relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
          relatedId: request.id,
          triggerId: MAWASIM_APPROVAL_REVOKED_TRIGGER,
        });
      }
    } catch (error) {
      recordHandledException("notification.mawasim.revokeApproval", "NOTIFICATION_FAILED", undefined, error);
      console.error("Error sending Mawasim approval revocation notification:", error);
    }
    return { success: true, changes };
  }),

  assignmentOptions: mawasimProcedure.input(assignmentOptionsSchema).query(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user)) ||
        (!(await userCanViewAllSeasons(ctx.user)) && !(await userCanViewAssignedSeasons(ctx.user)))) denied();
    const db = await database();
    const [season] = await db.select({ title: mawasimSeasons.title, managerId: mawasimSeasons.managerId })
      .from(mawasimSeasons).where(eq(mawasimSeasons.id, input.seasonId));
    if (!season) notFound();
    await assertSeasonAccess(ctx.user, season);
    const [options, employees] = await Promise.all([
      listMawasimAssignmentOptions(db, input),
      listCompanyEmployees(db),
    ]);
    return { ...options, seasonTitle: season.title, employees: employees.map(({ id, name }) => ({ id, name })) };
  }),

  assignWorkOrders: mawasimProcedure.input(createAssignmentSchema).mutation(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    return assignMawasimWorkOrders(await database(), input, ctx.user.id, {
      assertSeason: season => assertSeasonAccess(ctx.user, season),
      validateEmployee: validateAssigneeEmployee,
    });
  }),

  assignmentPreview: mawasimProcedure.input(assignmentPreviewSchema).query(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user)) ||
        (!(await userCanViewAllSeasons(ctx.user)) && !(await userCanViewAssignedSeasons(ctx.user)))) denied();
    const db = await database();
    const [season] = await db.select({ managerId: mawasimSeasons.managerId })
      .from(mawasimSeasons).where(eq(mawasimSeasons.id, input.orders[0].seasonId));
    if (!season) notFound();
    await assertSeasonAccess(ctx.user, season);
    return previewMawasimAssignment(db, input);
  }),

  createAssignmentReport: mawasimProcedure.input(assignmentPreviewSchema).mutation(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    return createMawasimAssignmentReport(await database(), input, season => assertSeasonAccess(ctx.user, season));
  }),

  savedAssignmentReport: mawasimProcedure.input(savedAssignmentReportSchema).query(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    const db = await database();
    const [season] = await db.select({ managerId: mawasimSeasons.managerId })
      .from(mawasimSeasons).where(eq(mawasimSeasons.id, input.seasonId));
    if (!season) notFound();
    await assertSeasonAccess(ctx.user, season);
    return readMawasimAssignmentReport(db, input.seasonId, input.reportId);
  }),

  myWorkOrderAssignments: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.status !== "active" || ctx.user.deletedAt || excludedEmployeeRoleSet.has(ctx.user.role)) denied();
    return listMyMawasimAssignments(await database(), ctx.user.id);
  }),

  workOrderGroups: mawasimProcedure.input(workOrderGroupsSchema).query(async ({ input, ctx }) => {
    if (!(await userCanViewRequests(ctx.user)) ||
        (!(await userCanViewAllSeasons(ctx.user)) && !(await userCanViewAssignedSeasons(ctx.user)))) denied();
    const db = await database();
    const seasons = await filterAccessibleSeasons(ctx.user, await listSeasonsWithManager(db));
    return listMawasimWorkOrderGroups(db, seasons.map(season => season.id), input.page);
  }),

  mergeRequestOrders: mawasimProcedure.input(mergeRequestOrdersSchema).mutation(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    return mergeMawasimRequestOrders(await database(), input, season => assertSeasonAccess(ctx.user, season));
  }),

  // المرحلة 2: التكليف والجدولة وإصدار أمر مستقل لكل خدمة
  createWorkOrder: mawasimProcedure.input(requestInput.extend({
    services: z.array(z.enum(seasonalServiceIds)).default([]),
    extraServiceIds: z.array(z.string().trim().min(1).max(64)).default([]),
    scheduleLater: z.boolean().default(false),
    scheduledFor: z.iso.date("أدخل تاريخ تنفيذ صالحاً.").optional(),
    timeSlot: z.enum(seasonalTimeSlotIds).default("custom"),
    customTimeFrom: z.string().trim().max(16).nullable().optional(),
    customTimeTo: z.string().trim().max(16).nullable().optional(),
    assignedTo: id.optional(),
    supplierId: id.nullable().optional(),
    contractorName: z.string().trim().max(200).nullable().optional(),
    notes: z.string().trim().max(2000).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    if (!input.scheduleLater && (!input.scheduledFor || !input.assignedTo)) {
      invalid("حدّد تاريخ التنفيذ والموظف المكلّف.");
    }
    if (input.services.length === 0 && input.extraServiceIds.length === 0) {
      invalid("اختر خدمة معتمدة واحدة على الأقل لتضمينها في أمر العمل.");
    }
    const db = await database();
    const outcome = await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (["rejected", "completed"].includes(request.status)) {
        invalid("لا يمكن جدولة أو إصدار أمر عمل لطلب مغلق أو معتذر عنه.");
      }
      if (input.scheduleLater && hasLegacySeasonalAppointment(request)) {
        invalid("لهذا الطلب موعد تنفيذ قائم. أصدر أمر العمل بالموعد ثم أضفه إلى التكليف المجمّع.");
      }

      const uniqueServices = Array.from(new Set(input.services));
      const uniqueExtraIds = Array.from(new Set(input.extraServiceIds));
      const existingOrders = request.workOrders ?? [];
      const activeOrders = existingOrders.filter(order => order.status !== "cancelled");
      if (activeOrders.some(order => order.services.some(service => uniqueServices.includes(service)) ||
        (order.extraServiceIds ?? []).some(extraId => uniqueExtraIds.includes(extraId)))) {
        invalid("سبق إصدار أمر عمل لإحدى الخدمات المحددة. عدّل موعد أمر العمل القائم عند الحاجة.");
      }

      for (const service of uniqueServices) {
        if ((request.approved?.[service] ?? 0) <= 0) {
          invalid(`الخدمة "${seasonalServices[service].label}" غير معتمدة بعد ولا يمكن جدولتها.`);
        }
      }

      const requestExtras = request.extraServices ?? [];
      const selectedExtras = uniqueExtraIds.map(extraId => {
        const found = requestExtras.find(ex => ex.id === extraId);
        if (!found) invalid("الخدمة الإضافية المحددة غير موجودة في الطلب.");
        if (getExtraServiceApprovalStatus(request, extraId) !== "approved") {
          invalid(`الخدمة الإضافية "${found.title}" غير معتمدة بعد.`);
        }
        return found;
      });

      let assigneeName: string | null = null;
      if (!input.scheduleLater && input.assignedTo != null) {
        const emp = await validateAssigneeEmployee(tx, input.assignedTo);
        assigneeName = emp.name;
      }

      const supplier = input.supplierId ? await readMawasimPaymentSupplier(tx, input.supplierId) : undefined;
      const contractorName = supplier?.name.slice(0, 200) || input.contractorName?.trim() || null;

      const createdAt = new Date();
      const newOrders: SeasonalWorkOrder[] = [
        ...uniqueServices.map(service => ({ services: [service], extraServiceIds: [] as string[] })),
        ...uniqueExtraIds.map(extraId => ({ services: [] as SeasonalService[], extraServiceIds: [extraId] })),
      ].map((selection, offset) => ({
        id: `wo_${request.id}_${createdAt.getTime()}_${existingOrders.length + offset + 1}`,
        orderNumber: `WO-${request.id}-${String(existingOrders.length + offset + 1).padStart(2, "0")}`,
        ...selection,
        scheduledFor: input.scheduleLater ? null : input.scheduledFor ?? null,
        timeSlot: input.scheduleLater ? "custom" : input.timeSlot,
        customTimeFrom: !input.scheduleLater && input.timeSlot === "custom" ? (input.customTimeFrom ?? null) : null,
        customTimeTo: !input.scheduleLater && input.timeSlot === "custom" ? (input.customTimeTo ?? null) : null,
        assignedTo: input.scheduleLater ? null : input.assignedTo ?? null,
        assigneeName,
        supplierId: input.supplierId ?? null,
        contractorName,
        notes: input.notes?.trim() || undefined,
        status: input.scheduleLater ? "awaiting_schedule" : "scheduled",
        createdAt: createdAt.toISOString(),
        createdBy: ctx.user.id,
        closure: null,
      }));
      const nextOrders = [...existingOrders, ...newOrders];

      await tx.update(mawasimRequests).set({
        workOrders: nextOrders,
        ...(!input.scheduleLater ? {
          scheduledFor: input.scheduledFor,
          assignedTo: input.assignedTo ?? request.assignedTo,
          status: "scheduled" as const,
        } : {}),
      }).where(eq(mawasimRequests.id, request.id));

      return {
        workOrder: newOrders[0],
        createdWorkOrders: newOrders,
        workOrders: nextOrders,
        requestId: request.id,
        mosqueId: request.mosqueId,
        mosqueName: request.mosqueName,
        applicantId: request.applicantId ?? null,
        serviceLabels: [
          ...uniqueServices.map(s => seasonalServices[s].label),
          ...selectedExtras.map(ex => ex.title),
        ],
      };
    });

    const result = { workOrder: outcome.workOrder, workOrders: outcome.workOrders, createdWorkOrders: outcome.createdWorkOrders };
    if (!outcome.workOrder.scheduledFor) return result;

    try {
      const recipientUserId = await resolveBeneficiaryRecipientId(db, outcome.applicantId, outcome.mosqueId);
      if (recipientUserId) {
        const periodLabel = formatSeasonalTimeSlot(
          outcome.workOrder.timeSlot,
          outcome.workOrder.customTimeFrom,
          outcome.workOrder.customTimeTo,
        );
        const assigneeText = outcome.workOrder.contractorName || outcome.workOrder.assigneeName;
        await createNotification({
          userId: recipientUserId,
          type: "info",
          title: "تحديد موعد تنفيذ خدمات برنامج مواسم",
          message: `تم تحديد موعد تنفيذ (${outcome.serviceLabels.join("، ")}) لطلب برنامج مواسم رقم #${outcome.requestId} لمسجد ${outcome.mosqueName} بتاريخ ${outcome.workOrder.scheduledFor} — ${periodLabel}${assigneeText ? ` (المكلّف: ${assigneeText})` : ""}.`,
          relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
          relatedId: outcome.requestId,
          triggerId: MAWASIM_SCHEDULE_TRIGGER,
        });
      }
    } catch (notifErr) {
      recordHandledException("notification.mawasim.schedule", "NOTIFICATION_FAILED", undefined, notifErr);
      console.error("Error sending Mawasim schedule notifications:", notifErr);
    }

    return result;
  }),

  rescheduleExecution: protectedProcedure.input(requestInput.extend({
    workOrderId: z.string().trim().min(1).max(64).optional(),
    assignmentId: z.uuid().optional(),
    scheduledFor: z.iso.date("أدخل تاريخ تنفيذ صالحاً."),
    startTime: z.iso.time({ precision: -1 }).optional(),
    endTime: z.iso.time({ precision: -1 }).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (ctx.user.status !== "active" || ctx.user.deletedAt) denied();
    if (input.assignmentId) {
      if (excludedEmployeeRoleSet.has(ctx.user.role) || !input.workOrderId) denied();
    } else if (!(await userCanScheduleExecution(ctx.user))) denied();
    const db = await database();
    const outcome = await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      if (!input.assignmentId) await assertSeasonAccess(ctx.user, season);
      const orders = request.workOrders ?? [];
      const order = input.workOrderId ? orders.find(item => item.id === input.workOrderId) : undefined;
      if (input.assignmentId && (order?.assignment?.id !== input.assignmentId || order.assignedTo !== ctx.user.id)) notFound();
      if (request.status === "rejected" || request.status === "completed") invalid("لا يمكن تعديل موعد طلب مغلق أو معتذر عنه.");

      let period = "";
      let firstSchedule = false;
      if (input.workOrderId) {
        if (!order) notFound();
        const awaitingSchedule = order.status === "awaiting_schedule" && Boolean(input.assignmentId);
        if ((!awaitingSchedule && order.status !== "scheduled") || order.closure) invalid("يمكن تعديل موعد أمر العمل المجدول فقط.");
        if (!input.startTime) invalid("أدخل وقت التنفيذ.");
        if (input.endTime && input.endTime <= input.startTime) {
          invalid("يجب أن يكون وقت النهاية بعد وقت التنفيذ.");
        }
        const [oldStart, oldEnd] = getSeasonalWorkOrderHours(order);
        // A date-only edit keeps the stored time slot, including any existing end time.
        const timeChanged = awaitingSchedule || oldStart !== input.startTime || (input.endTime !== undefined && oldEnd !== input.endTime);
        if (!awaitingSchedule && !timeChanged && order.scheduledFor === input.scheduledFor) return null;
        const nextOrder: SeasonalWorkOrder = {
          ...order,
          status: "scheduled",
          scheduledFor: input.scheduledFor,
          ...(timeChanged ? { timeSlot: "custom", customTimeFrom: input.startTime, customTimeTo: input.endTime ?? null } : {}),
        };
        const workOrders = orders.map(item => item.id === order.id ? nextOrder : item);
        await tx.update(mawasimRequests).set({
          workOrders, ...mawasimWorkOrderSchedule(workOrders), ...(awaitingSchedule ? { status: "scheduled" } : {}),
        }).where(eq(mawasimRequests.id, request.id));
        period = formatSeasonalTimeSlot(nextOrder.timeSlot, nextOrder.customTimeFrom, nextOrder.customTimeTo);
        firstSchedule = awaitingSchedule;
      } else {
        if (!hasLegacySeasonalAppointment(request) || request.execution) invalid("لا يوجد موعد تنفيذ قابل للتعديل لهذا الطلب.");
        if (input.startTime || input.endTime) invalid("يُعدّل تاريخ هذا الموعد فقط.");
        if (request.scheduledFor === input.scheduledFor) return null;
        await tx.update(mawasimRequests).set({ scheduledFor: input.scheduledFor }).where(eq(mawasimRequests.id, request.id));
      }
      return { request, period, firstSchedule };
    });

    if (!outcome) return { changed: false };
    try {
      const { request, period, firstSchedule } = outcome;
      const recipientUserId = await resolveBeneficiaryRecipientId(db, request.applicantId, request.mosqueId);
      if (recipientUserId) {
        const newAppointment = period ? `${input.scheduledFor} — ${period}` : input.scheduledFor;
        const variables: Record<string, string> = {
          رقم_الطلب: String(request.id), اسم_المسجد: request.mosqueName, الموعد_الجديد: newAppointment,
        };
        const renderTemplate = (template: string) => {
          const withAppointment = template.includes("{الموعد_الجديد}") ? template : `${template.trimEnd()}\nالموعد الجديد: {الموعد_الجديد}.`;
          return withAppointment.replace(/\{(رقم_الطلب|اسم_المسجد|الموعد_الجديد)\}/g, (_, name) => variables[name]);
        };
        await createNotification({
          userId: recipientUserId, type: "info",
          title: firstSchedule ? "تحديد موعد تنفيذ خدمات برنامج مواسم" : "تعديل موعد تنفيذ خدمات برنامج مواسم",
          message: firstSchedule ? `تم تحديد موعد تنفيذ خدمات برنامج مواسم للطلب رقم #${request.id} لمسجد ${request.mosqueName} بتاريخ ${newAppointment}.`
            : renderTemplate(MAWASIM_RESCHEDULE_TEMPLATE),
          ...(firstSchedule ? {} : { renderTemplate }),
          relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE, relatedId: request.id,
          triggerId: firstSchedule ? MAWASIM_SCHEDULE_TRIGGER : MAWASIM_RESCHEDULE_TRIGGER,
        });
      }
    } catch (error) {
      recordHandledException("notification.mawasim.reschedule", "NOTIFICATION_FAILED", undefined, error);
      console.error("Error sending Mawasim reschedule notification:", error);
    }
    return { changed: true };
  }),

  cancelWorkOrder: mawasimProcedure.input(requestInput.extend({
    workOrderId: z.string().trim().min(1).max(64),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanScheduleExecution(ctx.user))) denied();
    const db = await database();
    return db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      const existingOrders = Array.isArray(request.workOrders) ? [...request.workOrders] : [];
      const idx = existingOrders.findIndex(wo => wo.id === input.workOrderId);
      if (idx === -1) notFound();
      if (existingOrders[idx].status === "completed") {
        invalid("لا يمكن إلغاء أمر عمل تم إغلاقه وتنفيذه مسبقاً.");
      }
      existingOrders[idx] = { ...existingOrders[idx], status: "cancelled" };
      const activeScheduled = existingOrders.filter(wo => wo.status === "scheduled");
      const nextStatus = activeScheduled.length > 0 ? "scheduled" : "approved";
      await tx.update(mawasimRequests).set({
        workOrders: existingOrders,
        status: nextStatus,
        ...(existingOrders[idx].assignment ? mawasimWorkOrderSchedule(existingOrders) : {}),
      }).where(eq(mawasimRequests.id, request.id));
      return { success: true, workOrders: existingOrders };
    });
  }),

  // المرحلة 3: رفع تقرير الإغلاق الفعلي (الكميات الفعلية + التكاليف الفعلية)
  closeWorkOrder: mawasimProcedure.input(requestInput.extend({
    workOrderId: z.string().trim().min(1).max(64),
    supplierId: id.optional(),
    closedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "أدخل تاريخ إغلاق صالحاً.").optional(),
    men: prayerMeasurementsSchema.nullable().optional(),
    women: prayerMeasurementsSchema.nullable().optional(),
    items: z.array(seasonalClosureItemSchema.omit({ unitPriceSar: true, defaultUnitPriceSar: true, actualAmountSar: true }))
      .min(1, "أدخل بنداً واحداً على الأقل في تقرير الإغلاق.").max(30),
    notes: z.string().trim().max(2000).default(""),
    attachmentUrl: z.string().trim().max(1000).nullable().optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!(await userCanIssueClosingOrder(ctx.user))) denied();
    const db = await database();
    const outcome = await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (request.status === "rejected") {
        invalid("لا يمكن إغلاق طلب معتذر عنه.");
      }

      const existingOrders = Array.isArray(request.workOrders) ? [...request.workOrders] : [];
      const targetIdx = existingOrders.findIndex(wo => wo.id === input.workOrderId);
      if (targetIdx === -1) notFound();
      const order = existingOrders[targetIdx];
      if (order.status === "cancelled") {
        invalid("لا يمكن رفع تقرير إغلاق لأمر عمل ملغى.");
      }
      if (order.status === "awaiting_schedule") {
        invalid("حدّد موعد تنفيذ التكليف قبل رفع تقرير الإغلاق.");
      }
      if (order.status === "completed" || order.closure) {
        invalid("سبق إصدار تقرير إغلاق لهذا الأمر.");
      }
      if (request.status === "submitted") {
        invalid("يجب اعتماد خدمات الطلب قبل رفع تقرير الإغلاق.");
      }

      const remainingItems = new Set([
        ...order.services.map(service => `standard:${service}`),
        ...(order.extraServiceIds ?? []).map(id => `extra:${id}`),
      ]);
      for (const item of input.items) {
        const serviceId = item.kind === "standard" ? item.service : item.extraServiceId;
        if (!remainingItems.delete(`${item.kind}:${serviceId}`)) {
          invalid("يجب أن يتضمن تقرير الإغلاق بنود أمر العمل المحدد مرة واحدة فقط.");
        }
      }
      if (remainingItems.size > 0) invalid("أكمل جميع بنود أمر العمل في تقرير الإغلاق.");
      if (input.supplierId && order.supplierId && input.supplierId !== order.supplierId) {
        invalid("المورد المرتبط بأمر العمل لا يمكن تغييره من تقرير الإغلاق.");
      }
      const assignedSupplier = input.supplierId && !order.supplierId
        ? await readMawasimPaymentSupplier(tx, input.supplierId) : undefined;
      const supplierId = order.supplierId ?? assignedSupplier?.id;
      const normalizedItems = input.items.map(inputItem => {
        const extra = inputItem.kind === "extra" ? request.extraServices?.find(record => record.id === inputItem.extraServiceId) : undefined;
        if (inputItem.kind === "extra" && !extra) invalid("أحد بنود الخدمة الإضافية غير موجود في الطلب.");
        const standardService = inputItem.kind === "standard" ? inputItem.service : undefined;
        const item = standardService ? {
          ...inputItem,
          label: seasonalServices[standardService].label,
          unit: seasonalServices[standardService].unit,
          approvedQuantity: (request.approved?.[standardService] ?? 0) / seasonalServices[standardService].scale,
        } : extra ? { ...inputItem, label: extra.title, unit: extra.unit, approvedQuantity: extra.quantity } : inputItem;
        const service = mawasimBatchService(item, request.extraServices);
        const actualQuantity = item.delivered ? item.actualQuantity : 0;
        if (service === "water" && !Number.isInteger(actualQuantity)) invalid("أدخل عدد الكراتين المسلّمة كعدد صحيح.");
        const seasonPrice = mawasimClosureUnitPriceSar(season.settings, item, extra);
        if (actualQuantity > 0 && seasonPrice === null) invalid(`أدخل سعر وحدة ${item.label} في إعدادات الموسم قبل الإغلاق.`);
        const unitPriceSar = seasonPrice ?? 0;
        const excess = Number(Math.max(0, actualQuantity - item.approvedQuantity).toFixed(2));
        return {
          ...item,
          actualQuantity, unitPriceSar,
          defaultUnitPriceSar: unitPriceSar,
          actualAmountSar: calculateMawasimClosureAmountSar(actualQuantity, unitPriceSar),
          exceededApproved: excess > 0,
          excessQuantity: excess,
        };
      });
      const totalAmountSar = Number(normalizedItems.reduce((sum, item) => sum + item.actualAmountSar, 0).toFixed(2));
      if (!seasonalWorkOrderClosureSchema.shape.totalAmountSar.safeParse(totalAmountSar).success) {
        invalid("إجمالي مبلغ الإغلاق يتجاوز الحد المسموح. راجع الكميات وأسعار الوحدات.");
      }
      const deliveredWater = normalizedItems.reduce((quantity, item) =>
        quantity + (mawasimBatchService(item, request.extraServices) === "water" ? item.actualQuantity : 0), 0);
      if (deliveredWater > 0 && !supplierId && await hasMawasimWaterPurchases(tx, season.id)) {
        invalid("اختر المورد المسؤول عن السقيا ليُخصم التسليم من رصيده المسبق إذا كان مسجّلاً له.");
      }
      const prepaidWater = supplierId ? await allocateMawasimWater(tx, season.id, supplierId, deliveredWater) : undefined;
      const overrunItems = normalizedItems.filter(it => it.exceededApproved);
      const hasQuantityOverrun = overrunItems.length > 0;
      const overrunSummary = hasQuantityOverrun
        ? overrunItems
            .map(it => `${it.label}: المعتمد ${it.approvedQuantity} ${it.unit} ← الفعلي ${it.actualQuantity} ${it.unit} (تجاوز +${it.excessQuantity} ${it.unit})`)
            .join(" | ")
        : null;

      const closedAt = input.closedAt ?? new Date().toISOString().slice(0, 10);

      const closurePayload = {
        closedAt,
        closedBy: ctx.user.id,
        closedByName: ctx.user.name ?? null,
        men: input.men ?? request.snapshot.men ?? null,
        women: input.women ?? request.snapshot.women ?? null,
        items: normalizedItems,
        totalAmountSar,
        hasQuantityOverrun,
        overrunSummary,
        notes: input.notes,
        attachmentUrl: input.attachmentUrl?.trim() || null,
        disbursementOrderId: null,
        disbursementOrderNumber: null,
        disbursementRequestId: null,
        disbursementCreatedAt: null,
        ...(prepaidWater ? { prepaidWater } : {}),
      };

      existingOrders[targetIdx] = {
        ...order,
        ...(assignedSupplier ? { supplierId: assignedSupplier.id, contractorName: assignedSupplier.name.slice(0, 200) } : {}),
        status: "completed",
        closure: closurePayload,
      };

      const performed = getSeasonalPerformedQuantities({ execution: request.execution, workOrders: existingOrders });
      const executionPayload = {
        men: closurePayload.men ?? request.execution?.men ?? request.snapshot.men ?? null,
        women: closurePayload.women ?? request.execution?.women ?? request.snapshot.women ?? null,
        performed,
        notes: input.notes || request.execution?.notes || "",
      };

      const pendingSummary = getPendingApprovalSummary(request);
      const allApprovedClosed = areAllApprovedItemsClosed({
        approved: request.approved,
        extraServices: request.extraServices,
        serviceApprovals: request.serviceApprovals,
        workOrders: existingOrders,
      });
      const hasRemainingScheduled = existingOrders.some(wo => wo.status === "scheduled");
      const nextStatus = hasRemainingScheduled
        ? "scheduled"
        : allApprovedClosed && !pendingSummary.hasPending ? "completed" : "approved";

      await tx.update(mawasimRequests).set({
        workOrders: existingOrders,
        execution: executionPayload,
        executedBy: ctx.user.id,
        status: nextStatus,
        ...(existingOrders.some(workOrder => workOrder.assignment) ? mawasimWorkOrderSchedule(existingOrders) : {}),
      }).where(eq(mawasimRequests.id, request.id));

      return {
        workOrder: existingOrders[targetIdx],
        workOrders: existingOrders,
        status: nextStatus,
        execution: executionPayload,
        hasQuantityOverrun,
        overrunSummary,
        seasonManagerId: season.managerId ?? null,
        mosqueName: request.mosqueName,
        requestId: request.id,
      };
    });

    if (outcome.hasQuantityOverrun && outcome.overrunSummary) {
      try {
        const recipients = new Set<number>();
        if (outcome.seasonManagerId) recipients.add(outcome.seasonManagerId);
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(and(
            inArray(users.role, ["super_admin", "system_admin", "general_manager"]),
            isNull(users.deletedAt),
          ));
        for (const a of admins) recipients.add(a.id);

        for (const userId of Array.from(recipients)) {
          await createNotification({
            userId,
            type: "warning",
            title: "تنبيه تجاوز كمية في تقرير إغلاق برنامج مواسم",
            message: `تم تسجيل تجاوز عن الكمية المعتمدة في تقرير إغلاق أمر العمل ${outcome.workOrder.orderNumber} لطلب #${outcome.requestId} لمسجد ${outcome.mosqueName}: ${outcome.overrunSummary}`,
            relatedType: MAWASIM_NOTIFICATION_RELATED_TYPE,
            relatedId: outcome.requestId,
          });
        }
      } catch (notifErr) {
        recordHandledException("notification.mawasim.overrun", "NOTIFICATION_FAILED", undefined, notifErr);
        console.error("Error sending Mawasim quantity overrun notifications:", notifErr);
      }
    }

    return {
      workOrder: outcome.workOrder,
      workOrders: outcome.workOrders,
      status: outcome.status,
      execution: outcome.execution,
      hasQuantityOverrun: outcome.hasQuantityOverrun,
      overrunSummary: outcome.overrunSummary,
    };
  }),

  paymentSuppliers: mawasimProcedure.input(seasonInput).query(async ({ input, ctx }) => {
    const db = await database();
    await paymentSeason(db, input.seasonId, ctx.user);
    return listMawasimPaymentSuppliers(db);
  }),

  settlementSeasons: mawasimProcedure.query(async ({ ctx }) => {
    await assertDisbursementPermissions(ctx.user, "direct");
    const canViewAll = await userCanViewAllSeasons(ctx.user);
    if (!canViewAll && !(await userCanViewAssignedSeasons(ctx.user))) denied();
    const db = await database();
    return db.select({ id: mawasimSeasons.id, title: mawasimSeasons.title, hijriYear: mawasimSeasons.hijriYear })
      .from(mawasimSeasons)
      .where(canViewAll ? undefined : eq(mawasimSeasons.managerId, ctx.user.id))
      .orderBy(desc(mawasimSeasons.hijriYear), desc(mawasimSeasons.id));
  }),

  settlementCandidates: mawasimProcedure.input(mawasimBatchFilterSchema).query(async ({ input, ctx }) => {
    await assertDisbursementPermissions(ctx.user, input.entryPoint);
    const db = await database();
    await paymentSeason(db, input.seasonId, ctx.user);
    return listMawasimSettlementCandidates(db, input);
  }),

  settlementDraft: mawasimProcedure.input(settlementDraftSchema).query(async ({ input, ctx }) => {
    await assertDisbursementPermissions(ctx.user, input.entryPoint);
    const db = await database();
    const season = await paymentSeason(db, input.seasonId, ctx.user);
    const prepared = await prepareMawasimSettlement(db, input);
    return { ...settlementDetails(season.title, prepared, prepared.supplier?.name), seasonTitle: season.title,
      mainProjectName: "برنامج مواسم", customProjectName: season.title, amount: prepared.totals.amountHalalas / 100,
      supplierName: prepared.supplier?.name ?? "", accountName: prepared.supplier?.bankAccountName || prepared.supplier?.name || "",
      bank: prepared.bank, ibanLastFour: prepared.iban.slice(-4), reports: prepared.reports, paymentPreview: prepared.paymentPreview,
      quantities: prepared.quantities, totalHalalas: prepared.totals.amountHalalas, items: prepared.items };
  }),

  waterBalance: mawasimProcedure.input(seasonInput.extend({ supplierId: id })).query(async ({ input, ctx }) => {
    await assertWaterPurchasePermissions(ctx.user);
    const db = await database();
    await paymentSeason(db, input.seasonId, ctx.user);
    const [balance, purchases] = await Promise.all([
      readMawasimWaterBalance(db, input.seasonId, input.supplierId),
      listMawasimWaterPurchases(db, input.seasonId, input.supplierId),
    ]);
    return { ...balance, purchases };
  }),

  addWaterPurchase: mawasimProcedure.input(mawasimWaterPurchaseSchema).mutation(async ({ input, ctx }) => {
    if (!(await userCanManage(ctx.user))) denied();
    await assertWaterPurchasePermissions(ctx.user);
    const db = await database();
    await db.transaction(async tx => {
      const season = await lockedSeason(tx, input.seasonId);
      await assertSeasonAccess(ctx.user, season);
      await recordMawasimWaterPurchase(tx, input, ctx.user.id);
    });
    return { success: true };
  }),

  createSettlement: mawasimProcedure.input(mawasimBatchInputSchema).mutation(async ({ input, ctx }) => {
    await assertDisbursementPermissions(ctx.user, input.entryPoint);
    const db = await database();
    const issue = () => db.transaction(async tx => {
      const season = await lockedSeason(tx, input.seasonId);
      await assertSeasonAccess(ctx.user, season);
      const prepared = await prepareMawasimSettlement(tx, toSettlementDraft(input), true);
      assertMawasimSettlementTotals(input, prepared);
      const payee = await resolveMawasimSettlementPayee(tx, input, prepared);
      const defaults = settlementDetails(season.title, prepared, payee.name);
      const formDetails = "formDetails" in input ? input.formDetails : undefined;
      const title = formDetails?.title ?? defaults.title;
      const description = formDetails?.description ?? defaults.description;
      const payment = await insertMawasimPayment(tx, {
        requestNumber: await generateMawasimDisbursementRequestNumber(tx),
        orderNumber: await generateMawasimDisbursementOrderNumber(tx), actorId: ctx.user.id,
        title, description, amount: prepared.totals.amountHalalas / 100, paymentType: "progress",
        date: formDetails?.date, beneficiaryName: payee.name, beneficiaryBank: payee.bank, beneficiaryIban: payee.iban,
        beneficiaryAccountName: payee.accountName, paymentMethod: "bank_transfer",
        items: prepared.items, attachments: [{ name: "linked_request_info", type: "application/json", url: JSON.stringify({
          sourceType: "mawasim", mawasimSeasonId: season.id, mawasimSeasonTitle: season.title,
          mainProjectName: "برنامج مواسم", customProjectName: formDetails?.customProjectName ?? season.title,
          fundingSupport: formDetails?.fundingSupport, requiredWorksDesc: description, supplierId: payee.supplierId, services: defaults.services,
          ...(prepared.paymentPreview ? { mawasimPaymentPreview: true } : {}),
          workOrderCount: input.entries.length, quantities: Object.fromEntries(defaults.services.map(service => [service, prepared.quantities[service]! / 100])),
        }) }, ...(formDetails?.attachment ? [{ ...formDetails.attachment, type: "link" }] : [])],
      });
      await markMawasimSettlement(tx, prepared, payment, payee);
      return { payment, paymentPreview: prepared.paymentPreview };
    });
    // The finance numbering sequence is shared with other transaction flows.
    const outcome = await issue().catch(error => {
      if (isDuplicate(error)) return issue();
      throw error;
    }).catch(error => {
      if (isDuplicate(error)) throw new TRPCError({ code: "CONFLICT", message: "تزامن إصدار أمر صرف آخر. أعد المحاولة." });
      throw error;
    });
    if (!outcome.paymentPreview) {
      await notifyMawasimPayment(db, outcome.payment, `دفعة مجمّعة تشمل ${input.entries.length} تقارير إغلاق`);
    }
    return outcome.payment;
  }),

  // الخدمات الأخرى تستخدم أمر الصرف الفردي الحالي.
  disbursementDraft: mawasimProcedure.input(disbursementSourceInput).query(async ({ input, ctx }) => {
    await assertDisbursementPermissions(ctx.user);
    const db = await database();
    const [season] = await db.select({ id: mawasimSeasons.id, title: mawasimSeasons.title, managerId: mawasimSeasons.managerId })
      .from(mawasimSeasons).where(eq(mawasimSeasons.id, input.seasonId));
    if (!season) notFound();
    await assertSeasonAccess(ctx.user, season);
    const [request] = await db.select({ mosqueName: mawasimRequests.mosqueName, workOrders: mawasimRequests.workOrders, extraServices: mawasimRequests.extraServices })
      .from(mawasimRequests).where(and(eq(mawasimRequests.id, input.requestId), eq(mawasimRequests.seasonId, season.id), eq(mawasimRequests.paymentPreview, false)));
    if (!request) notFound();
    const { workOrder, closure } = getPayableWorkOrder(request.workOrders ?? [], input.workOrderId, request.extraServices);
    const [supplier] = workOrder.supplierId ? await db.select({
      name: suppliers.name, bank: suppliers.bankName, iban: suppliers.iban, accountName: suppliers.bankAccountName,
    }).from(suppliers).where(eq(suppliers.id, workOrder.supplierId)).limit(1) : [];
    const beneficiaryName = supplier?.name || workOrder.contractorName || "";
    return {
      ...mawasimDisbursementDetails(season.title, request.mosqueName, workOrder, closure),
      supplierId: supplier ? workOrder.supplierId : null,
      beneficiaryName,
      beneficiaryBank: supplier?.bank || "",
      beneficiaryIban: supplier?.iban || "",
      bankAccountName: supplier?.accountName || beneficiaryName,
    };
  }),

  createDisbursementOrder: mawasimProcedure.input(disbursementSourceInput.extend({
    title: z.string().trim().max(255).optional(),
    description: z.string().trim().max(4000).optional(),
    customProjectName: z.string().trim().max(500).optional(),
    fundingSupport: z.string().trim().max(255).optional(),
    expectedAmount: z.number().positive().optional(),
    attachment: z.object({
      name: z.string().trim().max(255),
      url: z.string().trim().url().regex(/^https?:\/\//i).max(4000),
    }).optional(),
    supplierId: id.nullable().optional(),
    beneficiaryName: z.string().trim().min(2, "أدخل اسم المستفيد / المقاول / المورد.").max(255),
    beneficiaryBank: z.string().trim().max(255).optional(),
    beneficiaryIban: z.string().trim().max(50).optional(),
    beneficiaryAccountName: z.string().trim().max(255).optional(),
    paymentMethod: z.enum(["bank_transfer", "sadad", "check", "cash"]).default("bank_transfer"),
    sadadNumber: z.string().trim().max(50).optional(),
    billerCode: z.string().trim().max(50).optional(),
    dateMiladi: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })).mutation(async ({ input, ctx }) => {
    await assertDisbursementPermissions(ctx.user);
    const db = await database();
    const outcome = await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);

      const existingOrders = Array.isArray(request.workOrders) ? [...request.workOrders] : [];
      const { workOrder: targetOrder, closure, index: targetIdx } = getPayableWorkOrder(existingOrders, input.workOrderId, request.extraServices);
      const defaults = mawasimDisbursementDetails(season.title, request.mosqueName, targetOrder, closure);
      const totalAmount = defaults.amount;
      if (input.expectedAmount !== undefined && input.expectedAmount !== totalAmount) {
        invalid("تغيّر مبلغ تقرير الإغلاق. أعد تحميل النموذج لمراجعة المبلغ المحدّث قبل إصدار أمر الصرف.");
      }

      const resolvedTitle = input.title || defaults.title;
      const resolvedDescription = input.description || defaults.description;

      const disbursementItems = closure.items.map(it => ({
        id: it.id,
        itemName: `${it.label} - ${request.mosqueName}`,
        description: `المعتمد: ${it.approvedQuantity} ${it.unit} | الفعلي المنفذ: ${it.actualQuantity} ${it.unit}${it.notes ? ` - ${it.notes}` : ""}`,
        quantity: it.actualQuantity,
        unit: it.unit,
        unitPrice: it.unitPriceSar,
        totalPrice: it.actualAmountSar,
      }));

      const linkedAttachment = [
        {
          name: "linked_request_info",
          type: "application/json",
          url: JSON.stringify({
            sourceType: "mawasim",
            mawasimSeasonId: season.id,
            mawasimSeasonTitle: season.title,
            mawasimRequestId: request.id,
            mawasimWorkOrderId: targetOrder.id,
            workOrderNumber: targetOrder.orderNumber,
            mainProjectName: defaults.mainProjectName,
            customProjectName: input.customProjectName || defaults.customProjectName,
            fundingSupport: input.fundingSupport,
            requiredWorksDesc: resolvedDescription,
            supplierId: input.supplierId === undefined ? targetOrder.supplierId ?? null : input.supplierId,
          }),
        },
        ...(closure.attachmentUrl
          ? [{ name: "تقرير إغلاق أمر العمل", url: closure.attachmentUrl, type: "link" }]
          : []),
        ...(input.attachment ? [{ ...input.attachment, type: "link" }] : []),
      ];

      const payment = await insertMawasimPayment(tx, {
        requestNumber: await generateMawasimDisbursementRequestNumber(tx),
        orderNumber: await generateMawasimDisbursementOrderNumber(tx),
        actorId: ctx.user.id,
        title: resolvedTitle,
        description: resolvedDescription,
        amount: totalAmount,
        paymentType: "final",
        date: input.dateMiladi,
        attachments: linkedAttachment,
        items: disbursementItems,
        beneficiaryName: input.beneficiaryName,
        beneficiaryBank: input.beneficiaryBank,
        beneficiaryIban: input.beneficiaryIban,
        beneficiaryAccountName: input.beneficiaryAccountName,
        paymentMethod: input.paymentMethod,
        sadadNumber: input.sadadNumber,
        billerCode: input.billerCode,
      });

      existingOrders[targetIdx] = {
        ...targetOrder,
        closure: {
          ...targetOrder.closure!,
          directDisbursementItemIds: closure.items.map(item => item.id),
          disbursementOrderId: payment.id,
          disbursementOrderNumber: payment.orderNumber,
          disbursementRequestId: payment.disbursementRequestId,
          disbursementCreatedAt: new Date().toISOString(),
        },
      };

      await tx.update(mawasimRequests).set({
        workOrders: existingOrders,
      }).where(eq(mawasimRequests.id, request.id));

      return {
        ...payment,
        mosqueName: request.mosqueName,
        workOrderNumber: targetOrder.orderNumber,
      };
    });

    await notifyMawasimPayment(db, outcome, `تقرير إغلاق أمر العمل ${outcome.workOrderNumber} لمسجد ${outcome.mosqueName}`);

    return outcome;
  }),

  deleteRequest: mawasimProcedure.input(requestInput).mutation(async ({ input, ctx }) => {
    if (!(await userCanDeleteRequests(ctx.user))) denied();
    const db = await database();
    await db.transaction(async tx => {
      const { season, request } = await lockedRequest(tx, input);
      await assertSeasonAccess(ctx.user, season);
      if (request.workOrders?.some(order => order.closure?.prepaidWater || Object.keys(order.closure?.batchSettlements ?? {}).length > 0)) {
        invalid("لا يمكن حذف طلب مرتبط بدفعة مجمّعة أو بخصم من رصيد السقيا المسبق.");
      }
      await tx.update(mawasimExceptions)
        .set({ activeRequestId: null })
        .where(eq(mawasimExceptions.activeRequestId, request.id));
      await tx.update(mawasimExceptions)
        .set({ consumedByRequestId: null })
        .where(eq(mawasimExceptions.consumedByRequestId, request.id));
      await tx.delete(mawasimRequests).where(eq(mawasimRequests.id, request.id));
    });
    return { success: true };
  }),

  // تقديم طلب استثناء خاص ببرنامج مواسم (منفصل تماماً عن استثناءات الطلبات العادية)
  submitException: protectedProcedure
    .input(z.object({
      reason: z.string().trim().min(5, "يرجى كتابة سبب طلب الاستثناء (5 أحرف على الأقل)"),
      attachment: z.string().trim().max(500).nullable().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "service_requester" || ctx.user.status !== "active" || ctx.user.deletedAt) {
        denied();
      }
      const db = await database();
      const linkedMosques = await db
        .select({ id: mosques.id })
        .from(mosques)
        .where(and(approvedMosque, linkedMosquesCondition(ctx.user)));
      const linkedMosqueIds = linkedMosques.map(item => item.id);
      const conditions = [
        eq(mawasimRequests.applicantId, ctx.user.id),
        eq(mawasimRequests.submittedBy, ctx.user.id),
        ...(linkedMosqueIds.length
          ? [and(isNull(mawasimRequests.applicantId), inArray(mawasimRequests.mosqueId, linkedMosqueIds))]
          : []),
      ];
      const userSeasonalRequests = await db
        .select({
          id: mawasimRequests.id,
          status: mawasimRequests.status,
          createdAt: mawasimRequests.createdAt,
          mosqueName: mawasimRequests.mosqueName,
        })
        .from(mawasimRequests)
        .where(and(eq(mawasimRequests.paymentPreview, false), or(...conditions)))
        .orderBy(desc(mawasimRequests.id));
      const latestActive = userSeasonalRequests.find(req => isActiveSeasonalRequestStatus(req.status)) ?? null;
      if (!latestActive) {
        invalid("لا يوجد طلب فعال حالياً في برنامج مواسم يتطلب استثناءً.");
      }

      const [latestMawasimException = null] = await db
        .select()
        .from(mawasimExceptions)
        .where(eq(mawasimExceptions.userId, ctx.user.id))
        .orderBy(desc(mawasimExceptions.id))
        .limit(1);
      const evaluation = evaluateMawasimExceptionState(latestActive, latestMawasimException);
      if (evaluation.exceptionForCycle?.status === "pending") {
        invalid("لديك طلب استثناء في برنامج مواسم قيد المراجعة حالياً.");
      }
      if (evaluation.exceptionForCycle?.status === "approved") {
        invalid("لديك طلب استثناء مقبول بالفعل في برنامج مواسم، يمكنك تقديم طلبك الآن.");
      }
      if (evaluation.exceptionForCycle?.status === "rejected") {
        invalid("تم رفض طلب الاستثناء السابق في برنامج مواسم لهذا الطلب الفعال.");
      }

      await db.insert(mawasimExceptions).values({
        userId: ctx.user.id,
        activeRequestId: latestActive.id,
        reason: input.reason,
        attachment: input.attachment ?? null,
        status: "pending",
      });

      try {
        await createNotification({
          userId: ctx.user.id,
          type: "system",
          title: "تم تقديم طلب استثناء (برنامج مواسم)",
          message: "تم استلام طلب الاستثناء الخاص بك في برنامج مواسم وهو قيد المراجعة حالياً من قبل الإدارة.",
          relatedType: "user",
          relatedId: ctx.user.id,
          triggerId: "beneficiary_exception_submitted",
        });
      } catch (err) {
        recordHandledException("notification.mawasim.exception.self", "NOTIFICATION_FAILED", undefined, err);
        console.error("Error sending self notification for mawasim exception:", err);
      }

      try {
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.role, ["super_admin", "system_admin"]));
        for (const admin of admins) {
          await createNotification({
            userId: admin.id,
            type: "system",
            title: "طلب استثناء جديد (برنامج مواسم)",
            message: `قام المستفيد ${ctx.user.name} بتقديم طلب استثناء لتقديم طلب جديد في برنامج مواسم.`,
            relatedType: "user",
            relatedId: ctx.user.id,
          });
        }
      } catch (err) {
        recordHandledException("notification.mawasim.exception.admin", "NOTIFICATION_FAILED", undefined, err);
        console.error("Error sending admin notifications for mawasim exception:", err);
      }

      return { success: true };
    }),

  // جلب طلبات استثناء برنامج مواسم لقسم الاستثناءات في /requester-approvals
  getExceptionRequests: protectedProcedure.query(async ({ ctx }) => {
    const db = await database();
    const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
    const canView =
      isAdmin ||
      (await checkPermission(ctx.user.id, "requester_exceptions.view")) ||
      (await checkPermission(ctx.user.id, "requests.view"));
    if (!canView) return [];

    const results = await db
      .select({
        exception: mawasimExceptions,
        userName: users.name,
        userEmail: users.email,
        userPhone: users.phone,
        activeRequestMosqueName: mawasimRequests.mosqueName,
        activeRequestStatus: mawasimRequests.status,
      })
      .from(mawasimExceptions)
      .innerJoin(users, eq(mawasimExceptions.userId, users.id))
      .leftJoin(mawasimRequests, eq(mawasimExceptions.activeRequestId, mawasimRequests.id))
      .orderBy(desc(mawasimExceptions.createdAt), desc(mawasimExceptions.id));

    return results;
  }),

  // مراجعة وقبول/رفض طلب استثناء برنامج مواسم
  reviewException: protectedProcedure
    .input(z.object({
      id,
      status: z.enum(["approved", "rejected"]),
    }))
    .mutation(async ({ input, ctx }) => {
      const db = await database();
      const isAdmin = ["super_admin", "system_admin"].includes(ctx.user.role);
      const isApproved = input.status === "approved";
      const hasPermission = isApproved
        ? await checkPermission(ctx.user.id, "requester_exceptions.approve")
        : await checkPermission(ctx.user.id, "requester_exceptions.reject");
      if (!isAdmin && !hasPermission) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: isApproved
            ? "غير مصرح لك بقبول طلبات الاستثناء (تتطلب صلاحية قبول طلب الاستثناء)"
            : "غير مصرح لك برفض طلبات الاستثناء (تتطلب صلاحية رفض طلب الاستثناء)",
        });
      }

      await db
        .update(mawasimExceptions)
        .set({
          status: input.status,
          reviewedBy: ctx.user.id,
          reviewedAt: new Date(),
        })
        .where(eq(mawasimExceptions.id, input.id));

      const [exRow] = await db
        .select()
        .from(mawasimExceptions)
        .where(eq(mawasimExceptions.id, input.id))
        .limit(1);

      if (exRow) {
        try {
          const [targetUser] = await db.select().from(users).where(eq(users.id, exRow.userId)).limit(1);
          const emailTitle = "إشعار جديد من جمعية عمارة المساجد (منارة) - برنامج مواسم";
          const emailMessage = isApproved
            ? `بوابة تمام - قبول طلب استثناء برنامج مواسم\n\nالسلام عليكم ورحمة الله وبركاته،\n\nنفيدكم بأنه قد تم قبول طلب الاستثناء الخاص بكم رقم ${exRow.id} في برنامج مواسم. يمكنك الآن الدخول لبوابة مواسم وتقديم طلبك الجديد.\n\nجمعية عمارة المساجد`
            : `تم رفض طلب الاستثناء (برنامج مواسم)\n\nعذراً، تم رفض طلب الاستثناء الخاص بك في برنامج مواسم.`;

          await createNotification({
            userId: exRow.userId,
            type: "system",
            title: isApproved ? "تم قبول طلب استثناء برنامج مواسم" : "تم رفض طلب استثناء برنامج مواسم",
            message: isApproved
              ? "تم قبول طلب الاستثناء الخاص بك في برنامج مواسم، يمكنك الآن تقديم طلب مواسم جديد."
              : "عذراً، تم رفض طلب الاستثناء الخاص بك في برنامج مواسم.",
            relatedType: "user",
            relatedId: exRow.userId,
            triggerId: isApproved ? "beneficiary_exception_approved" : "beneficiary_exception_rejected",
          });

          if (targetUser?.email) {
            sendEmailNotification(targetUser.email, emailTitle, emailMessage).catch(e => {
              console.error("Failed to send mawasim exception email:", e);
            });
          }
        } catch (err) {
          recordHandledException("notification.mawasim.exception.review", "NOTIFICATION_FAILED", undefined, err);
          console.error("Error sending user notification for mawasim exception review:", err);
        }
      }

      return { success: true };
    }),
});

function isDuplicate(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "ER_DUP_ENTRY") return true;
  return "cause" in error && isDuplicate(error.cause);
}

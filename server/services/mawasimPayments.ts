import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { mawasimRequests, mawasimWaterPurchases } from "../../drizzle/mawasim";
import { disbursementOrders, disbursementRequests, suppliers, users } from "../../drizzle/schema";
import { MAX_MAWASIM_SETTLEMENT_REPORTS, mawasimBatchService, mawasimBatchServiceSchema, unsettledMawasimItems } from "../../shared/mawasimPayments";
import { seasonalServices, type SeasonalClosureItem, type SeasonalExtraServiceItem, type SeasonalWorkOrder } from "../../shared/mawasim";
import type { getDb } from "../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const id = z.number().int().positive();
export const mawasimBatchFilterSchema = z.object({ seasonId: id, supplierId: id, service: mawasimBatchServiceSchema });
export const mawasimBatchInputSchema = mawasimBatchFilterSchema.extend({
  entries: z.array(z.object({ requestId: id, workOrderId: z.string().min(1).max(64) })).min(1).max(MAX_MAWASIM_SETTLEMENT_REPORTS),
  expectedTotalHalalas: z.number().int().positive(),
  expectedQuantityHundredths: z.number().int().positive(),
});
export const mawasimWaterPurchaseSchema = z.object({
  seasonId: id,
  supplierId: id,
  quantity: z.number().int().min(1).max(100_000_000),
  reference: z.string().trim().min(1).max(160),
  submissionId: z.uuid(),
});
type BatchFilter = z.infer<typeof mawasimBatchFilterSchema>;
type BatchInput = z.infer<typeof mawasimBatchInputSchema>;
type Supplier = { id: number; name: string; bankName: string | null; iban: string | null; bankAccountName: string | null };
type PaymentItem = { id: string; itemName: string; description: string; quantity: number; unit: string; unitPrice: number; totalPrice: number };

function invalid(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}

export function listMawasimPaymentSuppliers(db: Db) {
  return db.select({ id: suppliers.id, name: suppliers.name, commercialRegister: suppliers.commercialRegister })
    .from(suppliers).where(ne(suppliers.status, "blacklisted")).orderBy(asc(suppliers.name), asc(suppliers.id));
}

export async function readMawasimPaymentSupplier(db: Db | Tx, supplierId: number) {
  const [supplier] = await db.select({
    id: suppliers.id, name: suppliers.name, bankName: suppliers.bankName, iban: suppliers.iban,
    bankAccountName: suppliers.bankAccountName,
  }).from(suppliers).where(and(eq(suppliers.id, supplierId), ne(suppliers.status, "blacklisted"))).limit(1);
  return supplier ?? invalid("اختر مورداً أو مقاولاً متاحاً من سجل الموردين.");
}

const paymentRequestFields = {
  id: mawasimRequests.id, mosqueName: mawasimRequests.mosqueName, workOrders: mawasimRequests.workOrders,
  extraServices: mawasimRequests.extraServices,
};

function requestsWithOrders(db: Db | Tx, seasonId: number) {
  return db.select(paymentRequestFields).from(mawasimRequests).where(and(
    eq(mawasimRequests.seasonId, seasonId), isNotNull(mawasimRequests.workOrders),
  )).orderBy(asc(mawasimRequests.id));
}

function isPayeeMatch(order: SeasonalWorkOrder, supplier: Supplier) {
  if (order.supplierId != null) return order.supplierId === supplier.id;
  return !order.contractorName?.trim() || order.contractorName.trim() === supplier.name.trim();
}

function payableItems(order: SeasonalWorkOrder, extras: SeasonalExtraServiceItem[] | null, service: BatchFilter["service"], supplier: Supplier) {
  if (order.status !== "completed" || !order.closure || !isPayeeMatch(order, supplier)) return [];
  return unsettledMawasimItems(order.closure, extras).filter(item =>
    mawasimBatchService(item, extras) === service && item.delivered !== false && item.actualQuantity > 0 && item.actualAmountSar >= 0,
  );
}

function summarizeItems(items: SeasonalClosureItem[]) {
  return items.reduce((total, item) => ({
    amountHalalas: total.amountHalalas + Math.round(item.actualAmountSar * 100),
    quantityHundredths: total.quantityHundredths + Math.round(item.actualQuantity * 100),
  }), { amountHalalas: 0, quantityHundredths: 0 });
}

export async function listMawasimSettlementCandidates(db: Db, input: BatchFilter) {
  const supplier = await readMawasimPaymentSupplier(db, input.supplierId);
  const rows = await requestsWithOrders(db, input.seasonId);
  return rows.flatMap(request => (request.workOrders ?? []).flatMap(order => {
    const totals = summarizeItems(payableItems(order, request.extraServices, input.service, supplier));
    if (totals.amountHalalas <= 0) return [];
    return [{
      ...totals, requestId: request.id, workOrderId: order.id, orderNumber: order.orderNumber,
      mosqueName: request.mosqueName, closedAt: order.closure!.closedAt, unassigned: order.supplierId == null,
    }];
  }));
}

function groupedPaymentItems(items: SeasonalClosureItem[], service: BatchFilter["service"]): PaymentItem[] {
  const lines = new Map<number, { quantities: number; amounts: number; reports: number }>();
  for (const item of items) {
    const rate = item.unitPriceSar;
    const line = lines.get(rate) ?? { quantities: 0, amounts: 0, reports: 0 };
    line.quantities += Math.round(item.actualQuantity * 100);
    line.amounts += Math.round(item.actualAmountSar * 100);
    line.reports += 1;
    lines.set(rate, line);
  }
  return Array.from(lines, ([rate, line], index) => ({
    id: `${service}-${index + 1}`, itemName: seasonalServices[service].label, unit: seasonalServices[service].unit,
    description: `الكميات الفعلية من ${line.reports} بند إغلاق`, quantity: line.quantities / 100,
    unitPrice: rate, totalPrice: line.amounts / 100,
  }));
}

export async function prepareMawasimSettlement(tx: Tx, input: BatchInput) {
  const supplier = await readMawasimPaymentSupplier(tx, input.supplierId);
  const bank = supplier.bankName?.trim();
  const iban = supplier.iban?.replace(/\s/g, "").toUpperCase();
  if (!bank || !iban || !/^SA\d{22}$/.test(iban)) invalid("حدّث اسم البنك ورقم الآيبان السعودي في سجل المورد أو المقاول قبل إصدار الدفعة.");
  const requestIds = Array.from(new Set(input.entries.map(entry => entry.requestId)));
  const requests = await tx.select(paymentRequestFields).from(mawasimRequests).where(and(
    eq(mawasimRequests.seasonId, input.seasonId), inArray(mawasimRequests.id, requestIds),
  )).orderBy(asc(mawasimRequests.id)).for("update");
  const requestsById = new Map(requests.map(request => [request.id, request]));
  const selected = new Map<number, Set<string>>();
  const items: SeasonalClosureItem[] = [];
  for (const entry of input.entries) {
    const ids = selected.get(entry.requestId) ?? new Set<string>();
    if (ids.has(entry.workOrderId)) invalid("لا يمكن إدراج تقرير الإغلاق نفسه مرتين في الدفعة.");
    ids.add(entry.workOrderId);
    selected.set(entry.requestId, ids);
    const request = requestsById.get(entry.requestId);
    const order = request?.workOrders?.find(order => order.id === entry.workOrderId);
    if (!request || !order) invalid("تغيّرت تقارير الإغلاق المحددة. راجع الدفعة مرة أخرى.");
    const payable = payableItems(order, request.extraServices, input.service, supplier);
    if (summarizeItems(payable).amountHalalas <= 0) invalid("أحد التقارير غير مستحق لهذه الدفعة أو سبق تسويته. حدّث القائمة.");
    items.push(...payable);
  }
  const totals = summarizeItems(items);
  if (totals.amountHalalas !== input.expectedTotalHalalas || totals.quantityHundredths !== input.expectedQuantityHundredths) {
    invalid("تغيّر إجمالي الكمية أو مبلغ الدفعة. راجع القيم المحدثة قبل إصدار أمر الصرف.");
  }
  return { supplier, bank, iban, totals, requests, selected, items: groupedPaymentItems(items, input.service) };
}

export async function markMawasimSettlement(
  tx: Tx, input: BatchInput, prepared: Awaited<ReturnType<typeof prepareMawasimSettlement>>,
  payment: { id: number; orderNumber: string; disbursementRequestId: number },
) {
  for (const request of prepared.requests) {
    const selected = prepared.selected.get(request.id);
    const workOrders = request.workOrders?.map(order => {
      if (!selected?.has(order.id) || !order.closure) return order;
      return {
        ...order,
        supplierId: prepared.supplier.id,
        contractorName: prepared.supplier.name.slice(0, 200),
        closure: {
          ...order.closure,
          batchSettlements: {
            ...order.closure.batchSettlements,
            [input.service]: { orderId: payment.id, orderNumber: payment.orderNumber, requestId: payment.disbursementRequestId },
          },
        },
      };
    });
    await tx.update(mawasimRequests).set({ workOrders }).where(eq(mawasimRequests.id, request.id));
  }
}

export async function readMawasimWaterBalance(db: Db | Tx, seasonId: number, supplierId: number) {
  const [purchase] = await db.select({
    quantity: sql<number>`coalesce(sum(${mawasimWaterPurchases.quantity}), 0)`,
    used: sql<number>`coalesce(sum(${mawasimWaterPurchases.usedQuantity}), 0)`,
  })
    .from(mawasimWaterPurchases).where(and(eq(mawasimWaterPurchases.seasonId, seasonId), eq(mawasimWaterPurchases.supplierId, supplierId)));
  const purchased = Number(purchase?.quantity ?? 0);
  const used = Number(purchase?.used ?? 0);
  return { purchased, used, remaining: purchased - used };
}

export function listMawasimWaterPurchases(db: Db, seasonId: number, supplierId: number) {
  return db.select({ reference: mawasimWaterPurchases.reference, quantity: mawasimWaterPurchases.quantity,
    submissionId: mawasimWaterPurchases.submissionId, createdAt: mawasimWaterPurchases.createdAt })
    .from(mawasimWaterPurchases).where(and(eq(mawasimWaterPurchases.seasonId, seasonId), eq(mawasimWaterPurchases.supplierId, supplierId)))
    .orderBy(desc(mawasimWaterPurchases.createdAt), desc(mawasimWaterPurchases.submissionId)).limit(10);
}

export async function allocateMawasimWater(tx: Tx, seasonId: number, supplierId: number, quantity: number) {
  if (quantity <= 0) return undefined;
  const purchases = await tx.select().from(mawasimWaterPurchases).where(and(
    eq(mawasimWaterPurchases.seasonId, seasonId), eq(mawasimWaterPurchases.supplierId, supplierId),
  )).orderBy(asc(mawasimWaterPurchases.createdAt), asc(mawasimWaterPurchases.submissionId)).for("update");
  if (!purchases.length) return undefined;
  if (!Number.isInteger(quantity)) invalid("الخصم من رصيد السقيا يتطلب عدداً صحيحاً من الكراتين.");
  const available = purchases.reduce((sum, purchase) => sum + Math.max(0, purchase.quantity - purchase.usedQuantity), 0);
  if (available < quantity) invalid(`رصيد السقيا المسبق غير كافٍ. المتبقي ${available} كرتون، والمنفّذ ${quantity} كرتون.`);
  let remaining = quantity;
  for (const purchase of purchases) {
    if (!remaining) break;
    const consumed = Math.min(remaining, purchase.quantity - purchase.usedQuantity);
    if (consumed <= 0) continue;
    await tx.update(mawasimWaterPurchases).set({ usedQuantity: purchase.usedQuantity + consumed })
      .where(eq(mawasimWaterPurchases.submissionId, purchase.submissionId));
    remaining -= consumed;
  }
  return { supplierId, quantity };
}

export async function hasMawasimWaterPurchases(tx: Tx, seasonId: number) {
  const [purchase] = await tx.select({ id: mawasimWaterPurchases.submissionId }).from(mawasimWaterPurchases)
    .where(eq(mawasimWaterPurchases.seasonId, seasonId)).limit(1);
  return Boolean(purchase);
}

export async function recordMawasimWaterPurchase(tx: Tx, input: z.infer<typeof mawasimWaterPurchaseSchema>, createdBy: number) {
  await readMawasimPaymentSupplier(tx, input.supplierId);
  const [existing] = await tx.select().from(mawasimWaterPurchases)
    .where(or(eq(mawasimWaterPurchases.submissionId, input.submissionId), and(
      eq(mawasimWaterPurchases.seasonId, input.seasonId), eq(mawasimWaterPurchases.supplierId, input.supplierId),
      eq(mawasimWaterPurchases.reference, input.reference),
    ))).limit(1);
  if (existing) {
    if (existing.seasonId !== input.seasonId || existing.supplierId !== input.supplierId ||
        existing.quantity !== input.quantity || existing.reference !== input.reference) invalid("هذا المرجع أو معرّف التسجيل مستخدم لشراء مختلف.");
    return;
  }
  await tx.insert(mawasimWaterPurchases).values({ ...input, createdBy });
}

type PaymentData = {
  requestNumber: string; orderNumber: string; actorId: number; title: string; description: string;
  amount: number; paymentType: "progress" | "final"; date?: string;
  beneficiaryName: string; beneficiaryBank?: string; beneficiaryIban?: string; beneficiaryAccountName?: string;
  paymentMethod: string; sadadNumber?: string; billerCode?: string;
  attachments: { name: string; url: string; type: string }[]; items: PaymentItem[];
};

export async function insertMawasimPayment(tx: Tx, data: PaymentData) {
  const [signature] = await tx.select({ name: users.signatureName, department: users.signatureDepartment })
    .from(users).where(eq(users.id, data.actorId)).limit(1);
  const amount = data.amount.toFixed(2);
  const [request] = await tx.insert(disbursementRequests).values({
    requestNumber: data.requestNumber, projectId: null, title: data.title, description: data.description,
    amount, adminFees: "0.00", paymentType: data.paymentType, dateMiladi: data.date ? new Date(data.date) : new Date(),
    attachmentsJson: JSON.stringify(data.attachments), status: "approved", requestedBy: data.actorId,
    creatorSignatureName: signature?.name || "", creatorSignatureDepartment: signature?.department || "", isDirect: true,
  });
  const disbursementRequestId = Number(request.insertId);
  const [order] = await tx.insert(disbursementOrders).values({
    orderNumber: data.orderNumber, disbursementRequestId, amount, beneficiaryName: data.beneficiaryName,
    beneficiaryBank: data.beneficiaryBank?.trim() || null, beneficiaryIban: data.beneficiaryIban?.trim() || null,
    beneficiaryAccountName: data.beneficiaryAccountName?.trim() || data.beneficiaryName, paymentMethod: data.paymentMethod,
    sadadNumber: data.sadadNumber?.trim() || null, billerCode: data.billerCode?.trim() || null,
    sourceType: "mawasim", itemsJson: JSON.stringify(data.items), itemsTotal: amount, adminFees: "0.00", status: "pending", createdBy: data.actorId,
  });
  return { id: Number(order.insertId), orderNumber: data.orderNumber, requestNumber: data.requestNumber, disbursementRequestId, amount: data.amount };
}

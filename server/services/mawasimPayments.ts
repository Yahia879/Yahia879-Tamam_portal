import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { mawasimRequests, mawasimWaterPurchases } from "../../drizzle/mawasim";
import { disbursementOrders, disbursementRequests, suppliers, users } from "../../drizzle/schema";
import { mawasimBatchServiceSchema, mawasimSettlementService, settlementDraftSchema, settlementEntriesSchema, settlementEntryPointSchema, settlementQuantitiesSchema, settlementSelectionSchema, settlementServicesSchema, unsettledMawasimItems } from "../../shared/mawasimPayments";
import { seasonalServiceIds, seasonalServices, type SeasonalClosureItem, type SeasonalExtraServiceItem, type SeasonalService, type SeasonalWorkOrder, type SeasonalWorkOrderClosure } from "../../shared/mawasim";
import type { getDb } from "../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const id = z.number().int().positive();
const legacyBatchFilter = z.object({ seasonId: id, supplierId: id, service: mawasimBatchServiceSchema, entryPoint: settlementEntryPointSchema });
export const mawasimBatchFilterSchema = z.union([legacyBatchFilter, z.object({ seasonId: id, supplierId: id.optional(), services: settlementServicesSchema, entryPoint: settlementEntryPointSchema })]);
const beneficiarySchema = z.object({
  name: z.string().trim().min(2).max(255),
  bank: z.string().trim().min(2).max(255),
  iban: z.string().trim().max(50).transform(value => value.replace(/\s/g, "").toUpperCase()).pipe(z.string().regex(/^SA\d{22}$/, "أدخل رقم آيبان سعودي صالحاً.")),
  accountName: z.string().trim().min(2).max(255),
});
const formDetailsSchema = z.object({
  title: z.string().trim().min(1).max(255), description: z.string().trim().min(1).max(4000),
  customProjectName: z.string().trim().min(1).max(500), fundingSupport: z.string().trim().max(255),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  attachment: z.object({ name: z.string().trim().max(255), url: z.string().trim().url().regex(/^https?:\/\//i).max(4000) }).optional(),
});
const expectedSettlement = { expectedTotalHalalas: z.number().int().positive(), expectedQuantities: settlementQuantitiesSchema, entryPoint: settlementEntryPointSchema };
export const mawasimBatchInputSchema = z.union([legacyBatchFilter.extend({
  entries: settlementEntriesSchema,
  expectedTotalHalalas: z.number().int().positive(),
  expectedQuantityHundredths: z.number().int().positive(),
}), settlementSelectionSchema.extend({ supplierId: id, ...expectedSettlement }),
settlementSelectionSchema.extend({ beneficiary: beneficiarySchema, formDetails: formDetailsSchema, ...expectedSettlement })]);
export const mawasimWaterPurchaseSchema = z.object({
  seasonId: id,
  supplierId: id,
  quantity: z.number().int().min(1).max(100_000_000),
  reference: z.string().trim().min(1).max(160),
  submissionId: z.uuid(),
});
type BatchFilter = z.infer<typeof mawasimBatchFilterSchema>;
type BatchInput = z.infer<typeof mawasimBatchInputSchema>;
type SettlementDraft = z.infer<typeof settlementDraftSchema>;
type Supplier = { id: number; name: string; bankName: string | null; iban: string | null; bankAccountName: string | null };
type PaymentItem = { id: string; itemName: string; description: string; quantity: number; unit: string; unitPrice: number; totalPrice: number };

export function hasMawasimBatchPaymentMetadata(attachmentsJson: string | null) {
  if (!attachmentsJson) return false;
  try {
    const attachments = JSON.parse(attachmentsJson);
    const linked = Array.isArray(attachments) ? attachments.find(attachment => attachment?.name === "linked_request_info") : undefined;
    const data = typeof linked?.url === "string" ? JSON.parse(linked.url) : undefined;
    return data?.sourceType === "mawasim" && Number.isInteger(data.workOrderCount) && data.workOrderCount > 0;
  } catch {
    return false;
  }
}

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
  extraServices: mawasimRequests.extraServices, paymentPreview: mawasimRequests.paymentPreview,
};

function requestsWithOrders(db: Db | Tx, seasonId: number) {
  return db.select(paymentRequestFields).from(mawasimRequests).where(and(
    eq(mawasimRequests.seasonId, seasonId), isNotNull(mawasimRequests.workOrders),
    process.env.NODE_ENV === "production" ? eq(mawasimRequests.paymentPreview, false) : undefined,
  )).orderBy(asc(mawasimRequests.id));
}

function isPayeeMatch(order: SeasonalWorkOrder, supplier: Supplier) {
  if (order.supplierId != null) return order.supplierId === supplier.id;
  return !order.contractorName?.trim() || order.contractorName.trim() === supplier.name.trim();
}

type PayableItem = { item: SeasonalClosureItem; service: SeasonalService };

function settlementItems(items: SeasonalClosureItem[], extras: SeasonalExtraServiceItem[] | null, services: SeasonalService[]): PayableItem[] {
  return items.flatMap(item => {
    const service = mawasimSettlementService(item, extras);
    return service && services.includes(service) && item.delivered !== false && item.actualQuantity > 0 && item.actualAmountSar >= 0
      ? [{ item, service }] : [];
  });
}

async function getLinkedSettlementOrders(db: Db | Tx, workOrders: SeasonalWorkOrder[], lock = false) {
  const ids = Array.from(new Set(workOrders.flatMap(order =>
    Object.values(order.closure?.batchSettlements ?? {}).map(payment => payment.orderId),
  )));
  if (!ids.length) return new Map<number, LinkedSettlementOrder>();
  const query = db.select({ id: disbursementOrders.id, orderNumber: disbursementOrders.orderNumber,
    status: disbursementOrders.status, cancellationConfirmedAt: disbursementOrders.cancellationConfirmedAt })
    .from(disbursementOrders).where(inArray(disbursementOrders.id, ids)).orderBy(asc(disbursementOrders.id));
  const rows = await (lock ? query.for("update") : query);
  return new Map(rows.map(row => [row.id, row]));
}

type LinkedSettlementOrder = Pick<typeof disbursementOrders.$inferSelect, "id" | "orderNumber" | "status" | "cancellationConfirmedAt">;

function closureSettlementState(closure: SeasonalWorkOrderClosure, orders: Awaited<ReturnType<typeof getLinkedSettlementOrders>>) {
  const payments = new Map(Object.values(closure.batchSettlements ?? {}).map(payment => {
    const linked = orders.get(payment.orderId);
    const status = linked?.status === "rejected" && linked.cancellationConfirmedAt ? "cancelled" : linked?.status ?? "unavailable";
    return [payment.orderId, { id: payment.orderId, orderNumber: linked?.orderNumber ?? payment.orderNumber, status }] as const;
  }));
  const linkedPayments = Array.from(payments.values());
  const pending = linkedPayments.some(payment => !["executed", "rejected", "cancelled"].includes(payment.status));
  const isReleased = (orderId: number) => orders.get(orderId)?.status === "rejected";
  const availableClosure = {
    ...closure,
    batchSettlements: Object.fromEntries(Object.entries(closure.batchSettlements ?? {}).filter(([, payment]) => !isReleased(payment.orderId))),
  };
  return { linkedPayments, pending, availableClosure };
}

function summarizeItems(items: SeasonalClosureItem[]) {
  return items.reduce((total, item) => ({
    amountHalalas: total.amountHalalas + Math.round(item.actualAmountSar * 100),
    quantityHundredths: total.quantityHundredths + Math.round(item.actualQuantity * 100),
  }), { amountHalalas: 0, quantityHundredths: 0 });
}

export async function listMawasimSettlementCandidates(db: Db, input: BatchFilter) {
  const supplier = input.supplierId ? await readMawasimPaymentSupplier(db, input.supplierId) : undefined;
  const services = "service" in input ? [input.service] : input.services;
  const rows = await requestsWithOrders(db, input.seasonId);
  const linkedOrders = await getLinkedSettlementOrders(db, rows.flatMap(request => request.workOrders ?? []));
  return rows.flatMap(request => (request.workOrders ?? []).flatMap(order => {
    if (order.status !== "completed" || !order.closure || (supplier && !isPayeeMatch(order, supplier))) return [];
    const { linkedPayments, pending, availableClosure } = closureSettlementState(order.closure, linkedOrders);
    const payable = settlementItems(unsettledMawasimItems(availableClosure, request.extraServices), request.extraServices, services);
    const selectable = !pending && summarizeItems(payable.map(({ item }) => item)).amountHalalas > 0;
    if (!selectable && !linkedPayments.length) return [];
    if (!selectable && !pending && linkedPayments.some(payment => payment.status === "executed")) return [];
    const items = selectable ? payable : settlementItems(order.closure.items, request.extraServices, services);
    const totals = summarizeItems(items.map(({ item }) => item));
    if (totals.amountHalalas <= 0) return [];
    return [{
      ...totals, requestId: request.id, workOrderId: order.id, orderNumber: order.orderNumber,
      mosqueName: request.mosqueName, closedAt: order.closure!.closedAt, unassigned: order.supplierId == null,
      supplierId: order.supplierId ?? null, contractorName: order.contractorName ?? null,
      paymentPreview: request.paymentPreview, selectable, pending, linkedPayments,
      quantities: quantitiesByService(items),
    }];
  }));
}

function quantitiesByService(items: PayableItem[]) {
  const totals: Partial<Record<SeasonalService, number>> = {};
  for (const { item, service } of items) totals[service] = (totals[service] ?? 0) + Math.round(item.actualQuantity * 100);
  return totals;
}

function groupedPaymentItems(items: PayableItem[]): PaymentItem[] {
  const lines = new Map<string, { service: SeasonalService; rate: number; quantities: number; amounts: number; reports: number }>();
  for (const { item, service } of items) {
    const rate = item.unitPriceSar;
    const key = `${service}:${rate}`;
    const line = lines.get(key) ?? { service, rate, quantities: 0, amounts: 0, reports: 0 };
    line.quantities += Math.round(item.actualQuantity * 100);
    line.amounts += Math.round(item.actualAmountSar * 100);
    line.reports += 1;
    lines.set(key, line);
  }
  return Array.from(lines.values(), (line, index) => ({
    id: `${line.service}-${index + 1}`, itemName: seasonalServices[line.service].label, unit: seasonalServices[line.service].unit,
    description: `الكميات الفعلية من ${line.reports} بند إغلاق`, quantity: line.quantities / 100,
    unitPrice: line.rate, totalPrice: line.amounts / 100,
  }));
}

export function toSettlementDraft(input: BatchInput): SettlementDraft {
  return { seasonId: input.seasonId, supplierId: "supplierId" in input ? input.supplierId : undefined, entries: input.entries,
    services: "service" in input ? [input.service] : input.services };
}

function assertSettlementBankDetails(bank: string, iban: string) {
  if (!bank || !/^SA\d{22}$/.test(iban)) invalid("حدّث اسم البنك ورقم الآيبان السعودي في سجل المورد أو المقاول قبل إصدار الدفعة.");
}

export async function prepareMawasimSettlement(db: Db | Tx, input: SettlementDraft, lock = false) {
  const supplier = input.supplierId ? await readMawasimPaymentSupplier(db, input.supplierId) : undefined;
  const bank = supplier?.bankName?.trim() ?? "";
  const iban = supplier?.iban?.replace(/\s/g, "").toUpperCase() ?? "";
  const requestIds = Array.from(new Set(input.entries.map(entry => entry.requestId)));
  const query = db.select(paymentRequestFields).from(mawasimRequests).where(and(
    eq(mawasimRequests.seasonId, input.seasonId), inArray(mawasimRequests.id, requestIds),
  )).orderBy(asc(mawasimRequests.id));
  const requests = await (lock ? query.for("update") : query);
  const paymentPreview = requests.some(request => request.paymentPreview);
  const hasActualRequests = requests.some(request => !request.paymentPreview);
  if (paymentPreview && process.env.NODE_ENV === "production") invalid("يمكن إصدار أمر صرف لأوامر الإغلاق التجريبية في البيئة المحلية فقط.");
  if (!paymentPreview && supplier) assertSettlementBankDetails(bank, iban);
  const requestsById = new Map(requests.map(request => [request.id, request]));
  const linkedOrders = await getLinkedSettlementOrders(db, input.entries.flatMap(entry => {
    const order = requestsById.get(entry.requestId)?.workOrders?.find(order => order.id === entry.workOrderId);
    return order ? [order] : [];
  }), lock);
  const selected = new Map<number, Map<string, SeasonalService[]>>();
  const items: PayableItem[] = [];
  const payees: { supplierId?: number | null; contractorName?: string | null }[] = [];
  const reports: { requestId: number; workOrderId: string; orderNumber: string; mosqueName: string; closedAt: string }[] = [];
  for (const entry of input.entries) {
    const ids = selected.get(entry.requestId) ?? new Map<string, SeasonalService[]>();
    if (ids.has(entry.workOrderId)) invalid("لا يمكن إدراج تقرير الإغلاق نفسه مرتين في الدفعة.");
    const request = requestsById.get(entry.requestId);
    const order = request?.workOrders?.find(order => order.id === entry.workOrderId);
    if (!request || order?.status !== "completed" || !order.closure) invalid("تغيّرت تقارير الإغلاق المحددة. راجع الدفعة مرة أخرى.");
    const checkPayee = !hasActualRequests || !request.paymentPreview;
    if (checkPayee && supplier && !isPayeeMatch(order, supplier)) invalid("أحد أوامر الإغلاق مرتبط بمورد آخر. اختر المورد المطابق أو عدّل التحديد.");
    const { pending, availableClosure } = closureSettlementState(order.closure, linkedOrders);
    if (pending) invalid("أحد تقارير الإغلاق مرتبط بأمر صرف قيد الإجراء. حدّث القائمة.");
    const payable = settlementItems(unsettledMawasimItems(availableClosure, request.extraServices), request.extraServices, input.services);
    if (summarizeItems(payable.map(({ item }) => item)).amountHalalas <= 0) invalid("أحد التقارير غير مستحق لهذه الدفعة أو سبق تسويته. حدّث القائمة.");
    ids.set(entry.workOrderId, Array.from(new Set(payable.map(({ service }) => service))));
    selected.set(entry.requestId, ids);
    reports.push({ requestId: request.id, workOrderId: order.id, orderNumber: order.orderNumber, mosqueName: request.mosqueName, closedAt: order.closure.closedAt });
    if (checkPayee) payees.push({ supplierId: order.supplierId, contractorName: order.contractorName });
    items.push(...payable);
  }
  return { supplier, bank, iban, payees, paymentPreview, totals: summarizeItems(items.map(({ item }) => item)), quantities: quantitiesByService(items),
    requests, selected, reports, items: groupedPaymentItems(items) };
}

export async function resolveMawasimSettlementPayee(tx: Tx, input: BatchInput, prepared: Awaited<ReturnType<typeof prepareMawasimSettlement>>) {
  if (!("beneficiary" in input)) {
    if (!prepared.supplier) invalid("أدخل معلومات المستفيد.");
    assertSettlementBankDetails(prepared.bank, prepared.iban);
    return {
      supplierId: prepared.supplier.id, name: prepared.supplier.name, bank: prepared.bank,
      iban: prepared.iban, accountName: prepared.supplier.bankAccountName?.trim() || prepared.supplier.name,
    };
  }

  const beneficiary = input.beneficiary;
  const linkedIds = new Set(prepared.payees.flatMap(payee => payee.supplierId ? [payee.supplierId] : []));
  if (linkedIds.size > 1) invalid("اختر أوامر الإغلاق المرتبطة بمستفيد واحد.");
  const [linkedId] = Array.from(linkedIds);
  const possible = linkedId ? [] : await tx.select({ id: suppliers.id, iban: suppliers.iban }).from(suppliers)
    .where(eq(suppliers.name, beneficiary.name));
  const matching = possible.filter(row => row.iban?.replace(/\s/g, "").toUpperCase() === beneficiary.iban);
  if (possible.length && matching.length !== 1) invalid("تأكد من مطابقة اسم المستفيد والآيبان في سجل الموردين.");
  const supplierId = linkedId ?? matching[0]?.id;
  const supplier = supplierId ? await readMawasimPaymentSupplier(tx, supplierId) : undefined;
  const name = supplier?.name ?? beneficiary.name;
  if (name.trim() !== beneficiary.name || prepared.payees.some(payee => !payee.supplierId && payee.contractorName?.trim() && payee.contractorName.trim() !== name.trim())) {
    invalid("اسم المستفيد لا يطابق الجهة المرتبطة بأوامر الإغلاق.");
  }
  if (!supplier) return { supplierId: null, ...beneficiary };

  const bank = supplier.bankName?.trim();
  const iban = supplier.iban?.replace(/\s/g, "").toUpperCase();
  const accountName = supplier.bankAccountName?.trim() || supplier.name;
  if (bank !== beneficiary.bank || iban !== beneficiary.iban || accountName !== beneficiary.accountName) {
    invalid("طابق بيانات البنك والآيبان واسم الحساب مع سجل المورد.");
  }
  return { supplierId: supplier.id, name, bank: beneficiary.bank, iban: beneficiary.iban, accountName };
}

export function assertMawasimSettlementTotals(input: BatchInput, prepared: Awaited<ReturnType<typeof prepareMawasimSettlement>>) {
  const quantitiesChanged = "service" in input ? prepared.quantities[input.service] !== input.expectedQuantityHundredths
    : seasonalServiceIds.some(service => prepared.quantities[service] !== input.expectedQuantities[service]);
  if (prepared.totals.amountHalalas !== input.expectedTotalHalalas || quantitiesChanged) {
    invalid("تغيّر إجمالي الكمية أو مبلغ الدفعة. راجع القيم المحدثة قبل إصدار أمر الصرف.");
  }
}

export async function markMawasimSettlement(
  tx: Tx, prepared: Awaited<ReturnType<typeof prepareMawasimSettlement>>,
  payment: { id: number; orderNumber: string; disbursementRequestId: number },
  payee: { supplierId: number | null; name: string },
) {
  const hasActualRequests = prepared.requests.some(request => !request.paymentPreview);
  for (const request of prepared.requests) {
    const selected = prepared.selected.get(request.id);
    const workOrders = request.workOrders?.map(order => {
      const services = selected?.get(order.id);
      if (!services || !order.closure) return order;
      const batchSettlements = { ...order.closure.batchSettlements };
      for (const service of services) {
        batchSettlements[service] = { orderId: payment.id, orderNumber: payment.orderNumber, requestId: payment.disbursementRequestId };
      }
      return {
        ...order,
        ...(!hasActualRequests || !request.paymentPreview
          ? { supplierId: payee.supplierId, contractorName: payee.name.slice(0, 200) } : {}),
        closure: {
          ...order.closure,
          batchSettlements,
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

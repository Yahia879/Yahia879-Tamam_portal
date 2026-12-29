import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { DELIVERY_FREQUENCIES, getItemLimitForFrequency } from "../../../client/src/components/sedana/sedanaTypes";
import { categories, mosques, programs, sedanaInquiries, users } from "../../../drizzle/schema";
import type { getDb } from "../../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
export type RequesterSubmissionTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function lockRequesterSubmission(tx: RequesterSubmissionTx, userId: number) {
  const [account] = await tx.select({
    requesterType: users.requesterType, status: users.status, deletedAt: users.deletedAt,
  }).from(users).where(eq(users.id, userId)).limit(1).for("update");
  return account;
}

export async function requireSedanaMosque(tx: RequesterSubmissionTx, userId: number, mosqueId: number) {
  const [program] = await tx.select({ id: programs.id }).from(programs)
    .where(and(eq(programs.id, "sedana"), eq(programs.isActive, true))).limit(1);
  if (!program) throw new TRPCError({ code: "BAD_REQUEST", message: "التقديم على سدانة غير مفعّل حاليًا." });
  const [mosque] = await tx.select({ id: mosques.id }).from(mosques).where(and(
    eq(mosques.id, mosqueId), eq(mosques.registeredBy, userId), eq(mosques.approvalStatus, "approved"),
  )).limit(1).for("update");
  if (!mosque) throw new TRPCError({ code: "FORBIDDEN", message: "اختر مسجدًا معتمدًا من مساجد حسابك لتقديم سدانة." });
}

export async function latestSedanaQualification(tx: RequesterSubmissionTx, userId: number, mosqueId: number) {
  const [inquiry] = await tx.select({
    id: sedanaInquiries.id, status: sedanaInquiries.status, completedRequestId: sedanaInquiries.completedRequestId,
  }).from(sedanaInquiries).where(and(
    eq(sedanaInquiries.userId, userId), eq(sedanaInquiries.mosqueId, mosqueId),
  )).orderBy(desc(sedanaInquiries.createdAt), desc(sedanaInquiries.id)).limit(1).for("update");
  return inquiry;
}

const itemInput = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  unit: z.string().trim().min(1),
  quantity: z.number().positive().max(Number.MAX_SAFE_INTEGER),
  frequency: z.enum(DELIVERY_FREQUENCIES).or(z.literal("monthly")),
  dbCategoryId: z.int().positive().optional(),
  isCustom: z.boolean().optional(),
});

export async function validateSedanaBasket(tx: RequesterSubmissionTx, data: unknown) {
  const basket = z.array(itemInput).min(1).safeParse(data);
  if (!basket.success) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "أضف صنفًا واحدًا على الأقل بأسماء ووحدات وكميات وتكرار توريد صالح." });
  }
  const catalog = await tx.select({
    id: categories.id, name: categories.name, nameAr: categories.nameAr, metadata: categories.metadata,
  }).from(categories).where(and(eq(categories.type, "sedana_items"), eq(categories.isActive, true)));
  const selected = new Set<number>();
  for (const item of basket.data) {
    // Existing mobile builds submit a catalog name without the catalog ID.
    const row = catalog.find(entry => item.dbCategoryId !== undefined
      ? entry.id === item.dbCategoryId
      : (entry.nameAr || entry.name) === item.name);
    if (item.isCustom && item.dbCategoryId === undefined && !row) continue;
    if (!row || selected.has(row.id)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `الصنف «${item.name}» غير متاح أو مكرر في السلة.` });
    }
    selected.add(row.id);
    let metadata: unknown = row.metadata;
    if (typeof metadata === "string") {
      try { metadata = JSON.parse(metadata); } catch { metadata = undefined; }
    }
    const frequency = item.frequency === "monthly" ? "شهري" : item.frequency;
    const limits = z.object({
      monthlyLimit: z.coerce.number().optional(), quarterlyLimit: z.coerce.number().optional(),
      semiAnnualLimit: z.coerce.number().optional(), oneTimeLimit: z.coerce.number().optional(),
      periodLimits: z.record(z.string(), z.coerce.number()).optional(),
    }).safeParse(metadata ?? {});
    const minimum = getItemLimitForFrequency({ ...limits.data, ...item, frequency, isCustom: false });
    if (minimum && item.quantity < minimum) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `الحد الأدنى لكمية «${row.nameAr || row.name}» لهذا التكرار هو ${minimum}.` });
    }
  }
}

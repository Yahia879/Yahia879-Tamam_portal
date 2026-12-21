import type { RuntimeActionTarget } from "../../shared/runtime-log-context";

type Selector = { entityType: string; inputKey?: string; resultKey?: string };

const targets = new Map<string, Selector>();

function register(entityType: string, router: string, names: string[], field?: { inputKey: string } | { resultKey: string }) {
  for (const name of names) targets.set(router + "." + name, { entityType, ...field });
}

register("category", "categories", ["createCategory"], { resultKey: "id" });
register("category", "categories", ["updateCategory", "deleteCategory", "updateCategoryValue", "deleteCategoryValue"], { inputKey: "id" });
register("project", "projects", ["update", "updatePhase", "updateProgressAndMilestones"], { inputKey: "id" });
register("project", "projects", ["createFromRequest"], { resultKey: "projectId" });
register("project", "projects", ["createMultiMosqueProject"]);
register("boq-item", "projects", ["addBOQItem"], { resultKey: "id" });
register("boq-item", "projects", ["updateBOQItem", "deleteBOQItem"], { inputKey: "id" });
register("contract", "projects", ["createContract"], { resultKey: "id" });
register("contract", "projects", ["updateContract"], { inputKey: "id" });
register("contract", "contracts", ["create"], { resultKey: "id" });
register("contract", "contracts", ["update", "approve"], { inputKey: "id" });
register("payment", "projects", ["createPayment"], { resultKey: "id" });
register("payment", "projects", ["updatePaymentStatus"], { inputKey: "id" });
register("payment", "projects", ["updateUnifiedPayment"], { inputKey: "id" });
register("voucher", "projects", ["createReceiptVoucher"], { resultKey: "voucherNumber" });
register("voucher", "projects", ["updateReceiptVoucher", "deleteReceiptVoucher", "approveReceiptVoucher", "rejectReceiptVoucher", "revokeReceiptVoucherApproval"], { inputKey: "id" });
register("mosque", "mosques", ["create"], { resultKey: "mosqueId" });
register("mosque", "mosques", ["update", "approve", "reject", "delete", "updateImam"], { inputKey: "id" });
register("mosque", "mosques", ["addImage"], { inputKey: "mosqueId" });
register("attachment", "mosques", ["deleteImage"], { inputKey: "imageId" });
register("request", "requests", ["create"], { resultKey: "requestId" });
register("request", "requests", ["updateStatus"], { inputKey: "requestId" });
register("disbursement-request", "disbursements", ["createRequest"]);
register("disbursement-request", "disbursements", ["approveRequest", "rejectRequest", "exceptionApproveRequest"], { inputKey: "id" });
register("disbursement-order", "disbursements", ["createDirectOrder"], { resultKey: "id" });
register("disbursement-order", "disbursements", ["approveOrder", "rejectOrder", "exceptionApproveOrder", "executeOrder", "confirmCancelExecutedOrder", "requestCancelExecutedOrder", "rejectCancelExecutedOrder"], { inputKey: "id" });
register("account", "auth", ["approveUser", "rejectUser"], { inputKey: "userId" });
register("season", "mawasim", ["saveSeason"], { resultKey: "id" });
register("season", "mawasim", ["addWaterPurchase"], { inputKey: "seasonId" });
register("season", "mawasim", ["grant", "exportRequests"], { inputKey: "seasonId" });
register("season-grant", "mawasim", ["revokeGrant"], { inputKey: "grantId" });
register("season-request", "mawasim", ["submit"], { resultKey: "id" });
register("season-request", "mawasim", ["schedule", "rescheduleExecution", "review", "addExtraServices", "revokeApproval", "deleteRequest", "workOrder", "disbursementDraft"], { inputKey: "requestId" });
register("disbursement-order", "mawasim", ["createDisbursementOrder"], { resultKey: "id" });
register("disbursement-order", "mawasim", ["createSettlement"], { resultKey: "id" });
register("season-exception", "mawasim", ["submitException"]);
register("season-exception", "mawasim", ["reviewException"], { inputKey: "id" });

function keyOf(value: unknown, key: string) {
  return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}

export function numericRuntimeEntityId(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value)) return value;
  return undefined;
}

export function verifiedLoginActor(path: string, result: unknown) {
  if (path !== "auth.login") return undefined;
  const user = keyOf(result, "user");
  const id = keyOf(user, "id");
  const role = keyOf(user, "role");
  if (typeof id !== "number" || !numericRuntimeEntityId(id)) return undefined;
  return { id, role: typeof role === "string" ? role : undefined };
}

export async function runtimeActionTarget(
  path: string, result: unknown, rawInput?: () => Promise<unknown>, actorId?: number,
): Promise<RuntimeActionTarget | undefined> {
  if (path === "auth.login" || path === "auth.logout") return { entityType: "account", entityId: numericRuntimeEntityId(actorId) };

  const rule = targets.get(path);
  if (!rule) return undefined;
  let candidate: unknown;
  if (rule.resultKey) candidate = keyOf(result, rule.resultKey);
  if (rule.inputKey && rawInput) {
    // Successful JSON procedures have already parsed the input. Logging is best effort.
    try { candidate = keyOf(await rawInput(), rule.inputKey); } catch { /* The action outcome is already known. */ }
  }
  const entityId = rule.resultKey === "voucherNumber" && typeof candidate === "string" && /^[A-Z0-9]+(?:-[A-Z0-9]+){0,5}$/i.test(candidate) && candidate.length <= 56
    ? candidate : numericRuntimeEntityId(candidate);
  return { entityType: rule.entityType, entityId };
}

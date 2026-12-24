import { z } from "zod";
import { defaultUnitPriceSarForService, seasonalServiceIds, seasonalServices, type SeasonalClosureItem, type SeasonalExtraServiceItem, type SeasonalSettings, type SeasonalWorkOrderClosure } from "./mawasim";

export const mawasimBatchServiceSchema = z.enum(["water", "carpet"]);
export type MawasimBatchService = z.infer<typeof mawasimBatchServiceSchema>;
export const MAX_MAWASIM_SETTLEMENT_REPORTS = 10_000;
export const settlementServiceSchema = z.enum(seasonalServiceIds);
const settlementId = z.number().int().positive();
export const settlementEntriesSchema = z.array(z.object({ requestId: settlementId, workOrderId: z.string().min(1).max(64) }))
  .min(1).max(MAX_MAWASIM_SETTLEMENT_REPORTS);
export const settlementServicesSchema = z.array(settlementServiceSchema).min(1).max(seasonalServiceIds.length)
  .refine(services => new Set(services).size === services.length);
export const settlementSelectionSchema = z.object({
  seasonId: settlementId, services: settlementServicesSchema, entries: settlementEntriesSchema,
});
export const settlementEntryPointSchema = z.literal("direct").optional();
export const settlementDraftSchema = settlementSelectionSchema.extend({ supplierId: settlementId.optional(), entryPoint: settlementEntryPointSchema });
export const settlementQuantitiesSchema = z.partialRecord(settlementServiceSchema, z.number().int().nonnegative());

export function defaultMawasimExtraUnitPriceSar(extra: Pick<SeasonalExtraServiceItem, "costHalalas" | "quantity">) {
  const totalSar = (extra.costHalalas ?? 0) / 100;
  return extra.quantity > 0 ? Number((totalSar / extra.quantity).toFixed(2)) : totalSar;
}

export function calculateMawasimClosureAmountSar(quantity: number, unitPriceSar: number) {
  return Number((quantity * unitPriceSar).toFixed(2));
}

type ClosureServiceItem = Pick<SeasonalClosureItem, "kind" | "service" | "extraServiceId" | "unit">;

export function mawasimSettlementService(item: ClosureServiceItem, extras?: readonly SeasonalExtraServiceItem[] | null) {
  if (item.kind === "standard") return item.service;
  const service = extras?.find(extra => extra.id === item.extraServiceId)?.category;
  return service && service !== "other" && item.unit === seasonalServices[service].unit ? service : undefined;
}

export function mawasimClosureUnitPriceSar(settings: SeasonalSettings, item: ClosureServiceItem, extra?: SeasonalExtraServiceItem) {
  const service = mawasimSettlementService(item, extra ? [extra] : undefined);
  if (service) return defaultUnitPriceSarForService(settings, service) || null;
  return extra ? defaultMawasimExtraUnitPriceSar(extra) : null;
}

export function mawasimBatchService(item: ClosureServiceItem, extras?: readonly SeasonalExtraServiceItem[] | null) {
  const service = mawasimSettlementService(item, extras);
  return service === "water" || service === "carpet" ? service : undefined;
}

export function unsettledMawasimItems(closure: SeasonalWorkOrderClosure, extras?: readonly SeasonalExtraServiceItem[] | null) {
  if (closure.disbursementOrderId && !closure.directDisbursementItemIds) return [];
  return closure.items.filter(item => {
    const service = mawasimSettlementService(item, extras);
    if (service !== "water" && service !== "carpet" && closure.directDisbursementItemIds?.includes(item.id)) return false;
    return !service || (!closure.batchSettlements?.[service] && (service !== "water" || !closure.prepaidWater));
  });
}

export function directMawasimItems(closure: SeasonalWorkOrderClosure, extras?: readonly SeasonalExtraServiceItem[] | null) {
  return unsettledMawasimItems(closure, extras).filter(item => !mawasimBatchService(item, extras));
}

import { z } from "zod";
import { seasonalServices, type SeasonalClosureItem, type SeasonalExtraServiceItem, type SeasonalWorkOrderClosure } from "./mawasim";

export const mawasimBatchServiceSchema = z.enum(["water", "carpet"]);
export type MawasimBatchService = z.infer<typeof mawasimBatchServiceSchema>;
export const MAX_MAWASIM_SETTLEMENT_REPORTS = 10_000;

export function mawasimBatchService(item: SeasonalClosureItem, extras?: readonly SeasonalExtraServiceItem[] | null) {
  const service = item.kind === "standard" ? item.service : extras?.find(extra => extra.id === item.extraServiceId)?.category;
  if ((service === "water" || service === "carpet") && (item.kind === "standard" || item.unit === seasonalServices[service].unit)) return service;
  return undefined;
}

export function unsettledMawasimItems(closure: SeasonalWorkOrderClosure, extras?: readonly SeasonalExtraServiceItem[] | null) {
  if (closure.disbursementOrderId && !closure.directDisbursementItemIds) return [];
  return closure.items.filter(item => {
    const service = mawasimBatchService(item, extras);
    if (!service && closure.directDisbursementItemIds?.includes(item.id)) return false;
    return !service || (!closure.batchSettlements?.[service] && (service !== "water" || !closure.prepaidWater));
  });
}

export function directMawasimItems(closure: SeasonalWorkOrderClosure, extras?: readonly SeasonalExtraServiceItem[] | null) {
  return unsettledMawasimItems(closure, extras).filter(item => !mawasimBatchService(item, extras));
}

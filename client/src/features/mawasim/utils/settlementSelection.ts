import type { z } from "zod";
import { settlementSelectionSchema } from "@shared/mawasimPayments";

export type SettlementSelection = z.infer<typeof settlementSelectionSchema>;

const storageKey = (userId: number, seasonId: number) => `mawasim-settlement:${userId}:${seasonId}`;

export function readSettlementSelection(userId: number | undefined, seasonId: number) {
  if (!userId) return undefined;
  try {
    const value = window.sessionStorage.getItem(storageKey(userId, seasonId));
    const parsed = settlementSelectionSchema.safeParse(value ? JSON.parse(value) : undefined);
    return parsed.success && parsed.data.seasonId === seasonId ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function saveSettlementSelection(userId: number | undefined, selection: SettlementSelection) {
  if (!userId) return false;
  try {
    window.sessionStorage.setItem(storageKey(userId, selection.seasonId), JSON.stringify(selection));
    return true;
  } catch {
    return false;
  }
}

export function clearSettlementSelection(userId: number | undefined, seasonId: number) {
  if (!userId) return;
  try { window.sessionStorage.removeItem(storageKey(userId, seasonId)); } catch { /* The current form has completed. */ }
}

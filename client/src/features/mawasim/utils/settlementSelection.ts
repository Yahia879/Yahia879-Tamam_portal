import type { z } from "zod";
import { settlementEntriesSchema, settlementSelectionSchema } from "@shared/mawasimPayments";

export type SettlementSelection = z.infer<typeof settlementSelectionSchema>;

const storageKey = (userId: number, seasonId: number) => `mawasim-settlement:${userId}:${seasonId}`;
const storedSettlementSchema = settlementSelectionSchema.extend({ remainingEntries: settlementEntriesSchema.optional() });

function readStoredSettlement(userId: number | undefined, seasonId: number) {
  if (!userId) return undefined;
  try {
    const value = window.sessionStorage.getItem(storageKey(userId, seasonId));
    const parsed = storedSettlementSchema.safeParse(value ? JSON.parse(value) : undefined);
    return parsed.success && parsed.data.seasonId === seasonId ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export function readSettlementSelection(userId: number | undefined, seasonId: number, options?: { includeRemaining: boolean }): SettlementSelection | undefined {
  const selection = readStoredSettlement(userId, seasonId);
  if (!selection) return undefined;
  const { services, entries, remainingEntries } = selection;
  return { seasonId, services, entries: options?.includeRemaining && remainingEntries ? [...entries, ...remainingEntries] : entries };
}

export function saveSettlementSelection(userId: number | undefined, selection: SettlementSelection, remainingEntries?: SettlementSelection["entries"]) {
  if (!userId) return false;
  try {
    window.sessionStorage.setItem(storageKey(userId, selection.seasonId), JSON.stringify({ ...selection, remainingEntries }));
    return true;
  } catch {
    return false;
  }
}

export function completeSettlementSelection(userId: number | undefined, completed: SettlementSelection) {
  if (!userId) return;
  const current = readStoredSettlement(userId, completed.seasonId);
  if (!current || JSON.stringify(current.entries) !== JSON.stringify(completed.entries) ||
      JSON.stringify(current.services) !== JSON.stringify(completed.services)) return;

  if (current.remainingEntries) {
    saveSettlementSelection(userId, { seasonId: current.seasonId, services: current.services, entries: current.remainingEntries });
  } else {
    try { window.sessionStorage.removeItem(storageKey(userId, completed.seasonId)); } catch { /* The current form has completed. */ }
  }
}

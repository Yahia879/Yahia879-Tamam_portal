import { describe, expect, it, vi } from "vitest";
import { historyPageInput } from "../siraj-agent.validation";
import { sedanaAllowed } from "../siraj-agent.repository";
import { mergeHistory, putHistory } from "../../../../client/src/features/siraj-agent/utils/historyModel";

const mockDb = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("../../../db", () => ({ getDbPool: async () => mockDb, getDb: async () => null }));

import { archivedRexSpeech, listRexHistoryPage, syncRexHistory } from "./history.repository";

describe("Siraj history pagination & Sedana access", () => {
  it("validates historyPageInput strictly", () => {
    expect(historyPageInput.parse({ beforeUpdatedAt: 1000, beforeId: "conv-1" })).toEqual({
      beforeUpdatedAt: 1000,
      beforeId: "conv-1",
      limit: 20,
    });
    expect(historyPageInput.safeParse({ beforeUpdatedAt: -1, beforeId: "conv-1" }).success).toBe(false);
    expect(historyPageInput.safeParse({ beforeUpdatedAt: 1000, beforeId: "bad id!" }).success).toBe(false);
    expect(historyPageInput.safeParse({ beforeUpdatedAt: 1000, beforeId: "conv-1", limit: 51 }).success).toBe(false);
    expect(historyPageInput.safeParse({ beforeUpdatedAt: 1000, beforeId: "conv-1", extra: true }).success).toBe(false);
  });

  it("reports hasMore in syncRexHistory when more than 30 conversations exist", async () => {
    const rows = Array.from({ length: 31 }, (_, i) => ({
      id: `c-${31 - i}`,
      title: `T${i}`,
      userNamed: 0,
      updatedAt: 1000 - i,
      revision: 1,
    }));
    mockDb.execute
      .mockResolvedValueOnce([rows])
      .mockResolvedValue([[]]);
    const res = await syncRexHistory(42, rows.slice(0, 30).map(r => ({ id: r.id, revision: r.revision })));
    expect(res.ids).toHaveLength(30);
    expect(res.hasMore).toBe(true);
    expect(mockDb.execute.mock.calls[0][1]).toEqual([42]);
  });

  it("scopes listRexHistoryPage to the authenticated user and computes hasMore", async () => {
    mockDb.execute.mockReset();
    mockDb.execute
      .mockResolvedValueOnce([[
        { id: "c-3", title: "3", userNamed: 0, updatedAt: 300, revision: 1 },
        { id: "c-2", title: "2", userNamed: 0, updatedAt: 200, revision: 1 },
        { id: "c-1", title: "1", userNamed: 0, updatedAt: 100, revision: 1 },
      ]])
      .mockResolvedValueOnce([[
        { id: "c-2", title: "2", userNamed: 0, updatedAt: 200, revision: 1, entries: "[]" },
        { id: "c-3", title: "3", userNamed: 0, updatedAt: 300, revision: 1, entries: "[]" },
      ]]);
    const page = await listRexHistoryPage(77, { beforeUpdatedAt: 400, beforeId: "c-4", limit: 2 });
    expect(page.hasMore).toBe(true);
    expect(page.items.map(i => i.id)).toEqual(["c-3", "c-2"]);
    expect(mockDb.execute.mock.calls[0][1]).toEqual([77, 400, 400, "c-4"]);
    expect(mockDb.execute.mock.calls[0][0]).toContain("WHERE userId=? AND deleted=0 AND revision>0");
  });

  it("removes old stock details from synchronized history and archived speech, preserving the requested quantity", async () => {
    const row = { id: "c-mawasim", title: "برنامج مواسم", userNamed: 0, updatedAt: 1000, revision: 1 };
    const text = "سقيا الماء: 8 كرتون (يتجاوز الكمية المتاحة للاعتماد: المتاح في الموسم 3 كرتون)";
    const entries = JSON.stringify([
      { role: "assistant", text: "موسم رمضان\n• سقيا الماء: متاح 3 كرتون" },
      { role: "user", text: "أحتاج 8 كراتين" },
      { role: "assistant", text, turn: { text, sessionId: "s", messageId: "m" } },
    ]);
    mockDb.execute.mockReset()
      .mockResolvedValueOnce([[row]])
      .mockResolvedValue([[{ ...row, entries }]]);

    const { changed } = await syncRexHistory(42, []);
    expect(changed[0].entries.map(entry => entry.text)).toEqual([
      "موسم رمضان\n• سقيا الماء",
      "أحتاج 8 كراتين",
      "سقيا الماء: 8 كرتون (تخضع الكمية المطلوبة للمراجعة)",
    ]);
    await expect(archivedRexSpeech(42, "s", "m")).resolves.toBe(changed[0].entries[2].text);
  });

  it("preserves paginated older conversations in mergeHistory while pruning deleted items in the top window", () => {
    const conv = (id: string, updatedAt: number, revision = 1) => ({ id, title: id, updatedAt, revision, entries: [] });
    let list = [conv("c-5", 500), conv("c-4", 400), conv("c-3", 300), conv("c-2", 200), conv("c-1", 100)];
    list = putHistory(list, conv("c-0", 50));
    expect(list).toHaveLength(6);

    const merged = mergeHistory(list, list, {
      ids: ["c-5", "c-3"],
      changed: [],
      hasMore: true,
    });
    expect(merged.map(i => i.id)).toEqual(["c-5", "c-3", "c-2", "c-1", "c-0"]);
  });

  it("allows Sedana regardless of hardcoded phone number", () => {
    expect(sedanaAllowed("0501234567")).toBe(true);
    expect(sedanaAllowed(null)).toBe(true);
  });
});

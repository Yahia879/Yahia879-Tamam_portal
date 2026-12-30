import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { donationOpportunities, mosqueRequests, roles } from "../drizzle/schema";
import { requestsRouter } from "./routers/requests";

const state = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[][],
  writes: [] as { table: unknown; values: unknown }[],
}));

vi.mock("./db", () => ({
  getDb: async () => {
    const rows = () => Promise.resolve(state.rows.shift() ?? []);
    const query = {
      from: () => query,
      leftJoin: () => query,
      where: () => query,
      orderBy: () => query,
      limit: () => query,
      for: rows,
      then: (resolve: (result: Record<string, unknown>[]) => void) => rows().then(resolve),
    };
    const db = {
      select: () => ({
        from: (table: unknown) => table === roles
          ? { leftJoin: () => ({ where: async () => [{ isActive: true }] }) }
          : query,
      }),
      update: (table: unknown) => ({
        set: (values: unknown) => ({ where: async () => { state.writes.push({ table, values }); } }),
      }),
      insert: (table: unknown) => ({
        values: async (values: unknown) => {
          state.writes.push({ table, values });
          return [{ insertId: 30 }];
        },
      }),
      transaction: async <T>(callback: (tx: unknown) => Promise<T>) => callback(db),
    };
    return db;
  },
}));

const caller = (role: string) => requestsRouter.createCaller({
  user: { id: 1, role }, req: {}, res: {},
} as TrpcContext);

const source = { id: 10, mosqueId: 1, requestNumber: "R-10" };
const target = { id: 20, mosqueId: 1, requestNumber: "R-20" };
const transfer = { fromRequestId: 10, toRequestId: 20, amount: 25, reason: "إعادة تخصيص لصالح طلب السباكة" };
const opportunity = { id: 100, status: "active", collectedAmount: "25.00" };

describe("mosque donation transfer and administrative closure", () => {
  beforeEach(() => {
    state.rows = [];
    state.writes = [];
  });

  it("creates an unpublished receiving opportunity and transfers the full balance", async () => {
    state.rows = [[source], [target], [opportunity], [], [{ id: 30, collectedAmount: "0.00" }]];
    await expect(caller("financial").transferDonationBalance({
      ...transfer, closeSourceOpportunity: true,
    })).resolves.toMatchObject({ success: true });
    expect(state.writes.filter(({ table }) => table === donationOpportunities).map(({ values }) => values)).toEqual([
      expect.objectContaining({ requestId: 20, isPublic: false }),
      expect.objectContaining({ status: "closed", collectedAmount: "0.00" }),
      expect.objectContaining({ collectedAmount: "25.00" }),
    ]);
  });

  it("rejects closing the source with a remaining balance", async () => {
    state.rows = [[source], [target], [opportunity]];
    await expect(caller("financial").transferDonationBalance({
      ...transfer, amount: 10, closeSourceOpportunity: true,
    })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(state.writes).toEqual([]);
  });

  it("blocks final closure while a donation balance remains unsettled", async () => {
    state.rows = [[{ ...source, closureStatus: "pending_confirmation" }], [{ id: 100 }]];
    await expect(caller("executive_director").confirmClose({ requestId: 10 }))
      .rejects.toThrow("يوجد رصيد تبرعات غير مسوّى");
    expect(state.writes).toEqual([]);
  });

  it("records external payment proof in the closure request for review", async () => {
    state.rows = [[source], [], [], [], []];
    await expect(caller("system_admin").requestClose({
      requestId: 10, reason: "تم سداد فاتورة المياه", externalPaymentProof: "RECEIPT-120",
    })).resolves.toMatchObject({ success: true });
    expect(state.writes).toContainEqual({
      table: mosqueRequests,
      values: expect.objectContaining({
        closureStatus: "pending_confirmation",
        closureReason: expect.stringContaining("RECEIPT-120"),
      }),
    });
  });

  it("approves external-payment closure and closes the empty opportunity", async () => {
    state.rows = [[{
      ...source,
      closureStatus: "pending_confirmation",
      closureReason: "[نوع الإغلاق: سداد مباشر للمورد خارج البوابة]\nمرجع إثبات السداد: RECEIPT-120",
    }], [], [], [{ id: 100 }], [], [{ id: 100 }], []];
    await expect(caller("executive_director").confirmClose({ requestId: 10 }))
      .resolves.toMatchObject({ success: true });
    expect(state.writes).toContainEqual({
      table: mosqueRequests,
      values: expect.objectContaining({ currentStage: "closed", closureStatus: "confirmed" }),
    });
    expect(state.writes).toContainEqual({
      table: donationOpportunities,
      values: expect.objectContaining({ status: "closed" }),
    });
  });

  it("blocks external-payment closure when a linked disbursement is pending", async () => {
    state.rows = [[source], [], [{ id: 100 }], [{
      attachmentsJson: JSON.stringify([{
        name: "custom_supplier_info", type: "metadata", url: JSON.stringify({ donationOpportunityId: 100 }),
      }]),
    }]];
    await expect(caller("system_admin").requestClose({
      requestId: 10, externalPaymentProof: "RECEIPT-120",
    })).rejects.toThrow("يوجد طلب صرف قيد الإجراء");
    expect(state.writes).toEqual([]);
  });
});

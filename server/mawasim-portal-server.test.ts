import { beforeEach, describe, expect, it, vi } from "vitest";
import { disbursementOrders, disbursementRequests, mawasimExceptions, mawasimGrants, mawasimRequests, mawasimSeasons, mosques, suppliers, users } from "../drizzle/schema";
import { mawasimWaterPurchases } from "../drizzle/mawasim";
import { defaultSeasonalSettings } from "../shared/mawasim";
import type { TrpcContext } from "./_core/context";
import { mawasimRouter } from "./routers/mawasim";

const state = vi.hoisted(() => ({
  seasons: [] as any[],
  allRequests: [] as any[],
  requesterActiveRequests: [] as any[],
  mawasimExceptions: [] as any[],
  grants: [] as any[],
  eligibleMosques: [] as any[],
  previousSnapshots: [] as any[],
  usageRows: [] as any[],
  submitMosque: null as any,
  submitGrants: [] as any[],
  candidateUsers: [] as any[],
  lockedRequestRow: null as any,
  paymentSuppliers: [] as any[],
  paymentOrders: [] as any[],
  paymentRequests: null as any[] | null,
  waterPurchases: [] as any[],
  allowAdmin: false,
  grantedPermissions: null as string[] | null,
  insertedValues: [] as any[],
  insertedByTable: [] as Array<{ table: any; vals: any }>,
  insertedExceptions: [] as any[],
  updatedMosques: [] as any[],
  updatedExceptions: [] as any[],
  deletedTables: [] as any[],
}));

function makeSelectChain(table: any, columns: any) {
  let hasJoin = false;
  let isForUpdate = false;
  const resolveRows = () => {
    if (table === mawasimSeasons) return state.seasons;
    if (table === mawasimGrants) return isForUpdate ? state.submitGrants : state.grants;
    if (table === mosques) return isForUpdate ? (state.submitMosque ? [state.submitMosque] : []) : state.eligibleMosques;
    if (table === users) return columns && "deletedAt" in columns && Object.keys(columns).length === 2
      ? [{ status: "active", deletedAt: null }] : state.candidateUsers;
    if (table === suppliers) return state.paymentSuppliers;
    if (table === disbursementOrders && columns && "status" in columns) return state.paymentOrders;
    if (table === mawasimWaterPurchases) {
      if (columns && "used" in columns) {
        return [{ quantity: state.waterPurchases.reduce((sum, purchase) => sum + purchase.quantity, 0),
          used: state.waterPurchases.reduce((sum, purchase) => sum + purchase.usedQuantity, 0) }];
      }
      return state.waterPurchases;
    }
    if (table === mawasimExceptions) return state.mawasimExceptions;
    if (table === mawasimRequests) {
      if (hasJoin) return state.allRequests;
      if (columns && "requested" in columns && "execution" in columns && !("id" in columns)) return state.usageRows;
      if (columns && "id" in columns && "workOrders" in columns && !("seasonId" in columns) && state.paymentRequests) {
        return state.paymentRequests;
      }
      if (columns && "workOrders" in columns) return state.lockedRequestRow ? [state.lockedRequestRow] : [];
      if (columns && "menPhoto" in columns) return state.previousSnapshots;
      if (columns && "createdAt" in columns) return state.requesterActiveRequests;
      return state.usageRows;
    }
    return [];
  };
  const chain: any = {
    innerJoin: () => {
      hasJoin = true;
      return chain;
    },
    leftJoin: () => {
      hasJoin = true;
      return chain;
    },
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    for: () => {
      isForUpdate = true;
      return chain;
    },
    then: (resolve: any, reject?: any) => Promise.resolve(resolveRows()).then(resolve, reject),
  };
  return chain;
}

function makeDb(inTx = false) {
  return {
    select: (columns?: any) => ({
      from: (table: any) => {
        const chain = makeSelectChain(table, columns);
        if (inTx) {
          const origWhere = chain.where;
          chain.where = () => {
            const c = origWhere();
            c.for = () => {
              return chain;
            };
            // Mark submit lookup vs portal lookup inside tx
            return {
              ...c,
              for: () =>
                Promise.resolve(
                  table === mawasimSeasons
                    ? (state.seasons[0] ? [state.seasons[0]] : [])
                    : table === mawasimRequests && state.lockedRequestRow
                      ? [state.lockedRequestRow]
                      : [],
                ),
              then: (resolve: any, reject?: any) => {
                if (table === mosques) {
                  return Promise.resolve(state.submitMosque ? [state.submitMosque] : []).then(resolve, reject);
                }
                if (table === mawasimGrants) {
                  return Promise.resolve(state.submitGrants).then(resolve, reject);
                }
                return c.then(resolve, reject);
              },
            };
          };
        }
        return chain;
      },
    }),
    insert: (table?: any) => ({
      values: (vals: any) => {
        if (table === mawasimWaterPurchases) state.waterPurchases.push({ ...vals, usedQuantity: 0 });
        if (table === mawasimExceptions) {
          state.insertedExceptions.push(vals);
        } else {
          state.insertedValues.push(vals);
          state.insertedByTable.push({ table, vals });
        }
        const resultObj = [{ insertId: 901 }];
        return {
          $returningId: async () => [{ id: 700 }],
          then: (resolve: any, reject?: any) => Promise.resolve(resultObj).then(resolve, reject),
        };
      },
    }),
    update: (table: any) => ({
      set: (vals: any) => ({
        where: () => {
          if (table === mawasimExceptions) {
            state.updatedExceptions.push(vals);
          } else if (table === mawasimWaterPurchases) {
            Object.assign(state.waterPurchases[0], vals);
          } else {
            state.updatedMosques.push({ table, vals });
          }
          return Promise.resolve();
        },
      }),
    }),
    delete: (table: any) => ({
      where: () => {
        state.deletedTables.push(table);
        return Promise.resolve();
      },
    }),
    transaction: async (fn: (tx: any) => Promise<any>) => fn(makeDb(true)),
  };
}

vi.mock("./db", () => ({
  getDb: async () => makeDb(false),
}));

vi.mock("./permissions", () => ({
  checkPermission: async (_userId: number, perm: string) =>
    state.grantedPermissions ? state.grantedPermissions.includes(perm) : state.allowAdmin,
}));

const notifMocks = vi.hoisted(() => ({
  createNotification: vi.fn(async (_notification: Parameters<typeof import("./routers/notifications").createNotification>[0]) => undefined),
  sendEmailNotification: vi.fn(async () => undefined),
  notifyDisbursementOrderCreation: vi.fn(async () => undefined),
}));

vi.mock("./routers/notifications", () => notifMocks);

function buildSettings() {
  const settings = defaultSeasonalSettings();
  return {
    ...settings,
    services: {
      ...settings.services,
      carpet: { enabled: true, budgetHalalas: 500_000, unitPriceHalalas: 500, perMosqueLimit: 20_000, capacity: 100_000 },
      water: { enabled: true, budgetHalalas: 500_000, unitPriceHalalas: 1000, perMosqueLimit: 100, capacity: 500 },
      maintenance: { ...settings.services.maintenance, unitPriceHalalas: 17525 },
      audio: { ...settings.services.audio, unitPriceHalalas: 2250 },
      fragrance: { ...settings.services.fragrance, unitPriceHalalas: 1000 },
    },
  };
}

function callerFor(overrides: Partial<NonNullable<TrpcContext["user"]>>) {
  return mawasimRouter.createCaller({
    user: {
      id: 42,
      name: "الشيخ أحمد",
      email: "imam@mosque.sa",
      phone: "0551234567",
      role: "service_requester",
      status: "active",
      requesterType: "imam",
      deletedAt: null,
      ...overrides,
    },
    req: {},
    res: {},
  } as TrpcContext);
}

const baseSubmission = {
  seasonId: 10,
  mosqueId: 201,
  snapshot: { city: "المدينة", district: "العوالي", address: "الشارع العام", worshippers: 50, men: null, women: null },
  requested: { water: 15 },
  pledge: true as const,
};

describe("Mawasim requester portal & submit server enforcement", () => {
  beforeEach(() => {
    const season = { id: 10, hijriYear: 1448, title: "رمضان 1448", isOpen: true, settings: buildSettings() };
    state.seasons = [season];
    state.allRequests = [
      {
        id: 1,
        seasonId: 10,
        mosqueId: 201,
        mosqueName: "مسجد النور",
        requested: { water: 10 },
        approved: null,
        status: "submitted",
        reviewNote: null,
        createdAt: new Date("2026-03-01T00:00:00Z"),
        seasonTitle: "رمضان 1448",
        hijriYear: 1448,
      },
    ];
    state.grants = [];
    state.eligibleMosques = [
      { id: 201, name: "مسجد النور", city: "المدينة", district: "العوالي", address: "الشارع العام" },
    ];
    state.previousSnapshots = [];
    state.usageRows = [];
    state.submitMosque = {
      id: 201,
      name: "مسجد النور",
      city: "المدينة",
      district: "العوالي",
      address: "الشارع العام",
      capacity: 50,
      area: null,
      hasPrayerHall: false,
      registeredBy: 42,
      imamEmail: "imam@mosque.sa",
      imamPhone: "0551234567",
    };
    state.submitGrants = [];
    state.candidateUsers = [];
    state.allowAdmin = false;
    state.grantedPermissions = null;
    state.lockedRequestRow = null;
    state.requesterActiveRequests = [];
    state.mawasimExceptions = [];
    state.insertedValues = [];
    state.insertedByTable = [];
    state.insertedExceptions = [];
    state.updatedMosques = [];
    state.updatedExceptions = [];
  });

  it("blocks non-requesters from calling portal and returns sanitized season limits + linked mosques for service_requester", async () => {
    const staffApi = callerFor({ id: 1, role: "projects_office" });
    await expect(staffApi.portal()).rejects.toMatchObject({ code: "FORBIDDEN" });

    const reqApi = callerFor({});
    const data = await reqApi.portal();
    expect(data.hasOpenSeason).toBe(true);
    expect(data.eligible).toHaveLength(1);
    expect(data.eligible[0].name).toBe("مسجد النور");
    expect((data.season?.settings.services.water as any).budgetHalalas).toBeUndefined();
    expect(data.season?.settings.services.water).toEqual({ enabled: true, perMosqueLimit: 100 });
    expect(data.requestableServices).toEqual(["carpet", "water"]);
    expect(data).not.toHaveProperty("capacity");
    expect(data.allRequests).toHaveLength(1);
  });

  it("keeps seasonal stock server-only, rejects exhausted services and retains demand collection", async () => {
    const reqApi = callerFor({});
    const reserved = { water: 500 };
    state.usageRows = [{ status: "approved", requested: reserved, approved: reserved, execution: null }];

    await expect(reqApi.portal()).resolves.toMatchObject({ requestableServices: ["carpet"] });
    await expect(reqApi.submit({ ...baseSubmission, requested: { water: 1 } })).rejects.toMatchObject({
      code: "BAD_REQUEST", message: "خدمة سقيا الماء غير متاحة للتقديم حاليًا.",
    });
    expect(state.insertedValues).toHaveLength(0);

    state.usageRows = [];
    // The beneficiary records actual demand. Approval still checks reservation capacity.
    await expect(reqApi.submit({ ...baseSubmission, requested: { water: 501 } })).resolves.toEqual({ id: 700 });
    expect(state.insertedValues[0].requested).toEqual({ water: 501 });
  });

  it("forbids submitting for another person's ungranted mosque", async () => {
    state.submitMosque = {
      id: 999,
      name: "مسجد الغير",
      registeredBy: 999,
      imamEmail: "other@mosque.sa",
      imamPhone: "0599999999",
    };
    state.submitGrants = [];

    const reqApi = callerFor({});
    await expect(reqApi.submit({ ...baseSubmission, mosqueId: 999 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.insertedValues).toHaveLength(0);
  });

  it("allows linked imam/muezzin or granted requester to submit and binds applicantId to ctx.user.id", async () => {
    const reqApi = callerFor({ id: 42, requesterType: "muezzin" });
    const created = await reqApi.submit(baseSubmission);
    expect(created).toEqual({ id: 700 });
    expect(state.insertedValues).toHaveLength(1);
    expect(state.insertedValues[0]).toMatchObject({
      seasonId: 10,
      mosqueId: 201,
      applicantId: 42,
      submittedBy: 42,
      mosqueName: "مسجد النور",
    });

    // Granted 'other' requester for unowned mosque
    state.submitMosque = {
      id: 305,
      name: "مسجد الرحمة",
      registeredBy: 888,
      imamEmail: "other@mosque.sa",
      imamPhone: "0599999999",
    };
    state.submitGrants = [{ id: 55 }];
    const grantedApi = callerFor({ id: 77, requesterType: "other" });
    await grantedApi.submit({ ...baseSubmission, mosqueId: 305 });
    expect(state.insertedValues[1]).toMatchObject({
      mosqueId: 305,
      applicantId: 77,
      submittedBy: 77,
    });
  });

  it("links admin-created seasonal requests to the selected mosque's service_requester while preserving submittedBy", async () => {
    state.allowAdmin = true;
    state.submitMosque = {
      id: 201,
      name: "مسجد النور",
      registeredBy: 99,
      imamName: "الشيخ صالح",
      imamEmail: "imam201@mosque.sa",
      imamPhone: "0557778888",
    };
    state.candidateUsers = [
      { id: 99, name: "متبرع مسجل", email: "donor@example.com", phone: "0501111111", requesterType: "donor" },
      { id: 42, name: "الإمام صالح", email: "imam201@mosque.sa", phone: "0557778888", requesterType: "imam" },
    ];

    const adminApi = callerFor({
      id: 1,
      name: "مدير النظام",
      email: "admin@tamam.sa",
      phone: "0500000001",
      role: "super_admin",
      requesterType: null,
    });
    const created = await adminApi.submit(baseSubmission);
    expect(created).toEqual({ id: 700 });
    expect(state.insertedValues).toHaveLength(1);
    expect(state.insertedValues[0]).toMatchObject({
      mosqueId: 201,
      applicantId: 42,
      submittedBy: 1,
      contact: {
        name: "الإمام صالح",
        phone: "0557778888",
        email: "imam201@mosque.sa",
      },
    });
  });

  it("handles admin submission gracefully when the selected mosque has no linked requester account yet", async () => {
    state.allowAdmin = true;
    state.submitMosque = {
      id: 404,
      name: "مسجد قيد الربط",
      registeredBy: 1,
      imamName: "إمام المسجد",
      imamEmail: null,
      imamPhone: "0553334444",
    };
    state.candidateUsers = [];

    const adminApi = callerFor({
      id: 1,
      name: "مدير النظام",
      email: "admin@tamam.sa",
      phone: "0500000001",
      role: "super_admin",
      requesterType: null,
    });
    const created = await adminApi.submit({ ...baseSubmission, mosqueId: 404 });
    expect(created).toEqual({ id: 700 });
    expect(state.insertedValues[0]).toMatchObject({
      mosqueId: 404,
      applicantId: null,
      submittedBy: 1,
      contact: {
        name: "إمام المسجد",
        phone: "0553334444",
      },
    });
  });

  it("includes resolved linkedRequester metadata in searchMosques for staff", async () => {
    state.allowAdmin = true;
    state.eligibleMosques = [
      { id: 201, name: "مسجد النور", city: "المدينة", district: "العوالي", address: "الشارع", capacity: 100, registeredBy: 42, imamEmail: null, imamPhone: null },
      { id: 202, name: "مسجد بلا حساب", city: "المدينة", district: "الحرة", address: "شارع 2", capacity: 80, registeredBy: 1, imamEmail: null, imamPhone: null },
    ];
    state.candidateUsers = [
      { id: 42, name: "الشيخ أحمد", email: "imam@mosque.sa", phone: "0551234567", requesterType: "imam" },
    ];

    const adminApi = callerFor({ id: 1, role: "super_admin" });
    const rows = await adminApi.searchMosques();
    expect(rows).toHaveLength(2);
    expect(rows[0].linkedRequester).toMatchObject({ id: 42, name: "الشيخ أحمد" });
    expect(rows[1].linkedRequester).toBeNull();
  });

  it("syncs edited mosque details back to the mosque master record on seasonal submission", async () => {
    const reqApi = callerFor({ id: 42, requesterType: "imam" });
    await reqApi.submit({
      ...baseSubmission,
      snapshot: {
        city: "أبها",
        district: "المنسك",
        address: "شارع الملك عبدالعزيز",
        worshippers: 320,
        men: null,
        women: null,
      },
    });
    expect(state.updatedMosques).toHaveLength(1);
    expect(state.updatedMosques[0]).toMatchObject({
      table: mosques,
      vals: {
        city: "أبها",
        district: "المنسك",
        address: "شارع الملك عبدالعزيز",
        capacity: 320,
      },
    });
  });

  it("allows submitting quantities exceeding mosque ceiling to record actual need", async () => {
    const reqApi = callerFor({ id: 42, requesterType: "imam" });
    // Season perMosqueLimit for water is 100; requester submits 250 cartons.
    const created = await reqApi.submit({
      ...baseSubmission,
      requested: { water: 250 },
    });
    expect(created).toEqual({ id: 700 });
    expect(state.insertedValues[0]).toMatchObject({
      mosqueId: 201,
      requested: { water: 250 },
    });
  });

  it("allows submitting carpet cleaning request without attached photos", async () => {
    const reqApi = callerFor({ id: 42, requesterType: "imam" });
    const created = await reqApi.submit({
      seasonId: 10,
      mosqueId: 201,
      snapshot: {
        city: "المدينة",
        district: "العوالي",
        address: "الشارع العام",
        worshippers: 50,
        men: { lengthCm: 1000, widthCm: 500 },
        women: null,
      },
      requested: { carpet: 5000 },
      pledge: true,
    });
    expect(created).toEqual({ id: 700 });
    expect(state.insertedValues[0]).toMatchObject({
      requested: { carpet: 5000 },
      menPhoto: null,
      womenPhoto: null,
    });
  });

  it("syncs only modified mosque fields and recalculates area even when mosque.area was already set", async () => {
    state.submitMosque = {
      id: 201,
      name: "مسجد النور",
      city: "المدينة",
      district: "العوالي",
      address: "الشارع العام",
      capacity: 50,
      area: "500.00",
      hasPrayerHall: false,
      menLengthCm: 2500,
      menWidthCm: 2000,
      womenLengthCm: null,
      womenWidthCm: null,
      registeredBy: 42,
      imamEmail: "imam@mosque.sa",
      imamPhone: "0551234567",
    };

    const reqApi = callerFor({ id: 42, requesterType: "imam" });
    await reqApi.submit({
      seasonId: 10,
      mosqueId: 201,
      snapshot: {
        city: "المدينة",
        district: "حي النخيل",
        address: "الشارع العام",
        worshippers: 50,
        men: { lengthCm: 5000, widthCm: 6000 },
        women: { lengthCm: 5000, widthCm: 5000 },
      },
      requested: { carpet: 550000 },
      pledge: true,
    });

    expect(state.updatedMosques).toHaveLength(1);
    expect(state.updatedMosques[0].vals).toEqual({
      district: "حي النخيل",
      menLengthCm: 5000,
      menWidthCm: 6000,
      area: "3000.00",
      hasPrayerHall: true,
      womenLengthCm: 5000,
      womenWidthCm: 5000,
    });

    // Re-submitting identical data triggers zero mosque column updates
    state.updatedMosques = [];
    state.submitMosque = {
      ...state.submitMosque,
      district: "حي النخيل",
      menLengthCm: 5000,
      menWidthCm: 6000,
      area: "3000.00",
      hasPrayerHall: true,
      womenLengthCm: 5000,
      womenWidthCm: 5000,
    };

    await reqApi.submit({
      seasonId: 10,
      mosqueId: 201,
      snapshot: {
        city: "المدينة",
        district: "حي النخيل",
        address: "الشارع العام",
        worshippers: 50,
        men: { lengthCm: 5000, widthCm: 6000 },
        women: { lengthCm: 5000, widthCm: 5000 },
      },
      requested: { carpet: 550000 },
      pledge: true,
    });

    expect(state.updatedMosques).toHaveLength(0);
  });

  it("blocks a second active Mawasim request unless an isolated Mawasim exception is submitted and approved", async () => {
    const activeReq = {
      id: 88,
      status: "submitted",
      createdAt: new Date("2026-03-01T10:00:00Z"),
      mosqueName: "مسجد النور",
    };
    state.requesterActiveRequests = [activeReq];
    state.mawasimExceptions = [];

    const reqApi = callerFor({ id: 42, requesterType: "imam" });

    // Blocked when active Mawasim request exists without an approved Mawasim exception
    await expect(reqApi.submit(baseSubmission)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });

    // Submitting Mawasim exception stores into mawasim_exceptions linked to activeRequestId
    await expect(
      reqApi.submitException({
        reason: "نحتاج طلباً موسمياً إضافياً بسبب زيادة عدد المصلين",
        attachment: null,
      }),
    ).resolves.toEqual({ success: true });
    expect(state.insertedExceptions).toHaveLength(1);
    expect(state.insertedExceptions[0]).toMatchObject({
      userId: 42,
      activeRequestId: 88,
      status: "pending",
    });

    // Duplicate exception while pending is rejected
    state.mawasimExceptions = [
      {
        id: 15,
        userId: 42,
        activeRequestId: 88,
        consumedByRequestId: null,
        status: "pending",
        reason: "مبرر إضافي",
        createdAt: new Date("2026-03-01T11:00:00Z"),
      },
    ];
    await expect(
      reqApi.submitException({ reason: "محاولة أخرى أثناء المراجعة", attachment: null }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Admin reviews and approves Mawasim exception via mawasim.reviewException
    const adminApi = callerFor({ id: 1, role: "super_admin", requesterType: null });
    await expect(adminApi.reviewException({ id: 15, status: "approved" })).resolves.toEqual({ success: true });
    expect(state.updatedExceptions[0]).toMatchObject({ status: "approved", reviewedBy: 1 });

    // Approved unconsumed Mawasim exception unlocks the second submission and gets consumed atomically
    state.mawasimExceptions = [
      {
        ...state.mawasimExceptions[0],
        status: "approved",
      },
    ];
    const secondCreated = await reqApi.submit(baseSubmission);
    expect(secondCreated).toEqual({ id: 700 });
    expect(state.updatedExceptions).toContainEqual({ consumedByRequestId: 700 });
  });

  it("summarizes Mawasim requests by governorate and city and filters/paginates staff queries", async () => {
    const { filterAndSortSeasonalRequests, summarizeSeasonalByGovernorateCity } = await import("../shared/mawasim");
    const sampleRows = [
      { id: 1, mosqueName: "جامع الفاروق", governorate: "منطقة عسير", mosqueCity: "أبها", status: "submitted", snapshot: { city: "أبها", district: "النصب" } },
      { id: 2, mosqueName: "مسجد النور", governorate: "منطقة عسير", mosqueCity: "أبها", status: "approved", snapshot: { city: "أبها", district: "السلامة" } },
      { id: 3, mosqueName: "مسجد الخير", governorate: "منطقة عسير", mosqueCity: "كمكم", status: "submitted", snapshot: { city: "كمكم", district: "منمن" } },
    ];
    expect(summarizeSeasonalByGovernorateCity(sampleRows)).toEqual([
      { name: "منطقة عسير · أبها", value: 2 },
      { name: "منطقة عسير · كمكم", value: 1 },
    ]);
    expect(
      filterAndSortSeasonalRequests(sampleRows, {
        statusFilter: "submitted",
        governorateFilter: "منطقة عسير",
        cityFilter: "أبها",
        searchQuery: "الفاروق",
        sortBy: "newest",
      }).map(r => r.id),
    ).toEqual([1]);

    const richRows = [
      {
        id: 12,
        mosqueName: "جامع الأنصار بالمصلّى",
        linkedMosqueName: "جامع الأنصار الكبير",
        specialRequest: "تنظيف مصلى العيد",
        governorate: "منطقة المدينة المنورة",
        mosqueCity: "المدينة المنورة",
        status: "submitted",
        snapshot: { city: "المدينة المنورة", district: "العوالي", address: "طريق الملك فهد" },
      },
      {
        id: 24,
        mosqueName: "طلب تجريبي _7",
        linkedMosqueName: "مسجد النور",
        specialRequest: "طلب تجهيز موسم رمضان",
        governorate: "منطقة عسير",
        mosqueCity: "أبها",
        status: "approved",
        snapshot: { city: "أبها", district: "المَنسك", address: "حي النزهة" },
      },
    ];
    const baseOpts = { statusFilter: "all" as const, governorateFilter: "all", cityFilter: "all", sortBy: "newest" as const };
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "  الانصار   بالمصلي  " }).map(r => r.id)).toEqual([12]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "المدينه المنوره" }).map(r => r.id)).toEqual([12]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "تنظيف العيد" }).map(r => r.id)).toEqual([12]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "طلب تجريبي _7" }).map(r => r.id)).toEqual([24]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "مسجد النور ابها" }).map(r => r.id)).toEqual([24]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "منطقة عسير" }).map(r => r.id)).toEqual([24]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "#١٢" }).map(r => r.id)).toEqual([12]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "٢٤" }).map(r => r.id)).toEqual([24]);
    // Search does not match district or address outside the 5 allowed fields
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "العوالي" })).toEqual([]);
    expect(filterAndSortSeasonalRequests(richRows, { ...baseOpts, searchQuery: "كلمة غير موجودة" })).toEqual([]);
  });

  it("returns company employees in mawasim.staff and saves/validates season managerId", async () => {
    state.allowAdmin = true;
    state.allRequests = [];
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "موسم رمضان 1448", managerId: 22, managerName: "سعيد الشهري", isOpen: false, settings: buildSettings() },
    ];
    state.candidateUsers = [
      { id: 25, name: "أحمد المالكي", email: "ahmad@example.com", role: "project_manager", roleNameAr: "مدير مشروع", position: "مدير تنفيذ", department: "المشاريع" },
      { id: 22, name: "سعيد الشهري", email: "saeed@example.com", role: "projects_office", roleNameAr: "مكتب المشاريع", position: null, department: null },
      { id: 99, name: "مستفيد خارجي", email: "req@example.com", role: "service_requester", roleNameAr: null, position: null, department: null },
    ];

    const adminApi = callerFor({ id: 1, role: "super_admin", requesterType: null });
    const staffResult = await adminApi.staff();
    expect(staffResult.employees.map(emp => emp.name)).toEqual(["أحمد المالكي", "سعيد الشهري"]);
    expect(staffResult.season?.managerName).toBe("سعيد الشهري");

    // Rejects selecting a service_requester (even if SQL where was bypassed in mock, role filter catches it)
    state.candidateUsers = [
      { id: 99, name: "مستفيد خارجي", email: "req@example.com", role: "service_requester" },
    ];
    await expect(
      adminApi.saveSeason({
        hijriYear: 1448,
        title: "موسم جديد",
        managerId: 99,
        isOpen: false,
        settings: buildSettings(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Accepts a company employee as managerId
    state.candidateUsers = [
      { id: 25, name: "أحمد المالكي", email: "ahmad@example.com", role: "project_manager" },
    ];
    const unpriced = buildSettings();
    unpriced.services.audio.unitPriceHalalas = 0;
    await expect(adminApi.saveSeason({ hijriYear: 1449, title: "موسم 1449", isOpen: false, settings: unpriced }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("ضبط الصوتيات") });
    const created = await adminApi.saveSeason({
      hijriYear: 1449,
      title: "موسم 1449",
      managerId: 25,
      isOpen: false,
      settings: buildSettings(),
    });
    expect(created).toEqual({ id: 700 });
    expect(state.insertedValues.at(-1)).toMatchObject({
      title: "موسم 1449",
      managerId: 25,
    });
  });

  it("hides exhausted seasons only for registration and keeps them selectable on the staff dashboard", async () => {
    state.grantedPermissions = ["mawasim.view"];
    const api = callerFor({ role: "super_admin", requesterType: null });
    const [base] = state.seasons;
    state.seasons = [
      { ...base, id: 12, title: "موسم ممتلئ" },
      { ...base, id: 11, title: "موسم فيه خدمة متاحة" },
      { ...base, id: 10, title: "موسم فيه طلب قيد المراجعة" },
      { ...base, id: 9, title: "مسودة موسم", isOpen: false, settings: defaultSeasonalSettings() },
    ];
    const water = { water: 500 };
    const all = { water: 500, carpet: 100_000 };
    state.usageRows = [
      { seasonId: 12, status: "approved", requested: all, approved: all, execution: null },
      { seasonId: 11, status: "approved", requested: water, approved: water, execution: null },
      { seasonId: 10, status: "submitted", requested: all, approved: null, execution: null },
    ];

    const dashboard = await api.staff();
    expect(dashboard.seasons.map(season => season.id)).toEqual([12, 11, 10, 9]);
    expect((await api.staff({ seasonId: 12 })).season?.id).toBe(12);

    const registration = await api.staff({ hideExhaustedSeasons: true });
    expect(registration.seasons.map(season => season.id)).toEqual([11, 10, 9]);
    expect(registration.season?.id).toBe(11);

    const exhaustedLink = await api.staff({ seasonId: 12, hideExhaustedSeasons: true });
    expect(exhaustedLink.season?.id).toBe(11);

    state.seasons = [state.seasons[0]];
    const empty = await api.staff({ seasonId: 12, hideExhaustedSeasons: true });
    expect(empty).toMatchObject({ seasons: [], season: null, requests: [] });
  });

  it("restricts mawasim.view_assigned to seasons assigned to the user as manager", async () => {
    state.allRequests = [];
    state.candidateUsers = [];
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "موسم المسند لي", managerId: 25, managerName: "أحمد", isOpen: true, settings: buildSettings() },
      { id: 11, hijriYear: 1449, title: "موسم مدير آخر", managerId: 30, managerName: "سعيد", isOpen: true, settings: buildSettings() },
    ];

    try {
      const managerCaller = callerFor({ id: 25, role: "project_manager", requesterType: null });

      // Only mawasim.view_assigned + mawasim.manage (no mawasim.view)
      state.grantedPermissions = ["mawasim.view_assigned", "mawasim.manage"];
      const assignedView = await managerCaller.staff();
      expect(assignedView.seasons.map(s => s.id)).toEqual([10]);
      expect(assignedView.season?.id).toBe(10);

      // Explicitly querying another manager's season returns null without leaking data
      const otherSeasonAttempt = await managerCaller.staff({ seasonId: 11 });
      expect(otherSeasonAttempt.seasons.map(s => s.id)).toEqual([10]);
      expect(otherSeasonAttempt.season).toBeNull();

      // Editing another manager's season is forbidden even with mawasim.manage
      state.seasons = [
        { id: 11, hijriYear: 1449, title: "موسم مدير آخر", managerId: 30, managerName: "سعيد", isOpen: false, settings: buildSettings() },
      ];
      await expect(
        managerCaller.saveSeason({ id: 11, hijriYear: 1449, title: "تعديل غير مصرح", isOpen: false, settings: buildSettings() }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      // mawasim.view shows all seasons
      state.seasons = [
        { id: 10, hijriYear: 1448, title: "موسم المسند لي", managerId: 25, managerName: "أحمد", isOpen: true, settings: buildSettings() },
        { id: 11, hijriYear: 1449, title: "موسم مدير آخر", managerId: 30, managerName: "سعيد", isOpen: true, settings: buildSettings() },
      ];
      state.grantedPermissions = ["mawasim.view"];
      const allView = await managerCaller.staff();
      expect(allView.seasons.map(s => s.id)).toEqual([10, 11]);
    } finally {
      state.grantedPermissions = null;
    }
  });

  it("enriches exportRequests with registered service requester full details and title when linked by mosque", async () => {
    state.allowAdmin = true;
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "رمضان 1448", managerId: null, managerName: null, isOpen: true, settings: buildSettings() },
    ];
    state.allRequests = [
      {
        id: 77,
        seasonId: 10,
        mosqueId: 201,
        mosqueName: "مسجد النور",
        requested: { water: 10 },
        approved: null,
        execution: null,
        status: "submitted",
        snapshot: { city: "المدينة", district: "العوالي", address: "الشارع العام", worshippers: 50, men: null, women: null },
        contact: { name: "جهة التواصل", phone: "0550000000" },
        applicantName: null,
        applicantPhone: null,
        applicantEmail: null,
        applicantNationalId: null,
        applicantCity: null,
        applicantRequesterType: null,
        governorate: "منطقة المدينة",
        mosqueCity: "المدينة",
        imamName: "إمام المسجد",
        imamPhone: "0551234567",
        imamEmail: "imam@mosque.sa",
        mosqueRegisteredBy: 42,
        hasPhotos: false,
      },
    ];
    state.candidateUsers = [
      {
        id: 42,
        name: "محمد السالم",
        email: "imam@mosque.sa",
        phone: "0551234567",
        nationalId: "1098765432",
        city: "المدينة المنورة",
        requesterType: "imam",
      },
    ];

    const adminApi = callerFor({ id: 1, role: "super_admin", requesterType: null });
    const exported = await adminApi.exportRequests({ seasonId: 10 });
    expect(exported).toHaveLength(1);
    expect(exported[0]).toMatchObject({
      applicantName: "محمد السالم",
      applicantPhone: "0551234567",
      applicantEmail: "imam@mosque.sa",
      applicantNationalId: "1098765432",
      applicantCity: "المدينة المنورة",
      applicantRequesterType: "imam",
    });
  });

  it("supports partial approval without mandatory date, split work orders with time slots, closure report, and disbursement order", async () => {
    notifMocks.createNotification.mockClear();
    notifMocks.notifyDisbursementOrderCreation.mockClear();
    state.allowAdmin = true;
    const settings = buildSettings();
    settings.services.fragrance = { enabled: true, budgetHalalas: 500_000, unitPriceHalalas: 50_000, perMosqueLimit: 1, capacity: 20 };
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "رمضان 1448", managerId: 1, isOpen: true, settings },
    ];
    state.usageRows = [];
    state.candidateUsers = [
      { id: 25, name: "تركي الشريف", role: "project_manager" },
    ];
    state.lockedRequestRow = {
      id: 90,
      seasonId: 10,
      mosqueId: 201,
      mosqueName: "جامع عثمان بن عفان",
      applicantId: 42,
      status: "submitted",
      scheduledFor: null,
      assignedTo: null,
      requested: { carpet: 30_000, fragrance: 1 },
      approved: null,
      serviceApprovals: null,
      workOrders: null,
      execution: null,
      extraServices: null,
      specialRequest: null,
      snapshot: {
        city: "المدينة",
        district: "العوالي",
        address: "الشارع العام",
        worshippers: 50,
        men: { lengthCm: 1500, widthCm: 2000 },
        women: null,
      },
    };

    try {
      const adminApi = callerFor({ id: 1, role: "super_admin", requesterType: null });

      // 1) الاعتماد الجزئي لغسيل الفرش فقط بدون تاريخ تنفيذ إلزامي (مع تأجيل التعطير)
      await expect(
        adminApi.review({ seasonId: 10, requestId: 90, approved: { carpet: 30_000 }, note: "اعتماد الغسيل وتأجيل التعطير" }),
      ).resolves.toMatchObject({ status: "approved", approved: { carpet: 30_000 } });

      const firstApprovalUpdate = state.updatedMosques.at(-1)?.vals;
      expect(firstApprovalUpdate).toMatchObject({
        status: "approved",
        approved: { carpet: 30_000 },
        scheduledFor: null,
        reviewedBy: 1,
      });
      expect(firstApprovalUpdate.serviceApprovals.services.carpet.status).toBe("approved");
      expect(firstApprovalUpdate.serviceApprovals.services.fragrance.status).toBe("pending");

      // تحديث السجل المؤقت بالحالة بعد الاعتماد الأول
      state.lockedRequestRow = {
        ...state.lockedRequestRow,
        ...firstApprovalUpdate,
      };

      // 2) لاحقاً عند وصول الدعم: اعتماد الخدمة المؤجلة (تعطير المسجد) على نفس الطلب
      await expect(
        adminApi.review({ seasonId: 10, requestId: 90, approved: { fragrance: 1 }, note: "اعتماد التعطير بعد وصول الدعم" }),
      ).resolves.toMatchObject({ status: "approved", approved: { carpet: 30_000, fragrance: 1 } });

      const secondApprovalUpdate = state.updatedMosques.at(-1)?.vals;
      expect(secondApprovalUpdate.approved).toEqual({ carpet: 30_000, fragrance: 1 });
      expect(secondApprovalUpdate.serviceApprovals.services.carpet.status).toBe("approved");
      expect(secondApprovalUpdate.serviceApprovals.services.fragrance.status).toBe("approved");

      state.lockedRequestRow = {
        ...state.lockedRequestRow,
        ...secondApprovalUpdate,
      };

      // 3) إنشاء أمر عمل مفكّك لخدمة الغسيل فقط مع فترة زمنية وإشعار الإمام
      const wo1Res = await adminApi.createWorkOrder({
        seasonId: 10,
        requestId: 90,
        services: ["carpet"],
        extraServiceIds: [],
        scheduledFor: "2026-04-20",
        timeSlot: "morning_early",
        assignedTo: 25,
        contractorName: "شركة النظافة الحديثة",
        notes: "التنسيق مع الإمام قبل الحضور",
      });
      expect(wo1Res.workOrder.orderNumber).toBe("WO-90-01");
      expect(wo1Res.workOrder.services).toEqual(["carpet"]);
      expect(wo1Res.workOrder.timeSlot).toBe("morning_early");
      expect(notifMocks.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 42,
          triggerId: "beneficiary_mawasim_request_scheduled",
          relatedId: 90,
        }),
      );

      state.lockedRequestRow = {
        ...state.lockedRequestRow,
        workOrders: wo1Res.workOrders,
        status: "scheduled",
        scheduledFor: "2026-04-20",
      };

      // 4) رفع تقرير الإغلاق الفعلي مع تجاوز للكمية المعتمدة (315 م² بدلاً من 300 م²) للتحقق من تسجيل التجاوز وتنبيه الإدارة
      notifMocks.createNotification.mockClear();
      const closeRes = await adminApi.closeWorkOrder({
        seasonId: 10,
        requestId: 90,
        workOrderId: wo1Res.workOrder.id,
        closedAt: "2026-04-21",
        items: [
          {
            id: "std_carpet",
            kind: "standard",
            service: "carpet",
            label: "غسيل الفرش",
            unit: "م²",
            approvedQuantity: 300,
            actualQuantity: 315,
            delivered: true,
            defaultUnitPriceSar: 5,
            unitPriceSar: 5,
            actualAmountSar: 1575,
            notes: "",
          },
        ],
        notes: "تم الغسيل بحضور الإمام وبمساحة فعلية أكبر من المسجلة",
      });
      expect(closeRes.workOrder.status).toBe("completed");
      expect(closeRes.workOrder.closure?.totalAmountSar).toBe(1575);
      expect(closeRes.workOrder.closure?.hasQuantityOverrun).toBe(true);
      expect(closeRes.workOrder.closure?.items[0]?.exceededApproved).toBe(true);
      expect(closeRes.workOrder.closure?.items[0]?.excessQuantity).toBe(15);
      expect(closeRes.execution.performed.carpet).toBe(31_500);
      expect(notifMocks.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "warning",
          title: "تنبيه تجاوز كمية في تقرير إغلاق برنامج مواسم",
          relatedId: 90,
        }),
      );
      // الطلب لم يُغلق بالكامل بعد لأن التعطير لم يُغلق بعد
      expect(closeRes.status).toBe("approved");

      state.lockedRequestRow = {
        ...state.lockedRequestRow,
        workOrders: closeRes.workOrders,
        execution: closeRes.execution,
        status: closeRes.status,
      };

      // 5) إصدار أمر صرف مالي من تقرير الإغلاق
      const source = {
        seasonId: 10,
        requestId: 90,
        workOrderId: wo1Res.workOrder.id,
      };
      state.paymentSuppliers = [{ id: 7, name: "شركة النظافة الحديثة", bankName: "مصرف الراجحي", iban: "SA4420000001234567890123" }];
      const secondOrder = { ...closeRes.workOrder, id: "other-work-order", orderNumber: "WO-91-01", closure: {
        ...closeRes.workOrder.closure!, totalAmountSar: 500,
        items: [{ ...closeRes.workOrder.closure!.items[0], actualQuantity: 100, actualAmountSar: 500 }],
      } };
      state.paymentRequests = [state.lockedRequestRow, { id: 91, mosqueName: "مسجد آخر", workOrders: [secondOrder], extraServices: null }];
      const batch = { seasonId: 10, supplierId: 7, service: "carpet" as const };
      const orderInput = {
        ...batch,
        entries: [{ requestId: 90, workOrderId: source.workOrderId }, { requestId: 91, workOrderId: secondOrder.id }],
        expectedTotalHalalas: 207_500, expectedQuantityHundredths: 41_500,
      };
      for (const permissions of [[], ["disbursement_orders.create_direct", "disbursement_orders.view"]]) {
        state.grantedPermissions = ["mawasim.view", "mawasim.approve_requests", ...permissions];
        await expect(adminApi.settlementCandidates(batch)).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(adminApi.createSettlement(orderInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      state.grantedPermissions = ["mawasim.view", "mawasim.create_disbursements"];
      await expect(adminApi.disbursementDraft(source)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await adminApi.settlementCandidates(batch)).toMatchObject([
        { requestId: 90, quantityHundredths: 31_500, amountHalalas: 157_500 },
        { requestId: 91, quantityHundredths: 10_000, amountHalalas: 50_000 },
      ]);
      await expect(adminApi.createSettlement({ ...orderInput, expectedTotalHalalas: 1 }))
        .rejects.toMatchObject({ code: "BAD_REQUEST" });
      const disbRes = await adminApi.createSettlement(orderInput);
      expect(disbRes.amount).toBe(2075);
      expect(disbRes.orderNumber).toMatch(/^DO-\d{4}-0001$/);
      expect(state.insertedByTable.some(entry => entry.table === disbursementRequests)).toBe(true);
      const orderRows = state.insertedByTable.filter(entry => entry.table === disbursementOrders);
      expect(orderRows).toHaveLength(1);
      expect(orderRows[0].vals.sourceType).toBe("mawasim");
      expect(JSON.parse(orderRows[0].vals.itemsJson)).toMatchObject([{ quantity: 415, totalPrice: 2075 }]);
      expect(notifMocks.notifyDisbursementOrderCreation).toHaveBeenCalledTimes(1);

      const updated = state.updatedMosques.slice(-2);
      state.paymentRequests = state.paymentRequests.map((request, index) => ({ ...request, workOrders: updated[index].vals.workOrders }));
      expect(state.paymentRequests.every(request => request.workOrders[0].closure.batchSettlements.carpet.orderId === disbRes.id)).toBe(true);
      state.paymentRequests[0].workOrders[0].closure.items.push({
        id: "audio", kind: "standard", service: "audio", label: "الصوتيات", unit: "مسجد", actualQuantity: 1, actualAmountSar: 200, unitPriceSar: 200,
      });
      state.paymentOrders = [{ id: disbRes.id, orderNumber: disbRes.orderNumber, status: "pending" }];
      const candidateStatuses = () => adminApi.settlementCandidates(batch);
      const audioFilter = { seasonId: 10, services: ["audio" as const] };
      const candidateStatus = (selectable: boolean, pending: boolean, status: string) => ({ selectable, pending,
        linkedPayments: [{ id: disbRes.id, orderNumber: disbRes.orderNumber, status }] });
      await expect(candidateStatuses()).resolves.toMatchObject([candidateStatus(false, true, "pending"), candidateStatus(false, true, "pending")]);
      await expect(adminApi.settlementCandidates(audioFilter)).resolves.toMatchObject([candidateStatus(false, true, "pending")]);
      await expect(adminApi.createSettlement(orderInput)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("قيد الإجراء") });

      state.paymentOrders[0].status = "executed";
      await expect(candidateStatuses()).resolves.toEqual([]);
      await expect(adminApi.settlementCandidates(audioFilter)).resolves.toMatchObject([candidateStatus(true, false, "executed")]);
      await expect(adminApi.createSettlement(orderInput)).rejects.toMatchObject({ code: "BAD_REQUEST" });

      state.paymentOrders[0] = { ...state.paymentOrders[0], status: "rejected", cancellationConfirmedAt: new Date() };
      await expect(candidateStatuses()).resolves.toMatchObject([candidateStatus(true, false, "cancelled"), candidateStatus(true, false, "cancelled")]);
      await expect(adminApi.createSettlement(orderInput)).resolves.toMatchObject({ amount: 2075 });
    } finally {
      state.grantedPermissions = null;
      state.lockedRequestRow = null;
      state.paymentRequests = null;
      state.paymentSuppliers = [];
      state.paymentOrders = [];
    }
  });

  it("tracks purchased water, rejects an overdraft, and excludes prepaid reports from payout batches", async () => {
    state.allowAdmin = true;
    state.seasons = [{ id: 10, title: "رمضان", managerId: 1, settings: buildSettings() }];
    state.paymentSuppliers = [{ id: 7, name: "مورد السقيا", bankName: "المصرف", iban: "SA4420000001234567890123" }];
    state.waterPurchases = [];
    const admin = callerFor({ id: 1, role: "super_admin", requesterType: null });
    const waterPurchase = { seasonId: 10, supplierId: 7, quantity: 10_000, reference: "INV-10", submissionId: "f207e764-7f4d-43be-ab2b-0f170a083ad1" };
    const workOrder = {
      id: "water-order", orderNumber: "WO-101-01", services: ["water"], extraServiceIds: [], supplierId: 7,
      status: "scheduled", scheduledFor: "2026-04-21", timeSlot: "morning_early", createdAt: "2026-04-21",
    };
    const request = { id: 101, seasonId: 10, mosqueName: "مسجد السقيا", status: "scheduled", approved: { water: 9000 },
      requested: { water: 9000 }, snapshot: {}, extraServices: null, workOrders: [workOrder] };
    state.lockedRequestRow = request;
    state.paymentRequests = [request];
    const close = (requestId: number, workOrderId: string, actualQuantity: number) => admin.closeWorkOrder({ seasonId: 10,
      requestId, workOrderId,
      items: [{ kind: "standard", service: "water", id: "std_water", label: "سقيا الماء", unit: "كرتون",
        approvedQuantity: 9000, actualQuantity, delivered: true, defaultUnitPriceSar: 10, unitPriceSar: 10, actualAmountSar: 123 }],
    });
    try {
      state.grantedPermissions = ["mawasim.view", "disbursement_orders.view", "disbursement_orders.create_direct"];
      await expect(admin.addWaterPurchase(waterPurchase)).rejects.toMatchObject({ code: "FORBIDDEN" });
      state.grantedPermissions = null;
      await expect(admin.addWaterPurchase(waterPurchase)).resolves.toEqual({ success: true });
      await expect(admin.addWaterPurchase(waterPurchase)).resolves.toEqual({ success: true });
      expect(state.waterPurchases).toHaveLength(1);

      const first = await close(101, workOrder.id, 7500);
      expect(first.workOrder.closure).toMatchObject({ prepaidWater: { supplierId: 7, quantity: 7500 }, totalAmountSar: 75000 });
      const prepaidRequest = { ...request, workOrders: first.workOrders };
      const next = { ...request, id: 102, workOrders: [{ ...workOrder, id: "water-next", orderNumber: "WO-102-01" }] };
      state.lockedRequestRow = next;
      state.paymentRequests = [prepaidRequest, next];
      await expect(admin.waterBalance({ seasonId: 10, supplierId: 7 })).resolves.toMatchObject({ purchased: 10_000, used: 7500, remaining: 2500 });
      await expect(close(102, "water-next", 2501)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      const final = await close(102, "water-next", 2500);
      expect(final.workOrder.closure?.prepaidWater?.quantity).toBe(2500);
      state.paymentRequests = [prepaidRequest, { ...next, workOrders: final.workOrders }];
      await expect(admin.waterBalance({ seasonId: 10, supplierId: 7 })).resolves.toMatchObject({ purchased: 10_000, used: 10_000, remaining: 0 });
      await expect(admin.settlementCandidates({ seasonId: 10, supplierId: 7, service: "water" })).resolves.toEqual([]);
    } finally {
      state.grantedPermissions = null;
      state.lockedRequestRow = null;
      state.paymentRequests = null;
      state.paymentSuppliers = [];
      state.waterPurchases = [];
    }
  });

  it("uses season prices for extra services and rejects delivery of an unpriced service", async () => {
    state.grantedPermissions = ["mawasim.view", "mawasim.issue_closing_order", "mawasim.create_disbursements"];
    const settings = buildSettings();
    state.seasons = [{ id: 10, title: "رمضان", managerId: 1, settings }];
    const extraServices = [
      { id: "extra_maintenance", title: "صيانة إضافية", category: "maintenance", unit: "مسجد", quantity: 6, costHalalas: 0 },
      { id: "extra_carpet", title: "غسيل إضافي", category: "carpet", unit: "م²", quantity: 2, costHalalas: 80_000 },
      { id: "extra_audio", title: "صوتيات إضافية", category: "audio", unit: "مسجد", quantity: 2, costHalalas: 4_500 },
      { id: "extra_other", title: "خدمة إضافية", category: "other", unit: "عدد", quantity: 1, costHalalas: 0 },
    ];
    state.lockedRequestRow = { id: 116, seasonId: 10, status: "scheduled", mosqueName: "مسجد الخدمات", snapshot: {}, requested: {}, approved: {}, extraServices,
      workOrders: [{ id: "extra-closure", orderNumber: "WO-116-01", status: "scheduled", services: [], extraServiceIds: extraServices.map(extra => extra.id) }],
    };
    const api = callerFor({ id: 1, role: "super_admin", requesterType: null });
    const items = extraServices.map(extra => ({
      id: extra.id, kind: "extra" as const, extraServiceId: extra.id, label: extra.title, unit: extra.unit,
      approvedQuantity: extra.quantity, actualQuantity: extra.quantity, delivered: extra.category !== "other",
      unitPriceSar: 999, actualAmountSar: 1,
    }));
    const input = { seasonId: 10, requestId: 116, workOrderId: "extra-closure", items };
    try {
      settings.services.audio.unitPriceHalalas = 0;
      await expect(api.closeWorkOrder(input))
        .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("في إعدادات الموسم قبل الإغلاق") });
      settings.services.audio.unitPriceHalalas = 2250;
      await expect(api.closeWorkOrder({ ...input, items: [{ ...items[0], actualQuantity: 100_000_000 }, ...items.slice(1)] }))
        .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("يتجاوز الحد المسموح") });
      expect(state.updatedMosques).toHaveLength(0);

      const result = await api.closeWorkOrder(input);
      expect(result.workOrder.closure).toMatchObject({ totalAmountSar: 1106.5, items: [
        { defaultUnitPriceSar: 175.25, unitPriceSar: 175.25, actualAmountSar: 1051.5 },
        { defaultUnitPriceSar: 5, unitPriceSar: 5, actualAmountSar: 10 },
        { defaultUnitPriceSar: 22.5, unitPriceSar: 22.5, actualAmountSar: 45 },
        { unitPriceSar: 0, actualQuantity: 0, actualAmountSar: 0 },
      ] });
      state.paymentRequests = [{ ...state.lockedRequestRow, workOrders: result.workOrders }];
      await expect(api.settlementCandidates({ seasonId: 10, services: ["maintenance", "carpet", "audio"] }))
        .resolves.toMatchObject([{ workOrderId: input.workOrderId, selectable: true, amountHalalas: 110650 }]);
    } finally {
      state.grantedPermissions = null;
      state.lockedRequestRow = null;
      state.paymentRequests = null;
    }
  });

  it("keeps individual payment available only for the other lines on a legacy mixed work order", async () => {
    state.grantedPermissions = ["mawasim.view", "mawasim.create_disbursements"];
    state.seasons = [{ id: 10, title: "رمضان", managerId: 1, settings: buildSettings() }];
    state.lockedRequestRow = { id: 110, seasonId: 10, mosqueName: "مسجد الخدمات", extraServices: null,
      workOrders: [{ id: "legacy-mixed", orderNumber: "WO-110-01", status: "completed", services: ["carpet", "audio"],
        closure: { totalAmountSar: 650, items: [
          { id: "carpet", kind: "standard", service: "carpet", unit: "م²", label: "غسيل", actualQuantity: 100, actualAmountSar: 500 },
          { id: "audio", kind: "standard", service: "audio", unit: "مسجد", label: "صوتيات", actualQuantity: 1, actualAmountSar: 150 },
        ] },
      }],
    };
    try {
      const admin = callerFor({ id: 1, role: "super_admin", requesterType: null });
      const source = { seasonId: 10, requestId: 110, workOrderId: "legacy-mixed" };
      await expect(admin.disbursementDraft(source)).resolves.toMatchObject({ amount: 150 });
      await expect(admin.createDisbursementOrder({ ...source, expectedAmount: 150, beneficiaryName: "المقاول" })).resolves.toMatchObject({ amount: 150 });
      const closure = state.updatedMosques.at(-1)?.vals.workOrders[0].closure;
      expect(closure.directDisbursementItemIds).toEqual(["audio"]);
      expect(closure.items).toHaveLength(2);
      state.paymentSuppliers = [{ id: 7, name: "المقاول" }];
      state.paymentRequests = [{ ...state.lockedRequestRow, workOrders: state.updatedMosques.at(-1)?.vals.workOrders }];
      await expect(admin.settlementCandidates({ seasonId: 10, supplierId: 7, service: "carpet" })).resolves.toMatchObject([{ amountHalalas: 50_000 }]);
    } finally {
      state.grantedPermissions = null;
      state.lockedRequestRow = null;
      state.paymentRequests = null;
      state.paymentSuppliers = [];
    }
  });

  it("previews and settles reports from multiple services without combining their units or changing the payee", async () => {
    state.grantedPermissions = ["mawasim.view", "mawasim.create_disbursements"];
    state.seasons = [{ id: 10, title: "رمضان", managerId: 1, settings: buildSettings() }];
    state.paymentSuppliers = [{ id: 7, name: "المقاول", bankName: "المصرف", iban: "SA4420000001234567890123" }];
    const closedOrder = (id: string, service: "carpet" | "audio", quantity: number, amount: number) => ({
      id, orderNumber: id, supplierId: 7, status: "completed", services: [service],
      closure: { closedAt: "2026-04-20", totalAmountSar: amount, items: [{ id: service, kind: "standard", service,
        label: service, unit: service === "carpet" ? "م²" : "مسجد", actualQuantity: quantity, actualAmountSar: amount, unitPriceSar: amount / quantity }] },
    });
    const carpet = closedOrder("WO-111-01", "carpet", 150, 750);
    const audio = closedOrder("WO-112-01", "audio", 1, 250);
    state.paymentRequests = [
      { id: 111, mosqueName: "مسجد النور", extraServices: null, workOrders: [carpet] },
      { id: 112, mosqueName: "مسجد السلام", extraServices: null, workOrders: [audio] },
    ];
    try {
      const admin = callerFor({ id: 1, role: "super_admin", requesterType: null });
      const draft = { seasonId: 10, services: ["carpet", "audio"] as const,
        entries: [{ requestId: 111, workOrderId: carpet.id }, { requestId: 112, workOrderId: audio.id }] };
      const input = { ...draft, services: [...draft.services] };
      const candidates = await admin.settlementCandidates({ seasonId: 10, services: input.services });
      expect(candidates).toHaveLength(2);
      const preview = await admin.settlementDraft(input);
      expect(preview).toMatchObject({ supplierName: "", bank: "", ibanLastFour: "", accountName: "", totalHalalas: 100_000, quantities: { carpet: 15_000, audio: 100 },
        items: [{ quantity: 150, unit: "م²" }, { quantity: 1, unit: "مسجد" }] });
      expect(state.insertedByTable.filter(entry => entry.table === disbursementOrders)).toHaveLength(0);
      const beneficiary = { name: "المقاول", bank: "المصرف", iban: "SA4420000001234567890123", accountName: "المقاول" };
      const issue = { ...input, expectedQuantities: preview.quantities, expectedTotalHalalas: preview.totalHalalas, beneficiary,
        formDetails: { title: "دفعة مواسم", description: "غسيل الفرش والصوتيات", customProjectName: "رمضان", fundingSupport: "", date: "2026-04-20" } };
      await expect(admin.settlementCandidates({ seasonId: 10, services: input.services, entryPoint: "direct" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(admin.settlementDraft({ ...input, entryPoint: "direct" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(admin.createSettlement({ ...issue, entryPoint: "direct" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(admin.createSettlement({ ...issue, expectedQuantities: { carpet: 15_100 } }))
        .rejects.toMatchObject({ code: "BAD_REQUEST" });
      state.paymentRequests[1].workOrders[0] = { ...audio, supplierId: 8 };
      await expect(admin.createSettlement(issue))
        .rejects.toMatchObject({ code: "BAD_REQUEST" });
      state.paymentRequests[1].workOrders[0] = audio;
      await expect(admin.createSettlement({ ...issue, beneficiary: { ...beneficiary, iban: "SA0000000000000000000000" } }))
        .rejects.toMatchObject({ code: "BAD_REQUEST" });
      const order = await admin.createSettlement(issue);
      expect(order.amount).toBe(1000);
      expect(state.insertedByTable.filter(entry => entry.table === disbursementOrders)).toHaveLength(1);
      expect(state.updatedMosques.at(-2)?.vals.workOrders[0].closure.batchSettlements.carpet.orderId).toBe(order.id);
      expect(state.updatedMosques.at(-1)?.vals.workOrders[0].closure.batchSettlements.audio.orderId).toBe(order.id);

      const unassigned = { ...carpet, id: "WO-113-01", supplierId: null };
      state.paymentSuppliers = [];
      state.paymentRequests.push({ id: 113, mosqueName: "مسجد الرحمة", extraServices: null, workOrders: [unassigned] });
      const manualBeneficiary = { ...beneficiary, name: "منفذ الغسيل", accountName: "منفذ الغسيل" };
      state.grantedPermissions = ["mawasim.view", "mawasim.create_direct_disbursements"];
      const manualIssue = {
        ...issue, services: ["carpet"] as ["carpet"], entries: [{ requestId: 113, workOrderId: unassigned.id }],
        expectedQuantities: { carpet: 15_000 }, expectedTotalHalalas: 75_000, beneficiary: manualBeneficiary,
      };
      await expect(admin.createSettlement(manualIssue)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(admin.settlementDraft({ ...manualIssue, entryPoint: "direct" })).resolves.toMatchObject({ totalHalalas: 75_000 });
      const manualOrder = await admin.createSettlement({ ...manualIssue, entryPoint: "direct" });
      expect(manualOrder.amount).toBe(750);
      expect(state.updatedMosques.at(-1)?.vals.workOrders[0]).toMatchObject({
        supplierId: null, contractorName: manualBeneficiary.name,
        closure: { batchSettlements: { carpet: { orderId: manualOrder.id } } },
      });
    } finally {
      state.grantedPermissions = null;
      state.paymentRequests = null;
      state.paymentSuppliers = [];
    }
  });

  it("saves one pending order for actual and demo closures locally without notifications", async () => {
    notifMocks.notifyDisbursementOrderCreation.mockClear();
    notifMocks.createNotification.mockClear();
    notifMocks.sendEmailNotification.mockClear();
    state.grantedPermissions = ["mawasim.view", "mawasim.create_disbursements"];
    state.seasons = [{ id: 10, title: "رمضان", managerId: 1, settings: buildSettings() }];
    state.paymentSuppliers = [{ id: 7, name: "المورد المختار", bankName: null, iban: null }];
    state.paymentRequests = [{ id: 115, paymentPreview: true, mosqueName: "تجريبي · مسجد النور", extraServices: null,
      workOrders: [{ id: "demo-water", orderNumber: "WO-DEMO-115-01", status: "completed", services: ["water"], supplierId: 99,
        closure: { closedAt: "2026-04-20", totalAmountSar: 500, items: [{ id: "water", kind: "standard", service: "water",
          label: "السقيا", unit: "كرتون", actualQuantity: 50, actualAmountSar: 500, unitPriceSar: 10 }] },
      }],
    }];
    const demoRequest = state.paymentRequests[0];
    state.paymentRequests.push({ ...demoRequest, id: 116, paymentPreview: false,
      workOrders: [{ ...demoRequest.workOrders[0], id: "live-water", orderNumber: "WO-116-01", supplierId: null }],
    });
    try {
      const admin = callerFor({ id: 1, role: "super_admin", requesterType: null });
      const selection = { seasonId: 10, services: ["water" as const], entries: [
        { requestId: 115, workOrderId: "demo-water" }, { requestId: 116, workOrderId: "live-water" },
      ] };
      vi.stubEnv("NODE_ENV", "development");
      const draft = await admin.settlementDraft(selection);
      expect(draft).toMatchObject({ paymentPreview: true, supplierName: "", totalHalalas: 100_000 });
      const totals = { expectedQuantities: draft.quantities, expectedTotalHalalas: draft.totalHalalas };
      const input = {
        ...selection, ...totals,
        beneficiary: { name: "مستفيد تجريبي", bank: "المصرف", iban: "SA4420000001234567890123", accountName: "مستفيد تجريبي" },
        formDetails: { title: draft.title, description: draft.description, customProjectName: draft.seasonTitle, fundingSupport: "", date: "2026-04-20" },
      };
      vi.stubEnv("NODE_ENV", "production");
      await expect(admin.createSettlement(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(state.insertedByTable.some(entry => entry.table === disbursementOrders)).toBe(false);

      vi.stubEnv("NODE_ENV", "development");
      await expect(admin.createSettlement({ ...selection, ...totals, supplierId: 7 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      state.paymentSuppliers = [];
      const order = await admin.createSettlement(input);
      expect(order).toMatchObject({ id: 901, amount: 1000 });
      expect(state.insertedByTable.filter(entry => entry.table === disbursementOrders)).toEqual([
        { table: disbursementOrders, vals: expect.objectContaining({ sourceType: "mawasim", status: "pending", amount: "1000.00" }) },
      ]);
      for (const [index, update] of state.updatedMosques.slice(-2).entries()) {
        expect(update.vals.workOrders[0].closure.batchSettlements.water.orderId).toBe(order.id);
        state.paymentRequests[index].workOrders = update.vals.workOrders;
      }
      expect(state.paymentRequests[0].workOrders[0].supplierId).toBe(99);
      await expect(admin.createSettlement(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(notifMocks.notifyDisbursementOrderCreation).not.toHaveBeenCalled();
      expect(notifMocks.createNotification).not.toHaveBeenCalled();
      expect(notifMocks.sendEmailNotification).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      state.grantedPermissions = null;
      state.paymentRequests = null;
      state.paymentSuppliers = [];
    }
  });

  it("dispatches Mawasim beneficiary and role arrival notifications on submit and review", async () => {
    notifMocks.createNotification.mockClear();
    state.allowAdmin = true;
    state.allRequests = [];
    state.requesterActiveRequests = [];
    state.mawasimExceptions = [];
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "رمضان 1448", managerId: 25, isOpen: true, settings: buildSettings() },
    ];
    state.candidateUsers = [
      { id: 25, name: "أحمد المالكي", role: "project_manager" },
    ];

    const reqApi = callerFor({ id: 42, role: "service_requester", requesterType: "imam" });
    await reqApi.submit(baseSubmission);

    expect(notifMocks.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 42,
        triggerId: "beneficiary_mawasim_request_submitted",
        relatedType: "mawasim_request",
        relatedId: 700,
      }),
    );
    expect(notifMocks.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 25,
        triggerId: "mawasim_request_submitted",
        relatedType: "mawasim_request",
        relatedId: 700,
      }),
    );

    notifMocks.createNotification.mockClear();
    state.lockedRequestRow = {
      id: 91,
      seasonId: 10,
      mosqueId: 201,
      mosqueName: "مسجد النور",
      applicantId: 42,
      status: "submitted",
      scheduledFor: null,
      assignedTo: null,
      requested: { carpet: 12_550, water: 10, fragrance: 1 },
      approved: null,
      extraServices: [{ id: "extra-audio", category: "audio", title: "توفير مكبرات صوت", quantity: 2, unit: "جهاز", costHalalas: 500_000 }],
      specialRequest: null,
      snapshot: { city: "المدينة", district: "العوالي", address: "الشارع العام", worshippers: 50, men: { lengthCm: 1000, widthCm: 1255 }, women: null },
    };

    try {
      const adminApi = callerFor({ id: 1, role: "super_admin", requesterType: null });
      await adminApi.review({
        seasonId: 10,
        requestId: 91,
        approved: { carpet: 12_550, water: 8 },
        approvedExtraServiceIds: ["extra-audio"],
        note: "اعتماد الخدمات المحددة",
        scheduledFor: "2026-04-22",
        assignedTo: 25,
      });
      expect(notifMocks.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 42,
          triggerId: "beneficiary_mawasim_request_approved",
          relatedId: 91,
        }),
      );
      const approval = notifMocks.createNotification.mock.calls.find(([notification]) =>
        notification.triggerId === "beneficiary_mawasim_request_approved",
      )?.[0];
      const approvedServices = "غسيل الفرش: ١٢٥٫٥ م²، سقيا الماء: ٨ كرتون، توفير مكبرات صوت: ٢ جهاز";
      expect(approval?.message).toContain(approvedServices);
      expect(approval?.message).not.toContain("تعطير المسجد");
      expect(approval?.message).toContain("موعد التنفيذ المجدول 2026-04-22");
      expect(approval?.message).toContain("الملاحظات: اعتماد الخدمات المحددة");
      expect(approval?.renderTemplate?.("اعتماد طلب {رقم_الطلب} لمسجد {اسم_المسجد}.")).toBe(
        `اعتماد طلب 91 لمسجد مسجد النور.\nالخدمات المعتمدة: ${approvedServices}.`,
      );
      expect(approval?.renderTemplate?.("تم اعتماد {الخدمات_المعتمدة}.")).toBe(`تم اعتماد ${approvedServices}.`);
      expect(approval?.renderTemplate?.("تم اعتماد {الخدمات_المعتمدة}. الملاحظات: {السبب}")).toContain("الملاحظات: اعتماد الخدمات المحددة");

      notifMocks.createNotification.mockClear();
      state.lockedRequestRow = { ...state.lockedRequestRow, reviewNote: "ملاحظة سابقة" };
      await adminApi.review({ seasonId: 10, requestId: 91, approved: { water: 8 }, note: "   " });
      const approvalWithoutNotes = notifMocks.createNotification.mock.calls.find(([notification]) =>
        notification.triggerId === "beneficiary_mawasim_request_approved",
      )?.[0];
      expect(approvalWithoutNotes?.message).toContain("سقيا الماء: ٨ كرتون");
      expect(approvalWithoutNotes?.message).not.toMatch(/الملاحظات|ملاحظة سابقة/);
      expect(approvalWithoutNotes?.message).not.toContain("{السبب}");
      expect(approvalWithoutNotes?.renderTemplate?.("تم اعتماد {الخدمات_المعتمدة}. الملاحظات: {السبب}")).toBe(
        "تم اعتماد سقيا الماء: ٨ كرتون.",
      );
      expect(approvalWithoutNotes?.renderTemplate?.("تم اعتماد {الخدمات_المعتمدة}.\n{سطر_الملاحظات}\nشكرًا لكم.")).toBe(
        "تم اعتماد سقيا الماء: ٨ كرتون.\nشكرًا لكم.",
      );

      notifMocks.createNotification.mockClear();
      await adminApi.review({
        seasonId: 10,
        requestId: 91,
        approved: null,
        note: "اكتمال السعة المتاحة",
      });
      expect(notifMocks.createNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 42,
          triggerId: "beneficiary_mawasim_request_rejected",
          relatedId: 91,
          message: expect.stringContaining("اكتمال السعة المتاحة"),
        }),
      );
    } finally {
      state.lockedRequestRow = null;
    }
  });

  it("lets authorized reviewers exceed requested quantities within capacity in a closed season", async () => {
    const api = callerFor({ id: 25, role: "projects_office" });
    const other = callerFor({ id: 25, role: "project_manager" });
    const source = { seasonId: 10, requestId: 93 };
    state.seasons = [{ id: 10, managerId: 25, isOpen: false, settings: buildSettings() }];
    state.grantedPermissions = [
      "mawasim.view_assigned",
      "mawasim.approve_requests",
      "mawasim.schedule_execution",
      "mawasim.issue_closing_order",
    ];
    const request = { id: 93, seasonId: 10, status: "approved", applicantId: 42, mosqueName: "مسجد النور",
      requested: { water: 10, carpet: 12_000 }, approved: { water: 8 }, specialRequest: null,
      snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 100, men: { lengthCm: 1000, widthCm: 1200 } },
    };
    state.lockedRequestRow = request;
    await expect(other.review({ ...source, approved: { water: 600 }, note: "" })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("السعة المتاحة لا تكفي") });
    await expect(other.review({ ...source, approved: { water: 14, carpet: 12_000 }, note: "" })).resolves.toMatchObject({
      status: "approved", approved: { water: 14, carpet: 12_000 },
      serviceApprovals: { services: { water: { status: "approved" }, carpet: { status: "approved" } } },
    });
    expect(state.updatedMosques.at(-1)?.vals.approved).toEqual({ water: 14, carpet: 12_000 });
    state.lockedRequestRow = { ...request, ...state.updatedMosques.at(-1)?.vals };
    await api.review({ ...source, approved: { water: 6 }, note: "" });
    expect(state.updatedMosques.at(-1)?.vals.approved).toEqual({ water: 6, carpet: 12_000 });
    state.lockedRequestRow = { ...state.lockedRequestRow, ...state.updatedMosques.at(-1)?.vals };
    const approvedRequest = state.lockedRequestRow;
    state.candidateUsers = [{ id: 25, name: "مسؤول الموسم", role: "projects_office" }];
    const schedule = { ...source, services: ["water", "carpet"] as const, scheduledFor: "2026-12-21", assignedTo: 25 };
    const result = await api.createWorkOrder({ ...schedule, services: [...schedule.services] });
    expect(result.createdWorkOrders.map(order => [order.orderNumber, order.services])).toEqual([
      ["WO-93-01", ["water"]], ["WO-93-02", ["carpet"]],
    ]);
    state.lockedRequestRow = { ...state.lockedRequestRow, workOrders: result.workOrders };
    await expect(api.createWorkOrder({ ...schedule, services: ["water"] })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("سبق إصدار") });
    state.allRequests = [{ ...state.lockedRequestRow, workOrders: result.workOrders }];
    expect((await api.workOrder(source)).request.workOrders?.map(order => order.id))
      .toEqual(result.createdWorkOrders.map(order => order.id));
    const waterClosure = {
      ...source,
      items: [{ id: "std_water", kind: "standard" as const, service: "water" as const, label: "سقيا الماء", unit: "كرتون",
        approvedQuantity: 6, actualQuantity: 6, defaultUnitPriceSar: 10, unitPriceSar: 10, actualAmountSar: 60 }],
    };
    const [waterOrder, carpetOrder] = result.createdWorkOrders;
    state.lockedRequestRow = approvedRequest;
    await expect(api.closeWorkOrder(waterClosure as Parameters<typeof api.closeWorkOrder>[0]))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(api.closeWorkOrder({ ...waterClosure, workOrderId: waterOrder.id }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });

    state.lockedRequestRow = { ...approvedRequest, status: "scheduled", workOrders: result.workOrders };
    await expect(api.closeWorkOrder({ ...waterClosure, workOrderId: carpetOrder.id }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    const firstClosure = await api.closeWorkOrder({ ...waterClosure, workOrderId: waterOrder.id });
    expect(firstClosure).toMatchObject({
      status: "scheduled",
      workOrder: { id: waterOrder.id, status: "completed", closure: { totalAmountSar: 60 } },
      workOrders: [{ id: waterOrder.id, status: "completed" }, { id: carpetOrder.id, status: "scheduled", closure: null }],
    });
    state.lockedRequestRow = { ...state.lockedRequestRow, workOrders: firstClosure.workOrders };
    await expect(api.closeWorkOrder({ ...waterClosure, workOrderId: waterOrder.id }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    const secondClosure = await api.closeWorkOrder({
      ...source,
      workOrderId: carpetOrder.id,
      items: [{ id: "std_carpet", kind: "standard", service: "carpet", label: "غسيل الفرش", unit: "م²",
        approvedQuantity: 120, actualQuantity: 120 }],
    });
    expect(secondClosure.status).toBe("completed");
    expect(secondClosure.workOrders[0].closure).toEqual(firstClosure.workOrder.closure);
    expect(secondClosure.workOrder).toMatchObject({ id: carpetOrder.id, status: "completed", closure: { items: [{ service: "carpet" }] } });
    state.grantedPermissions = ["mawasim.view_assigned"];
    await expect(api.workOrder(source)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("updates the same scheduled order, preserves other orders, and only notifies for a changed appointment", async () => {
    notifMocks.createNotification.mockClear();
    const api = callerFor({ id: 25, role: "project_manager" });
    const source = { seasonId: 10, requestId: 93 };
    state.seasons = [{ id: 10, managerId: 25, settings: buildSettings() }];
    const workOrders = [
      { id: "wo_93_1", orderNumber: "WO-93-01", status: "scheduled", scheduledFor: "2026-04-20", timeSlot: "morning_early", assignedTo: 25, services: ["water"] },
      { id: "wo_93_2", orderNumber: "WO-93-02", status: "scheduled", scheduledFor: "2026-04-21", timeSlot: "afternoon", assignedTo: 26, services: ["carpet"] },
    ];
    const request = { id: 93, status: "scheduled", applicantId: 42, mosqueName: "مسجد النور", workOrders, scheduledFor: "2026-04-20" };
    state.lockedRequestRow = request;
    const input = { ...source, workOrderId: workOrders[0].id, scheduledFor: "2026-05-01", startTime: "10:30", endTime: "11:00" };
    state.grantedPermissions = ["mawasim.view_assigned"];
    await expect(api.rescheduleExecution(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    state.grantedPermissions = ["mawasim.view_assigned", "mawasim.manage", "mawasim.approve_requests"];
    await expect(api.rescheduleExecution(input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    state.grantedPermissions = ["mawasim.view_assigned", "mawasim.schedule_execution"];
    await expect(api.rescheduleExecution({ ...input, startTime: "11:30" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(notifMocks.createNotification).not.toHaveBeenCalled();
    await expect(api.rescheduleExecution(input)).resolves.toEqual({ changed: true });
    const updated = state.updatedMosques.at(-1)?.vals;
    expect(updated).toMatchObject({ scheduledFor: "2026-04-21", assignedTo: 26, workOrders: [
      { ...workOrders[0], scheduledFor: "2026-05-01", timeSlot: "custom", customTimeFrom: "10:30", customTimeTo: "11:00" }, workOrders[1],
    ] });
    expect(notifMocks.createNotification).toHaveBeenCalledWith(expect.objectContaining({ userId: 42, relatedId: 93,
      triggerId: "beneficiary_mawasim_request_rescheduled", message: expect.stringContaining("2026-05-01 — من 10:30 ص إلى 11:00 ص"),
    }));
    state.lockedRequestRow = { ...request, ...updated };
    await expect(api.rescheduleExecution(input)).resolves.toEqual({ changed: false });
    for (const status of ["cancelled", "completed"]) {
      state.lockedRequestRow = { ...request, workOrders: [{ ...workOrders[0], status }] };
      await expect(api.rescheduleExecution(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(notifMocks.createNotification).toHaveBeenCalledTimes(1);
    state.lockedRequestRow = { ...request, workOrders: null };
    await expect(api.rescheduleExecution({ ...source, scheduledFor: "2026-05-02" })).resolves.toEqual({ changed: true });
    expect(state.updatedMosques.at(-1)?.vals).toEqual({ scheduledFor: "2026-05-02" });
  });

  it("preserves the old time slot when changing only the date and uses one time when the start changes", async () => {
    const api = callerFor({ id: 25, role: "project_manager" });
    state.seasons = [{ id: 10, managerId: 25, settings: buildSettings() }];
    state.grantedPermissions = ["mawasim.view_assigned", "mawasim.schedule_execution"];
    const order = { id: "wo_93_1", status: "scheduled", scheduledFor: "2026-04-20", timeSlot: "morning_early" };
    const request = { id: 93, status: "scheduled", mosqueName: "مسجد النور", workOrders: [order] };
    const source = { seasonId: 10, requestId: 93, workOrderId: order.id };
    state.lockedRequestRow = request;
    await expect(api.rescheduleExecution({ ...source, scheduledFor: order.scheduledFor, startTime: "07:00" })).resolves.toEqual({ changed: false });
    await expect(api.rescheduleExecution({ ...source, scheduledFor: "2026-04-21", startTime: "07:00" })).resolves.toEqual({ changed: true });
    const shifted = state.updatedMosques.at(-1)?.vals;
    expect(shifted.workOrders).toEqual([{ ...order, scheduledFor: "2026-04-21" }]);
    state.lockedRequestRow = { ...request, ...shifted };
    await expect(api.rescheduleExecution({ ...source, scheduledFor: "2026-04-21", startTime: "09:00" })).resolves.toEqual({ changed: true });
    expect(state.updatedMosques.at(-1)?.vals.workOrders[0]).toMatchObject({ timeSlot: "custom", customTimeFrom: "09:00", customTimeTo: null });
  });

  it.each([12, 20])("revokes an approval of %i cartons before a work order exists and notifies after reapproval", async initialAmount => {
    notifMocks.createNotification.mockClear();
    const api = callerFor({ id: 25, role: "project_manager" });
    const source = { seasonId: 10, requestId: 93 };
    state.seasons = [{ id: 10, managerId: 25, settings: buildSettings() }];
    state.grantedPermissions = ["mawasim.view_assigned"];
    const order = { id: "wo_93_1", orderNumber: "WO-93-01", services: ["water"], status: "scheduled", scheduledFor: "2026-04-20" };
    const request = {
      id: 93, seasonId: 10, mosqueId: 201, mosqueName: "مسجد النور", applicantId: 42, status: "approved",
      requested: { water: 20 }, approved: { water: initialAmount }, serviceApprovals: { services: { water: { status: "approved" } } },
      scheduledFor: null, assignedTo: null, reviewedBy: 25, reviewNote: "الاعتماد الأول", workOrders: [],
      snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 50, men: null, women: null },
    };
    state.lockedRequestRow = request;
    await expect(api.revokeApproval(source)).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.grantedPermissions.push("mawasim.approve_requests");
    await expect(api.revokeApproval(source)).rejects.toMatchObject({ code: "FORBIDDEN" });
    state.grantedPermissions.push("mawasim.revoke_approval", "mawasim.issue_closing_order");
    for (const status of ["scheduled", "cancelled", "completed"]) {
      state.lockedRequestRow = { ...request, workOrders: [{ ...order, status }] };
      await expect(api.revokeApproval(source)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("قبل إصدار أي أمر عمل") });
    }
    state.lockedRequestRow = { ...request, execution: { performed: { water: 10 } } };
    await expect(api.revokeApproval(source)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(notifMocks.createNotification).not.toHaveBeenCalled();

    state.lockedRequestRow = { ...request, workOrders: [{ ...order, status: "cancelled" }] };
    await expect(api.closeWorkOrder({
      ...source, workOrderId: order.id,
      items: [{ id: "std_water", kind: "standard", service: "water", label: "سقيا الماء", unit: "كرتون",
        approvedQuantity: initialAmount, actualQuantity: 20, defaultUnitPriceSar: 10, unitPriceSar: 10, actualAmountSar: 200 }],
    })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("أمر عمل ملغى") });

    state.lockedRequestRow = request;
    await expect(api.revokeApproval(source)).resolves.toMatchObject({ success: true, changes: {
      status: "submitted", approved: null, serviceApprovals: null,
    } });
    const revoked = state.updatedMosques.at(-1)?.vals;
    expect(revoked).toEqual({
      status: "submitted", approved: null, serviceApprovals: null, reviewedBy: null, reviewNote: null,
      scheduledFor: null, assignedTo: null,
    });
    expect(notifMocks.createNotification).toHaveBeenCalledWith(expect.objectContaining({
      userId: 42, relatedId: 93, triggerId: "beneficiary_mawasim_request_approval_revoked",
      message: expect.stringContaining("وإعادته للمراجعة"),
    }));
    state.lockedRequestRow = { ...request, ...revoked };
    await expect(api.revokeApproval(source)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(notifMocks.createNotification).toHaveBeenCalledTimes(1);

    await api.review({ ...source, approved: { water: 8 }, note: "اعتماد الكمية المحدّثة" });
    expect(state.updatedMosques.at(-1)?.vals).toMatchObject({ status: "approved", approved: { water: 8 }, scheduledFor: null });
    expect(notifMocks.createNotification).toHaveBeenLastCalledWith(expect.objectContaining({
      userId: 42, relatedId: 93, triggerId: "beneficiary_mawasim_request_approved",
      message: expect.stringContaining("سقيا الماء: ٨ كرتون"),
    }));
  });

  it("approves existing requests for disabled services within capacity and supports additional water", async () => {
    const api = callerFor({ id: 25, role: "project_manager" });
    const source = { seasonId: 2, requestId: 145 };
    const settings = buildSettings();
    settings.services.carpet = { ...settings.services.carpet, capacity: 300_000, budgetHalalas: 0 };
    settings.services.maintenance = { ...settings.services.maintenance, enabled: false, capacity: 10 };
    state.seasons = [{ id: 2, managerId: 25, settings }];
    state.grantedPermissions = ["mawasim.view_assigned", "mawasim.approve_requests"];
    const request = {
      id: 145, seasonId: 2, status: "submitted", mosqueName: "مسجد النور", applicantId: 42,
      approved: null, requested: { carpet: 200_000, maintenance: 1 },
      specialRequest: "تنسيق تنفيذ الخدمات",
      snapshot: { men: { lengthCm: 4000, widthCm: 5000 } },
    };
    state.lockedRequestRow = request;

    state.usageRows = [{ status: "approved", requested: { maintenance: 10 }, approved: { maintenance: 10 }, execution: null }];
    await expect(api.review({ ...source, approved: { maintenance: 1 }, note: "" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("السعة المتاحة لا تكفي"),
    });
    state.usageRows = [];

    await expect(api.review({ ...source, approved: { water: 10 }, note: "" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("نموذج الخدمات الإضافية"),
    });

    const waterExtra = { id: "extra-water", category: "water" as const, title: "سقيا الماء", quantity: 10, unit: "كرتون", costHalalas: 0 };
    const added = await api.addExtraServices({ ...source, extraServices: [waterExtra] });
    expect(added.serviceApprovals.extraServices?.[waterExtra.id]?.status).toBe("pending");
    state.lockedRequestRow = { ...request, ...added };

    await expect(api.review({
      ...source,
      approved: request.requested,
      approvedExtraServiceIds: [waterExtra.id],
      note: "",
    })).resolves.toMatchObject({
      status: "approved",
      approved: request.requested,
      serviceApprovals: { extraServices: { [waterExtra.id]: { status: "approved" } } },
    });
    expect(state.updatedMosques.at(-1)?.vals.approved).not.toHaveProperty("water");
  });

  it("adds distinct extra services during review and preserves them through approval revocation", async () => {
    const api = callerFor({ id: 25, role: "projects_office" });
    const source = { seasonId: 10, requestId: 93 };
    state.seasons = [{ id: 10, managerId: 25, settings: buildSettings() }];
    const existingExtra = { id: "ex_old", category: "audio" as const, title: "ضبط الصوتيات", quantity: 1, unit: "مسجد", costHalalas: 0 };
    const baseRequest = {
      id: 93, seasonId: 10, mosqueId: 201, mosqueName: "مسجد النور", applicantId: 42, status: "submitted",
      requested: { water: 20 }, approved: null, extraServices: [existingExtra], serviceApprovals: null,
      snapshot: { city: "أبها", district: "المنسك", address: "الشارع العام", worshippers: 50, men: null, women: null },
    };

    // 1. Standalone addExtraServices enforces mawasim.approve_requests
    state.lockedRequestRow = baseRequest;
    state.grantedPermissions = ["mawasim.view_assigned", "mawasim.view_requests"];
    const reviewExtra = { id: "ex_rev", category: "maintenance" as const, title: "صيانة دورات المياه والكهرباء", quantity: 7.25, unit: "مسجد", costHalalas: 150_000 };
    await expect(api.addExtraServices({ ...source, extraServices: [reviewExtra] })).rejects.toMatchObject({ code: "FORBIDDEN" });

    // 2. Granting approve_requests lets staff add extra services during review without losing existing ones
    state.grantedPermissions = ["mawasim.view_assigned", "mawasim.view_requests", "mawasim.approve_requests"];
    const duplicateStandard = { ...reviewExtra, category: "water" as const, title: "سقيا الماء", unit: "كرتون" };
    const duplicateExtra = { ...existingExtra, id: "ex_duplicate" };
    for (const extra of [duplicateStandard, duplicateExtra]) {
      await expect(api.addExtraServices({ ...source, extraServices: [extra] }))
        .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("موجودة بالفعل") });
    }
    await expect(api.addExtraServices({ ...source, extraServices: [reviewExtra, { ...reviewExtra, id: "ex_duplicate" }] }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("موجودة بالفعل") });

    state.lockedRequestRow = {
      ...baseRequest,
      status: "approved",
      serviceApprovals: { services: { carpet: { status: "pending" } } },
    };
    const deferredStandard = { ...reviewExtra, category: "carpet" as const, title: "غسيل الفرش", unit: "م²" };
    await expect(api.addExtraServices({ ...source, extraServices: [deferredStandard] }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("موجودة بالفعل") });
    const addedToApproved = await api.addExtraServices({ ...source, extraServices: [reviewExtra] });
    expect(addedToApproved.serviceApprovals.extraServices).toMatchObject({
      ex_old: { status: "approved" },
      ex_rev: { status: "pending" },
    });

    state.lockedRequestRow = baseRequest;
    const addedPending = await api.addExtraServices({ ...source, extraServices: [reviewExtra], approveImmediately: false });
    expect(addedPending.status).toBe("submitted");
    expect(addedPending.extraServices).toEqual([existingExtra, reviewExtra]);
    expect(addedPending.serviceApprovals.extraServices?.ex_rev).toMatchObject({ status: "pending" });
    const persistedChanges = state.updatedMosques.at(-1)?.vals;
    state.allRequests = [{ ...baseRequest, ...persistedChanges }];
    const { request: reloaded } = await api.workOrder(source);
    expect(reloaded.requested).toEqual({ water: 20 });
    expect(reloaded.extraServices).toEqual([existingExtra, reviewExtra]);

    // 3. During review/quantity approval, review merges incoming extraServices with existing ones and approves selected items
    state.lockedRequestRow = { ...baseRequest, ...addedPending };
    const approvalExtra = { id: "ex_qty", category: "fragrance" as const, title: "تعطير المسجد", quantity: 3, unit: "مسجد", costHalalas: 30_000 };
    await expect(api.review({ ...source, approved: { water: 15 }, extraServices: [duplicateStandard], note: "" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("موجودة بالفعل") });
    await expect(api.review({ ...source, approved: { water: 15 }, approvedExtraServiceIds: [],
      approvedExtraServiceQuantities: { ex_rev: 9.5 }, note: "" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    notifMocks.createNotification.mockClear();
    const reviewed = await api.review({
      ...source,
      approved: { water: 15 },
      extraServices: [approvalExtra],
      approvedExtraServiceIds: ["ex_rev", "ex_qty"],
      approvedExtraServiceQuantities: { ex_rev: 9.5 },
      note: "اعتماد الكميات والخدمات الإضافية",
    });
    expect(reviewed.status).toBe("approved");
    expect(reviewed.extraServices).toEqual([existingExtra, { ...reviewExtra, quantity: 9.5 }, approvalExtra]);
    expect(state.updatedMosques.at(-1)?.vals.extraServices).toEqual(reviewed.extraServices);
    expect(notifMocks.createNotification).toHaveBeenCalledWith(expect.objectContaining({
      triggerId: "beneficiary_mawasim_request_approved",
      message: expect.stringContaining("صيانة دورات المياه والكهرباء: ٩٫٥ مسجد"),
    }));
    expect(reviewed.serviceApprovals.extraServices?.ex_rev).toMatchObject({ status: "approved" });
    expect(reviewed.serviceApprovals.extraServices?.ex_qty).toMatchObject({ status: "approved" });

    state.lockedRequestRow = { ...baseRequest, ...reviewed, workOrders: [] };
    await expect(api.review({ ...source, approved: {}, approvedExtraServiceIds: ["ex_rev"],
      approvedExtraServiceQuantities: { ex_rev: 12 }, note: "" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(api.revokeApproval(source)).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.grantedPermissions.push("mawasim.revoke_approval");
    const revokedRes = await api.revokeApproval(source);
    expect(revokedRes.changes.status).toBe("submitted");
    expect(revokedRes.changes.approved).toBeNull();
    expect(revokedRes.changes.serviceApprovals).toBeNull();
    expect(revokedRes.changes).not.toHaveProperty("extraServices");

    // 5. Completed or rejected requests reject adding extra services
    state.lockedRequestRow = { ...baseRequest, status: "completed" };
    await expect(api.addExtraServices({ ...source, extraServices: [approvalExtra] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("allows staff to attach extra services (audio/carpet/other) even when disabled and aggregates them as season expenses", async () => {
    state.allowAdmin = true;
    state.insertedValues = [];
    state.insertedByTable = [];
    state.allRequests = [
      {
        id: 1,
        seasonId: 10,
        mosqueName: "مسجد السلام",
        status: "approved",
        requested: { water: 5 },
        extraServices: [
          { id: "ex-1", category: "audio", title: "ضبط الصوتيات / صوتيات", quantity: 1, unit: "مسجد", costHalalas: 150_000 },
        ],
        snapshot: { city: "أبها", district: "المنسك", address: "طريق الملك فهد", worshippers: 100 },
        governorate: "عسير",
        mosqueCity: "أبها",
        contact: { name: "خالد", phone: "0500000001" },
        scheduledFor: "2026-04-10",
        createdAt: new Date("2026-04-01T10:00:00Z"),
      },
      {
        id: 2,
        seasonId: 10,
        mosqueName: "جامع الهدى",
        status: "submitted",
        requested: {},
        extraServices: [
          { id: "ex-2", category: "carpet", title: "غسيل أو تأمين الفرش", quantity: 200, unit: "م²", costHalalas: 250_000 },
        ],
        snapshot: { city: "أبها", district: "شمسان", address: "حي شمسان", worshippers: 150 },
        governorate: "عسير",
        mosqueCity: "أبها",
        contact: { name: "سعيد", phone: "0500000002" },
        scheduledFor: null,
        createdAt: new Date("2026-04-02T10:00:00Z"),
      },
      {
        id: 3,
        seasonId: 10,
        mosqueName: "مسجد مرفوض",
        status: "rejected",
        requested: { water: 5 },
        extraServices: [
          { id: "ex-3", category: "other", title: "خدمة مرفوضة", quantity: 1, unit: "خدمة", costHalalas: 99_900 },
        ],
        snapshot: { city: "أبها", district: "البديع", address: "البديع", worshippers: 80 },
        governorate: "عسير",
        mosqueCity: "أبها",
        contact: { name: "نايف", phone: "0500000003" },
        scheduledFor: null,
        createdAt: new Date("2026-04-03T10:00:00Z"),
      },
    ];
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "رمضان 1448", managerId: 25, isOpen: true, settings: buildSettings() },
    ];
    state.candidateUsers = [{ id: 25, name: "أحمد المالكي", role: "project_manager" }];

    // Requester can attach extraServices (costHalalas is normalized to 0), while onBehalf remains forbidden
    const reqApi = callerFor({ id: 42, role: "service_requester", requesterType: "imam" });
    await expect(
      reqApi.submit({
        ...baseSubmission,
        onBehalf: { name: "متقدم", phone: "0500000099", reason: "بالإنابة" },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await reqApi.submit({
      ...baseSubmission,
      requested: {},
      extraServices: [
        { id: "ex-req-1", category: "audio", title: "توفير صوتيات", quantity: 1, unit: "مسجد", costHalalas: 50_000 },
      ],
    });
    expect(state.insertedValues.at(-1)?.extraServices).toEqual([
      expect.objectContaining({
        id: "ex-req-1",
        category: "audio",
        title: "توفير صوتيات",
        costHalalas: 0,
      }),
    ]);

    const adminApi = callerFor({ id: 1, role: "super_admin", requesterType: null });
    // Staff cannot attach a service that is already enabled in the season or custom "other"
    await expect(
      adminApi.submit({
        ...baseSubmission,
        extraServices: [
          { id: "ex-enabled", category: "carpet", title: "غسيل الفرش", quantity: 100, unit: "م²", costHalalas: 0 },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      adminApi.submit({
        ...baseSubmission,
        extraServices: [
          { id: "ex-other", category: "other", title: "خدمة أخرى", quantity: 1, unit: "خدمة", costHalalas: 0 },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Staff/admin can submit with ONLY an extra service (even when audio is not enabled in the season)
    await adminApi.submit({
      ...baseSubmission,
      requested: {},
      extraServices: [
        {
          id: "ex-audio-1",
          category: "audio",
          title: "توفير وضبط سماعات الصوتيات",
          quantity: 1,
          unit: "مسجد",
          costHalalas: 180_000,
          notes: "بناءً على احتياج المسجد",
        },
      ],
    });
    expect(state.insertedValues.at(-1)?.extraServices).toEqual([
      expect.objectContaining({
        id: "ex-audio-1",
        category: "audio",
        title: "توفير وضبط سماعات الصوتيات",
        costHalalas: 180_000,
      }),
    ]);

    // Staff dashboard aggregates active extra service expenses (excluding rejected)
    const dashboard = await adminApi.staff({ seasonId: 10 });
    expect(dashboard.extraExpenses.totalHalalas).toBe(400_000);
    expect(dashboard.extraExpenses.approvedHalalas).toBe(150_000);
    expect(dashboard.extraExpenses.pendingHalalas).toBe(250_000);
    expect(dashboard.extraExpenses.items.map(i => i.requestId)).toEqual([1, 2]);

    // Approving a request that has ONLY extraServices succeeds and updates extraServices cost if adjusted
    state.lockedRequestRow = {
      id: 95,
      seasonId: 10,
      mosqueId: 201,
      mosqueName: "مسجد النور",
      applicantId: 42,
      status: "submitted",
      scheduledFor: null,
      assignedTo: null,
      requested: {},
      extraServices: [
        { id: "ex-audio-1", category: "audio", title: "توفير وضبط سماعات الصوتيات", quantity: 1, unit: "مسجد", costHalalas: 180_000 },
      ],
      approved: null,
      specialRequest: null,
      snapshot: { city: "المدينة", district: "العوالي", address: "الشارع العام", worshippers: 50, men: null, women: null },
    };
    try {
      await adminApi.review({
        seasonId: 10,
        requestId: 95,
        approved: {},
        extraServices: [
          { id: "ex-audio-1", category: "audio", title: "توفير وضبط سماعات الصوتيات", quantity: 1, unit: "مسجد", costHalalas: 200_000 },
        ],
        note: "اعتماد الخدمة الإضافية للصوتيات",
        scheduledFor: "2026-04-25",
        assignedTo: 25,
      });
    } finally {
      state.lockedRequestRow = null;
    }
  });

  it("deletes a seasonal request only when mawasim.delete_requests and season access are granted", async () => {
    state.allowAdmin = false;
    state.grantedPermissions = ["mawasim.view", "mawasim.view_requests", "mawasim.approve_requests"];
    state.updatedExceptions = [];
    state.deletedTables = [];
    state.seasons = [
      { id: 10, hijriYear: 1448, title: "رمضان 1448", managerId: 25, isOpen: true, settings: buildSettings() },
    ];
    state.lockedRequestRow = {
      id: 96,
      seasonId: 10,
      mosqueId: 201,
      mosqueName: "مسجد النور",
      applicantId: 42,
      status: "submitted",
      scheduledFor: null,
      assignedTo: null,
      requested: { water: 10 },
      extraServices: null,
      approved: null,
      specialRequest: null,
      snapshot: { city: "المدينة", district: "العوالي", address: "الشارع العام", worshippers: 50, men: null, women: null },
    };

    try {
      const noDeleteApi = callerFor({ id: 5, role: "projects_office", requesterType: null });
      await expect(noDeleteApi.deleteRequest({ seasonId: 10, requestId: 96 })).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Assigned season manager without access to season managed by someone else is denied
      state.grantedPermissions = ["mawasim.view_assigned", "mawasim.view_requests", "mawasim.delete_requests"];
      const wrongManagerApi = callerFor({ id: 99, role: "project_manager", requesterType: null });
      await expect(wrongManagerApi.deleteRequest({ seasonId: 10, requestId: 96 })).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Granted mawasim.view + mawasim.delete_requests succeeds and clears exception links
      state.grantedPermissions = ["mawasim.view", "mawasim.view_requests", "mawasim.delete_requests"];
      const deleterApi = callerFor({ id: 1, role: "super_admin", requesterType: null });
      const res = await deleterApi.deleteRequest({ seasonId: 10, requestId: 96 });
      expect(res).toEqual({ success: true });
      expect(state.updatedExceptions).toEqual([
        { activeRequestId: null },
        { consumedByRequestId: null },
      ]);
      expect(state.deletedTables).toEqual([mawasimRequests]);
    } finally {
      state.lockedRequestRow = null;
    }
  });
});

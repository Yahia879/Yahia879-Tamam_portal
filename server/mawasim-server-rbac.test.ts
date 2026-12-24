import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { TrpcContext } from "./_core/context";
import { MAWASIM_PERMISSION_IDS as ids } from "../shared/mawasimPermissions";
import { defaultSeasonalSettings } from "../shared/mawasim";

const state = vi.hoisted(() => ({
  role: "super_admin",
  selected: [] as string[],
  legacy: [] as string[],
  direct: [] as { permissionId: string; granted: boolean }[],
  seasons: [] as { id: number; title: string; hijriYear: number; managerId: number }[],
}));

vi.mock("./db", () => ({
  getDb: async () => {
    const dialect = new MySqlDialect();
    function rows(table: any, condition?: any) {
      const query = condition ? dialect.sqlToQuery(condition) : { sql: "", params: [] };
      const id = query.params.find(param => typeof param === "number");
      switch (getTableName(table)) {
        case "users":
          return [{ id: 1, role: state.role, name: "Actor", status: "active", deletedAt: null }].filter(
            u => id === undefined || u.id === id,
          );
        case "roles":
          return [{ id: state.role, description: JSON.stringify(state.selected), isActive: true }].filter(
            r => query.params.length === 0 || query.params.includes(r.id),
          );
        case "permissions":
          return [...ids, "requests.view", "requests.create_seasonal_request"].map(pid => ({ id: pid }));
        case "role_permissions":
          return state.legacy.map(permissionId => ({ roleId: state.role, permissionId }));
        case "user_permissions":
          return state.direct;
        case "mawasim_seasons":
          return state.seasons.filter(season => id === undefined || season.managerId === id);
        default:
          return [];
      }
    }
    function chain(table?: any): any {
      let condition: any;
      const obj: any = {
        from: (t: any) => { table = t; return obj; },
        where: (c: any) => { condition = c; return obj; },
        then: (res: any, rej: any) => Promise.resolve(rows(table, condition)).then(res, rej),
      };
      for (const m of ["limit", "offset", "orderBy", "leftJoin", "innerJoin", "groupBy"]) obj[m] = () => obj;
      return obj;
    }
    return {
      select: () => chain(),
      transaction: async () => ({ id: 99 }),
    };
  },
}));

import { calculateUserPermissions } from "./permissions";
import { mawasimRouter } from "./routers/mawasim";

const caller = () => mawasimRouter.createCaller({
  user: { id: 1, role: state.role, status: "active", deletedAt: null },
  req: {},
  res: {},
} as TrpcContext);

beforeEach(() => {
  state.role = "super_admin";
  state.selected = ["mawasim.view"];
  state.legacy = [];
  state.direct = [];
  state.seasons = [];
});

it("lists payment seasons only within the creator's season access", async () => {
  state.seasons = [
    { id: 10, title: "Assigned", hijriYear: 1448, managerId: 1 },
    { id: 11, title: "Other", hijriYear: 1447, managerId: 2 },
  ];
  await expect(caller().settlementSeasons()).rejects.toMatchObject({ code: "FORBIDDEN" });
  state.selected = ["mawasim.view", "mawasim.create_disbursements"];
  await expect(caller().settlementSeasons()).rejects.toMatchObject({ code: "FORBIDDEN" });
  state.selected = ["mawasim.create_direct_disbursements"];
  await expect(caller().settlementSeasons()).rejects.toMatchObject({ code: "FORBIDDEN" });
  state.selected.push("mawasim.view_assigned");
  expect((await caller().settlementSeasons()).map(season => season.id)).toEqual([10]);
  state.selected.push("mawasim.view");
  expect((await caller().settlementSeasons()).map(season => season.id)).toEqual([10, 11]);
});

describe.each(["super_admin", "system_admin", "projects_office", "custom_role_test"])(
  "Mawasim server RBAC enforcement for %s",
  role => {
    beforeEach(() => {
      state.role = role;
    });

    it("view-only grant does not leak mawasim.create or mawasim.manage despite wildcard or legacy rows", async () => {
      state.selected = ["*", "mawasim", "mawasim.view"];
      state.legacy = ids;
      const perms = (await calculateUserPermissions(1)).filter(p => p.startsWith("mawasim"));
      expect(perms).toEqual(["mawasim.view"]);

      const baseInput = { hijriYear: 1448, title: "موسم جديد", isOpen: false, settings: defaultSeasonalSettings() };
      // Create season (no id) must be denied
      await expect(caller().saveSeason(baseInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
      // Edit season settings (with id) must also be denied
      await expect(caller().saveSeason({ ...baseInput, id: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("keeps mawasim.create and mawasim.manage strictly independent", async () => {
      const baseInput = { hijriYear: 1448, title: "موسم جديد", isOpen: false, settings: defaultSeasonalSettings() };

      // Manage only: cannot create a new season
      state.selected = ["mawasim.view", "mawasim.manage"];
      await expect(caller().saveSeason(baseInput)).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Create only: cannot modify existing season settings
      state.selected = ["mawasim.view", "mawasim.create"];
      await expect(caller().saveSeason({ ...baseInput, id: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("enforces mawasim.view_requests and mawasim.approve_requests on staff, photos, and review", async () => {
      // View-only: staff returns empty requests, photos and review are denied
      state.selected = ["mawasim.view"];
      const viewOnlyStaff = await caller().staff();
      expect(viewOnlyStaff.requests).toEqual([]);
      await expect(caller().photos({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().review({ seasonId: 1, requestId: 1, approved: { water: 1 }, note: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });

      // View requests without approve or delete: review and deleteRequest must still be denied
      state.selected = ["mawasim.view", "mawasim.view_requests"];
      await expect(caller().review({ seasonId: 1, requestId: 1, approved: { water: 1 }, note: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().deleteRequest({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Approve without delete, revoke_approval, schedule_execution, or issue_closing_order: all must be denied
      state.selected = ["mawasim.view", "mawasim.view_requests", "mawasim.approve_requests"];
      await expect(caller().deleteRequest({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().revokeApproval({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().schedule({ seasonId: 1, requestId: 1, scheduledFor: "2026-05-01" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().createWorkOrder({ seasonId: 1, requestId: 1, services: ["water"], scheduledFor: "2026-05-01", assignedTo: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().rescheduleExecution({ seasonId: 1, requestId: 1, scheduledFor: "2026-05-01" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().cancelWorkOrder({ seasonId: 1, requestId: 1, workOrderId: "wo_1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().closeWorkOrder({
        seasonId: 1, requestId: 1, workOrderId: "wo_1",
        items: [{ id: "std_water", kind: "standard", service: "water", label: "سقيا الماء", unit: "كرتون", approvedQuantity: 1, actualQuantity: 1, defaultUnitPriceSar: 1, unitPriceSar: 1, actualAmountSar: 1 }],
      })).rejects.toMatchObject({ code: "FORBIDDEN" });

      // requests.create_seasonal_request allows staff (with empty requests) and searchMosques, but blocks review/photos/saveSeason
      state.selected = ["requests.view", "requests.create_seasonal_request"];
      const seasonalOnlyStaff = await caller().staff();
      expect(seasonalOnlyStaff.requests).toEqual([]);
      await expect(caller().searchMosques()).resolves.toEqual([]);
      await expect(caller().photos({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller().review({ seasonId: 1, requestId: 1, approved: { water: 1 }, note: "" })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        caller().saveSeason({ hijriYear: 1448, title: "موسم", isOpen: false, settings: defaultSeasonalSettings() }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("honors explicit revocation even when wildcard and role grants are present", async () => {
      // Revoking all season view permissions removes every mawasim.* permission
      state.selected = ["*", "mawasim.view", "mawasim.create", "mawasim.manage", "mawasim.view_requests", "mawasim.approve_requests"];
      state.direct = [{ permissionId: "mawasim.view", granted: false }];
      const perms = (await calculateUserPermissions(1)).filter(p => p.startsWith("mawasim"));
      expect(perms).toEqual([]);
      await expect(caller().staff()).rejects.toMatchObject({ code: "FORBIDDEN" });

      // view_assigned + view_requests does not expand into mawasim.view (all seasons)
      state.selected = ["mawasim.view_assigned", "mawasim.view_requests"];
      state.direct = [];
      const managerPerms = (await calculateUserPermissions(1)).filter(p => p.startsWith("mawasim"));
      expect(managerPerms).toEqual(["mawasim.view_assigned", "mawasim.view_requests"]);

      // Revoking only mawasim.delete_requests removes delete capability even with wildcard
      state.selected = ["*", ...ids];
      state.direct = [{ permissionId: "mawasim.delete_requests", granted: false }];
      const withoutDelete = (await calculateUserPermissions(1)).filter(p => p.startsWith("mawasim"));
      expect(withoutDelete).not.toContain("mawasim.delete_requests");
      expect(withoutDelete).toContain("mawasim.approve_requests");
      await expect(caller().deleteRequest({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Revoking only mawasim.create keeps view/manage but removes create and blocks saveSeason create
      state.selected = ["*", ...ids];
      state.direct = [{ permissionId: "mawasim.create", granted: false }];
      const withoutCreate = (await calculateUserPermissions(1)).filter(p => p.startsWith("mawasim"));
      expect(withoutCreate).not.toContain("mawasim.create");
      expect(withoutCreate).toContain("mawasim.view");
      await expect(
        caller().saveSeason({ hijriYear: 1448, title: "موسم", isOpen: false, settings: defaultSeasonalSettings() }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Revoking each of the three new actions independently leaves the others intact
      for (const revoked of ["mawasim.revoke_approval", "mawasim.schedule_execution", "mawasim.issue_closing_order"] as const) {
        state.selected = ["*", ...ids];
        state.direct = [{ permissionId: revoked, granted: false }];
        const remaining = (await calculateUserPermissions(1)).filter(p => p.startsWith("mawasim"));
        expect(remaining).not.toContain(revoked);
        expect(remaining).toContain("mawasim.approve_requests");
      }
      state.selected = ["*", ...ids];
      state.direct = [{ permissionId: "mawasim.revoke_approval", granted: false }];
      await expect(caller().revokeApproval({ seasonId: 1, requestId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      state.direct = [{ permissionId: "mawasim.schedule_execution", granted: false }];
      await expect(caller().createWorkOrder({ seasonId: 1, requestId: 1, services: ["water"], scheduledFor: "2026-05-01", assignedTo: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      state.direct = [{ permissionId: "mawasim.issue_closing_order", granted: false }];
      await expect(caller().closeWorkOrder({
        seasonId: 1, requestId: 1, workOrderId: "wo_1",
        items: [{ id: "std_water", kind: "standard", service: "water", label: "سقيا الماء", unit: "كرتون", approvedQuantity: 1, actualQuantity: 1, defaultUnitPriceSar: 1, unitPriceSar: 1, actualAmountSar: 1 }],
      })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  },
);

import { describe, expect, it, vi } from "vitest";
import { resolveExpandedSidebarGroup, isItemActive, getMenuGroupsFromPermissions } from "@/components/DashboardLayout";
import { hasRouteAccess } from "@/lib/routePermissions";
import { clearSidebarExpandedGroup, SIDEBAR_EXPANDED_GROUP_KEY } from "@/lib/sidebarState";

const sampleGroups = [
  {
    label: "",
    items: [{ path: "/dashboard" }],
  },
  {
    label: "لوحات المعلومات",
    items: [
      { path: "/information-dashboard" },
      { path: "/board-analytics" },
    ],
  },
  {
    label: "المساجد والطلبات",
    items: [
      { path: "/mawasim" },
      { path: "/mosques" },
      { path: "/mosques/map" },
      { path: "/requests" },
    ],
  },
  {
    label: "الهندسة والمشاريع",
    items: [
      { path: "/projects" },
      { path: "/progress-reports" },
    ],
  },
  {
    label: "الإعدادات",
    items: [{ path: "/settings" }],
  },
];

describe("Sidebar accordion group resolution", () => {
  it("opens the group containing the active route during navigation after opening a group", () => {
    const storedGroup = "لوحات المعلومات";
    expect(resolveExpandedSidebarGroup(sampleGroups, "/requests", undefined, storedGroup)).toBe("المساجد والطلبات");
    expect(resolveExpandedSidebarGroup(sampleGroups, "/mawasim", undefined, storedGroup)).toBe("المساجد والطلبات");
    expect(resolveExpandedSidebarGroup(sampleGroups, "/projects", undefined, storedGroup)).toBe("الهندسة والمشاريع");
    expect(resolveExpandedSidebarGroup(sampleGroups, "/settings", undefined, storedGroup)).toBe("الإعدادات");
  });

  it("keeps the parent group open for nested sub-routes like /requests/seasonal", () => {
    const allItems = sampleGroups.flatMap(g => g.items);
    expect(isItemActive("/requests", "/requests/seasonal", allItems)).toBe(true);
    expect(resolveExpandedSidebarGroup(sampleGroups, "/requests/seasonal", undefined, "المساجد والطلبات")).toBe("المساجد والطلبات");
    expect(resolveExpandedSidebarGroup(sampleGroups, "/projects/42", undefined, "الهندسة والمشاريع")).toBe("الهندسة والمشاريع");
  });

  it("respects explicit manual collapse (null) and explicit manual toggle", () => {
    expect(resolveExpandedSidebarGroup(sampleGroups, "/requests", null)).toBeNull();
    expect(resolveExpandedSidebarGroup(sampleGroups, "/requests", "الهندسة والمشاريع")).toBe("الهندسة والمشاريع");
  });

  it("falls back to stored group for non-sidebar routes like /profile, and keeps all main sections collapsed when none is stored", () => {
    expect(resolveExpandedSidebarGroup(sampleGroups, "/profile", undefined, "المساجد والطلبات")).toBe("المساجد والطلبات");
    expect(resolveExpandedSidebarGroup(sampleGroups, "/profile", undefined, null)).toBeNull();
    expect(resolveExpandedSidebarGroup(sampleGroups, "/dashboard", undefined, null)).toBeNull();
    expect(resolveExpandedSidebarGroup(sampleGroups, "/dashboard", undefined, undefined)).toBeNull();
  });

  it("starts collapsed on a direct link after clearing a previously expanded group", () => {
    const storage = new Map([
      [SIDEBAR_EXPANDED_GROUP_KEY, "الهندسة والمشاريع"],
      ["sidebar-width", "295"],
    ]);
    vi.stubGlobal("sessionStorage", { removeItem: (key: string) => storage.delete(key) });
    try {
      clearSidebarExpandedGroup();
      expect(resolveExpandedSidebarGroup(sampleGroups, "/projects/42", undefined, storage.get(SIDEBAR_EXPANDED_GROUP_KEY))).toBeNull();
      expect(storage.get("sidebar-width")).toBe("295");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("places standalone الرئيسية above لوحات المعلومات", () => {
    const groups = getMenuGroupsFromPermissions(["information_dashboard.digital_screen", "board_chairman"], "super_admin");
    expect(groups[0]?.label).toBe("");
    expect(groups[0]?.items.map(item => item.path)).toEqual(["/dashboard"]);
    expect(groups[1]?.label).toBe("لوحات المعلومات");
    expect(groups[1]?.items.map(item => item.path)).toContain("/information-dashboard");
    expect(groups[1]?.items.map(item => item.path)).toContain("/board-executive");
  });

  it("restricts Mawasim routes properly for staff vs service_requester", () => {
    expect(hasRouteAccess("/requester/mawasim", "service_requester", [], false)).toBe(true);
    expect(hasRouteAccess("/requester/mawasim", "projects_office", [], false)).toBe(false);
    expect(hasRouteAccess("/mawasim", "service_requester", [], false)).toBe(false);
    expect(hasRouteAccess("/requests/seasonal", "service_requester", [], false)).toBe(false);
    expect(hasRouteAccess("/requests/seasonal", "super_admin", [], false)).toBe(false);
    expect(hasRouteAccess("/requests/seasonal", "system_admin", ["*"], false)).toBe(false);
    expect(hasRouteAccess("/requests/seasonal", "super_admin", ["mawasim.view"], false)).toBe(true);
    expect(hasRouteAccess("/requests/seasonal", "projects_office", ["requests.view"], false)).toBe(false);
    expect(hasRouteAccess("/requests/seasonal", "projects_office", ["mawasim.view"], false)).toBe(true);
    expect(hasRouteAccess("/requests/seasonal", "field_team", ["requests.view"], false)).toBe(false);
  });
});

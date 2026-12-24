import { describe, expect, it } from "vitest";
import { getMenuGroupsFromPermissions } from "../client/src/components/DashboardLayout";
import { hasRouteAccess } from "../client/src/lib/routePermissions";
import {
  canApproveMawasimRequests,
  canCreateMawasim,
  canDeleteMawasimRequests,
  canIssueMawasimClosingOrder,
  canManageMawasim,
  canRevokeMawasimApproval,
  canScheduleMawasimExecution,
  canViewMawasim,
  canViewMawasimRequests,
  isMawasimPermission,
  MAWASIM_PERMISSIONS,
  MAWASIM_PERMISSION_IDS,
} from "../shared/mawasimPermissions";
import {
  sectionPermissionDependents,
  sectionPermissionPrerequisite,
  sectionPermissionSelection,
} from "../shared/sectionPermissions";
import { isStrictPermission } from "../client/src/hooks/usePermission";

describe("Mawasim RBAC Permissions", () => {
  it("defines dedicated permissions under mawasim module including create, settings, view_requests, approve_requests, revoke_approval, schedule_execution, issue_closing_order, and delete_requests", () => {
    expect(MAWASIM_PERMISSION_IDS).toEqual([
      "mawasim.view",
      "mawasim.view_assigned",
      "mawasim.create",
      "mawasim.manage",
      "mawasim.view_requests",
      "mawasim.approve_requests",
      "mawasim.revoke_approval",
      "mawasim.schedule_execution",
      "mawasim.issue_closing_order",
      "mawasim.create_disbursements",
      "mawasim.create_direct_disbursements",
      "mawasim.delete_requests",
    ]);
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "view")?.nameAr).toBe("عرض كافة المواسم");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "view_assigned")?.nameAr).toBe("عرض المواسم المسندة لك كمدير");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "create")?.nameAr).toBe("إضافة موسم");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "manage")?.nameAr).toBe("إعدادات الموسم");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "view_requests")?.nameAr).toBe("عرض طلبات برنامج مواسم");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "approve_requests")?.nameAr).toBe("اعتماد طلبات برنامج مواسم");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "revoke_approval")?.nameAr).toBe("إلغاء الاعتماد");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "schedule_execution")?.nameAr).toBe("جدولة التنفيذ");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "issue_closing_order")?.nameAr).toBe("إصدار أمر الإغلاق");
    expect(MAWASIM_PERMISSIONS.find(p => p.action === "delete_requests")?.nameAr).toBe("حذف طلبات برنامج مواسم");
    expect(isMawasimPermission("mawasim")).toBe(true);
    expect(isMawasimPermission("mawasim.view")).toBe(true);
    expect(isMawasimPermission("mawasim.view_assigned")).toBe(true);
    expect(isMawasimPermission("mawasim.create")).toBe(true);
    expect(isMawasimPermission("mawasim.manage")).toBe(true);
    expect(isMawasimPermission("mawasim.view_requests")).toBe(true);
    expect(isMawasimPermission("mawasim.approve_requests")).toBe(true);
    expect(isMawasimPermission("mawasim.revoke_approval")).toBe(true);
    expect(isMawasimPermission("mawasim.schedule_execution")).toBe(true);
    expect(isMawasimPermission("mawasim.issue_closing_order")).toBe(true);
    expect(isMawasimPermission("mawasim.delete_requests")).toBe(true);
    expect(isMawasimPermission("mosques.view")).toBe(false);
  });

  it("treats mawasim permissions as strict (cannot be bypassed by wildcard)", () => {
    expect(isStrictPermission("mawasim.view")).toBe(true);
    expect(isStrictPermission("mawasim.view_assigned")).toBe(true);
    expect(isStrictPermission("mawasim.create")).toBe(true);
    expect(isStrictPermission("mawasim.manage")).toBe(true);
    expect(isStrictPermission("mawasim.view_requests")).toBe(true);
    expect(isStrictPermission("mawasim.approve_requests")).toBe(true);
    expect(isStrictPermission("mawasim.revoke_approval")).toBe(true);
    expect(isStrictPermission("mawasim.schedule_execution")).toBe(true);
    expect(isStrictPermission("mawasim.issue_closing_order")).toBe(true);
    expect(isStrictPermission("mawasim.delete_requests")).toBe(true);
  });

  it("links mawasim prerequisites and dependents properly", () => {
    expect(sectionPermissionPrerequisite("mawasim.create")).toBeNull();
    expect(sectionPermissionPrerequisite("mawasim.manage")).toBeNull();
    expect(sectionPermissionPrerequisite("mawasim.view_requests")).toBeNull();
    expect(sectionPermissionPrerequisite("mawasim.approve_requests")).toBe("mawasim.view_requests");
    expect(sectionPermissionPrerequisite("mawasim.revoke_approval")).toBe("mawasim.view_requests");
    expect(sectionPermissionPrerequisite("mawasim.schedule_execution")).toBe("mawasim.view_requests");
    expect(sectionPermissionPrerequisite("mawasim.issue_closing_order")).toBe("mawasim.view_requests");
    expect(sectionPermissionPrerequisite("mawasim.delete_requests")).toBe("mawasim.view_requests");
    expect(sectionPermissionDependents("mawasim.view_requests")).toEqual(
      expect.arrayContaining([
        "mawasim.approve_requests",
        "mawasim.revoke_approval",
        "mawasim.schedule_execution",
        "mawasim.issue_closing_order",
        "mawasim.delete_requests",
      ]),
    );

    // sectionPermissionSelection filters out dependent perms if prerequisite is missing
    expect(sectionPermissionSelection(["mawasim.create"])).not.toContain("mawasim.create");
    expect(sectionPermissionSelection(["mawasim.manage"])).not.toContain("mawasim.manage");
    expect(sectionPermissionSelection(["mawasim.view_requests"])).not.toContain("mawasim.view_requests");
    expect(sectionPermissionSelection(["mawasim.view", "mawasim.approve_requests"])).not.toContain("mawasim.approve_requests");
    expect(sectionPermissionSelection(["mawasim.view", "mawasim.revoke_approval"])).not.toContain("mawasim.revoke_approval");
    expect(sectionPermissionSelection(["mawasim.view", "mawasim.schedule_execution"])).not.toContain("mawasim.schedule_execution");
    expect(sectionPermissionSelection(["mawasim.view", "mawasim.issue_closing_order"])).not.toContain("mawasim.issue_closing_order");
    expect(sectionPermissionSelection(["mawasim.create_disbursements"])).not.toContain("mawasim.create_disbursements");
    expect(sectionPermissionSelection(["mawasim.view_assigned", "mawasim.create_disbursements"])).toContain("mawasim.create_disbursements");
    expect(sectionPermissionSelection(["mawasim.create_direct_disbursements"])).not.toContain("mawasim.create_direct_disbursements");
    expect(sectionPermissionSelection(["mawasim.view_assigned", "mawasim.create_direct_disbursements"])).toEqual(["mawasim.view_assigned", "mawasim.create_direct_disbursements"]);
    expect(sectionPermissionSelection(["mawasim.view", "mawasim.delete_requests"])).not.toContain("mawasim.delete_requests");
    expect(sectionPermissionSelection(["mawasim.view_assigned", "mawasim.view_requests", "mawasim.delete_requests"])).toEqual(
      expect.arrayContaining(["mawasim.view_assigned", "mawasim.view_requests", "mawasim.delete_requests"]),
    );
    expect(
      sectionPermissionSelection([
        "mawasim.view",
        "mawasim.view_requests",
        "mawasim.approve_requests",
        "mawasim.revoke_approval",
        "mawasim.schedule_execution",
        "mawasim.issue_closing_order",
        "mawasim.delete_requests",
      ]),
    ).toEqual(
      expect.arrayContaining([
        "mawasim.view",
        "mawasim.view_requests",
        "mawasim.approve_requests",
        "mawasim.revoke_approval",
        "mawasim.schedule_execution",
        "mawasim.issue_closing_order",
        "mawasim.delete_requests",
      ]),
    );
  });

  it("hides Mawasim from admin users when permissions are revoked or unchecked", () => {
    for (const adminRole of ["system_admin", "super_admin"]) {
      // When permission is revoked / unchecked for admin (permissions array is empty or lacks mawasim)
      expect(canViewMawasim(adminRole, [])).toBe(false);
      expect(canCreateMawasim(adminRole, [])).toBe(false);
      expect(canManageMawasim(adminRole, [])).toBe(false);

      const menu = getMenuGroupsFromPermissions([], adminRole);
      const mawasimItem = menu.flatMap(g => g.items).find(i => i.path === "/mawasim");
      expect(mawasimItem).toBeUndefined();

      expect(hasRouteAccess("/mawasim", adminRole, [], false)).toBe(false);
      expect(hasRouteAccess("/requests/seasonal", adminRole, [], false)).toBe(false);
    }
  });

  it("grants access to admin users when permission is present", () => {
    for (const adminRole of ["system_admin", "super_admin"]) {
      expect(canViewMawasim(adminRole, ["mawasim.view"])).toBe(true);
      expect(canCreateMawasim(adminRole, ["mawasim.create"])).toBe(true);
      expect(canManageMawasim(adminRole, ["mawasim.manage"])).toBe(true);

      const menu = getMenuGroupsFromPermissions(["mawasim.view"], adminRole);
      const mawasimItem = menu.flatMap(g => g.items).find(i => i.path === "/mawasim");
      expect(mawasimItem).toBeDefined();

      expect(hasRouteAccess("/mawasim", adminRole, ["mawasim.view"], false)).toBe(true);
      expect(hasRouteAccess("/requests/seasonal", adminRole, ["mawasim.view"], false)).toBe(true);
    }
  });

  it("hides Mawasim from non-admin roles and staff by default", () => {
    const nonAdminRoles = [
      "projects_office",
      "project_manager",
      "field_team",
      "quick_response",
      "financial",
      "financial_manager",
      "general_manager",
      "executive_director",
      "corporate_comm",
      "board_chairman",
      "board_member",
      "service_requester",
      "custom_role_12345",
    ];

    for (const role of nonAdminRoles) {
      expect(canViewMawasim(role, [])).toBe(false);
      expect(canCreateMawasim(role, [])).toBe(false);
      expect(canManageMawasim(role, [])).toBe(false);
      expect(canViewMawasim(role, ["*"])).toBe(false);
      expect(canCreateMawasim(role, ["*"])).toBe(false);
      expect(canManageMawasim(role, ["*"])).toBe(false);

      const menu = getMenuGroupsFromPermissions([], role);
      const mawasimItem = menu.flatMap(g => g.items).find(i => i.path === "/mawasim");
      expect(mawasimItem).toBeUndefined();

      expect(hasRouteAccess("/mawasim", role, [], false)).toBe(false);
      expect(hasRouteAccess("/requests/seasonal", role, [], false)).toBe(false);
    }
  });

  it("shows Mawasim and enables fine-grained capabilities once permissions are granted", () => {
    const role = "projects_office";
    const grantedMenu = getMenuGroupsFromPermissions(["mawasim.view"], role);
    const mosquesGroup = grantedMenu.find(g => g.label === "المساجد والطلبات");
    expect(mosquesGroup).toBeDefined();

    const mawasimItem = mosquesGroup?.items.find(i => i.path === "/mawasim");
    expect(mawasimItem).toBeDefined();
    expect(mawasimItem?.label).toBe("مواسم");

    expect(hasRouteAccess("/mawasim", role, ["mawasim.view"], false)).toBe(true);
    expect(hasRouteAccess("/requests/seasonal", role, ["mawasim.view"], false)).toBe(true);

    // View only
    expect(canViewMawasim(role, ["mawasim.view"])).toBe(true);
    expect(canCreateMawasim(role, ["mawasim.view"])).toBe(false);
    expect(canManageMawasim(role, ["mawasim.view"])).toBe(false);
    expect(canViewMawasimRequests(role, ["mawasim.view"])).toBe(false);
    expect(canApproveMawasimRequests(role, ["mawasim.view"])).toBe(false);

    // View + Create (إضافة موسم)
    expect(canCreateMawasim(role, ["mawasim.view", "mawasim.create"])).toBe(true);
    expect(canManageMawasim(role, ["mawasim.view", "mawasim.create"])).toBe(false);

    // View + Settings (إعدادات الموسم) - create must still be false!
    expect(canManageMawasim(role, ["mawasim.view", "mawasim.manage"])).toBe(true);
    expect(canCreateMawasim(role, ["mawasim.view", "mawasim.manage"])).toBe(false);

    // View + View Requests (عرض طلبات برنامج مواسم) - action perms must still be false!
    expect(canViewMawasimRequests(role, ["mawasim.view", "mawasim.view_requests"])).toBe(true);
    expect(canApproveMawasimRequests(role, ["mawasim.view", "mawasim.view_requests"])).toBe(false);
    expect(canRevokeMawasimApproval(role, ["mawasim.view", "mawasim.view_requests"])).toBe(false);
    expect(canScheduleMawasimExecution(role, ["mawasim.view", "mawasim.view_requests"])).toBe(false);
    expect(canIssueMawasimClosingOrder(role, ["mawasim.view", "mawasim.view_requests"])).toBe(false);
    expect(canDeleteMawasimRequests(role, ["mawasim.view", "mawasim.view_requests"])).toBe(false);

    // Each new permission is strictly independent
    expect(canRevokeMawasimApproval(role, ["mawasim.view", "mawasim.view_requests", "mawasim.revoke_approval"])).toBe(true);
    expect(canApproveMawasimRequests(role, ["mawasim.view", "mawasim.view_requests", "mawasim.revoke_approval"])).toBe(false);
    expect(canScheduleMawasimExecution(role, ["mawasim.view", "mawasim.view_requests", "mawasim.schedule_execution"])).toBe(true);
    expect(canIssueMawasimClosingOrder(role, ["mawasim.view", "mawasim.view_requests", "mawasim.schedule_execution"])).toBe(false);
    expect(canIssueMawasimClosingOrder(role, ["mawasim.view", "mawasim.view_requests", "mawasim.issue_closing_order"])).toBe(true);
    expect(canScheduleMawasimExecution(role, ["mawasim.view", "mawasim.view_requests", "mawasim.issue_closing_order"])).toBe(false);

    // All permissions
    const allPerms = [
      "mawasim.view",
      "mawasim.create",
      "mawasim.manage",
      "mawasim.view_requests",
      "mawasim.approve_requests",
      "mawasim.revoke_approval",
      "mawasim.schedule_execution",
      "mawasim.issue_closing_order",
      "mawasim.delete_requests",
    ];
    expect(canCreateMawasim(role, allPerms)).toBe(true);
    expect(canManageMawasim(role, allPerms)).toBe(true);
    expect(canViewMawasimRequests(role, allPerms)).toBe(true);
    expect(canApproveMawasimRequests(role, allPerms)).toBe(true);
    expect(canRevokeMawasimApproval(role, allPerms)).toBe(true);
    expect(canScheduleMawasimExecution(role, allPerms)).toBe(true);
    expect(canIssueMawasimClosingOrder(role, allPerms)).toBe(true);
    expect(canDeleteMawasimRequests(role, allPerms)).toBe(true);

    // requests.create_seasonal_request grants /requests/seasonal access to any role without requiring mawasim.* or super_admin
    expect(isStrictPermission("requests.create_seasonal_request")).toBe(true);
    expect(hasRouteAccess("/requests/seasonal", role, ["requests.create_seasonal_request"], false)).toBe(true);
    expect(hasRouteAccess("/mawasim", role, ["requests.create_seasonal_request"], false)).toBe(false);
  });
});

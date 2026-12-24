export const MAWASIM_CREATE_DISBURSEMENTS_PERMISSION = "mawasim.create_disbursements";
export const MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION = "mawasim.create_direct_disbursements";

export const MAWASIM_PERMISSIONS = [
  { action: "view", id: "mawasim.view", nameAr: "عرض كافة المواسم", nameEn: "View All Seasons", description: "عرض صفحة مواسم وكافة المواسم ومتابعة السعات" },
  { action: "view_assigned", id: "mawasim.view_assigned", nameAr: "عرض المواسم المسندة لك كمدير", nameEn: "View Assigned Seasons", description: "عرض المواسم المسندة للمستخدم كمدير للموسم فقط" },
  { action: "create", id: "mawasim.create", nameAr: "إضافة موسم", nameEn: "Add Season", description: "إضافة مواسم جديدة وفتح فترات التسجيل" },
  { action: "manage", id: "mawasim.manage", nameAr: "إعدادات الموسم", nameEn: "Season Settings", description: "تعديل وضبط إعدادات وسعات خدمات المواسم" },
  { action: "view_requests", id: "mawasim.view_requests", nameAr: "عرض طلبات برنامج مواسم", nameEn: "View Mawasim Requests", description: "عرض قسم طلبات الموسم وتفاصيلها وتصديرها" },
  { action: "approve_requests", id: "mawasim.approve_requests", nameAr: "اعتماد طلبات برنامج مواسم", nameEn: "Approve Mawasim Requests", description: "مراجعة طلبات الموسم واعتماد الكميات أو الاعتذار عنها" },
  { action: "revoke_approval", id: "mawasim.revoke_approval", nameAr: "إلغاء الاعتماد", nameEn: "Revoke Mawasim Approval", description: "إلغاء اعتماد طلبات برنامج مواسم وإعادتها للمراجعة" },
  { action: "schedule_execution", id: "mawasim.schedule_execution", nameAr: "جدولة التنفيذ", nameEn: "Schedule Mawasim Execution", description: "جدولة تنفيذ الطلبات المعتمدة وإصدار وتعديل أوامر العمل" },
  { action: "issue_closing_order", id: "mawasim.issue_closing_order", nameAr: "إصدار أمر الإغلاق", nameEn: "Issue Mawasim Closing Order", description: "رفع وتعديل تقارير الإغلاق الفعلي وإصدار أمر الإغلاق لأوامر العمل والطلبات" },
  { action: "create_disbursements", id: MAWASIM_CREATE_DISBURSEMENTS_PERMISSION, nameAr: "إنشاء أوامر صرف", nameEn: "Create Mawasim Disbursements", description: "عرض تبويب أوامر الصرف وإصدار أوامر الصرف من تقارير إغلاق الموسم" },
  { action: "create_direct_disbursements", id: MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION, nameAr: "إنشاء أمر صرف لمواسم من صفحة أوامر الصرف", nameEn: "Create Mawasim Disbursements from Direct Orders", description: "اختيار الإغلاقات وإصدار أمر صرف لمواسم من صفحة إنشاء أمر صرف مباشر" },
  { action: "delete_requests", id: "mawasim.delete_requests", nameAr: "حذف طلبات برنامج مواسم", nameEn: "Delete Mawasim Requests", description: "حذف طلبات الموسم نهائياً من السجل" },
] as const;

export const MAWASIM_PERMISSION_IDS: string[] = MAWASIM_PERMISSIONS.map(p => p.id);
export const MAWASIM_VIEW_PERMISSIONS = ["mawasim.view", "mawasim.view_assigned"] as const;
export const MAWASIM_REQUEST_ACTION_PERMISSIONS = [
  "mawasim.approve_requests",
  "mawasim.revoke_approval",
  "mawasim.schedule_execution",
  "mawasim.issue_closing_order",
  "mawasim.delete_requests",
] as const;
export const MAWASIM_SUB_PERMISSION_IDS = [
  "mawasim.create",
  "mawasim.manage",
  "mawasim.view_requests",
  MAWASIM_CREATE_DISBURSEMENTS_PERMISSION,
  MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION,
  ...MAWASIM_REQUEST_ACTION_PERMISSIONS,
] as const;

export function hasMawasimSeasonViewPermission(perms: readonly string[] | ReadonlySet<string>): boolean {
  const has = (id: string) => ("has" in perms ? perms.has(id) : perms.includes(id));
  return has("mawasim.view") || has("mawasim.view_assigned");
}

export function isMawasimSubPermission(permission: string): boolean {
  return MAWASIM_SUB_PERMISSION_IDS.includes(permission as (typeof MAWASIM_SUB_PERMISSION_IDS)[number]);
}

export function isMawasimRequestActionPermission(permission: string): boolean {
  return MAWASIM_REQUEST_ACTION_PERMISSIONS.includes(permission as (typeof MAWASIM_REQUEST_ACTION_PERMISSIONS)[number]);
}

export function isMawasimPermission(permission: string): boolean {
  return permission === "mawasim" || permission.startsWith("mawasim.");
}

export function canViewMawasim(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return MAWASIM_PERMISSION_IDS.some(id => perms.includes(id));
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canCreateMawasim(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.create");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canManageMawasim(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.manage");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canViewMawasimRequests(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.view_requests") || MAWASIM_REQUEST_ACTION_PERMISSIONS.some(id => perms.includes(id));
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canApproveMawasimRequests(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.approve_requests");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canRevokeMawasimApproval(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.revoke_approval");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canScheduleMawasimExecution(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.schedule_execution");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canIssueMawasimClosingOrder(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.issue_closing_order");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

export function canDeleteMawasimRequests(roleOrPermissions?: string | readonly string[], permissions?: readonly string[]): boolean {
  const perms = Array.isArray(roleOrPermissions) ? roleOrPermissions : permissions;
  if (perms) {
    return perms.includes("mawasim.delete_requests");
  }
  const role = typeof roleOrPermissions === "string" ? roleOrPermissions : undefined;
  return role === "super_admin" || role === "system_admin";
}

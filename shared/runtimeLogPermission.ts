export const RUNTIME_LOG_PATH = "/runtime-logs";
export const RUNTIME_LOG_DEFAULT_ROLES: readonly string[] = ["super_admin", "system_admin"];

export const RUNTIME_LOG_MODULE = {
  id: "runtime_logs",
  nameAr: "سجل النظام",
  nameEn: "System Logs",
} as const;

export const LEGACY_RUNTIME_LOG_PERMISSION_ID = "runtime_logs.view";

export const RUNTIME_LOG_PERMISSIONS = [
  { id: "runtime_logs.view_actions", moduleId: RUNTIME_LOG_MODULE.id, action: "view_actions", view: "action", nameAr: "عرض سجل الإجراءات", nameEn: "View Action Logs" },
  { id: "runtime_logs.view_exceptions", moduleId: RUNTIME_LOG_MODULE.id, action: "view_exceptions", view: "exception", nameAr: "عرض سجل الاستثناءات", nameEn: "View Exception Logs" },
  { id: "runtime_logs.view_history", moduleId: RUNTIME_LOG_MODULE.id, action: "view_history", view: "history", nameAr: "عرض سجل التغييرات", nameEn: "View Change History" },
  { id: "runtime_logs.view_exception_summary", moduleId: RUNTIME_LOG_MODULE.id, action: "view_exception_summary", view: "summary", nameAr: "عرض ملخّص الأخطاء المتكررة", nameEn: "View Repeated Error Summary" },
] as const;

export type RuntimeLogView = (typeof RUNTIME_LOG_PERMISSIONS)[number]["view"];
export const RUNTIME_LOG_PERMISSION_IDS: readonly string[] = RUNTIME_LOG_PERMISSIONS.map(permission => permission.id);
export const RUNTIME_LOG_PERMISSIONS_BY_VIEW = Object.fromEntries(
  RUNTIME_LOG_PERMISSIONS.map(permission => [permission.view, permission.id]),
) as Record<RuntimeLogView, (typeof RUNTIME_LOG_PERMISSIONS)[number]["id"]>;

export function isRuntimeLogPermission(permission: string) {
  return RUNTIME_LOG_PERMISSION_IDS.includes(permission);
}

export function canOpenRuntimeLogs(permissions: readonly string[]) {
  return permissions.some(isRuntimeLogPermission);
}

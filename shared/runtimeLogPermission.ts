export const RUNTIME_LOG_PATH = "/runtime-logs";
export const RUNTIME_LOG_DEFAULT_ROLES: readonly string[] = ["super_admin", "system_admin"];

export const RUNTIME_LOG_MODULE = {
  id: "runtime_logs",
  nameAr: "سجل النظام",
  nameEn: "System Logs",
} as const;

export const RUNTIME_LOG_PERMISSION = {
  id: "runtime_logs.view",
  moduleId: RUNTIME_LOG_MODULE.id,
  action: "view",
  nameAr: "عرض سجل النظام",
  nameEn: "View System Logs",
} as const;

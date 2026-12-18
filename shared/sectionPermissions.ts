import { requestReportPermissionSelection, requestReportInterventionPrerequisite, requestReportDependentIntervention, RETIRED_REQUEST_REPORT_PERMISSIONS } from "./requestReportPermissions";
import { beneficiaryPermissionSelection, BENEFICIARY_LOG_ACTIONS, RETIRED_BENEFICIARY_PERMISSIONS } from "./beneficiaryPermissions";
import { calendarPermissionSelection, RETIRED_CALENDAR_PERMISSIONS } from "./calendarPermissions";
import { linkedPermissionPrerequisites, LINKED_PERMISSION_TARGETS } from "./linkedPermissionDependencies";
import { progressInvoicePermissionSelection, PROGRESS_INVOICE_PERMISSION_IDS } from "./progressInvoicePermissions";
import { progressReportPermissionSelection, PROGRESS_REPORT_PERMISSION_IDS } from "./progressReportPermissions";
import { hasMawasimSeasonViewPermission, isMawasimRequestActionPermission, isMawasimSubPermission, MAWASIM_REQUEST_ACTION_PERMISSIONS } from "./mawasimPermissions";
import { projectPermissionSelection, PROJECT_PERMISSION_IDS } from "./projectPermissions";
import { HOME_BANNER_PERMISSION_IDS } from "./homeBanner";
import { LEGACY_RUNTIME_LOG_PERMISSION_ID } from "./runtimeLogPermission";

export const RETIRED_SECTION_PERMISSIONS = [
  LEGACY_RUNTIME_LOG_PERMISSION_ID,
  "fund.transfer",
  "settings_home_banner.create",
  ...RETIRED_REQUEST_REPORT_PERMISSIONS,
  ...RETIRED_BENEFICIARY_PERMISSIONS,
  ...RETIRED_CALENDAR_PERMISSIONS,
];
export function sectionPermissionSelection(permissions: string[]) {
  const normalized = projectPermissionSelection(progressReportPermissionSelection(progressInvoicePermissionSelection(permissions)));
  const selected = requestReportPermissionSelection(beneficiaryPermissionSelection(calendarPermissionSelection(normalized)))
    .filter(p =>
      !RETIRED_SECTION_PERMISSIONS.includes(p) &&
      p !== "requests" &&
      p !== "sedana_requests" &&
      p !== "mawasim" &&
      (!isMawasimSubPermission(p) || hasMawasimSeasonViewPermission(normalized)) &&
      sectionPermissionPrerequisites(p).every(required => normalized.includes(required)),
    );
  return selected.filter(p => p !== "escalation" || selected.includes("escalation.delayed_requests") || selected.includes("escalation.delayed_beneficiaries"));
}
export function sectionPermissionPrerequisite(permission: string): string | null {
  if (["projects.edit_support_and_fees", "projects.add_receipt_voucher"].includes(permission)) return "projects.financials";
  if (permission !== "projects.view" && PROJECT_PERMISSION_IDS.includes(permission)) return "projects.view";
  if (permission !== "progress_reports.view" && PROGRESS_REPORT_PERMISSION_IDS.includes(permission)) return "progress_reports.view";
  if (permission.startsWith("progress_invoices.") && permission !== "progress_invoices.view") return "progress_invoices.view";
  if (isMawasimRequestActionPermission(permission)) return "mawasim.view_requests";
  if (permission !== "settings_home_banner.view" && HOME_BANNER_PERMISSION_IDS.includes(permission)) return "settings_home_banner.view";
  return BENEFICIARY_LOG_ACTIONS.includes(permission) ? "beneficiary_evaluations.evaluations_log" : requestReportInterventionPrerequisite(permission);
}
export function sectionPermissionDependents(permission: string): string[] {
  const report = requestReportDependentIntervention(permission);
  return [
    ...(permission === "projects.view" ? PROJECT_PERMISSION_IDS.filter(id => id !== permission) : []),
    ...(permission === "projects.financials" ? ["projects.edit_support_and_fees", "projects.add_receipt_voucher"] : []),
    ...(permission === "progress_reports.view" ? PROGRESS_REPORT_PERMISSION_IDS.filter(id => id !== permission) : []),
    ...(permission === "progress_invoices.view" ? PROGRESS_INVOICE_PERMISSION_IDS.filter(id => id !== permission) : []),
    ...(permission === "mawasim.view_requests" ? [...MAWASIM_REQUEST_ACTION_PERMISSIONS] : []),
    ...(permission === "settings_home_banner.view" ? HOME_BANNER_PERMISSION_IDS.filter(id => id !== permission) : []),
    ...(permission === "beneficiary_evaluations.evaluations_log" ? BENEFICIARY_LOG_ACTIONS : report ? [report] : []),
    ...LINKED_PERMISSION_TARGETS.filter(target => linkedPermissionPrerequisites(target).includes(permission)),
  ];
}
export function sectionPermissionPrerequisites(permission: string): string[] {
  const prerequisite = sectionPermissionPrerequisite(permission);
  return [
    ...(["projects.edit_support_and_fees", "projects.add_receipt_voucher"].includes(permission) ? ["projects.view"] : []),
    ...(prerequisite ? [prerequisite] : []), ...linkedPermissionPrerequisites(permission),
  ];
}

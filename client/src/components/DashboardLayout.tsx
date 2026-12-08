import { canManageMawasim, canViewMawasim } from "@shared/mawasim";
import { RUNTIME_LOG_MODULE, RUNTIME_LOG_PATH, canOpenRuntimeLogs } from "@shared/runtimeLogPermission";
import { BOARD_ANALYTICS_PERMISSION_IDS } from "@shared/boardAnalyticsPermissions";
import { REQUEST_LIST_ENTRY_PERMISSIONS } from "@shared/requestPermissions";
import { custodyAccess } from "@shared/custodyPermissions";
import { useAuth } from "@/_core/hooks/useAuth";
import { isDashboardViewerUser } from "@/lib/dashboardViewer";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Users,
  Building2,
  FileText,
  Settings,
  Bell,
  MapPin,
  ClipboardList,
  BarChart3,
  Wallet,
  Landmark,
  Handshake,
  Palette,
  UserCog,
  ChevronDown,
  Calculator,
  Truck,
  Receipt,
  CheckSquare,
  Banknote,
  TrendingUp,
  Clock,
  Shield,
  Briefcase,
  Layers,
  ShieldAlert,
  Activity,
  AlertTriangle,
  Languages,
  LifeBuoy,
  Coins,
  Crown,
  BadgeCheck,
  PieChart,
  HeartHandshake,
  ShoppingCart,
  ShoppingBag,
  Boxes,
  FileSpreadsheet,
  X,
} from "lucide-react";
import { CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Link, useLocation } from "wouter";
import { DashboardLayoutSkeleton } from './DashboardLayoutSkeleton';
import { Button } from "./ui/button";
import { ROLE_LABELS } from "@shared/constants";
import { useTheme } from "@/contexts/ThemeContext";

// مجموعات القائمة حسب الدور
type MenuItem = { icon: any; label: string; path: string };
type MenuGroup = { label: string; items: MenuItem[] };

const getMenuGroups = (role: string, isEn?: boolean, customRoleNameAr?: string, customRoleNameEn?: string): MenuGroup[] => {
  const groups: MenuGroup[] = [];

  const isExecDirector =
    ["general_manager", "executive_director"].includes(role) ||
    customRoleNameAr === "المدير التنفيذي" ||
    customRoleNameEn?.toLowerCase() === "executive director";

  const isProcurementOfficer =
    role === "procurement_officer" ||
    customRoleNameAr === "مسؤول المشتريات" ||
    customRoleNameEn?.toLowerCase() === "procurement officer";

  // تخصيص شاشة لمسؤول المشتريات (عروض الأسعار وسدانة)
  if (isProcurementOfficer) {
    const items: MenuItem[] = [
      { icon: Receipt, label: isEn ? "Quotations" : "عروض الأسعار", path: "/quotations" },
      { icon: Receipt, label: isEn ? "Sedana Quotations" : "عروض أسعار سدانة", path: "/sedana-quotations" },
    ];
    if (role !== "service_requester") {
      items.push({ icon: Wallet, label: isEn ? "Financial Custody" : "العهد المالية", path: "/custody-requests" });
    }
    return [
      {
        label: isEn ? "Procurement" : "المشتريات",
        items,
      },
    ];
  }

  // صفحة الرئيسية المستقلة أعلى الأقسام
  if (role !== "dashboard_viewer" && (["super_admin", "system_admin"].includes(role) || isExecDirector || role !== "service_requester")) {
    groups.push({
      label: "",
      items: [{ icon: LayoutDashboard, label: isEn ? "Dashboard" : "الرئيسية", path: "/dashboard" }],
    });
  }

  // لوحات المعلومات
  const mainItems: MenuItem[] = [];
  if (role === "board_member") {
    mainItems.push({ icon: PieChart, label: isEn ? "Executive Management Dashboard" : "لوحة الإدارة العليا", path: "/board-analytics" });
  }
  if (mainItems.length > 0) {
    groups.push({
      label: isEn ? "Dashboards" : "لوحات المعلومات",
      items: mainItems,
    });
  }

  // 1. المساجد والطلبات
  if (["super_admin", "system_admin", "projects_office", "general_manager", "executive_director"].includes(role) || isExecDirector) {
    const items = [
      { icon: Building2, label: "المساجد", path: "/mosques" },
      { icon: MapPin, label: "خريطة المساجد", path: "/mosques/map" },
      { icon: FileText, label: isEn ? "Requests" : "الطلبات", path: "/requests" },
      { icon: AlertTriangle, label: isEn ? "Admin Escalation" : "التصعيد الإداري", path: "/escalation" },
    ];
    if (["super_admin", "system_admin", "general_manager", "executive_director"].includes(role) || isExecDirector) {
      items.push({ icon: ShieldAlert, label: "تقارير الطلبات", path: "/pending-reports" });
    }
    items.push({ icon: Clock, label: "تقويم المواعيد", path: "/field-visits/calendar" });
    items.push({ icon: HeartHandshake, label: isEn ? "Beneficiary Satisfaction" : "رضا المستفيدين", path: "/beneficiary-satisfaction" });
    groups.push({
      label: isEn ? "Mosques and Requests" : "المساجد والطلبات",
      items,
    });
  }

  // 2. الهندسة والمشاريع
  if (["super_admin", "system_admin", "projects_office", "project_manager", "field_team", "general_manager", "executive_director"].includes(role) || isExecDirector) {
    const items: MenuItem[] = [];
    if (["super_admin", "system_admin", "projects_office", "project_manager", "general_manager", "executive_director"].includes(role) || isExecDirector) {
      items.push({ icon: ClipboardList, label: "المشاريع", path: "/projects" });
      items.push({ icon: FileText, label: "تقارير المشاريع", path: "/project-reports" });
    }
    if (["super_admin", "system_admin", "projects_office", "project_manager", "general_manager", "executive_director"].includes(role) || isExecDirector) {
      items.push({ icon: TrendingUp, label: "تقارير الإنجاز", path: "/progress-reports" });
      items.push({ icon: FileSpreadsheet, label: "المستخلصات", path: "/progress-invoices" });
      items.push({ icon: BarChart3, label: "التقارير الفنية", path: "/reports" });
    }
    if (role === "field_team") {
      items.push({ icon: MapPin, label: "الزيارات الميدانية", path: "/field-visits" });
      items.push({ icon: Clock, label: "تقويم المواعيد", path: "/field-visits/calendar" });
    }
    if (items.length > 0) {
      groups.push({
        label: isEn ? "Engineering & Projects" : "الهندسة والمشاريع",
        items,
      });
    }
  }

  // 3. المشتريات والمالية
  if (["super_admin", "system_admin", "projects_office", "financial", "general_manager", "executive_director"].includes(role) || isExecDirector) {
    const items = [
      { icon: Truck, label: "الموردون", path: "/suppliers" },
      { icon: Calculator, label: "إعداد جداول الكميات", path: "/boq-preparations" },
      { icon: Receipt, label: "عروض الأسعار", path: "/quotations" },
      { icon: FileText, label: "العقود", path: "/contracts" },
      { icon: Banknote, label: "طلبات الصرف", path: "/disbursements" },
      { icon: FileText, label: "أوامر الصرف", path: "/disbursement-orders" },
      { icon: Coins, label: "سندات القبض", path: "/receipt-vouchers" },
      { icon: Landmark, label: "الصندوق", path: "/fund" },
      { icon: Wallet, label: isEn ? "Financial Custody" : "العهد المالية", path: "/custody-requests" },
      { icon: BarChart3, label: "التقرير المالي", path: "/financial-report" },
    ];
    groups.push({
      label: isEn ? "Procurement & Finance" : "المشتريات والمالية",
      items,
    });

    if (role === "super_admin") {
      const inventoryItems = [
        { icon: Receipt, label: isEn ? "Sedana Quotations" : "عروض أسعار سدانة", path: "/sedana-quotations" },
        { icon: ShoppingBag, label: isEn ? "Sedana Finance" : "مالية سدانة", path: "/orders-and-letters" },
        { icon: ShoppingCart, label: "أوامر الشراء", path: "/purchase-orders" },
        { icon: HeartHandshake, label: "المسؤولية المجتمعية", path: "/csr-letters" },
        { icon: Boxes, label: "المستودع الافتراضي", path: "/sedana-warehouse" },
      ];
      groups.push({
        label: isEn ? "Inventory Management" : "إدارة المخزون",
        items: inventoryItems,
      });
    } else if (role === "executive_director" || isExecDirector) {
      groups.push({
        label: isEn ? "Inventory Management" : "إدارة المخزون",
        items: [
          { icon: Receipt, label: isEn ? "Sedana Quotations" : "عروض أسعار سدانة", path: "/sedana-quotations" },
        ],
      });
    } else if (role === "financial") {
      groups.push({
        label: isEn ? "Inventory Management" : "إدارة المخزون",
        items: [
          { icon: ShoppingBag, label: isEn ? "Sedana Finance" : "مالية سدانة", path: "/orders-and-letters" },
        ],
      });
    }
  } else if (role !== "service_requester") {
    // يظهر لكل موظفي وأدوار النظام باستثناء طالب الخدمة
    groups.push({
      label: isEn ? "Procurement & Finance" : "المشتريات والمالية",
      items: [
        { icon: Wallet, label: isEn ? "Financial Custody" : "العهد المالية", path: "/custody-requests" },
      ],
    });
  }

  // الاستجابة السريعة
  if (role === "quick_response") {
    groups.push({
      label: isEn ? "Requests" : "الطلبات",
      items: [{ icon: FileText, label: isEn ? "Requests" : "الطلبات", path: "/requests" }],
    });
  }

  // الاتصال المؤسسي
  if (["super_admin", "system_admin", "corporate_comm", "general_manager", "executive_director"].includes(role) || isExecDirector) {
    const items = [
      { icon: Handshake, label: "الشركاء", path: "/partners" },
    ];
    if (role === "corporate_comm") {
      items.push({ icon: Palette, label: "الهوية البصرية", path: "/branding" });
      items.push({ icon: BarChart3, label: "التقارير", path: "/reports" });
    }
    groups.push({
      label: isEn ? "Corporate Communication" : "الاتصال المؤسسي",
      items,
    });
  }

  // 4. إدارة المستخدمين (للمدراء)
  if (["super_admin", "system_admin", "general_manager", "executive_director"].includes(role) || isExecDirector) {
    groups.push({
      label: isEn ? "User Management" : "إدارة المستخدمين",
      items: [
        { icon: Users, label: "إدارة المستخدمين", path: "/staff" },
        { icon: CheckSquare, label: "إدارة المستفيدين", path: "/requester-approvals" },
      ],
    });
  }

  // 5. الدعم الفني (لكل الأدوار المسجلة)
  groups.push({
    label: isEn ? "Support" : "الدعم الفني",
    items: [{ icon: LifeBuoy, label: isEn ? "Technical Support" : "الدعم الفني", path: "/support" }],
  });

  // 6. الإعدادات (للمدراء)
  if (["super_admin", "system_admin"].includes(role)) {
    groups.push({
      label: isEn ? "Settings" : "الإعدادات",
      items: [
        { icon: Settings, label: "مركز الإعدادات", path: "/settings" },
      ],
    });
  }

  return groups;
};

// بناء قائمة التنقل للمستخدمين ذوي الأدوار المخصصة بناءً على صلاحياتهم الفعلية
// معرّفات الصلاحيات مطابقة لـ PERMISSIONS_STRUCTURE في RoleEdit.tsx
export const getMenuGroupsFromPermissions = (permissions: string[], role: string, isEn?: boolean, customRoleNameAr?: string, customRoleNameEn?: string): MenuGroup[] => {
  const has = (p: string) => permissions.includes(p);
  const groups: MenuGroup[] = [];

  const isExecDirector =
    ["general_manager", "executive_director"].includes(role) ||
    customRoleNameAr === "المدير التنفيذي" ||
    customRoleNameEn?.toLowerCase() === "executive director";

  const isProcurementOfficer =
    role === "procurement_officer" ||
    customRoleNameAr === "مسؤول المشتريات" ||
    customRoleNameEn?.toLowerCase() === "procurement officer";

  // صفحة الرئيسية المستقلة أعلى الأقسام: تظهر لمسؤول المشتريات فقط إذا تم تفعيل صلاحية dashboard له صراحة، وتظهر للمدراء وباقي الأدوار
  const canSeeDashboard = isProcurementOfficer
    ? (has("dashboard") || has("dashboard.view") || has("*"))
    : (["super_admin", "system_admin"].includes(role) || isExecDirector || has("dashboard") || has("dashboard.view") || role !== "service_requester");

  if (role !== "dashboard_viewer" && canSeeDashboard) {
    groups.push({
      label: "",
      items: [{ icon: LayoutDashboard, label: isEn ? "Dashboard" : "الرئيسية", path: "/dashboard" }],
    });
  }

  // لوحات المعلومات
  const mainItems: MenuItem[] = [];
  const hasAnyInfoDashboardTab =
    has("information_dashboard.digital_screen") ||
    has("information_dashboard.mosques") ||
    has("information_dashboard.requests") ||
    has("information_dashboard.procurement") ||
    has("information_dashboard.financial");

  if (hasAnyInfoDashboardTab) {
    mainItems.push({ icon: Layers, label: isEn ? "Information Dashboard" : "لوحة المعلومات", path: "/information-dashboard" });
  }
  if (has("board_chairman")) {
    mainItems.push({ icon: BadgeCheck, label: isEn ? "Financial Approval Center" : "مركز الاعتماد المالي", path: "/board-executive" });
  }
  if (BOARD_ANALYTICS_PERMISSION_IDS.some(permission => has(permission))) {
    mainItems.push({ icon: PieChart, label: isEn ? "Executive Management Dashboard" : "لوحة الإدارة العليا", path: "/board-analytics" });
  }
  if (mainItems.length > 0) {
    groups.push({
      label: isEn ? "Dashboards" : "لوحات المعلومات",
      items: mainItems,
    });
  }

  // 1. المساجد والطلبات
  const mosqueItems: MenuItem[] = [];
  if (canViewMawasim(role, permissions)) mosqueItems.push({ icon: Clock, label: isEn ? "Mawasim" : "مواسم", path: "/mawasim" });
  if (has("mosques.view")) mosqueItems.push({ icon: Building2, label: "المساجد", path: "/mosques" });
  if (has("mosque_map.view")) mosqueItems.push({ icon: MapPin, label: "خريطة المساجد", path: "/mosques/map" });
  if (REQUEST_LIST_ENTRY_PERMISSIONS.some(has)) mosqueItems.push({ icon: FileText, label: isEn ? "Requests" : "الطلبات", path: "/requests" });
  if (has("escalation.delayed_requests") || has("escalation.delayed_beneficiaries")) {
    mosqueItems.push({ icon: AlertTriangle, label: isEn ? "Admin Escalation" : "التصعيد الإداري", path: "/escalation" });
  }
  if (["field_visit", "quick_response", "quick_request", "final_report"].some(type => has(`pending_reports.view_${type}`))) {
    mosqueItems.push({ icon: ShieldAlert, label: "تقارير الطلبات", path: "/pending-reports" });
  }
  if (["view_field_visit", "view_quick_response", "view_final_report", "view_custom", "view_own", "create_custom"].some(action => has(`appointments.${action}`))) mosqueItems.push({ icon: Clock, label: "تقويم المواعيد", path: "/field-visits/calendar" });
  if (
    has("beneficiary_evaluations.view") ||
    has("beneficiary_evaluations.evaluations_log")
  ) {
    mosqueItems.push({ icon: HeartHandshake, label: isEn ? "Beneficiary Satisfaction" : "رضا المستفيدين", path: "/beneficiary-satisfaction" });
  }

  if (mosqueItems.length > 0) {
    groups.push({
      label: isEn ? "Mosques and Requests" : "المساجد والطلبات",
      items: mosqueItems
    });
  }

  // 2. الهندسة والمشاريع
  const engineeringItems: MenuItem[] = [];
  if (has("projects.view")) {
    engineeringItems.push({ icon: ClipboardList, label: "المشاريع", path: "/projects" });
  }
  if (has("progress_reports.view")) {
    engineeringItems.push({ icon: TrendingUp, label: "تقارير الإنجاز", path: "/progress-reports" });
  }
  if (has("progress_invoices.view")) {
    engineeringItems.push({ icon: FileSpreadsheet, label: "المستخلصات", path: "/progress-invoices" });
  }
  if (has("project_reports") || has("project_reports.view") || has("project_reports.create")) {
    engineeringItems.push({ icon: FileText, label: "تقارير المشاريع", path: "/project-reports" });
  }
  if (has("reports.view_stats") || has("reports.export_data") || has("reports")) {
    engineeringItems.push({ icon: BarChart3, label: "التقارير الفنية", path: "/reports" });
  }
  if (engineeringItems.length > 0) {
    groups.push({
      label: isEn ? "Engineering & Projects" : "الهندسة والمشاريع",
      items: engineeringItems,
    });
  }

  // 3. المشتريات والمالية
  const finItems: MenuItem[] = [];
  if (has("suppliers") || has("suppliers.view")) finItems.push({ icon: Truck, label: "الموردون", path: "/suppliers" });
  if (has("boq") || has("boq.view")) {
    finItems.push({ icon: Calculator, label: "إعداد جداول الكميات", path: "/boq-preparations" });
  }
  if (has("quotations.view") || has("sedana_quotations.view")) {
    finItems.push({ icon: Receipt, label: "عروض الأسعار", path: "/quotations" });
  }
  const VALID_APPROVAL_PERMS = [
    "financial_approval.progress_invoices",
    "financial_approval.disbursement_requests",
    "financial_approval.disbursement_orders",
    "financial_approval.custody_requests",
    "financial_approval.receipt_vouchers",
    "financial_approval.contracts",
    "financial_approval.purchase_orders",
    "financial_approval.progress_reports",
  ];
  if (permissions.some(p => VALID_APPROVAL_PERMS.includes(p))) {
    finItems.push({ icon: CheckSquare, label: isEn ? "Approvals" : "الاعتمادات", path: "/financial-approval" });
  }
  if (has("contracts") || has("contracts.view") || has("contracts.template_view")) {
    finItems.push({ icon: FileText, label: "العقود", path: "/contracts" });
  }
  if (has("disbursements") || has("disbursements.view") || has("disbursement_requests")) {
    finItems.push({ icon: Banknote, label: "طلبات الصرف", path: "/disbursements" });
  }
  if (has("disbursement_orders") || has("disbursement_orders.view")) {
    finItems.push({ icon: FileText, label: "أوامر الصرف", path: "/disbursement-orders" });
  }
  if (has("receipt_vouchers") || has("receipt_vouchers.view")) {
    finItems.push({ icon: Coins, label: "سندات القبض", path: "/receipt-vouchers" });
  }
  if (has("fund") || has("fund.view") || has("fund.export")) {
    finItems.push({ icon: Landmark, label: "الصندوق", path: "/fund" });
  }
  if (custodyAccess({ role, customRole: { nameAr: customRoleNameAr, nameEn: customRoleNameEn } }, permissions).canEnter) {
    finItems.push({ icon: Wallet, label: isEn ? "Financial Custody" : "العهد المالية", path: "/custody-requests" });
  }
  if (
    has("financial_reports") ||
    has("financial_report") ||
    has("financial_reports.projects") ||
    has("financial_reports.disbursements") ||
    has("financial_reports.contracts") ||
    has("financial_reports.disbursement_orders") ||
    has("financial_reports.receipt_vouchers") ||
    has("financial_reports.export")
  ) {
    finItems.push({ icon: BarChart3, label: "التقرير المالي", path: "/financial-report" });
  }

  if (finItems.length > 0) {
    groups.push({
      label: isEn ? "Procurement & Finance" : "المشتريات والمالية",
      items: finItems
    });
  }

  // 4. إدارة المخزون
  const inventoryItems: MenuItem[] = [];
  const canSeeSedanaQuotations = has("sedana_quotations.view");

  if (canSeeSedanaQuotations) {
    inventoryItems.push({ icon: Receipt, label: isEn ? "Sedana Quotations" : "عروض أسعار سدانة", path: "/sedana-quotations" });
  }
  const canSeeOrdersAndLetters =
    has("orders_and_letters.disbursement_orders") ||
    has("orders_and_letters.csr_letters") ||
    has("orders_and_letters.purchase_orders") ||
    permissions.some(p => p.startsWith("orders_and_letters."));

  if (canSeeOrdersAndLetters) {
    inventoryItems.push({ icon: ShoppingBag, label: isEn ? "Sedana Finance" : "مالية سدانة", path: "/orders-and-letters" });
  }
  if (has("purchase_orders.view") || has("purchase_orders")) {
    inventoryItems.push({ icon: ShoppingCart, label: "أوامر الشراء", path: "/purchase-orders" });
  }
  if (has("csr_letters.view") || has("csr_letters")) {
    inventoryItems.push({ icon: HeartHandshake, label: "المسؤولية المجتمعية", path: "/csr-letters" });
  }
  if (has("sedana_warehouse.view") || has("sedana_warehouse")) {
    inventoryItems.push({ icon: Boxes, label: "المستودع الافتراضي", path: "/sedana-warehouse" });
  }
  if (inventoryItems.length > 0) {
    groups.push({
      label: isEn ? "Inventory Management" : "إدارة المخزون",
      items: inventoryItems,
    });
  }

  // 4. الاتصال المؤسسي والشركاء
  const commItems: MenuItem[] = [];
  if (has("partners") || has("partners.view")) commItems.push({ icon: Handshake, label: "الشركاء", path: "/partners" });
  if (commItems.length > 0) groups.push({ label: "الاتصال المؤسسي", items: commItems });

  // 5. إدارة المستخدمين
  const userManagementItems: MenuItem[] = [];
  if (has("staff_users.view") || has("staff_roles.view") || has("staff_custom_roles.view")) {
    userManagementItems.push({ icon: Users, label: "إدارة المستخدمين", path: "/staff" });
  }
  if (
    has("requester_accounts.view") ||
    has("requester_exceptions.view") ||
    has("requester_donations.view") ||
    has("requester_inquiries.view") ||
    has("requester_sedana.view")
  ) {
    userManagementItems.push({ icon: CheckSquare, label: "إدارة المستفيدين", path: "/requester-approvals" });
  }
  if (userManagementItems.length > 0) {
    groups.push({
      label: isEn ? "User Management" : "إدارة المستخدمين",
      items: userManagementItems,
    });
  }

  // 5. الدعم الفني
  const supportItems: MenuItem[] = [];
  if (permissions.includes("Create_Ticket") || permissions.includes("View_Tickets") || ["super_admin", "system_admin"].includes(role)) {
    supportItems.push({ icon: LifeBuoy, label: isEn ? "Technical Support" : "الدعم الفني", path: "/support" });
  }
  if (supportItems.length > 0) {
    groups.push({
      label: isEn ? "Support" : "الدعم الفني",
      items: supportItems,
    });
  }

  // 6. الإعدادات
  const settingsItems: MenuItem[] = [];
  const hasFormsPerm = has("*") || permissions.some((p) => p.startsWith("forms_customization"));
  const hasNotifPerm = has("*") || permissions.some((p) => p.startsWith("staff_notifications") || p.startsWith("notification_center."));
  const hasOrgPerm = has("*") || permissions.some((p) => p.startsWith("settings_org"));
  const hasHomeBannerPerm = permissions.some((p) => p.startsWith("settings_home_banner."));

  // لا يظهر قسم مركز الإعدادات إلا إذا كان الشخص أو الدور يملك صلاحية واحدة على الأقل من أقسام:
  // 1. تخصيص النماذج (forms_customization)
  // 2. تخصيص الإشعارات ومركز الإشعارات
  // 3. إعدادات الجمعية (settings_org)
  // 4. إعدادات بانر الصفحة الرئيسية (settings_home_banner)
  const canViewSettingsCenter = hasFormsPerm || hasNotifPerm || hasOrgPerm || hasHomeBannerPerm;

  if (canViewSettingsCenter) {
    settingsItems.push({ icon: Settings, label: "مركز الإعدادات", path: "/settings" });
  }
  if (canOpenRuntimeLogs(permissions)) {
    settingsItems.push({ icon: Activity, label: isEn ? RUNTIME_LOG_MODULE.nameEn : RUNTIME_LOG_MODULE.nameAr, path: RUNTIME_LOG_PATH });
  }
  if (settingsItems.length > 0) {
    groups.push({
      label: isEn ? "Settings" : "الإعدادات",
      items: settingsItems,
    });
  }

  return groups;
};

// دالة مساعدة لاستخراج جميع العناصر بالترتيب
const getMenuItems = (role: string) => getMenuGroups(role).flatMap(g => g.items);

const SIDEBAR_SCROLL_KEY = "tamam_sidebar_scroll_top";
const SIDEBAR_EXPANDED_GROUP_KEY = "tamam_sidebar_expanded_group";

// دالة مساعدة لتحديد ما إذا كان المسار يتبع لعنصر في القائمة (بما في ذلك المسارات الفرعية)
export const isItemActive = (itemPath: string, currentPath: string, allItems: Pick<MenuItem, "path">[]): boolean => {
  const cleanPath = currentPath.split("?")[0].split("#")[0];
  if (cleanPath === itemPath) return true;

  // مسارات فرعية مخصصة تتبع لعناصر محددة
  if (itemPath === "/staff" && (cleanPath.startsWith("/users") || cleanPath.startsWith("/roles") || cleanPath.startsWith("/job-positions"))) {
    return true;
  }
  if (itemPath === "/sedana-warehouse" && (
    cleanPath.startsWith("/sedana-execution") ||
    cleanPath.startsWith("/sedana-bulk-purchasing") ||
    cleanPath.startsWith("/sedana-warehouse/")
  )) {
    return true;
  }
  if (itemPath === "/settings" && (cleanPath.startsWith("/organization-settings") || cleanPath.startsWith("/categories") || cleanPath.startsWith("/settings/home-banner"))) {
    return true;
  }
  if (itemPath === "/purchase-orders" && cleanPath.startsWith("/purchase-orders/")) {
    return true;
  }
  if (itemPath === "/csr-letters" && cleanPath.startsWith("/csr-letters/")) {
    return true;
  }

  // تحقق عام من أن المسار الحالي فرع من مسار العنصر (مثل /projects/new يتبع /projects)
  if (itemPath !== "/" && itemPath !== "/dashboard" && cleanPath.startsWith(itemPath + "/")) {
    // التأكد من عدم وجود عنصر آخر أكثر دقة وتحديداً في القائمة
    const hasMoreSpecific = allItems.some(
      other => other.path !== itemPath && (
        cleanPath === other.path ||
        (other.path !== "/" && other.path !== "/dashboard" && cleanPath.startsWith(other.path + "/") && other.path.length > itemPath.length)
      )
    );
    return !hasMoreSpecific;
  }

  return false;
};

export const resolveExpandedSidebarGroup = (
  menuGroups: Array<{ label: string; items: Array<Pick<MenuItem, "path">> }>,
  location: string,
  selectedGroup: string | null | undefined,
  storedGroup?: string | null,
): string | null => {
  const validLabels = new Set(menuGroups.filter(group => Boolean(group.label)).map(group => group.label));
  if (selectedGroup === null) return null;
  if (selectedGroup !== undefined && validLabels.has(selectedGroup)) {
    return selectedGroup;
  }

  const allItems = menuGroups.flatMap(g => g.items);
  const activeGroup = menuGroups.find(
    group => Boolean(group.label) && group.items.some(item => isItemActive(item.path, location, allItems))
  );
  if (activeGroup) return activeGroup.label;

  if (storedGroup && validLabels.has(storedGroup)) {
    return storedGroup;
  }

  return menuGroups.find(group => Boolean(group.label))?.label ?? null;
};

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 295;
const MIN_WIDTH = 240;
const MAX_WIDTH = 480;

export default function DashboardLayout({
  children,
  defaultCollapsed = false,
  tabletNavigation = false,
}: {
  children: React.ReactNode;
  defaultCollapsed?: boolean;
  tabletNavigation?: boolean;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    const parsed = saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
    return parsed < 290 ? DEFAULT_WIDTH : parsed;
  });
  const { loading, user } = useAuth();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading) {
    return <DashboardLayoutSkeleton />
  }

  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-8 p-8 max-w-md w-full">
          <div className="w-16 h-16 rounded-xl gradient-primary flex items-center justify-center">
            <Building2 className="w-8 h-8 text-white" />
          </div>
          <div className="flex flex-col items-center gap-6">
            <h1 className="text-2xl font-semibold tracking-tight text-center">
              يرجى تسجيل الدخول للمتابعة
            </h1>
            <p className="text-sm text-muted-foreground text-center max-w-sm">
              الوصول إلى لوحة التحكم يتطلب تسجيل الدخول
            </p>
          </div>
          <Link href="/login">
            <Button
              size="lg"
              className="w-full gradient-primary text-white shadow-lg hover:shadow-xl transition-all"
            >
              تسجيل الدخول
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  // إعادة توجيه طالب الخدمة إلى لوحة تحكمه الخاصة إذا حاول الوصول لصفحة إدارية
  // نسمح له بالوصول لصفحات مشتركة مثل الإشعارات والملف الشخصي وتفاصيل المساجد
  if (user.role === "service_requester" && !isDashboardViewerUser(user)) {
    const isSharedPage =
      window.location.pathname === "/notifications" ||
      window.location.pathname === "/profile" ||
      window.location.pathname.startsWith("/mosques/") ||
      window.location.pathname === "/requester/mosques/new" ||
      window.location.pathname.replace(/\/$/, "") === RUNTIME_LOG_PATH;

    if (!isSharedPage) {
      window.location.href = "/requester";
      return (
        <div className="flex items-center justify-center min-h-screen">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
            <p className="mt-4 text-muted-foreground">جاري التحويل...</p>
          </div>
        </div>
      );
    }

    return <RequesterLayout>{children}</RequesterLayout>;
  }

  return (
    <SidebarProvider
      defaultOpen={!defaultCollapsed}
      includeTablet={tabletNavigation}
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth} tabletNavigation={tabletNavigation}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

// تخطيط مخصص لطالب الخدمة (المستفيد) بدون قائمة جانبية (Sidebar) مع هيدر علوي متناسق
function RequesterLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const [, setLocation] = useLocation();
  const { theme, toggleTheme, switchable } = useTheme();

  const { data: orgSettings } = trpc.organization.getSettings.useQuery();

  const { data: unreadCount } = trpc.notifications.getUnreadCount.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 10000,
  });

  const mainLogoSrc = orgSettings?.logoUrl || orgSettings?.secondaryLogoUrl || '/logo.svg';
  const orgName = orgSettings?.organizationName || 'بوابة تمام';
  const orgNameShort = orgSettings?.organizationNameShort || 'للعناية بالمساجد';

  return (
    <div className="min-h-screen bg-background">
      {/* شريط التنقل العلوي للمستفيد */}
      <header className="sticky top-0 z-50 bg-background/95 backdrop-blur border-b border-border shadow-sm">
        <div className="container mx-auto px-4">
          <div className="flex items-center justify-between h-14 sm:h-16">
            <Link href="/requester" className="flex items-center gap-2 sm:gap-3 min-w-0">
              <img
                src={mainLogoSrc}
                alt="شعار بوابة تمام"
                className="h-8.5 w-8.5 sm:h-10 sm:w-auto shrink-0 object-contain"
              />
              <div className="min-w-0">
                <h1 className="font-bold text-sm sm:text-lg text-foreground truncate">{orgName}</h1>
                <p className="hidden sm:block text-[10px] text-muted-foreground truncate">{orgNameShort}</p>
              </div>
            </Link>

            <div className="flex items-center gap-2 sm:gap-4 shrink-0">
              {/* الإشعارات */}
              <Link href="/notifications">
                <Button variant="ghost" size="icon" className="relative h-9 w-9 rounded-full">
                  <Bell className="w-5 h-5" />
                  {unreadCount && unreadCount > 0 ? (
                    <span className="absolute top-1.5 right-1.5 block h-2 w-2 rounded-full bg-red-500 ring-2 ring-background" />
                  ) : null}
                </Button>
              </Link>

              {/* القائمة المنسدلة للملف الشخصي */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="relative h-9 w-9 rounded-full p-0">
                    <Avatar className="h-9 w-9 border">
                      <AvatarFallback className="text-xs font-medium bg-sidebar-primary/20 text-sidebar-primary">
                        {user?.name?.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56" align="end" forceMount>
                  <div className="flex flex-col space-y-1 p-2">
                    <p className="text-sm font-medium leading-none">{user?.name}</p>
                    <p className="text-xs leading-none text-muted-foreground">{user?.email}</p>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setLocation("/requester")} className="cursor-pointer">
                    <LayoutDashboard className="ml-2 h-4 w-4" />
                    <span>لوحة التحكم</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setLocation("/profile")} className="cursor-pointer">
                    <UserCog className="ml-2 h-4 w-4" />
                    <span>الملف الشخصي</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setLocation("/support")} className="cursor-pointer">
                    <LifeBuoy className="ml-2 h-4 w-4" />
                    <span>الدعم الفني</span>
                  </DropdownMenuItem>
                  {switchable && toggleTheme && (
                    <DropdownMenuItem onClick={toggleTheme} className="cursor-pointer">
                      {theme === 'dark' ? (
                        <><svg xmlns="http://www.w3.org/2000/svg" className="ml-2 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg><span>الوضع الفاتح</span></>
                      ) : (
                        <><svg xmlns="http://www.w3.org/2000/svg" className="ml-2 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg><span>الوضع الداكن</span></>
                      )}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={logout} className="cursor-pointer text-destructive focus:text-destructive">
                    <LogOut className="ml-2 h-4 w-4" />
                    <span>تسجيل الخروج</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </header>

      {/* محتوى الصفحة */}
      <main className="p-4 md:p-6 lg:p-8 bg-muted/30 min-h-[calc(100vh-4rem)]">
        <div className="container mx-auto max-w-7xl">
          {children}
        </div>
      </main>
    </div>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
  tabletNavigation: boolean;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
  tabletNavigation,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const [lang, setLang] = useState<"ar" | "en">(() => {
    return (localStorage.getItem("quick-response-lang") as "ar" | "en") || "ar";
  });

  useEffect(() => {
    const handleStorage = () => {
      const stored = localStorage.getItem("quick-response-lang") as "ar" | "en";
      if (stored && (stored === "ar" || stored === "en")) {
        setLang(stored);
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener("quick-response-lang-change", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("quick-response-lang-change", handleStorage);
    };
  }, []);

  const isQuickResponseUser =
    user?.role === "quick_response" ||
    user?.name === "فريق الاستجابة السريعة" ||
    (user as any)?.customRole?.nameAr === "فريق الاستجابة السريعة" ||
    (user as any)?.customRole?.nameEn === "Quick Response";

  const isEn = isQuickResponseUser && lang === "en";
  const { state, toggleSidebar, setOpenMobile, isMobile } = useSidebar();
  const isCollapsed = state === "collapsed";
  const showIconLinks = isCollapsed && !isMobile;
  const menuGroupId = useId();
  const [selectedGroup, setSelectedGroup] = useState<string | null>();
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const sidebarContentRef = useRef<HTMLDivElement>(null);
  const lastScrollTopRef = useRef<number>(0);
  const scrollTimeoutRef = useRef<number | null>(null);

  const saveScrollPosition = useCallback((scrollTop: number) => {
    lastScrollTopRef.current = scrollTop;
    try {
      sessionStorage.setItem(SIDEBAR_SCROLL_KEY, String(Math.max(0, Math.round(scrollTop))));
    } catch { }
  }, []);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    lastScrollTopRef.current = top;
    if (scrollTimeoutRef.current) {
      cancelAnimationFrame(scrollTimeoutRef.current);
    }
    scrollTimeoutRef.current = requestAnimationFrame(() => {
      saveScrollPosition(top);
    });
  }, [saveScrollPosition]);

  // إذا كان للمستخدم دور قابل للتخصيص (أي دور غير super_admin و system_admin و service_requester)،
  // نبني القائمة الجانبية من صلاحياته الفعلية المسجلة
  const { data: directPermissions } = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id ?? 0 },
    {
      enabled: !!user?.id,
      staleTime: 5 * 1000,
      refetchOnWindowFocus: true,
      refetchOnMount: true,
    }
  );
  const userPermissions: string[] = directPermissions ?? (user as any)?.permissions ?? [];
  const hasCustomRole = !!(user as any)?.customRole;
  const isSuperOrSystemAdmin = ["super_admin", "system_admin"].includes(user?.role || "");
  const isServiceRequester = user?.role === "service_requester" && !isDashboardViewerUser(user);
  const hasDynamicPermissions = !isServiceRequester;

  const customRoleNameAr = (user as any)?.customRole?.nameAr;
  const customRoleNameEn = (user as any)?.customRole?.nameEn;
  const menuRole = isDashboardViewerUser(user) ? "dashboard_viewer" : user?.role || "";

  const saveExpandedGroup = useCallback((groupLabel: string | null) => {
    try {
      if (groupLabel) {
        sessionStorage.setItem(SIDEBAR_EXPANDED_GROUP_KEY, groupLabel);
      } else {
        sessionStorage.removeItem(SIDEBAR_EXPANDED_GROUP_KEY);
      }
    } catch { }
  }, []);

  const readStoredGroup = () => {
    try {
      return sessionStorage.getItem(SIDEBAR_EXPANDED_GROUP_KEY);
    } catch {
      return null;
    }
  };

  useEffect(() => {
    setSelectedGroup(undefined);
  }, [location]);

  const menuGroups = (hasDynamicPermissions
    ? getMenuGroupsFromPermissions(userPermissions, menuRole, isEn, customRoleNameAr, customRoleNameEn)
    : getMenuGroups(menuRole, isEn, customRoleNameAr, customRoleNameEn)
  ).filter(group => group.items && group.items.length > 0);
  const menuItems = menuGroups.flatMap(g => g.items);
  const activeMenuItem = menuItems.find(item => isItemActive(item.path, location, menuItems));
  const activeGroupLabel = menuGroups.find(
    group => Boolean(group.label) && group.items.some(item => isItemActive(item.path, location, menuItems))
  )?.label;
  const expandedGroup = resolveExpandedSidebarGroup(menuGroups, location, selectedGroup, readStoredGroup());

  useEffect(() => {
    if (selectedGroup === undefined && activeGroupLabel) {
      saveExpandedGroup(activeGroupLabel);
    }
  }, [selectedGroup, activeGroupLabel, saveExpandedGroup]);

  // 1. استعادة موضع التمرير فوراً قبل الرسم لتجنب وميض القائمة الجانبية (Zero flicker)
  useLayoutEffect(() => {
    const container = sidebarContentRef.current || (document.querySelector('[data-sidebar="content"]') as HTMLDivElement | null);
    if (!container) return;

    try {
      const savedScroll = sessionStorage.getItem(SIDEBAR_SCROLL_KEY);
      if (savedScroll !== null) {
        const scrollVal = parseInt(savedScroll, 10);
        if (!isNaN(scrollVal) && scrollVal > 0) {
          container.scrollTop = scrollVal;
          lastScrollTopRef.current = scrollVal;
        }
      }
    } catch { }
  }, [location]);

  // 2. تطبيق خاصية scrollIntoView({ block: 'nearest' }) لضمان ظهور المسار النشط تلقائياً
  useEffect(() => {
    const timer = setTimeout(() => {
      const container = sidebarContentRef.current || (document.querySelector('[data-sidebar="content"]') as HTMLDivElement | null);
      if (!container) return;

      const activeEl = container.querySelector(
        '[data-sidebar-item-active="true"], [data-active="true"]'
      ) as HTMLElement | null;

      if (activeEl && !activeEl.closest('[hidden], [aria-hidden="true"]')) {
        activeEl.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: "auto",
        });
        saveScrollPosition(container.scrollTop);
      }
    }, 60);

    return () => clearTimeout(timer);
  }, [location, saveScrollPosition]);
  // عنوان الدور المعروض في تذييل القائمة
  const roleDisplayLabel = (isEn && isQuickResponseUser)
    ? "Quick Response"
    : (hasCustomRole
      ? (user as any).customRole.nameAr
      : (ROLE_LABELS[user?.role || ""] || user?.role));

  const userDisplayName = (isEn && isQuickResponseUser)
    ? "Quick Response"
    : (user?.name || "-");
  const { theme, toggleTheme, switchable } = useTheme();
  // جلب الشعار من قاعدة البيانات
  const { data: orgSettings } = trpc.organization.getSettings.useQuery();
  const { data: unreadCount } = trpc.notifications.getUnreadCount.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 10000,
  });
  const { data: pendingDisbursements } = trpc.disbursements.getPendingActionCounts.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 15000,
  });
  const { data: pendingProgressReports } = trpc.progressReports.getPendingActionCounts.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 15000,
  });
  const { data: pendingUsers } = trpc.auth.getPendingUsers.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 15000,
  });
  const { data: pendingProcurement } = trpc.procurement.getPendingActionCounts.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 15000,
  });
  const { data: pendingCustody } = trpc.custody.getPendingActionCounts.useQuery(undefined, {
    enabled: !!user,
    refetchInterval: 15000,
  });
  // الشعار الأبيض (أيقونة) للقائمة الجانبية والهيدر
  const sidebarLogoSrc = orgSettings?.secondaryLogoUrl || orgSettings?.logoUrl || '/logo-white.svg';
  // الشعار الرئيسي من صفحة الهوية (للهيدر في الموبايل)
  const mainLogoSrc = orgSettings?.logoUrl || orgSettings?.secondaryLogoUrl || '/logo.svg';
  // اسم الجمعية
  const orgName = orgSettings?.organizationName || 'بوابة تمام';
  const orgNameShort = orgSettings?.organizationNameShort || 'للعناية بالمساجد';

  useEffect(() => {
    if (isCollapsed) {
      setIsResizing(false);
    }
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      const sidebarRight = sidebarRef.current?.getBoundingClientRect().right ?? 0;
      const newWidth = sidebarRight - e.clientX;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-l-0 border-r"
          side="right"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-16 justify-center border-b border-sidebar-border relative px-2 py-1.5 overflow-hidden">
            {/* وضع القائمة الموسعة: الشعار + الاسم + زر طي السايد بار المخصص */}
            <div className="flex items-center justify-between gap-2 w-full min-w-0 group-data-[collapsible=icon]:hidden">
              <Link
                href={isDashboardViewerUser(user) ? "/information-dashboard" : "/dashboard"}
                onClick={() => {
                  saveScrollPosition(0);
                  setSelectedGroup(undefined);
                  saveExpandedGroup(null);
                  if (isMobile) {
                    setOpenMobile(false);
                  }
                }}
                className="flex items-center gap-2.5 min-w-0 flex-1 px-1.5 py-1 rounded-xl hover:bg-sidebar-accent/60 transition-colors"
                title={orgName}
              >
                <img
                  src={sidebarLogoSrc}
                  alt="شعار"
                  className="w-9 h-9 shrink-0 object-contain"
                />
                <div className="min-w-0 flex-1 text-right">
                  <span className="font-bold text-sm text-sidebar-foreground block leading-tight truncate">
                    {orgName}
                  </span>
                  <span className="text-[11px] text-sidebar-foreground/60 truncate block mt-0.5">
                    {orgNameShort}
                  </span>
                </div>
              </Link>
              {tabletNavigation && isMobile && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  aria-label={isEn ? "Close navigation" : "إغلاق القائمة الجانبية"}
                  onClick={() => setOpenMobile(false)}
                >
                  <X className="size-5" />
                </Button>
              )}
            </div>

            {/* وضع القائمة المطوية (Icon Mode): الشعار كزر لتوسيع القائمة الجانبية */}
            <button
              type="button"
              onClick={toggleSidebar}
              className="hidden group-data-[collapsible=icon]:flex items-center justify-center w-full h-full p-1 rounded-xl hover:bg-sidebar-accent/80 transition-all cursor-pointer"
              title="توسيع القائمة الجانبية"
            >
              <img
                src={sidebarLogoSrc}
                alt="شعار"
                className="w-8 h-8 object-contain hover:scale-110 transition-transform"
              />
            </button>
          </SidebarHeader>

          <SidebarContent
            ref={sidebarContentRef}
            onScroll={handleScroll}
            className="gap-0 py-2 overflow-y-auto overflow-x-hidden"
          >
            {menuGroups.map((group, groupIdx) => {
              const isExpanded = expandedGroup === group.label;
              const isCollapsible = Boolean(group.label) && !showIconLinks;
              const panelId = `${menuGroupId}-${groupIdx}`;

              return (
                <div key={group.label || `standalone-${groupIdx}`}>
                  {groupIdx > 0 && (
                    <div className="mx-3 my-1 border-t border-sidebar-border transition-opacity duration-300 ease-in-out group-data-[collapsible=icon]:opacity-0" />
                  )}
                  {isCollapsible && (
                    <button
                      type="button"
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 overflow-hidden whitespace-nowrap px-4 text-right text-sm font-semibold text-sidebar-foreground select-none transition-colors duration-200 hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-ring aria-expanded:[&>svg]:rotate-180 ${tabletNavigation && isMobile ? "h-11" : "h-9"}`}
                      title={group.label}
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      onClick={() => {
                        const next = isExpanded ? null : group.label;
                        setSelectedGroup(next);
                        saveExpandedGroup(next);
                      }}
                    >
                      <span className="truncate">{group.label}</span>
                      <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform duration-200 ease-out" />
                    </button>
                  )}
                  <div
                    id={panelId}
                    aria-hidden={isCollapsible ? !isExpanded : undefined}
                    inert={isCollapsible && !isExpanded ? true : undefined}
                    className={
                      isCollapsible
                        ? `grid transition-[grid-template-rows,opacity] duration-250 ease-out motion-reduce:transition-none ${
                            isExpanded
                              ? "grid-rows-[1fr] opacity-100"
                              : "grid-rows-[0fr] opacity-0 pointer-events-none"
                          }`
                        : undefined
                    }
                  >
                    <div className={isCollapsible ? "overflow-hidden min-h-0" : undefined}>
                      <SidebarMenu className="px-2 py-0.5">
                      {group.items.map(item => {
                        const isActive = isItemActive(item.path, location, menuItems);
                        const isOrdersPath = item.path === "/disbursement-orders";
                        const isRequestsPath = item.path === "/disbursements";
                        const isCustodyPath = item.path === "/custody-requests";
                        const isBoardExecutivePath = item.path === "/board-executive";
                        const isProgressReportsPath = item.path === "/progress-reports";
                        const isProgressInvoicesPath = item.path === "/progress-invoices";
                        const isRequesterApprovalsPath = item.path === "/requester-approvals";
                        const isPurchaseOrdersPath = item.path === "/purchase-orders";
                        const isCsrLettersPath = item.path === "/csr-letters";
                        const isOrdersAndLettersPath = item.path === "/orders-and-letters";

                        const isExecCeo =
                          (user?.role === "general_manager" ||
                            user?.role === "executive_director" ||
                            (user as any)?.customRole?.nameAr === "المدير العام" ||
                            (user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
                            (user as any)?.customRole?.nameAr === "الرئيس التنفيذي") &&
                          user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa";

                        const isProcurementPending =
                          isExecCeo && (
                            (isPurchaseOrdersPath && Boolean(pendingProcurement?.hasPendingOrders)) ||
                            (isCsrLettersPath && Boolean(pendingProcurement?.hasPendingCsr)) ||
                            (isOrdersAndLettersPath && Boolean(pendingProcurement?.hasPendingAny))
                          );

                        const isCustodyPending = isCustodyPath && Boolean(pendingCustody?.hasPendingCustody);

                        const hasActionBadge =
                          (isOrdersPath && Boolean(pendingDisbursements?.hasPendingOrders)) ||
                          (isRequestsPath && Boolean(pendingDisbursements?.hasPendingRequests)) ||
                          isCustodyPending ||
                          (isBoardExecutivePath && Boolean(pendingDisbursements?.hasPendingBoardExecutive)) ||
                          (isProgressReportsPath && Boolean(pendingProgressReports?.hasPendingReports)) ||
                          (isProgressInvoicesPath && Boolean((pendingProgressReports as any)?.hasPendingInvoices)) ||
                          (isRequesterApprovalsPath && Boolean(pendingUsers && pendingUsers.length > 0)) ||
                          isProcurementPending;

                        const tooltipLabel = isProcurementPending
                          ? `${item.label} (بحاجة لاعتماد المدير التنفيذي)`
                          : isOrdersPath && Boolean(pendingDisbursements?.hasPendingOrders)
                            ? `${item.label} (يوجد أوامر صرف بانتظار الاعتماد/التأكيد)`
                            : isCustodyPending
                              ? `${item.label} (يوجد طلبات عهدة بانتظار اعتمادك)`
                              : isProgressInvoicesPath && Boolean((pendingProgressReports as any)?.hasPendingInvoices)
                                ? `${item.label} (يوجد مستخلصات بانتظار اعتمادك)`
                                : isProgressReportsPath && Boolean(pendingProgressReports?.hasPendingReports)
                                  ? `${item.label} (يوجد تقارير إنجاز بانتظار اعتمادك)`
                                  : item.label;

                        return (
                          <SidebarMenuItem key={item.path}>
                            <SidebarMenuButton
                              isActive={isActive}
                              data-sidebar-item-active={isActive ? "true" : undefined}
                              onClick={() => {
                                const currentScroll = sidebarContentRef.current?.scrollTop ?? lastScrollTopRef.current;
                                saveScrollPosition(currentScroll);
                                if (group.label) {
                                  setSelectedGroup(group.label);
                                  saveExpandedGroup(group.label);
                                }
                                if (isMobile) {
                                  setOpenMobile(false);
                                }
                                setLocation(item.path);
                              }}
                              tooltip={tooltipLabel}
                              className={`${tabletNavigation && isMobile ? "h-11" : "h-9"} transition-all duration-300 ease-in-out font-normal text-sm relative ${isActive ? 'bg-white/20 !text-white' : ''}`}
                            >
                              <div className="relative shrink-0 flex items-center justify-center">
                                <item.icon
                                  className={`h-4 w-4 shrink-0 ${isActive ? "text-white" : "text-sidebar-foreground/70"}`}
                                />
                                {hasActionBadge ? (
                                  <span
                                    className="absolute -top-1 -right-1 block h-2 w-2 rounded-full bg-red-500 ring-2 ring-sidebar animate-pulse"
                                    title={isProcurementPending ? "بحاجة لاعتماد المدير التنفيذي" : undefined}
                                  />
                                ) : null}
                              </div>
                              <span className={`transition-all duration-300 ease-in-out group-data-[collapsible=icon]:w-0 group-data-[collapsible=icon]:opacity-0 overflow-hidden whitespace-nowrap pb-1 pt-0.5 leading-normal flex-1 flex items-center justify-between gap-1.5 ${isActive ? "text-white font-bold" : "text-sidebar-foreground"}`}>
                                <span className="truncate">{item.label}</span>
                              </span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        );
                      })}
                      </SidebarMenu>
                    </div>
                  </div>
                </div>
              );
            })}
          </SidebarContent>

          <SidebarFooter className="p-2.5 border-t border-sidebar-border overflow-hidden">
            {/* الملف الشخصي للمستخدم */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-sidebar-accent transition-colors w-full text-right focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring cursor-pointer overflow-hidden min-w-0">
                  <div className="relative shrink-0">
                    <Avatar className="h-9 w-9 border border-sidebar-border">
                      <AvatarFallback className="text-xs font-medium bg-sidebar-primary/20 text-sidebar-primary">
                        {isEn && isQuickResponseUser ? "QR" : (user?.name?.charAt(0).toUpperCase())}
                      </AvatarFallback>
                    </Avatar>
                    {unreadCount && unreadCount > 0 ? (
                      <span className="absolute top-0 right-0 block h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-sidebar" />
                    ) : null}
                  </div>
                  <div className="flex-1 min-w-0 transition-all duration-300 ease-in-out group-data-[collapsible=icon]:w-0 group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:pointer-events-none overflow-hidden whitespace-nowrap">
                    <p className="text-sm font-medium truncate leading-none text-sidebar-foreground">
                      {userDisplayName}
                    </p>
                    <p className="text-xs text-sidebar-foreground/50 truncate mt-1">
                      {roleDisplayLabel}
                    </p>
                  </div>
                  <ChevronDown className="w-4 h-4 text-sidebar-foreground/50 transition-all duration-300 ease-in-out group-data-[collapsible=icon]:w-0 group-data-[collapsible=icon]:opacity-0 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-2 py-1.5">
                  <p className="text-sm font-medium">{userDisplayName}</p>
                  <p className="text-xs text-muted-foreground">{user?.email}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setLocation("/profile")} className="cursor-pointer">
                  <UserCog className="ml-2 h-4 w-4" />
                  <span>{isEn ? "Profile" : "الملف الشخصي"}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setLocation("/notifications")} className="cursor-pointer flex items-center justify-between">
                  <div className="flex items-center">
                    <Bell className="ml-2 h-4 w-4" />
                    <span>{isEn ? "Notifications" : "الإشعارات"}</span>
                  </div>
                  {unreadCount && unreadCount > 0 ? (
                    <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                      {unreadCount}
                    </span>
                  ) : null}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {switchable && toggleTheme && (
                  <DropdownMenuItem onClick={toggleTheme} className="cursor-pointer">
                    {theme === 'dark' ? (
                      <><svg xmlns="http://www.w3.org/2000/svg" className="ml-2 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg><span>{isEn ? "Light Mode" : "الوضع الفاتح"}</span></>
                    ) : (
                      <><svg xmlns="http://www.w3.org/2000/svg" className="ml-2 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg><span>{isEn ? "Dark Mode" : "الوضع الداكن"}</span></>
                    )}
                  </DropdownMenuItem>
                )}
                {isQuickResponseUser && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => {
                        const nextLang = lang === "ar" ? "en" : "ar";
                        localStorage.setItem("quick-response-lang", nextLang);
                        setLang(nextLang);
                        window.dispatchEvent(new Event("storage"));
                        window.dispatchEvent(new Event("quick-response-lang-change"));
                        window.location.reload();
                      }}
                      className="cursor-pointer"
                    >
                      <Languages className="ml-2 h-4 w-4" />
                      <span>{lang === "ar" ? "English" : "العربية"}</span>
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="ml-2 h-4 w-4" />
                  <span>{isEn ? "Logout" : "تسجيل الخروج"}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <div
          className={`absolute top-0 left-0 w-1 h-full cursor-col-resize hover:bg-primary/20 transition-colors ${isCollapsed || (tabletNavigation && isMobile) ? "hidden" : ""}`}
          onMouseDown={() => {
            if (isCollapsed) return;
            setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>

      <SidebarInset className={tabletNavigation ? "min-w-0" : undefined}>
        {isMobile && (() => {
          const hasAnyPendingAction =
            Boolean(pendingDisbursements?.hasPendingOrders) ||
            Boolean(pendingDisbursements?.hasPendingRequests) ||
            Boolean(pendingCustody?.hasPendingCustody) ||
            Boolean(pendingDisbursements?.hasPendingBoardExecutive) ||
            Boolean(pendingProgressReports?.hasPendingReports) ||
            Boolean((pendingProgressReports as any)?.hasPendingInvoices) ||
            Boolean(pendingUsers && pendingUsers.length > 0);

          return (
            <div className="flex border-b h-14 items-center justify-between bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:backdrop-blur sticky top-0 z-40">
              <div className="flex items-center gap-2">
                <div className="relative shrink-0 flex items-center justify-center">
                  <SidebarTrigger
                    className={tabletNavigation ? "size-11 rounded-lg bg-background" : "h-9 w-9 rounded-lg bg-background"}
                    aria-label={tabletNavigation ? (isEn ? "Open navigation" : "فتح القائمة الجانبية") : undefined}
                  />
                  {hasAnyPendingAction && (
                    <span className="absolute -top-0.5 -right-0.5 block h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-background animate-pulse pointer-events-none" />
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <img src={mainLogoSrc} alt="شعار" className={tabletNavigation ? "size-8 shrink-0 object-contain" : "w-8 h-8 object-contain"} />
                  <span className={tabletNavigation ? "font-semibold text-foreground truncate" : "font-semibold text-foreground"}>
                    {activeMenuItem?.label || "بوابة تمام"}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
        <main className={tabletNavigation ? "min-w-0 p-3 sm:p-5 md:p-6 lg:p-8 bg-muted/30 min-h-screen" : "p-4 md:p-6 lg:p-8 bg-muted/30 min-h-screen"}>
          {children}
        </main>
      </SidebarInset>
    </>
  );
}

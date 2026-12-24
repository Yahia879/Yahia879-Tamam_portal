import { BOARD_ANALYTICS_PERMISSIONS } from "@shared/boardAnalyticsPermissions";
import { RUNTIME_LOG_MODULE, RUNTIME_LOG_PERMISSIONS, isRuntimeLogPermission } from "@shared/runtimeLogPermission";
import { MOSQUE_PERMISSIONS } from "@shared/mosquePermissions";
import { hasMawasimSeasonViewPermission, isMawasimRequestActionPermission, isMawasimSubPermission, MAWASIM_PERMISSIONS } from "@shared/mawasimPermissions";
import { mawasimDirectOrderCardPermission, mawasimPermissionCardActions } from "@/features/disbursements/utils/directOrderPermissionCard";
import { HOME_BANNER_PERMISSIONS } from "@shared/homeBanner";
import { BENEFICIARY_PERMISSIONS } from "@shared/beneficiaryPermissions";
import { useLinkedPermissionConfirmation } from "@/components/permissions/useLinkedPermissionConfirmation";
import { CALENDAR_PERMISSIONS, CALENDAR_PERMISSION_IDS, toggleCalendarPermission } from "@shared/calendarPermissions";
import { sectionPermissionSelection, sectionPermissionPrerequisite, sectionPermissionDependents } from "@shared/sectionPermissions";
import { REQUEST_REPORT_PERMISSIONS } from "@shared/requestReportPermissions";
import { custodyPermissionSelection } from "@shared/custodyPermissions";
import { GENERAL_QUOTATION_PERMISSIONS, GENERAL_QUOTATION_LABELS, quotationPermissionSelection } from "@shared/quotationPermissions";
import { contractPermissionSelection } from "@shared/contractPermissions";
import { DisbursementPermConfirmationModal } from "@/components/permissions/DisbursementPermConfirmationModal";
import { useState, useEffect, useMemo } from "react";
import { useRoute, useLocation } from "wouter";
import { trpc } from "../lib/trpc";
import { formatErrorMessage } from "../lib/utils";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import {
  Shield,
  ArrowRight,
  Loader2,
  CheckCircle2,
  LayoutDashboard,
  Handshake,
  Palette,
  Star,
  FileText,
  AlertCircle,
  AlertTriangle,
  MapPin,
  CalendarDays,
  ClipboardList,
  Users,
  Receipt,
  CheckSquare,
  Wallet,
  Landmark,
  Banknote,
  FileBarChart,
  LayoutGrid,
  Zap,
  Clock,
  Map,
  Calendar,
  ClipboardCheck,
  Building2,
  FileSignature, LayoutTemplate,
  Settings,
  Briefcase,
  Layers,
  Tag,
  Bell,
  FileSpreadsheet,
  LifeBuoy,
  PenLine,
  SlidersHorizontal,
  HeartHandshake,
  BarChart3,
  ShieldAlert,
  ShoppingCart,
  ShoppingBag,
  Sparkles,
  Send,
  CreditCard,
  Gift,
  MessageSquareQuote,
  Boxes,
} from "lucide-react";
import DashboardLayout from "../components/DashboardLayout";

export default function RolePermissions() {
  const [, params] = useRoute("/staff/roles/:id");
  const [, setLocation] = useLocation();
  const roleId = params?.id;

  const utils = trpc.useUtils();
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);
  const validSelectedPerms = useMemo(() => sectionPermissionSelection(selectedPerms), [selectedPerms]);
  const { confirmLinkedPermissions, dependencyConfirmationDialog } = useLinkedPermissionConfirmation();
  const [showDisbursementModal, setShowDisbursementModal] = useState(false);
  const [pendingDisbursementAction, setPendingDisbursementAction] = useState<(() => void) | null>(null);

  const { data: roles, isLoading: rolesLoading } = trpc.permissions.getRoles.useQuery();
  const { data: rolePermissions, isLoading: permsLoading } = trpc.permissions.getRolePermissions.useQuery(
    { roleId: roleId || "" },
    { enabled: !!roleId }
  );
  const { data: structure, isLoading: structureLoading } = trpc.permissions.getStructure.useQuery();

  const role = roles?.find((r) => r.id === roleId);
  const isLoading = rolesLoading || permsLoading || structureLoading;

  useEffect(() => {
    if (rolePermissions) {
      const sanitized = sectionPermissionSelection(rolePermissions.filter(p => p !== "escalation.view" && p !== "escalation"));
      if (roleId === "project_manager") {
        setSelectedPerms(sanitized.filter(p => !p.startsWith("financial_reports.") && !p.startsWith("settings_contracts.")));
      } else {
        setSelectedPerms(sanitized);
      }
    }
  }, [rolePermissions, roleId]);

  const hasChanges = useMemo(() => {
    if (!rolePermissions) return false;
    const sanitized = rolePermissions.filter(p => p !== "escalation.view" && p !== "escalation");
    const initialPerms = roleId === "project_manager"
      ? sanitized.filter(p => !p.startsWith("financial_reports.") && !p.startsWith("settings_contracts."))
      : sanitized;
    if (selectedPerms.length !== initialPerms.length) return true;
    const setA = new Set(selectedPerms);
    return !initialPerms.every(p => setA.has(p));
  }, [selectedPerms, rolePermissions, roleId]);

  const updateRoleMutation = trpc.permissions.updateRole.useMutation({
    onSuccess: () => {
      toast.success("تم حفظ وتحديث الصلاحيات بنجاح");
      utils.permissions.getRolePermissions.invalidate({ roleId: roleId || "" });
      utils.permissions.getUserPermissions.invalidate();
      utils.permissions.getUserRolePermissions.invalidate();
      utils.auth.me.invalidate();
    },
    onError: (error) => {
      toast.error(formatErrorMessage(error, "حدث خطأ أثناء حفظ وتحديث الصلاحيات، يرجى المحاولة مرة أخرى بعد قليل"));
    }
  });

  const restoreDefaultMutation = trpc.permissions.restoreDefaultPermissions.useMutation({
    onSuccess: () => {
      toast.success("تم إعادة الصلاحيات الافتراضية للدور بنجاح");
      utils.permissions.getRolePermissions.invalidate({ roleId: roleId || "" });
      utils.permissions.getRoles.invalidate();
      utils.permissions.getUserPermissions.invalidate();
      utils.permissions.getUserRolePermissions.invalidate();
      utils.auth.me.invalidate();
    },
    onError: (error) => {
      toast.error(formatErrorMessage(error, "حدث خطأ أثناء استعادة الصلاحيات الافتراضية، يرجى المحاولة مرة أخرى بعد قليل"));
    }
  });

  const handleSaveChanges = () => {
    if (!roleId) return;
    let finalPerms = custodyPermissionSelection(quotationPermissionSelection(contractPermissionSelection(sectionPermissionSelection(selectedPerms))))
      .filter(p => p !== "escalation.view" && p !== "escalation");
    if (roleId === "project_manager") {
      finalPerms = finalPerms.filter(p => !p.startsWith("financial_reports.") && !p.startsWith("settings_contracts."));
    }
    updateRoleMutation.mutate({
      roleId,
      permissions: finalPerms
    });
  };

  const handleTogglePermission = (permId: string) => {
    if (CALENDAR_PERMISSION_IDS.includes(permId)) {
      if (!selectedPerms.includes(permId) && confirmLinkedPermissions([permId], id => selectedPerms.includes(id), permissions => {
        setSelectedPerms(prev => permissions.reduce((next, id) => toggleCalendarPermission(next, id, true), prev));
      })) return;
      setSelectedPerms(prev => toggleCalendarPermission(prev, permId, !prev.includes(permId)));
      return;
    }
    const requiredView = sectionPermissionPrerequisite(permId);
    if (isMawasimSubPermission(permId) && !selectedPerms.includes(permId) && !hasMawasimSeasonViewPermission(selectedPerms)) {
      toast.warning("يجب تفعيل صلاحية 'عرض كافة المواسم' أو 'عرض المواسم المسندة لك كمدير' أولاً");
      return;
    }
    if (requiredView && !selectedPerms.includes(permId) && !selectedPerms.includes(requiredView)) {
      toast.warning(
        isMawasimRequestActionPermission(permId)
          ? "يجب تفعيل صلاحية 'عرض طلبات برنامج مواسم' أولاً"
          : permId.startsWith("mawasim.")
            ? "يجب تفعيل صلاحية 'عرض كافة المواسم' أو 'عرض المواسم المسندة لك كمدير' أولاً"
            : permId.startsWith("beneficiary_evaluations.")
              ? "يجب تفعيل صلاحية سجل استبيانات التقييم أولاً"
              : "يجب تفعيل صلاحية عرض هذا النوع من التقارير أولاً"
      );
      return;
    }
    if (!selectedPerms.includes(permId) && confirmLinkedPermissions([permId], id => selectedPerms.includes(id), permissions => {
      setSelectedPerms(prev => Array.from(new Set([...prev, ...permissions])));
    })) return;
    // التحقق من صلاحية إنشاء أمر صرف لأمر الشراء وتأكيد تفعيل صلاحيات أوامر الصرف
    if (
      (permId === "purchase_orders.create_disbursement" || permId === "orders_and_letters.purchase_orders_create_disbursement") &&
      !selectedPerms.includes(permId)
    ) {
      setPendingDisbursementAction(() => () => {
        setSelectedPerms(prev => {
          const next = prev.includes(permId) ? [...prev] : [...prev, permId];
          if (!next.includes("disbursement_orders.view")) next.push("disbursement_orders.view");
          if (!next.includes("disbursement_orders.create_direct")) next.push("disbursement_orders.create_direct");
          if (permId.startsWith("purchase_orders.") && !next.includes("purchase_orders.view")) next.push("purchase_orders.view");
          if (permId.startsWith("orders_and_letters.purchase_orders_") && !next.includes("orders_and_letters.purchase_orders")) next.push("orders_and_letters.purchase_orders");
          return next;
        });
      });
      setShowDisbursementModal(true);
      return;
    }
    // منع تفعيل أي صلاحية فرعية لمواسم إذا كانت صلاحيتا العرض معطلتين
    if (isMawasimSubPermission(permId)) {
      if (!hasMawasimSeasonViewPermission(selectedPerms)) {
        toast.warning("يجب تفعيل صلاحية 'عرض كافة المواسم' أو 'عرض المواسم المسندة لك كمدير' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للمساجد إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("mosques.") && permId !== "mosques.view") {
      if (!selectedPerms.includes("mosques.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض المساجد' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لخريطة المساجد إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("mosque_map.") && permId !== "mosque_map.view") {
      if (!selectedPerms.includes("mosque_map.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض الخريطة الجغرافية للمساجد' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للموردين إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("suppliers.") && permId !== "suppliers.view") {
      if (!selectedPerms.includes("suppliers.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قائمة الموردين' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لجداول الكميات إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("boq.") && permId !== "boq.view") {
      if (!selectedPerms.includes("boq.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض جداول الكميات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لعروض الأسعار إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("quotations.") && permId !== "quotations.view") {
      if (!selectedPerms.includes("quotations.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قائمة عروض الأسعار' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للمستخدمين إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("staff_users.") && permId !== "staff_users.view") {
      if (!selectedPerms.includes("staff_users.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قائمة المستخدمين' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للأدوار والصلاحيات إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("staff_roles.") && permId !== "staff_roles.view") {
      if (!selectedPerms.includes("staff_roles.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض الأدوار والصلاحيات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للأدوار المخصصة إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("staff_custom_roles.") && permId !== "staff_custom_roles.view") {
      if (!selectedPerms.includes("staff_custom_roles.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض الأدوار المخصصة' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للخدمات والبرامج إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("services.") && permId !== "services.view") {
      if (!selectedPerms.includes("services.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض البرامج' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للطلبات إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("requests.") && permId !== "requests.view" && permId !== "requests.sign_final_report") {
      if (!selectedPerms.includes("requests.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض كافة الطلبات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للمشاريع إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("projects.") && permId !== "projects.view") {
      if (!selectedPerms.includes("projects.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض المشاريع' أولاً");
        return;
      }
    }

    // تتطلب مالية المشاريع صلاحية عرض الصندوق
    if (permId === "projects.financials") {
      if (!selectedPerms.includes("projects.financials") && !selectedPerms.includes("fund.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض إحصائيات وسجلات الصندوق' أولاً");
        return;
      }
    }

    // منع تفعيل صلاحيات الداعمين وسندات الصرف/القبض إذا كانت مالية المشاريع معطلة
    if (permId === "projects.edit_support_and_fees" || permId === "projects.add_receipt_voucher") {
      if (!selectedPerms.includes("projects.financials")) {
        toast.warning("يجب تفعيل صلاحية 'مالية المشاريع' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لتقارير الإنجاز إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("progress_reports.") && permId !== "progress_reports.view") {
      if (!selectedPerms.includes("progress_reports.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض تقارير الإنجاز' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للمستخلصات إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("progress_invoices.") && permId !== "progress_invoices.view") {
      if (!selectedPerms.includes("progress_invoices.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض المستخلصات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لتقارير المشاريع إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("project_reports.") && permId !== "project_reports.view") {
      if (!selectedPerms.includes("project_reports.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض تقارير المشاريع' أولاً");
        return;
      }
    }


    // منع تفعيل أي صلاحية فرعية للتقارير إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("reports.") && permId !== "reports.view_stats") {
      if (!selectedPerms.includes("reports.view_stats")) {
        toast.warning("يجب تفعيل صلاحية 'عرض احصائيات الطلبات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لتبويبات المستفيدين إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("requester_accounts.") && permId !== "requester_accounts.view") {
      if (!selectedPerms.includes("requester_accounts.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض حسابات طالبي الخدمة' أولاً");
        return;
      }
    }
    if (permId.startsWith("requester_exceptions.") && permId !== "requester_exceptions.view") {
      if (!selectedPerms.includes("requester_exceptions.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض طلبات الاستثناء' أولاً");
        return;
      }
    }
    if (permId.startsWith("requester_donations.") && permId !== "requester_donations.view") {
      if (!selectedPerms.includes("requester_donations.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض طلبات التبرعات' أولاً");
        return;
      }
    }
    if (permId.startsWith("requester_inquiries.") && permId !== "requester_inquiries.view") {
      if (!selectedPerms.includes("requester_inquiries.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض الاستفسارات العامة' أولاً");
        return;
      }
    }
    if (permId.startsWith("requester_sedana.") && permId !== "requester_sedana.view") {
      if (!selectedPerms.includes("requester_sedana.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض طلبات برنامج سدانة' أولاً");
        return;
      }
    }


    // منع تفعيل صلاحية إضافة طلبات الصرف المخصصة إلا إذا كانت صلاحية العرض مفعلة
    if (permId === "disbursements.create_custom") {
      if (!selectedPerms.includes("disbursements.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض طلبات الصرف' أولاً");
        return;
      }
    }


    // منع تفعيل أي صلاحية في قسم العقود إلا إذا كانت صلاحية العرض مفعلة
    const contractsSectionSubPerms = ["contracts.create", "contracts.edit", "contracts.approve", "contracts.edit_approved", "contracts.export"];
    const templatesSectionSubPerms = ["contracts.template_add", "contracts.template_edit", "contracts.template_delete", "contracts.preamble_add", "contracts.preamble_edit", "contracts.clause_add", "contracts.clause_edit", "contracts.clause_delete"];

    if (contractsSectionSubPerms.includes(permId)) {
      if (!selectedPerms.includes("contracts.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قسم العقود' أولاً");
        return;
      }
    }

    if (templatesSectionSubPerms.includes(permId)) {
      if (!selectedPerms.includes("contracts.template_view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قوالب العقود' أولاً");
        return;
      }
    }





    // منع تفعيل أي صلاحية في قسم طلبات سدانة إلا إذا كانت صلاحية العرض مفعلة
    if (permId.startsWith("sedana_requests.") && permId !== "sedana_requests.view") {
      if (!selectedPerms.includes("sedana_requests.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض طلبات سدانة' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للموردين إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("suppliers.") && permId !== "suppliers.view") {
      if (!selectedPerms.includes("suppliers.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قائمة الموردين' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لجداول الكميات إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("boq.") && permId !== "boq.view") {
      if (!selectedPerms.includes("boq.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض جداول الكميات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للصندوق إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("fund.") && permId !== "fund.view") {
      if (!selectedPerms.includes("fund.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض إحصائيات وسجلات الصندوق' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية في قسم طلبات الصرف إلا إذا كانت صلاحية العرض مفعلة
    if (permId.startsWith("disbursements.") && permId !== "disbursements.view" && permId !== "disbursements.sign") {
      if (!selectedPerms.includes("disbursements.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض طلبات الصرف' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لأوامر الصرف إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("disbursement_orders.") && permId !== "disbursement_orders.view" && permId !== "disbursement_orders.sign") {
      if (!selectedPerms.includes("disbursement_orders.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض أوامر الصرف' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لسندات القبض إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("receipt_vouchers.") && permId !== "receipt_vouchers.view") {
      if (!selectedPerms.includes("receipt_vouchers.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض سندات القبض' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للعهدة المالية إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("custody_requests.") && !["custody_requests.view", "custody_requests.create", "custody_requests.request_exception"].includes(permId)) {
      if (!selectedPerms.includes("custody_requests.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قسم العهدة المالية' أولاً");
        return;
      }
    }

    // منع تفعيل صلاحية إرسال التذكير لمركز الاعتماد المالي إذا كان عرض مركز الاعتماد معطلاً
    if (permId === "board_leadership.remind") {
      if (!selectedPerms.includes("board_chairman")) {
        toast.warning("يجب تفعيل صلاحية 'عرض مركز الاعتماد المالي' أولاً");
        return;
      }
    }

    // منع تفعيل قائمة أوامر الصرف المعتمدة للتحويل البنكي إذا كان عرض مركز الاعتماد معطلاً
    if (permId === "board_leadership.bank_transfers") {
      if (!selectedPerms.includes("board_chairman")) {
        toast.warning("يجب تفعيل صلاحية 'عرض مركز الاعتماد المالي' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لأوامر الصرف المعتمدة للتحويل البنكي إذا كان عرض القائمة أو مركز الاعتماد معطلاً
    if (permId.startsWith("board_leadership.bank_transfers_")) {
      if (!selectedPerms.includes("board_chairman")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قائمة أوامر الصرف المعتمدة للتحويل البنكي' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لمفوضي التوقيع إذا كانت صلاحية عرض القائمة معطلة
    if (permId.startsWith("settings_org.signers_") && permId !== "settings_org.signers_view") {
      if (!selectedPerms.includes("settings_org.signers_view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض قائمة مفوضي التوقيع' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية للهوية البصرية إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("settings_branding.") && permId !== "settings_branding.view") {
      if (!selectedPerms.includes("settings_branding.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض إعدادات الهوية والشعارات' أولاً");
        return;
      }
    }

    if (permId.startsWith("settings_home_banner.") && permId !== "settings_home_banner.view") {
      if (!selectedPerms.includes("settings_home_banner.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض إعدادات بانر الصفحة الرئيسية' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لإدارة التصنيفات إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("settings_categories.") && permId !== "settings_categories.view") {
      if (!selectedPerms.includes("settings_categories.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض وتصفح التصنيفات' أولاً");
        return;
      }
    }

    // منع تفعيل أي صلاحية فرعية لمدد المراحل وأوقات التأخير إذا كانت صلاحية العرض معطلة
    if (permId.startsWith("settings_escalation.") && permId !== "settings_escalation.view") {
      if (!selectedPerms.includes("settings_escalation.view")) {
        toast.warning("يجب تفعيل صلاحية 'عرض مدد المراحل وأوقات التأخير' أولاً");
        return;
      }
    }





    setSelectedPerms(prev => {
      const isAlreadySelected = prev.includes(permId);

      if (isAlreadySelected) {
        let next = prev.filter(id => id !== permId);
        const dependents = sectionPermissionDependents(permId);
        next = next.filter(id => !dependents.includes(id));
        if ((permId === "mawasim.view" || permId === "mawasim.view_assigned") && !hasMawasimSeasonViewPermission(next)) {
          next = next.filter(id => !isMawasimSubPermission(id));
        }
        // عند إلغاء تفعيل صلاحية 'عرض المساجد'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات المساجد الأخرى
        if (permId === "mosques.view") {
          next = next.filter(id => !id.startsWith("mosques."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض الخريطة الجغرافية للمساجد'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات خريطة المساجد الأخرى
        if (permId === "mosque_map.view") {
          next = next.filter(id => !id.startsWith("mosque_map."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض قائمة الموردين'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات الموردين الأخرى
        if (permId === "suppliers.view") {
          next = next.filter(id => !id.startsWith("suppliers."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض جداول الكميات'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات جداول الكميات الأخرى
        if (permId === "boq.view") {
          next = next.filter(id => !id.startsWith("boq."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض قائمة عروض الأسعار'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات عروض الأسعار الأخرى
        if (permId === "quotations.view") {
          next = next.filter(id => !id.startsWith("quotations."));
        }
        if (permId === "fund.view") {
          next = next.filter(id => !id.startsWith("fund."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض قائمة المستخدمين'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات المستخدمين الأخرى
        if (permId === "staff_users.view") {
          next = next.filter(id => !id.startsWith("staff_users."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض الأدوار والصلاحيات'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات الأدوار والصلاحيات الأخرى
        if (permId === "staff_roles.view") {
          next = next.filter(id => !id.startsWith("staff_roles."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض الأدوار المخصصة'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات الأدوار المخصصة الأخرى
        if (permId === "staff_custom_roles.view") {
          next = next.filter(id => !id.startsWith("staff_custom_roles."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض البرامج'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات البرامج الأخرى
        if (permId === "services.view") {
          next = next.filter(id => !id.startsWith("services."));
        }
        // عند إلغاء عرض الطلبات: cascade لكل صلاحياتها ما عدا توقيع التقرير الختامي (انتقلت لقسم التوقيع)
        if (permId === "requests.view") {
          next = next.filter(id => !id.startsWith("requests.") || id === "requests.sign_final_report");
        }
        // عند إلغاء تفعيل صلاحية 'عرض سجل المشاريع'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات المشاريع الأخرى
        if (permId === "projects.view") {
          next = next.filter(id => !id.startsWith("projects."));
        }
        if (permId === "projects.financials") {
          next = next.filter(id => id !== "projects.edit_support_and_fees" && id !== "projects.add_receipt_voucher");
        }
        if (permId === "progress_reports.view") {
          next = next.filter(id => !id.startsWith("progress_reports."));
        }
        if (permId === "progress_invoices.view") {
          next = next.filter(id => !id.startsWith("progress_invoices."));
        }
        if (permId === "project_reports.view") {
          next = next.filter(id => !id.startsWith("project_reports."));
        }
        // عند إلغاء تفعيل صلاحية العرض لأي تبويب من تبويبات المستفيدين، نقوم تلقائياً بإلغاء تفعيل كافة صلاحياته الفرعية
        if (permId === "requester_accounts.view") {
          next = next.filter(id => !id.startsWith("requester_accounts."));
        }
        if (permId === "requester_exceptions.view") {
          next = next.filter(id => !id.startsWith("requester_exceptions."));
        }
        if (permId === "requester_donations.view") {
          next = next.filter(id => !id.startsWith("requester_donations."));
        }
        if (permId === "requester_inquiries.view") {
          next = next.filter(id => !id.startsWith("requester_inquiries."));
        }
        if (permId === "requester_sedana.view") {
          next = next.filter(id => !id.startsWith("requester_sedana."));
        }
        if (permId === "reports.view_stats") {
          next = next.filter(id => !id.startsWith("reports."));
        }
        // عند إلغاء تفعيل صلاحية 'عرض طلبات الصرف'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات طلبات الصرف الأخرى
        if (permId === "disbursements.view") {
          next = next.filter(id => !id.startsWith("disbursements."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض قسم العقود'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات العقود الأخرى
        if (permId === "contracts.view") {
          const contractsSectionSubPerms = ["contracts.create", "contracts.edit", "contracts.approve", "contracts.edit_approved", "contracts.export"];
          next = next.filter(id => !contractsSectionSubPerms.includes(id));
        }

        if (permId === "contracts.template_view") {
          const templatesSectionSubPerms = ["contracts.template_add", "contracts.template_edit", "contracts.template_delete", "contracts.preamble_add", "contracts.preamble_edit", "contracts.clause_add", "contracts.clause_edit", "contracts.clause_delete"];
          next = next.filter(id => !templatesSectionSubPerms.includes(id));
        }

        // عند إلغاء تفعيل صلاحية 'عرض إحصائيات وسجلات الصندوق'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات الصندوق الأخرى
        if (permId === "fund.view") {
          next = next.filter(id => !id.startsWith("fund."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض أوامر الصرف'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات أوامر الصرف الأخرى
        if (permId === "disbursement_orders.view") {
          next = next.filter(id => !id.startsWith("disbursement_orders."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض سندات القبض'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات سندات القبض الأخرى
        if (permId === "receipt_vouchers.view") {
          next = next.filter(id => !id.startsWith("receipt_vouchers."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض قسم العهدة المالية'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات العهدة المالية الأخرى
        if (permId === "custody_requests.view") {
          next = next.filter(id => !id.startsWith("custody_requests.") || ["custody_requests.create", "custody_requests.request_exception"].includes(id));
        }


        // عند إلغاء تفعيل صلاحية 'عرض أوامر الشراء'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات أوامر الشراء الأخرى
        if (permId === "purchase_orders.view") {
          next = next.filter(id => !id.startsWith("purchase_orders."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض خطابات المسؤولية المجتمعية'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات المسؤولية المجتمعية الأخرى
        if (permId === "csr_letters.view") {
          next = next.filter(id => !id.startsWith("csr_letters."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض المستودع الافتراضي'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات المستودع الأخرى
        if (permId === "sedana_warehouse.view") {
          next = next.filter(id => !id.startsWith("sedana_warehouse."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض طلبات سدانة'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات طلبات سدانة الأخرى
        if (permId === "sedana_requests.view") {
          next = next.filter(id => !id.startsWith("sedana_requests."));
        }

        // عند إلغاء تفعيل صلاحية 'عرض عروض أسعار سدانة'، نقوم تلقائياً بإلغاء تفعيل كافة صلاحيات عروض أسعار سدانة الأخرى
        if (permId === "sedana_quotations.view") {
          next = next.filter(id => !id.startsWith("sedana_quotations."));
        }

        // عند إلغاء تفعيل صلاحية عرض قسم في مالية سدانة، نقوم تلقائياً بإلغاء تفعيل صلاحياته الفرعية
        if (permId === "orders_and_letters.disbursement_orders") {
          next = next.filter(id => !id.startsWith("orders_and_letters.disbursement_orders_"));
        }
        if (permId === "orders_and_letters.csr_letters") {
          next = next.filter(id => !id.startsWith("orders_and_letters.csr_letters_"));
        }
        if (permId === "orders_and_letters.purchase_orders") {
          next = next.filter(id => !id.startsWith("orders_and_letters.purchase_orders_"));
        }

        // عند إلغاء تفعيل صلاحية 'عرض مركز الاعتماد المالي'، نقوم تلقائياً بإلغاء تفعيل إرسال التذكير وقائمة التحويل البنكي وتفرعاتها
        if (permId === "board_chairman") {
          next = next.filter(id => id !== "board_leadership.remind" && id !== "board_leadership.bank_transfers" && !id.startsWith("board_leadership.bank_transfers_"));
        }

        // عند إلغاء تفعيل 'عرض قائمة أوامر الصرف المعتمدة للتحويل البنكي'
        if (permId === "board_leadership.bank_transfers") {
          next = next.filter(id => !id.startsWith("board_leadership.bank_transfers_"));
        }

        // عند إلغاء تفعيل صلاحية عرض إعدادات الجمعية
        if (permId === "settings_org.view") {
          next = next.filter(id => !id.startsWith("settings_org."));
        }
        // عند إلغاء تفعيل صلاحية عرض قائمة مفوضي التوقيع
        if (permId === "settings_org.signers_view") {
          next = next.filter(id => !id.startsWith("settings_org.signers_"));
        }
        // عند إلغاء تفعيل صلاحية عرض الهوية والشعارات
        if (permId === "settings_branding.view") {
          next = next.filter(id => !id.startsWith("settings_branding."));
        }
        if (permId === "settings_home_banner.view") {
          next = next.filter(id => !id.startsWith("settings_home_banner."));
        }
        // عند إلغاء تفعيل صلاحية عرض التصنيفات
        if (permId === "settings_categories.view") {
          next = next.filter(id => !id.startsWith("settings_categories."));
        }
        // عند إلغاء تفعيل صلاحية عرض النماذج والحقول
        if (permId === "forms_customization.view") {
          next = next.filter(id => !id.startsWith("forms_customization."));
        }
        if (permId.startsWith("forms_customization.")) {
          const remainingFormsCustom = next.filter(id => 
            id.startsWith("forms_customization.") && id !== "forms_customization.view" && id !== "forms_customization"
          );
          if (remainingFormsCustom.length === 0) {
            next = next.filter(id => !id.startsWith("forms_customization"));
          }
        }
        // عند إلغاء تفعيل صلاحية عرض مدد المراحل وأوقات التأخير
        if (permId === "settings_escalation.view") {
          next = next.filter(id => !id.startsWith("settings_escalation."));
        }
        // عند إلغاء تفعيل صلاحية عرض إعدادات الإشعارات
        if (permId === "staff_notifications.view") {
          next = next.filter(id => !id.startsWith("staff_notifications."));
        }
        if (permId.startsWith("staff_notifications.")) {
          const remainingStaffNotifs = next.filter(id => 
            id.startsWith("staff_notifications.") && id !== "staff_notifications.view" && id !== "staff_notifications" && id !== "staff_notifications.edit"
          );
          if (remainingStaffNotifs.length === 0) {
            next = next.filter(id => !id.startsWith("staff_notifications"));
          }
        }
        // عند إلغاء تفعيل صلاحية في مركز الإشعارات
        if (permId.startsWith("notification_center.")) {
          const remainingNotifCenter = next.filter(id => 
            id.startsWith("notification_center.") && id !== "notification_center"
          );
          if (remainingNotifCenter.length === 0) {
            next = next.filter(id => !id.startsWith("notification_center"));
          }
        }


        return next;
      } else {
        let next = [...prev, permId];
        if (permId.startsWith("staff_notifications.") && !next.includes("staff_notifications.view")) {
          next.push("staff_notifications.view");
        }
        if (permId.startsWith("forms_customization.") && !next.includes("forms_customization.view")) {
          next.push("forms_customization.view");
        }
        if (permId === "appointments.view_all") {
          next = next.filter(id => id !== "appointments.view_own");
        } else if (permId === "appointments.view_own") {
          next = next.filter(id => id !== "appointments.view_all");
        } else if (permId === "escalation.view" || permId === "escalation") {
          const cascadePerms = [
            "requests.view",
            "requests.create",
            "requests.view_details",
            "requests.add_review_note",
            "requests.manage_as_field_team",
            "requests.manage_as_quick_response",
            "requests.upload_final_report",
            "requests.create_quick_request",
            "requester_accounts.view",
            "requester_accounts.view_details",
            "requester_accounts.create",
            "requester_accounts.approve",
            "requester_accounts.suspend",
            "requester_accounts.delete",
            "requester_exceptions.view",
            "requester_exceptions.approve",
            "requester_exceptions.reject",
            "requester_donations.view",
            "requester_donations.review",
            "requester_donations.approve",
            "requester_donations.send_email",
            "requester_donations.send_whatsapp",
            "requester_inquiries.view",
            "requester_inquiries.review",
            "requester_inquiries.mark_reviewed",
            "requester_inquiries.send_email",
            "requester_inquiries.send_whatsapp",
            "requester_sedana.view",
            "requester_sedana.review",
            "requester_sedana.send_email",
            "requester_sedana.send_whatsapp",
          ];
          cascadePerms.forEach(pId => {
            if (!next.includes(pId)) next.push(pId);
          });
          toast.info("تم منح كافة صلاحيات قسمي 'الطلبات' و'إدارة المستفيدين' تلقائياً مع تفعيل التصعيد الإداري", {
            duration: 4500,
          });
        }
        if (permId.startsWith("purchase_orders.") && permId !== "purchase_orders.view") {
          if (!next.includes("purchase_orders.view")) {
            next.push("purchase_orders.view");
          }
        }
        if (permId.startsWith("csr_letters.") && permId !== "csr_letters.view") {
          if (!next.includes("csr_letters.view")) {
            next.push("csr_letters.view");
          }
        }
        if (permId.startsWith("sedana_warehouse.") && permId !== "sedana_warehouse.view") {
          if (!next.includes("sedana_warehouse.view")) {
            next.push("sedana_warehouse.view");
          }
        }
        if (permId.startsWith("sedana_quotations.") && permId !== "sedana_quotations.view") {
          if (!next.includes("sedana_quotations.view")) {
            next.push("sedana_quotations.view");
          }
        }
        if (permId.startsWith("orders_and_letters.disbursement_orders_")) {
          if (!next.includes("orders_and_letters.disbursement_orders")) {
            next.push("orders_and_letters.disbursement_orders");
          }
        }
        if (permId.startsWith("orders_and_letters.csr_letters_")) {
          if (!next.includes("orders_and_letters.csr_letters")) {
            next.push("orders_and_letters.csr_letters");
          }
        }
        if (permId.startsWith("orders_and_letters.purchase_orders_")) {
          if (!next.includes("orders_and_letters.purchase_orders")) {
            next.push("orders_and_letters.purchase_orders");
          }
        }
        if (permId === "board_leadership.bank_transfers") {
          if (!next.includes("board_chairman")) {
            next.push("board_chairman");
          }
        }
        if (permId.startsWith("board_leadership.bank_transfers_")) {
          if (!next.includes("board_chairman")) {
            next.push("board_chairman");
          }
        }
        return next;
      }
    });
  };

  const handleToggleModuleAll = (modulePerms: any[]) => {
    if (modulePerms.length && modulePerms.every(p => CALENDAR_PERMISSION_IDS.includes(p.id))) {
      const normal = modulePerms.map(p => p.id).filter(id => id !== "appointments.view_own");
      if (!normal.every(id => selectedPerms.includes(id)) && confirmLinkedPermissions(normal, id => selectedPerms.includes(id), permissions => {
        setSelectedPerms(prev => permissions.reduce((next, id) => toggleCalendarPermission(next, id, true), prev));
      })) return;
      setSelectedPerms(prev => normal.every(id => prev.includes(id))
        ? prev.filter(id => !CALENDAR_PERMISSION_IDS.includes(id))
        : [...prev.filter(id => !CALENDAR_PERMISSION_IDS.includes(id)), ...normal]);
      return;
    }
    const permIds = modulePerms.map(p => p.id);
    const allSelected = permIds.every(id => selectedPerms.includes(id));
    if (!allSelected && confirmLinkedPermissions(permIds, id => selectedPerms.includes(id), permissions => {
      setSelectedPerms(prev => Array.from(new Set([...prev, ...permissions])));
    })) return;
    if (allSelected) {
      setSelectedPerms(prev => sectionPermissionSelection(prev.filter(id => !permIds.includes(id))));
    } else {
      const hasPoDisbursement = permIds.includes("purchase_orders.create_disbursement") || permIds.includes("orders_and_letters.purchase_orders_create_disbursement");
      const needsApproval = hasPoDisbursement && (!selectedPerms.includes("disbursement_orders.view") || !selectedPerms.includes("disbursement_orders.create_direct"));
      if (needsApproval) {
        setPendingDisbursementAction(() => () => {
          setSelectedPerms(prev => {
            let added = permIds.filter(id => !prev.includes(id));
            let next = [...prev, ...added];
            if (!next.includes("disbursement_orders.view")) next.push("disbursement_orders.view");
            if (!next.includes("disbursement_orders.create_direct")) next.push("disbursement_orders.create_direct");
            return next;
          });
        });
        setShowDisbursementModal(true);
        return;
      }
      setSelectedPerms(prev => {
        let added = permIds.filter(id => !prev.includes(id));
        if (added.includes("appointments.view_all") && added.includes("appointments.view_own")) {
          added = added.filter(id => id !== "appointments.view_own");
        }
        let next = [...prev, ...added];
        if (added.includes("appointments.view_all")) {
          next = next.filter(id => id !== "appointments.view_own");
        } else if (added.includes("appointments.view_own")) {
          next = next.filter(id => id !== "appointments.view_all");
        }
        if (permIds.includes("escalation.view") || permIds.includes("escalation")) {
          const cascadePerms = [
            "requests.view",
            "requests.create",
            "requests.view_details",
            "requests.add_review_note",
            "requests.manage_as_field_team",
            "requests.manage_as_quick_response",
            "requests.upload_final_report",
            "requests.create_quick_request",
            "requester_accounts.view",
            "requester_accounts.view_details",
            "requester_accounts.create",
            "requester_accounts.approve",
            "requester_accounts.suspend",
            "requester_accounts.delete",
            "requester_exceptions.view",
            "requester_exceptions.approve",
            "requester_exceptions.reject",
            "requester_donations.view",
            "requester_donations.review",
            "requester_donations.approve",
            "requester_donations.send_email",
            "requester_donations.send_whatsapp",
            "requester_inquiries.view",
            "requester_inquiries.review",
            "requester_inquiries.mark_reviewed",
            "requester_inquiries.send_email",
            "requester_inquiries.send_whatsapp",
            "requester_sedana.view",
            "requester_sedana.review",
            "requester_sedana.send_email",
            "requester_sedana.send_whatsapp",
          ];
          cascadePerms.forEach(pId => {
            if (!next.includes(pId)) next.push(pId);
          });
          toast.info("تم منح كافة صلاحيات قسمي 'الطلبات' و'إدارة المستفيدين' تلقائياً مع تفعيل التصعيد الإداري", {
            duration: 4500,
          });
        }
        return next;
      });
    }
  };

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="container py-24 flex flex-col items-center justify-center">
          <Loader2 className="w-10 h-10 animate-spin text-primary mb-4" />
          <p className="text-muted-foreground animate-pulse">جاري تحميل بيانات الدور والصلاحيات...</p>
        </div>
      </DashboardLayout>
    );
  }

  if (!role) {
    return (
      <DashboardLayout>
        <div className="container py-20 text-center">
          <AlertCircle className="w-16 h-16 text-destructive mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-destructive">عذراً، لم يتم العثور على الدور</h2>
          <Button variant="outline" className="mt-4" onClick={() => setLocation("/staff")}>
            العودة لصفحة الإدارة
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  const isCorporateComm = roleId === "corporate_comm";
  const isFieldTeam = roleId === "field_team";
  const isFinance = roleId === "financial";
  const isProjectsOffice = roleId === "projects_office";
  const isQuickResponse = roleId === "quick_response";
  const isProjectManager = roleId === "project_manager";
  const isSuperAdmin = roleId === "super_admin" || roleId === "system_admin";

  // مصفوفة الصلاحيات المخصصة لـ مدير المشاريع
  const projectManagerGroups = [
    {
      title: "المساجد والطلبات",
      modules: [
        {
          id: "projects",
          nameAr: "المشاريع",
          icon: LayoutGrid,
          permissions: [
            { id: "projects.view", nameAr: "عرض سجل المشاريع" },
            { id: "projects.create", nameAr: "إضافة مشروع جديد" },
            { id: "projects.create_multi_mosque", nameAr: "إضافة مشروع لعدة مساجد" },
            { id: "projects.edit", nameAr: "تعديل بيانات المشروع" },
            { id: "projects.delete", nameAr: "حذف مشروع" },
            { id: "projects.export", nameAr: "تصدير سجل المشاريع" },
            { id: "projects.financials", nameAr: "مالية المشاريع" },
            { id: "projects.edit_support_and_fees", nameAr: "تعديل بيانات الداعمين والأجور الإدارية" },
            { id: "projects.add_receipt_voucher", nameAr: "إضافة سند صرف" },
          ]
        },
        {
          id: "project_reports",
          nameAr: "تقارير المشاريع",
          icon: FileText,
          permissions: [
            { id: "project_reports.view", nameAr: "عرض تقارير المشاريع" },
            { id: "project_reports.create", nameAr: "إنشاء تقارير مشاريع" },
          ]
        }
      ]
    }
  ];

  // مصفوفة الصلاحيات المخصصة لـ الاتصال المؤسسي
  const corporateCommModules = [
    {
      id: "partners",
      nameAr: "الشركاء",
      icon: Handshake,
      permissions: [
        { id: "partners.view", nameAr: "عرض الشركاء" },
        { id: "partners.add", nameAr: "إضافة شريك جديد" },
        { id: "partners.edit", nameAr: "تعديل بيانات شريك" },
        { id: "partners.delete", nameAr: "حذف شريك" },
      ]
    },
    {
      id: "branding",
      nameAr: "الهوية البصرية",
      icon: Palette,
      permissions: [
        { id: "branding.view", nameAr: "عرض عناصر الهوية" },
        { id: "branding.add", nameAr: "إضافة عنصر هوية" },
        { id: "branding.edit", nameAr: "تعديل عناصر الهوية" },
        { id: "branding.delete", nameAr: "حذف عنصر هوية" },
        { id: "branding.assets", nameAr: "إدارة أصول الهوية البصرية" },
      ]
    }
  ];

  // مصفوفة الصلاحيات المخصصة لـ الفريق الميداني
  const fieldTeamGroups = [
    {
      title: "المساجد والطلبات",
      modules: [
        {
          id: "mosques",
          nameAr: "الزيارات الميدانية",
          icon: MapPin,
          permissions: [
            { id: "mosques.view", nameAr: "عرض الزيارات الميدانية" },
          ]
        },
        {
          id: "mosque_map",
          nameAr: "التقويم",
          icon: Calendar,
          permissions: [
            { id: "mosque_map.schedule", nameAr: "معرفة موعد الزيارة الميدانية" },
            { id: "mosque_map.today", nameAr: "عرض الزيارات اليوم" },
          ]
        },
        {
          id: "requests",
          nameAr: "طلباتي",
          icon: ClipboardList,
          permissions: [
            { id: "requests.assigned", nameAr: "عرض الطلبات الموكلة لكم" },
            { id: "requests.transfer_to_beneficiary", nameAr: "تحويل الطلب لمستفيد" },
            { id: "requests.follow_up", nameAr: "متابعة حالة الطلب" },
            { id: "requests.view", nameAr: "عرض قائمة الطلبات" },
          ]
        }
      ]
    }
  ];

  // مصفوفة الصلاحيات المخصصة لـ الإدارة المالية
  const financeGroups = [
    {
      title: "المالية والعقود",
      modules: [
        {
          id: "suppliers",
          nameAr: "الموردون",
          icon: Users,
          permissions: [
            { id: "suppliers.view", nameAr: "عرض الموردين" },
            { id: "suppliers.view_details", nameAr: "عرض تفاصيل المورد" },
            { id: "suppliers.add", nameAr: "إضافة مورد جديد" },
            { id: "suppliers.edit", nameAr: "تعديل بيانات الموردين" },
            { id: "suppliers.approve", nameAr: "اعتماد الموردين" },
            { id: "suppliers.suspend", nameAr: "إيقاف المورد وإعادة تفعيله" },
          ]
        },
        {
          id: "boq",
          nameAr: "إعداد جداول الكميات",
          icon: FileSpreadsheet,
          permissions: [
            { id: "boq.view", nameAr: "عرض جداول الكميات" },
            { id: "boq.add", nameAr: "إضافة بند جديد" },
            { id: "boq.edit", nameAr: "تعديل بنود" },
            { id: "boq.delete", nameAr: "حذف بنود" },
            { id: "boq.import", nameAr: "استيراد جدول الكميات من Excel" },
            { id: "boq.export", nameAr: "تصدير وتحميل جدول الكميات" },
          ]
        },
        {
          id: "quotations",
          nameAr: "عروض الأسعار",
          icon: Receipt,
          permissions: GENERAL_QUOTATION_PERMISSIONS.map(p => ({ id: `quotations.${p.action}`, nameAr: p.nameAr }))
        },
        {
          id: "financial_approval",
          nameAr: "قسم الاعتمادات",
          icon: CheckSquare,
          permissions: [
            { id: "financial_approval.progress_invoices", nameAr: "عرض المستخلصات بانتظار الاعتماد" },
            { id: "financial_approval.disbursement_requests", nameAr: "عرض طلبات الصرف بانتظار الاعتماد" },
            { id: "financial_approval.disbursement_orders", nameAr: "عرض أوامر الصرف بانتظار الاعتماد" },
            { id: "financial_approval.custody_requests", nameAr: "عرض العهد المالية بانتظار الاعتماد" },
            { id: "financial_approval.receipt_vouchers", nameAr: "عرض سندات القبض بانتظار الاعتماد" },
            { id: "financial_approval.contracts", nameAr: "عرض العقود بانتظار الاعتماد" },
            { id: "financial_approval.purchase_orders", nameAr: "عرض أوامر الشراء بانتظار الاعتماد" },
            { id: "financial_approval.progress_reports", nameAr: "عرض تقارير الإنجاز بانتظار الاعتماد" },
          ]
        },
        {
          id: "contracts",
          nameAr: "العقود",
          icon: FileSignature,
          permissions: [
            { id: "contracts.view", nameAr: "عرض العقود وقالب العقود" },
            { id: "contracts.create", nameAr: "إنشاء عقود" },
            { id: "contracts.approve", nameAr: "اعتماد العقود" },
            { id: "contracts.edit_approved", nameAr: "تعديل العقود المعتمدة" },
            { id: "contracts.template_add", nameAr: "إضافة قالب للعقود" },
            { id: "contracts.template_edit", nameAr: "تعديل قالب العقد" },
            { id: "contracts.template_delete", nameAr: "حذف قالب العقد" },
            { id: "contracts.clause_add", nameAr: "إضافة بند للعقد" },
          ]
        },
        {
          id: "disbursements",
          nameAr: "طلبات الصرف",
          icon: Wallet,
          permissions: [
            { id: "disbursements.view", nameAr: "عرض طلبات الصرف" },
            { id: "disbursements.create_project_linked", nameAr: "إنشاء طلب صرف مرتبط بتقرير انجاز أو مستخلص معتمد" },
            { id: "disbursements.create_from_fund", nameAr: "إنشاء طلب صرف تبرع فائض" },
            { id: "disbursements.create_donation", nameAr: "إنشاء طلب صرف لفرصة تبرع" },
            { id: "disbursements.create_tamam_platform", nameAr: "إنشاء طلب صرف مرتبط بالمنصة السابقة" },
            { id: "disbursements.create_custom", nameAr: "إنشاء طلب صرف مخصص/عام" },
            { id: "disbursements.edit", nameAr: "تعديل طلب صرف" },
            { id: "disbursements.approve", nameAr: "اعتماد طلبات الصرف" },
            { id: "disbursements.exception_approve", nameAr: "استثناء اعتماد مُعد الطلب" },
            { id: "disbursements.export", nameAr: "تصدير بيانات طلبات الصرف" },
          ]
        },
        {
          id: "receipt_vouchers",
          nameAr: "سندات القبض",
          icon: Receipt,
          permissions: [
            { id: "receipt_vouchers.view", nameAr: "عرض سندات القبض" },
            { id: "receipt_vouchers.create_project", nameAr: "تسجيل سند قبض مرتبط بمشروع موجود" },
            { id: "receipt_vouchers.create_restricted", nameAr: "تسجيل سند قبض مقيد" },
            { id: "receipt_vouchers.create_unrestricted", nameAr: "تسجيل سند قبض غير مقيد" },
            { id: "receipt_vouchers.edit", nameAr: "تعديل سند القبض" },
            { id: "receipt_vouchers.print", nameAr: "طباعة سند القبض" },
            { id: "receipt_vouchers.exception_approve", nameAr: "استثناء اعتماد السند" },
          ]
        },
        {
          id: "fund", nameAr: "الصندوق", icon: Landmark,
          permissions: [
            { id: "fund.view", nameAr: "عرض إحصائيات وسجلات الصندوق" },
            { id: "fund.export", nameAr: "عرض سجلات حركات الصندوق" },
          ]
        },
        {
          id: "disbursement_orders",
          nameAr: "أوامر الصرف",
          icon: Banknote,
          permissions: [
            { id: "disbursement_orders.view", nameAr: "عرض أوامر الصرف" },
            { id: "disbursement_orders.create_direct", nameAr: "انشاء امر صرف مخصص" },
            { id: "disbursement_orders.exception_approve", nameAr: "استثناء اعتماد مُعد الأمر" },
            { id: "disbursement_orders.remind", nameAr: "إرسال تذكير بالاعتماد" },
            { id: "disbursement_orders.cancel_executed", nameAr: "الغاء اعتماد أوامر الصرف المنفذة" },
          ]
        },
        {
          id: "custody_requests",
          nameAr: "العهدة المالية",
          icon: Wallet,
          permissions: [

            { id: "custody_requests.create", nameAr: "طلب عهدة مالية" },
            { id: "custody_requests.request_exception", nameAr: "طلب استثناء" },
          ]
        }
      ]
    },
    {
      title: "إدارة المخزون",
      modules: [
        {
          id: "purchase_orders",
          nameAr: "أوامر الشراء",
          icon: ShoppingCart,
          permissions: [
            { id: "purchase_orders.view", nameAr: "عرض أوامر الشراء" },
            { id: "purchase_orders.add", nameAr: "إنشاء أمر شراء جديد" },
            { id: "purchase_orders.create_disbursement", nameAr: "إنشاء أمر صرف لأمر الشراء" },
          ]
        },
        {
          id: "csr_letters",
          nameAr: "المسؤولية المجتمعية",
          icon: HeartHandshake,
          permissions: [
            { id: "csr_letters.view", nameAr: "عرض خطابات المسؤولية المجتمعية" },
            { id: "csr_letters.add", nameAr: "إنشاء خطاب مسؤولية مجتمعية جديد" },
          ]
        },
        {
          id: "sedana_warehouse",
          nameAr: "المستودع الافتراضي",
          icon: Boxes,
          permissions: [
            { id: "sedana_warehouse.view", nameAr: "عرض المستودع الافتراضي" },
            { id: "sedana_warehouse.inward", nameAr: "تسجيل أمر إدخال بالمستودع" },
            { id: "sedana_warehouse.outbound", nameAr: "إنشاء أمر إخراج ومسوغ صرف" },
          ]
        }
      ]
    }
  ];

  // مصفوفة الصلاحيات المخصصة لـ مكتب المشاريع - الهيكل التنظيمي الجديد
  const projectsOfficeGroups = [
    {
      title: "المساجد والطلبات",
      modules: [
        {
          id: "mosques",
          nameAr: "المساجد",
          icon: Building2,
          permissions: [
            { id: "mosques.view", nameAr: "عرض قائمة المساجد" },
            { id: "mosques.create", nameAr: "إضافة مسجد جديد" },
            { id: "mosques.view_details", nameAr: "عرض تفاصيل المسجد" },
            { id: "mosques.add_imam", nameAr: "إضافة إمام للمسجد" },
            { id: "mosques.edit", nameAr: "تعديل بيانات المسجد" },
            { id: "mosques.reject", nameAr: "رفض المسجد" },
            { id: "mosques.approve", nameAr: "اعتماد المساجد" },
          ]
        },
        {
          id: "mosque_map",
          nameAr: "خريطة المساجد",
          icon: Map,
          permissions: [
            { id: "mosque_map.view", nameAr: "عرض الخريطة الجغرافية للمساجد" },
            { id: "mosque_map.view_details", nameAr: "عرض التفاصيل" },
          ]
        },
        {
          id: "requests",
          nameAr: "الطلبات",
          icon: Zap,
          permissions: [
            { id: "requests.view", nameAr: "عرض قائمة الطلبات" },
            { id: "requests.create", nameAr: "إنشاء طلب جديد" },
            { id: "requests.edit", nameAr: "تعديل بيانات الطلب" },
            { id: "requests.transfer_to_beneficiary", nameAr: "تحويل الطلب لمستفيد" },
            { id: "requests.follow_up", nameAr: "متابعة حالة الطلبات" },
          ]
        },
        {
          id: "sedana_requests",
          nameAr: "طلبات سدانة",
          icon: Sparkles,
          permissions: [
            { id: "sedana_requests.view", nameAr: "عرض طلبات سدانة" },
            { id: "sedana_requests.desk_review", nameAr: "مراجعة الطلب مكتبيا" },
            { id: "sedana_requests.manage", nameAr: "ادارة طلب سدانة" },
          ]
        },
        {
          id: "escalation",
          nameAr: "التصعيد الإداري",
          icon: AlertTriangle,
          permissions: [
            { id: "escalation.delayed_requests", nameAr: "الطلبات المتأخرة" },
            { id: "escalation.delayed_beneficiaries", nameAr: "المستفيدون المعلقون" },
          ]
        },
        {
          id: "appointments",
          nameAr: "تقويم المواعيد",
          icon: Calendar,
          permissions: CALENDAR_PERMISSIONS.map(p => ({ id: `appointments.${p.action}`, nameAr: p.nameAr }))
        },
        {
          id: "projects",
          nameAr: "المشاريع",
          icon: LayoutGrid,
          permissions: [
            { id: "projects.view", nameAr: "عرض سجل المشاريع" },
            { id: "projects.create", nameAr: "إضافة مشروع جديد" },
            { id: "projects.create_multi_mosque", nameAr: "إضافة مشروع لعدة مساجد" },
            { id: "projects.edit", nameAr: "تعديل بيانات المشروع" },
            { id: "projects.export", nameAr: "تصدير سجل المشاريع" },
            { id: "projects.financials", nameAr: "مالية المشاريع" },
            { id: "projects.edit_support_and_fees", nameAr: "تعديل بيانات الداعمين والأجور الإدارية" },
            { id: "projects.add_receipt_voucher", nameAr: "إضافة سند صرف" },
          ]
        },
        {
          id: "project_reports",
          nameAr: "تقارير المشاريع",
          icon: FileText,
          permissions: [
            { id: "project_reports.view", nameAr: "عرض تقارير المشاريع" },
            { id: "project_reports.create", nameAr: "إنشاء تقارير مشاريع" },
          ]
        }
      ]
    },
    {
      title: "المالية والعقود",
      modules: [
        {
          id: "suppliers",
          nameAr: "الموردون",
          icon: Users,
          permissions: [
            { id: "suppliers.view", nameAr: "عرض قائمة الموردين" },
            { id: "suppliers.view_details", nameAr: "عرض تفاصيل المورد" },
            { id: "suppliers.add", nameAr: "إضافة مورد جديد" },
            { id: "suppliers.edit", nameAr: "تعديل بيانات الموردين" },
            { id: "suppliers.approve", nameAr: "اعتماد الموردين" },
            { id: "suppliers.suspend", nameAr: "إيقاف المورد وإعادة تفعيله" },
          ]
        },
        {
          id: "quotations",
          nameAr: "عروض الأسعار",
          icon: Receipt,
          permissions: GENERAL_QUOTATION_PERMISSIONS.map(p => ({ id: `quotations.${p.action}`, nameAr: p.nameAr }))
        },
        {
          id: "financial_approval",
          nameAr: "قسم الاعتمادات",
          icon: CheckSquare,
          permissions: [
            { id: "financial_approval.progress_invoices", nameAr: "عرض المستخلصات بانتظار الاعتماد" },
            { id: "financial_approval.disbursement_requests", nameAr: "عرض طلبات الصرف بانتظار الاعتماد" },
            { id: "financial_approval.disbursement_orders", nameAr: "عرض أوامر الصرف بانتظار الاعتماد" },
            { id: "financial_approval.custody_requests", nameAr: "عرض العهد المالية بانتظار الاعتماد" },
            { id: "financial_approval.receipt_vouchers", nameAr: "عرض سندات القبض بانتظار الاعتماد" },
            { id: "financial_approval.contracts", nameAr: "عرض العقود بانتظار الاعتماد" },
            { id: "financial_approval.purchase_orders", nameAr: "عرض أوامر الشراء بانتظار الاعتماد" },
            { id: "financial_approval.progress_reports", nameAr: "عرض تقارير الإنجاز بانتظار الاعتماد" },
          ]
        },
        {
          id: "contracts",
          nameAr: "العقود",
          icon: FileSignature,
          permissions: [
            { id: "contracts.view", nameAr: "عرض العقود وقالب العقود" },
            { id: "contracts.create", nameAr: "إنشاء عقود" },
            { id: "contracts.approve", nameAr: "اعتماد العقود" },
            { id: "contracts.edit_approved", nameAr: "تعديل العقود المعتمدة" },
            { id: "contracts.template_add", nameAr: "إضافة قالب للعقود" },
            { id: "contracts.template_edit", nameAr: "تعديل قالب العقد" },
            { id: "contracts.template_delete", nameAr: "حذف قالب العقد" },
            { id: "contracts.clause_add", nameAr: "إضافة بند للعقد" },
          ]
        },
        {
          id: "disbursements",
          nameAr: "طلبات الصرف",
          icon: Wallet,
          permissions: [
            { id: "disbursements.view", nameAr: "عرض طلبات الصرف" },
            { id: "disbursements.create_project_linked", nameAr: "إنشاء طلب صرف مرتبط بتقرير انجاز أو مستخلص معتمد" },
            { id: "disbursements.create_from_fund", nameAr: "إنشاء طلب صرف تبرع فائض" },
            { id: "disbursements.create_donation", nameAr: "إنشاء طلب صرف لفرصة تبرع" },
            { id: "disbursements.create_tamam_platform", nameAr: "إنشاء طلب صرف مرتبط بالمنصة السابقة" },
            { id: "disbursements.create_custom", nameAr: "إنشاء طلب صرف مخصص/عام" },
            { id: "disbursements.edit", nameAr: "تعديل طلب صرف" },
            { id: "disbursements.approve", nameAr: "اعتماد طلبات الصرف" },
            { id: "disbursements.exception_approve", nameAr: "استثناء اعتماد مُعد الطلب" },
            { id: "disbursements.export", nameAr: "تصدير بيانات طلبات الصرف" },
          ]
        },
        {
          id: "receipt_vouchers",
          nameAr: "سندات القبض",
          icon: Receipt,
          permissions: [
            { id: "receipt_vouchers.view", nameAr: "عرض سندات القبض" },
            { id: "receipt_vouchers.create_project", nameAr: "تسجيل سند قبض مرتبط بمشروع موجود" },
            { id: "receipt_vouchers.create_restricted", nameAr: "تسجيل سند قبض مقيد" },
            { id: "receipt_vouchers.create_unrestricted", nameAr: "تسجيل سند قبض غير مقيد" },
            { id: "receipt_vouchers.edit", nameAr: "تعديل سند القبض" },
            { id: "receipt_vouchers.print", nameAr: "طباعة سند القبض" },
            { id: "receipt_vouchers.exception_approve", nameAr: "استثناء اعتماد السند" },
          ]
        },
        {
          id: "fund", nameAr: "الصندوق", icon: Landmark,
          permissions: [
            { id: "fund.view", nameAr: "عرض إحصائيات وسجلات الصندوق" },
            { id: "fund.export", nameAr: "عرض سجلات حركات الصندوق" },
          ]
        },
        {
          id: "disbursement_orders",
          nameAr: "أوامر الصرف",
          icon: Banknote,
          permissions: [
            { id: "disbursement_orders.view", nameAr: "عرض أوامر الصرف" },
            { id: "disbursement_orders.create_direct", nameAr: "انشاء امر صرف مخصص" },
            { id: "disbursement_orders.exception_approve", nameAr: "استثناء اعتماد مُعد الأمر" },
            { id: "disbursement_orders.remind", nameAr: "إرسال تذكير بالاعتماد" },
            { id: "disbursement_orders.cancel_executed", nameAr: "الغاء اعتماد أوامر الصرف المنفذة" },
          ]
        }
      ]
    },
    {
      title: "إدارة المخزون",
      modules: [
        {
          id: "sedana_quotations",
          nameAr: "عروض أسعار سدانة",
          icon: Receipt,
          permissions: [
            { id: "sedana_quotations.view", nameAr: "عرض عروض أسعار سدانة" },
            { id: "sedana_quotations.export_pdf", nameAr: "تصدير ملف pdf للبنود" },
            { id: "sedana_quotations.add", nameAr: "إضافة عروض الأسعار" },
            { id: "sedana_quotations.recommend", nameAr: "التوصية" },
            { id: "sedana_quotations.approve", nameAr: "اعتماد عروض الاسعار" },
          ]
        },
        {
          id: "orders_and_letters",
          nameAr: "مالية سدانة",
          icon: ShoppingBag,
          permissions: [
            { id: "orders_and_letters.disbursement_orders", nameAr: "عرض أوامر الصرف" },
            { id: "orders_and_letters.csr_letters", nameAr: "عرض الخطاب المجتمعي" },
            { id: "orders_and_letters.csr_letters_add", nameAr: "إنشاء خطاب مجتمعي جديد" },
            { id: "orders_and_letters.purchase_orders", nameAr: "عرض أوامر الشراء" },
            { id: "orders_and_letters.purchase_orders_add", nameAr: "إنشاء أمر شراء جديد" },
            { id: "orders_and_letters.purchase_orders_create_disbursement", nameAr: "إنشاء أمر صرف لأمر الشراء" },
          ]
        },
        {
          id: "purchase_orders",
          nameAr: "أوامر الشراء",
          icon: ShoppingCart,
          permissions: [
            { id: "purchase_orders.view", nameAr: "عرض أوامر الشراء" },
            { id: "purchase_orders.add", nameAr: "إنشاء أمر شراء جديد" },
            { id: "purchase_orders.create_disbursement", nameAr: "إنشاء أمر صرف لأمر الشراء" },
          ]
        },
        {
          id: "csr_letters",
          nameAr: "المسؤولية المجتمعية",
          icon: HeartHandshake,
          permissions: [
            { id: "csr_letters.view", nameAr: "عرض خطابات المسؤولية المجتمعية" },
            { id: "csr_letters.add", nameAr: "إنشاء خطاب مسؤولية مجتمعية جديد" },
          ]
        },
        {
          id: "sedana_warehouse",
          nameAr: "المستودع الافتراضي",
          icon: Boxes,
          permissions: [
            { id: "sedana_warehouse.view", nameAr: "عرض المستودع الافتراضي" },
            { id: "sedana_warehouse.inward", nameAr: "تسجيل أمر إدخال بالمستودع" },
            { id: "sedana_warehouse.outbound", nameAr: "إنشاء أمر إخراج ومسوغ صرف" },
          ]
        }
      ]
    }
  ];

  // مصفوفة الصلاحيات المخصصة لـ فريق الاستجابة السريعة
  const quickResponseModules = [
    {
      id: "requests",
      nameAr: "الطلبات",
      icon: Zap,
      permissions: [
        { id: "requests.view", nameAr: "عرض الطلبات" },
        { id: "requests.create", nameAr: "إنشاء طلب جديد" },
        { id: "requests.edit", nameAr: "تعديل الطلب" },
        { id: "requests.transfer_to_beneficiary", nameAr: "تحويل الطلب لمستفيد" },
        { id: "requests.follow_up", nameAr: "متابعة الطلب" },
      ]
    }
  ];

  // هيكل الصلاحيات الكامل لـ مدير النظام (System Admin) - الهيكل العالمي الجديد
  const systemAdminGroups = [
    {
      title: "المساجد والطلبات",
      modules: [
        { id: "mawasim", nameAr: "مواسم", icon: Clock, perms: mawasimPermissionCardActions },
        { id: "mosques", nameAr: "المساجد", icon: Building2, perms: MOSQUE_PERMISSIONS.map(p => p.action) },
        { id: "mosque_map", nameAr: "خريطة المساجد", icon: Map, perms: ["view", "view_details"] },
        { id: "requests", nameAr: "الطلبات", icon: Zap, perms: ["view", "create", "view_details", "add_review_note", "transfer_to_beneficiary", "manage_as_field_team", "requests.manage_as_quick_response", "upload_final_report", "create_quick_request", "create_seasonal_request"] },
        { id: "sedana_requests", nameAr: "طلبات سدانة", icon: Sparkles, perms: ["view", "desk_review", "manage"] },
        { id: "escalation", nameAr: "التصعيد الإداري", icon: AlertTriangle, perms: ["delayed_requests", "delayed_beneficiaries"] },
        { id: "appointments", nameAr: "تقويم المواعيد", icon: Calendar, perms: CALENDAR_PERMISSIONS.map(p => p.action) },
        { id: "projects", nameAr: "المشاريع", icon: LayoutGrid, perms: ["view", "view_details", "create_multi_mosque", "assign_as_manager", "financials", "edit_support_and_fees", "add_receipt_voucher"] },
        { id: "project_reports", nameAr: "تقارير المشاريع", icon: FileText, perms: ["view", "create"] },
      ]
    },
    {
      title: "المالية والعقود",
      modules: [
        { id: "suppliers", nameAr: "الموردون", icon: Users, perms: ["view", "view_details", "add", "edit", "approve", "suspend"] },
        { id: "boq", nameAr: "إعداد جداول الكميات", icon: FileSpreadsheet, perms: ["view", "add", "edit", "delete", "import", "export"] },

        {
          id: "financial_approval",
          nameAr: "قسم الاعتمادات",
          icon: CheckSquare,
          perms: [
            "progress_invoices",
            "disbursement_requests",
            "disbursement_orders",
            "custody_requests",
            "receipt_vouchers",
            "contracts",
            "purchase_orders",
            "progress_reports"
          ]
        },
        
        { id: "disbursements", nameAr: "طلبات الصرف", icon: Wallet, perms: ["view", "create_project_linked", "create_from_fund", "create_donation", "create_tamam_platform", "create_custom", "edit", "approve", "exception_approve", "export"] },
        { id: "receipt_vouchers", nameAr: "سندات القبض", icon: Receipt, perms: ["view", "create_project", "create_restricted", "create_unrestricted", "edit", "print", "exception_approve"] },
        { id: "fund", nameAr: "الصندوق", icon: Landmark, perms: ["view", "export"] },
        { id: "disbursement_orders", nameAr: "أوامر الصرف", icon: Banknote, perms: ["view", "create_direct", mawasimDirectOrderCardPermission.id, "exception_approve", "remind", "cancel_executed"] },
        { id: "custody_requests", nameAr: "العهدة المالية", icon: Wallet, perms: ["create", "request_exception"] },
      ]
    },
    {
      title: "إدارة المخزون",
      modules: [

        {
          id: "orders_and_letters",
          nameAr: "مالية سدانة",
          icon: ShoppingBag,
          perms: [
            "disbursement_orders",
            "csr_letters",
            "csr_letters_add",
            "purchase_orders",
            "purchase_orders_add",
            "purchase_orders_create_disbursement",
          ],
        },
        { id: "purchase_orders", nameAr: "أوامر الشراء", icon: ShoppingCart, perms: ["view", "add", "create_disbursement"] },
        { id: "csr_letters", nameAr: "المسؤولية المجتمعية", icon: HeartHandshake, perms: ["view", "add"] },
        { id: "sedana_warehouse", nameAr: "المستودع الافتراضي", icon: Boxes, perms: ["view", "inward", "outbound"] },
      ]
    },
    {
      title: "إدارة المستخدمين",
      modules: [
        { id: "staff_users", nameAr: "المستخدمين", icon: Users, perms: ["view", "add", "edit", "suspend", "delete"] },
        { id: "staff_roles", nameAr: "الأدوار والصلاحيات", icon: Shield, perms: ["view", "customize", "suspend"] },
        { id: "staff_custom_roles", nameAr: "الأدوار المخصصة", icon: Briefcase, perms: ["view", "add", "edit", "delete"] },
        { id: "notification_center", nameAr: "مركز الإشعارات", icon: Send, perms: ["view", "direct_send_staff", "direct_send_beneficiary"] }
      ]
    },
    {
      title: "تخصيص الإشعارات",
      modules: [
        {
          id: "staff_notifications_by_role",
          nameAr: "تخصيص حسب الأدوار",
          icon: Shield,
          perms: ["by_role", "by_department", "edit_message_formats"]
        },
        {
          id: "staff_notifications_by_person",
          nameAr: "تخصيص حسب الأشخاص",
          icon: Users,
          perms: ["by_person"]
        },
        {
          id: "staff_notifications_beneficiary",
          nameAr: "إشعارات المستفيد",
          icon: HeartHandshake,
          perms: ["beneficiary", "beneficiary_message_formats"]
        }
      ]
    },
    {
      title: "إعدادات الجمعية",
      modules: [
        {
          id: "settings_org_basic",
          nameAr: "معلومات الجمعية الأساسية",
          icon: Building2,
          perms: ["edit_basic", "edit_supervision", "edit_officials"]
        },
        {
          id: "settings_org_signers",
          nameAr: "مفوضو التوقيع",
          icon: Users,
          perms: ["signers_view", "signers_add", "signers_edit", "signers_set_default", "signers_delete"]
        },
        {
          id: "settings_org_banks",
          nameAr: "البيانات البنكية",
          icon: CreditCard,
          perms: ["edit_banks"]
        },
        {
          id: "settings_org_contracts",
          nameAr: "إعدادات العقود",
          icon: FileText,
          perms: ["edit_contracts"]
        }
      ]
    },
    {
      title: "تخصيص النماذج",
      modules: [
        { 
          id: "forms_customization_dashboard", 
          nameAr: "تخصيص لوحة المعلومات", 
          icon: LayoutDashboard, 
          perms: [
            "dashboard_global", 
            "dashboard_role", 
            "dashboard_user"
          ] 
        },
        { 
          id: "forms_customization_evaluation", 
          nameAr: "تخصيص استمارة تقييم رضا المستفيد", 
          icon: Star, 
          perms: [
            "evaluation_view",
            "evaluation_add_field", 
            "evaluation_delete",
            "evaluation_duplicate", 
            "evaluation_placeholder", 
            "evaluation_description", 
            "evaluation_change_type", 
            "evaluation_required", 
            "evaluation_toggle_active", 
            "evaluation_reorder"
          ] 
        },
        { 
          id: "forms_customization_services", 
          nameAr: "تخصيص نماذج طلبات الخدمات", 
          icon: FileText, 
          perms: [
            "services_view",
            "services_add_field", 
            "services_delete",
            "services_duplicate", 
            "services_placeholder", 
            "services_description", 
            "services_change_type", 
            "services_required", 
            "services_toggle_active", 
            "services_reorder"
          ] 
        },
        { 
          id: "forms_customization_registration", 
          nameAr: "تخصيص نماذج التسجيل والتبرع", 
          icon: HeartHandshake, 
          perms: [
            "registration_view",
            "registration_add_field", 
            "registration_delete",
            "registration_duplicate", 
            "registration_placeholder", 
            "registration_description", 
            "registration_change_type", 
            "registration_required", 
            "registration_toggle_active", 
            "registration_reorder"
          ] 
        },
      ]
    },
    {
      title: "الإعدادات",
      modules: [
        { id: "settings_branding", nameAr: "الهوية البصرية", icon: Palette, perms: ["view", "edit"] },
        { id: "settings_home_banner", nameAr: "بانر الصفحة الرئيسية", icon: Sparkles, perms: HOME_BANNER_PERMISSIONS.map(p => p.action) },
        { id: "settings_categories", nameAr: "إدارة التصنيفات", icon: Tag, perms: ["view", "edit"] },
        { id: "services", nameAr: "البرامج والخدمات", icon: LayoutGrid, perms: ["view", "add", "edit", "delete"] },
        { id: "settings_escalation", nameAr: "تعيين وقت التأخير ومدد المراحل", icon: ShieldAlert, perms: ["view", "edit_durations", "edit_beneficiary_sla"] },
      ]
    }
  ];

  // هيكل الصلاحيات الكامل لـ المدير العام (Categorized)
  const superAdminGroups = [
    {
      title: "لوحات المعلومات",
      modules: [
        {
          id: "information_dashboard",
          nameAr: "لوحة المعلومات",
          icon: LayoutDashboard,
          perms: ["digital_screen", "mosques", "requests", "procurement", "financial"]
        },
        {
          id: "board_analytics",
          nameAr: "لوحة الإدارة العليا",
          icon: LayoutDashboard,
          perms: BOARD_ANALYTICS_PERMISSIONS.map(permission => permission.action),
        },
      {
        id: "board_leadership",
        nameAr: "مجلس الإدارة والقيادة العليا",
        icon: Shield,
        perms: [
          "board_chairman",
          "remind",
          "bank_transfers_view_order_report",
          "bank_transfers_view_request",
          "bank_transfers_notes",
          "bank_transfers_approve",
          "bank_transfers_reject",
        ]
      }
      ]
    },
    {
      title: "المساجد والطلبات",
      modules: [
        { id: "mawasim", nameAr: "مواسم", icon: Clock, perms: mawasimPermissionCardActions },
        { id: "mosques", nameAr: "المساجد", icon: Building2, perms: MOSQUE_PERMISSIONS.map(p => p.action) },
        { id: "mosque_map", nameAr: "خريطة المساجد", icon: Map, perms: ["view", "view_details"] },
        { id: "requests", nameAr: "الطلبات", icon: Zap, perms: ["view", "create", "view_details", "add_review_note", "transfer_to_beneficiary", "manage_as_field_team", "manage_as_quick_response", "upload_final_report", "create_quick_request", "create_seasonal_request"] },
        { id: "sedana_requests", nameAr: "طلبات سدانة", icon: Sparkles, perms: ["view", "desk_review", "manage"] },
        { id: "escalation", nameAr: "التصعيد الإداري", icon: AlertTriangle, perms: ["delayed_requests", "delayed_beneficiaries"] },
        { id: "pending_reports", nameAr: "تقارير الطلبات", icon: FileText, perms: REQUEST_REPORT_PERMISSIONS.map(p => p.action) },
        { id: "appointments", nameAr: "تقويم المواعيد", icon: Calendar, perms: CALENDAR_PERMISSIONS.map(p => p.action) },
        { id: "beneficiary_evaluations", nameAr: "رضا المستفيدين", icon: HeartHandshake, perms: BENEFICIARY_PERMISSIONS.map(p => p.action) },
      ]
    },
    {
      title: "الهندسة والمشاريع",
      modules: [
        { id: "projects", nameAr: "المشاريع", icon: LayoutGrid, perms: ["view", "view_details", "create_multi_mosque", "assign_as_manager", "financials", "edit_support_and_fees", "add_receipt_voucher"] },
        { id: "progress_reports", nameAr: "تقارير الإنجاز", icon: ClipboardCheck, perms: ["view", "add", "edit", "approve", "revoke_approval", "exception_approve", "view_revoke_reason"] },
        { id: "progress_invoices", nameAr: "المستخلصات", icon: FileSpreadsheet, perms: ["view", "add", "edit", "approve", "revoke_approval", "exception_approve"] },
        { id: "project_reports", nameAr: "تقارير المشاريع", icon: FileText, perms: ["view", "create"] },
        { id: "reports", nameAr: "التقارير الفنية", icon: FileBarChart, perms: ["view_stats", "export_data"] },
      ]
    },
    {
      title: "المشتريات والمالية",
      modules: [
        { id: "suppliers", nameAr: "الموردون", icon: Users, perms: ["view", "view_details", "add", "edit", "approve", "suspend"] },
        { id: "boq", nameAr: "إعداد جداول الكميات", icon: FileSpreadsheet, perms: ["view", "add", "edit", "delete", "import", "export"] },

        {
          id: "financial_approval",
          nameAr: "قسم الاعتمادات",
          icon: CheckSquare,
          perms: [
            "progress_invoices",
            "disbursement_requests",
            "disbursement_orders",
            "custody_requests",
            "receipt_vouchers",
            "contracts",
            "purchase_orders",
            "progress_reports",
            "approve"
          ]
        },
        
        { id: "disbursements", nameAr: "طلبات الصرف", icon: Wallet, perms: ["view", "create_project_linked", "create_from_fund", "create_donation", "create_tamam_platform", "create_custom", "edit", "approve", "exception_approve", "export"] },
        { id: "receipt_vouchers", nameAr: "سندات القبض", icon: Receipt, perms: ["view", "create_project", "create_restricted", "create_unrestricted", "edit", "print", "exception_approve"] },
        { id: "fund", nameAr: "الصندوق", icon: Landmark, perms: ["view", "export"] },
        { id: "disbursement_orders", nameAr: "أوامر الصرف", icon: Banknote, perms: ["view", "create_direct", mawasimDirectOrderCardPermission.id, "approve", "reject", "exception_approve", "remind", "cancel_executed", "export"] },
        { id: "financial_reports", nameAr: "التقرير المالي", icon: FileBarChart, perms: ["projects", "disbursements", "contracts", "disbursement_orders", "receipt_vouchers", "export"] },
        { id: "custody_requests", nameAr: "العهدة المالية", icon: Wallet, perms: ["create", "request_exception"] },
      ]
    },
        {
      title: "عروض الأسعار",
      modules: [
        { id: "quotations", nameAr: "عروض أسعار الطلبات العامة", icon: Receipt, perms: GENERAL_QUOTATION_PERMISSIONS.map(p => p.action) },
        { id: "sedana_quotations", nameAr: "عروض أسعار سدانة", icon: Receipt, perms: ["view", "export_pdf", "add", "recommend", "approve"] },
      ],
    },
    {
      title: "العقود",
      modules: [
        {
          id: "contracts",
          nameAr: "قسم العقود",
          icon: FileSignature,
          perms: [
            "view",
            "create",
            "edit",
            "approve",
            "edit_approved",
            "export"
          ]
        },
        {
          id: "contract_templates",
          nameAr: "قوالب العقود",
          icon: LayoutTemplate,
          perms: [
            "template_view",
            "template_add",
            "template_edit",
            "template_delete",
            "preamble_add",
            "preamble_edit",
            "clause_add",
            "clause_edit",
            "clause_delete"
          ]
        }
      ]
    },
    {
      title: "إدارة المخزون",
      modules: [

        {
          id: "orders_and_letters",
          nameAr: "مالية سدانة",
          icon: ShoppingBag,
          perms: [
            "disbursement_orders",
            "csr_letters",
            "csr_letters_add",
            "purchase_orders",
            "purchase_orders_add",
            "purchase_orders_create_disbursement",
          ],
        },
        { id: "purchase_orders", nameAr: "أوامر الشراء", icon: ShoppingCart, perms: ["view", "add", "create_disbursement"] },
        { id: "csr_letters", nameAr: "المسؤولية المجتمعية", icon: HeartHandshake, perms: ["view", "add"] },
        { id: "sedana_warehouse", nameAr: "المستودع الافتراضي", icon: Boxes, perms: ["view", "inward", "outbound"] },
      ]
    },
    {
      title: "الدعم الفني",
      modules: [
        { id: "technical_support", nameAr: "الدعم الفني", icon: LifeBuoy, perms: ["view", "create"] }
      ]
    },
    {
      title: "إدارة المستخدمين",
      modules: [
        { id: "staff_users", nameAr: "إدارة المستخدمين", icon: Users, perms: ["view", "add", "edit", "customize", "suspend", "activate", "delete"] },
        { id: "staff_roles", nameAr: "الأدوار والصلاحيات", icon: Shield, perms: ["view", "customize", "suspend"] },
        { id: "staff_custom_roles", nameAr: "الأدوار المخصصة", icon: Briefcase, perms: ["view", "add", "edit", "delete"] },
      ]
    },
    {
      title: "إدارة المستفيدين",
      modules: [
        { id: "requester_accounts", nameAr: "حسابات طالبي الخدمة", icon: Users, perms: ["view", "view_details", "create", "approve", "suspend", "delete"] },
        { id: "requester_exceptions", nameAr: "طلبات الاستثناء", icon: FileText, perms: ["view", "approve", "reject"] },
        { id: "requester_donations", nameAr: "طلبات التبرعات", icon: Gift, perms: ["view", "review", "approve", "send_email", "send_whatsapp"] },
        { id: "requester_inquiries", nameAr: "الاستفسارات العامة", icon: MessageSquareQuote, perms: ["view", "review", "mark_reviewed", "send_email", "send_whatsapp"] },
        { id: "requester_sedana", nameAr: "طلبات برنامج سدانة", icon: Sparkles, perms: ["view", "review", "send_email", "send_whatsapp"] },
      ]
    },
    {
      title: "إعدادات الجمعية",
      modules: [
        { 
          id: "settings_org_basic", 
          nameAr: "معلومات الجمعية الأساسية", 
          icon: Building2, 
          perms: [
            "edit_basic", 
            "edit_supervision", 
            "edit_officials",
          ] 
        },
        { 
          id: "settings_org_signers", 
          nameAr: "مفوضو التوقيع", 
          icon: Users, 
          perms: [
            "signers_view",
            "signers_add",
            "signers_edit",
            "signers_set_default",
            "signers_delete",
          ] 
        },
        { 
          id: "settings_org_banks", 
          nameAr: "البيانات البنكية", 
          icon: CreditCard, 
          perms: [
            "edit_banks",
          ] 
        },
        { 
          id: "settings_org_contracts", 
          nameAr: "إعدادات العقود", 
          icon: FileText, 
          perms: [
            "edit_contracts",
          ] 
        },
      ]
    },
    {
      title: "تخصيص الإشعارات",
      modules: [
        { 
          id: "staff_notifications_by_role", 
          nameAr: "تخصيص حسب الأدوار", 
          icon: Shield, 
          perms: [
            "by_role",
            "by_department",
            "edit_message_formats"
          ] 
        },
        { 
          id: "staff_notifications_by_person", 
          nameAr: "تخصيص حسب الأشخاص", 
          icon: Users, 
          perms: [
            "by_person"
          ] 
        },
        { 
          id: "staff_notifications_beneficiary", 
          nameAr: "إشعارات المستفيد", 
          icon: HeartHandshake, 
          perms: [
            "beneficiary",
            "beneficiary_message_formats"
          ] 
        },
      ]
    },
    {
      title: "تخصيص النماذج",
      modules: [
        { 
          id: "forms_customization_dashboard", 
          nameAr: "تخصيص لوحة المعلومات", 
          icon: LayoutDashboard, 
          perms: [
            "dashboard_global", 
            "dashboard_role", 
            "dashboard_user"
          ] 
        },
        { 
          id: "forms_customization_evaluation", 
          nameAr: "تخصيص استمارة تقييم رضا المستفيد", 
          icon: Star, 
          perms: [
            "evaluation_view",
            "evaluation_add_field", 
            "evaluation_delete",
            "evaluation_duplicate", 
            "evaluation_placeholder", 
            "evaluation_description", 
            "evaluation_change_type", 
            "evaluation_required", 
            "evaluation_toggle_active", 
            "evaluation_reorder"
          ] 
        },
        { 
          id: "forms_customization_services", 
          nameAr: "تخصيص نماذج طلبات الخدمات", 
          icon: FileText, 
          perms: [
            "services_view",
            "services_add_field", 
            "services_delete",
            "services_duplicate", 
            "services_placeholder", 
            "services_description", 
            "services_change_type", 
            "services_required", 
            "services_toggle_active", 
            "services_reorder"
          ] 
        },
        { 
          id: "forms_customization_registration", 
          nameAr: "تخصيص نماذج التسجيل والتبرع", 
          icon: HeartHandshake, 
          perms: [
            "registration_view",
            "registration_add_field", 
            "registration_delete",
            "registration_duplicate", 
            "registration_placeholder", 
            "registration_description", 
            "registration_change_type", 
            "registration_required", 
            "registration_toggle_active", 
            "registration_reorder"
          ] 
        },
      ]
    },
    {
      title: "الإعدادات",
      modules: [
        {
          ...RUNTIME_LOG_MODULE,
          icon: Shield,
          perms: RUNTIME_LOG_PERMISSIONS.map(permission => permission.action),
        },
        { 
          id: "settings_branding", 
          nameAr: "الهوية البصرية", 
          icon: Palette, 
          perms: ["view", "edit_colors", "upload_logos", "delete_logos"] 
        },
        {
          id: "settings_home_banner",
          nameAr: "بانر الصفحة الرئيسية",
          icon: Sparkles,
          perms: HOME_BANNER_PERMISSIONS.map(p => p.action),
        },
        { 
          id: "settings_categories", 
          nameAr: "إدارة التصنيفات", 
          icon: Tag, 
          perms: ["view", "add", "edit", "reorder", "delete"] 
        },
        { 
          id: "services", 
          nameAr: "البرامج والخدمات", 
          icon: LayoutGrid, 
          perms: ["view", "add", "edit", "toggle_status", "reorder", "delete"] 
        },
        { 
          id: "settings_escalation", 
          nameAr: "تعيين وقت التأخير ومدد المراحل", 
          icon: ShieldAlert, 
          perms: ["view", "edit_durations", "edit_beneficiary_sla"] 
        },
        { 
          id: "notification_center", 
          nameAr: "مركز الإشعارات", 
          icon: Send, 
          perms: ["view", "direct_send_staff", "direct_send_beneficiary"] 
        },
      ]
    },
    {
      title: "التوقيع",
      modules: [
        {
          id: "signing",
          nameAr: "صلاحيات التوقيع",
          icon: PenLine,
          perms: ["disbursements_sign", "disbursement_orders_sign", "final_reports_sign", "progress_reports_sign"]
        }
      ]
    }
  ];

  // هيكل المجموعات لـ الاتصال المؤسسي
  const corporateCommGroups = [
    {
      title: "إدارة الاتصال والشركاء",
      modules: corporateCommModules
    }
  ];

  // دالة مساعدة لتحويل الأفعال العامة إلى مسميات مهنية وصفية
  const getDescriptiveLabel = (moduleId: string, action: string) => {
    const mapping: Record<string, Record<string, string>> = {
      [RUNTIME_LOG_MODULE.id]: Object.fromEntries(RUNTIME_LOG_PERMISSIONS.map(permission => [permission.action, permission.nameAr])),
      board_analytics: Object.fromEntries(BOARD_ANALYTICS_PERMISSIONS.map(permission => [permission.action, permission.nameAr])),
      information_dashboard: {
        digital_screen: "الشاشة الرقمية",
        mosques: "المساجد والتغطية",
        requests: "الطلبات والبرامج",
        procurement: "المشاريع والعقود",
        financial: "المالية والصرف",
      },
      forms_customization: {
        view: "عرض وتصفح النماذج والحقول",
        dashboard_global: "تخصيص الصفحة للجميع",
        dashboard_role: "تخصيص الصفحة حسب الدور",
        dashboard_user: "تخصيص الصفحة حسب المستخدم",
        evaluation_add_field: "إضافة حقل جديد",
        evaluation_duplicate: "تكرار حقل",
        evaluation_placeholder: "إضافة وتعديل نص التلميح",
        evaluation_description: "إضافة وتعديل الوصف الإرشادي",
        evaluation_change_type: "تغيير نوع الحقل",
        evaluation_required: "تحديد الحقل كإجباري أو اختياري",
        evaluation_toggle_active: "تفعيل أو تعطيل الحقل",
        evaluation_reorder: "تبديل أماكن وترتيب الحقول",
        services_add_field: "إضافة حقل جديد",
        services_duplicate: "تكرار حقل",
        services_placeholder: "إضافة وتعديل نص التلميح",
        services_description: "إضافة وتعديل الوصف الإرشادي",
        services_change_type: "تغيير نوع الحقل",
        services_required: "تحديد الحقل كإجباري أو اختياري",
        services_toggle_active: "تفعيل أو تعطيل الحقل",
        services_reorder: "تبديل أماكن وترتيب الحقول",
        registration_add_field: "إضافة حقل جديد",
        registration_duplicate: "تكرار حقل",
        registration_placeholder: "إضافة وتعديل نص التلميح",
        registration_description: "إضافة وتعديل الوصف الإرشادي",
        registration_change_type: "تغيير نوع الحقل",
        registration_required: "تحديد الحقل كإجباري أو اختياري",
        registration_toggle_active: "تفعيل أو تعطيل الحقل",
        registration_reorder: "تبديل أماكن وترتيب الحقول",
        evaluation: "تخصيص استمارة تقييم رضا المستفيد",
        services: "تخصيص نماذج طلبات الخدمات",
        registration: "تخصيص نماذج التسجيل والتبرع",
      },
      forms_customization_dashboard: {
        dashboard_global: "تخصيص الصفحة للجميع",
        dashboard_role: "تخصيص الصفحة حسب الدور",
        dashboard_user: "تخصيص الصفحة حسب المستخدم",
      },
      forms_customization_evaluation: {
        evaluation_view: "عرض فقط",
        evaluation_add_field: "إضافة حقل جديد",
        evaluation_delete: "حذف حقل",
        evaluation_duplicate: "تكرار حقل",
        evaluation_placeholder: "إضافة وتعديل نص التلميح",
        evaluation_description: "إضافة وتعديل الوصف الإرشادي",
        evaluation_change_type: "تغيير نوع الحقل",
        evaluation_required: "تحديد الحقل كإجباري أو اختياري",
        evaluation_toggle_active: "تفعيل أو تعطيل الحقل",
        evaluation_reorder: "تبديل أماكن وترتيب الحقول",
      },
      forms_customization_services: {
        services_view: "عرض فقط",
        services_add_field: "إضافة حقل جديد",
        services_delete: "حذف حقل",
        services_duplicate: "تكرار حقل",
        services_placeholder: "إضافة وتعديل نص التلميح",
        services_description: "إضافة وتعديل الوصف الإرشادي",
        services_change_type: "تغيير نوع الحقل",
        services_required: "تحديد الحقل كإجباري أو اختياري",
        services_toggle_active: "تفعيل أو تعطيل الحقل",
        services_reorder: "تبديل أماكن وترتيب الحقول",
      },
      forms_customization_registration: {
        registration_view: "عرض فقط",
        registration_add_field: "إضافة حقل جديد",
        registration_delete: "حذف حقل",
        registration_duplicate: "تكرار حقل",
        registration_placeholder: "إضافة وتعديل نص التلميح",
        registration_description: "إضافة وتعديل الوصف الإرشادي",
        registration_change_type: "تغيير نوع الحقل",
        registration_required: "تحديد الحقل كإجباري أو اختياري",
        registration_toggle_active: "تفعيل أو تعطيل الحقل",
        registration_reorder: "تبديل أماكن وترتيب الحقول",
      },
      settings_escalation: {
        view: "عرض مدد المراحل وأوقات التأخير",
        edit_durations: "تعديل مدد المراحل الرئيسية",
        edit_beneficiary_sla: "تعديل مهلة تجاوب وقبول المستفيد",
        save: "حفظ وتطبيق إعدادات التأخير",
        edit: "تعديل إعدادات أوقات التأخير"
      },
      analytics_hub: {
        custom: "اللوحة المخصصة",
        kpi: "مؤشرات الأداء العامة (KPI)",
        technical: "التقارير الإحصائية والفنية",
        financial_report: "التقرير المالي الشامل",
        financial_dash: "لوحة التحكم المالية",
        board: "تحليلات الإدارة العليا",
        beneficiary: "رضا المستفيدين",
        operations: "تقارير العمليات والمعاينات",
        project_reports: "مركز تقارير المشاريع",
        progress: "تقارير ونسب الإنجاز"
      },
      board_leadership: {
        board_chairman: "عرض مركز الاعتماد المالي",
        remind: "إرسال تذكير بالاعتماد",
        bank_transfers: "عرض قائمة أوامر الصرف المعتمدة للتحويل البنكي",
        bank_transfers_view_order: "عرض أمر الصرف المعتمد",
        bank_transfers_view_order_report: "عرض تقرير أمر الصرف",
        bank_transfers_view_request: "عرض تقرير طلب الصرف المعتمد",
        bank_transfers_notes: "إضافة ومتابعة الملاحظات",
        bank_transfers_view_justification: "عرض مبررات الإلغاء والرفض",
        bank_transfers_approve: "الاعتماد من صاحب الصلاحية",
        bank_transfers_reject: "رفض الطلب",
        board_member: "عرض لوحة عضو مجلس الإدارة",
      },
      pending_reports: Object.fromEntries(REQUEST_REPORT_PERMISSIONS.map(p => [p.action, p.nameAr])),
      signing: {
        disbursements_sign: "توقيع طلبات الصرف",
        disbursement_orders_sign: "توقيع أوامر الصرف",
        final_reports_sign: "توقيع التقارير الختامية",
        progress_reports_sign: "توقيع تقارير الإنجاز",
      },
      mawasim: Object.fromEntries(MAWASIM_PERMISSIONS.map(p => [p.action, p.nameAr])),
      mosques: {
        view: "عرض المساجد",
        create: "إضافة مسجد",
        add: "إضافة مسجد",
        view_details: "عرض تفاصيل المسجد",
        add_imam: "إضافة إمام للمسجد",
        edit: "تعديل بيانات المسجد",
        update: "تعديل بيانات المسجد",
        delete: "حذف المسجد",
        reject: "رفض المسجد",
        approve: "اعتماد المساجد"
      },
      requests: {
        view: "عرض كافة الطلبات",
        create: "إضافة طلب",
        view_details: "عرض تفاصيل الطلب وإدارته",
        add_review_note: "إضافة ملاحظة في مراجعة الطلب والمرفقات",
        transfer_to_beneficiary: "تحويل الطلب لمستفيد",
        manage_as_field_team: "ادارة الطلبات كفريق ميداني",
        manage_as_quick_response: "ادارة الطلبات كفريق استجابة سريعة",
        upload_final_report: "رفع التقرير الختامي",
        create_quick_request: "إنشاء طلب سريع",
        create_seasonal_request: "إنشاء طلب لبرنامج مواسم",
      },
      escalation: {
        delayed_requests: "الطلبات المتأخرة",
        delayed_beneficiaries: "المستفيدون المعلقون",
      },
      beneficiary_evaluations: Object.fromEntries(BENEFICIARY_PERMISSIONS.map(p => [p.action, p.nameAr])),
      projects: {
        view: "عرض المشاريع",
        view_details: "عرض تفاصيل المشروع وادارته",
        create_multi_mosque: "إضافة مشروع لعدة مساجد",
        assign_as_manager: "تعيين كمدير للمشاريع",
        financials: "مالية المشاريع",
        edit_support_and_fees: "تعديل بيانات الداعمين والأجور الإدارية",
        add_receipt_voucher: "إضافة سند صرف",
      },
      boq: {
        view: "عرض جداول الكميات",
        add: "إضافة بند جديد",
        edit: "تعديل بنود",
        delete: "حذف بنود",
        import: "استيراد جدول الكميات من Excel",
        export: "تصدير وتحميل جدول الكميات"
      },
      requesters: {
        view: "عرض قسم إدارة المستفيدين",
        create: "إضافة مستفيد",
        approve: "الاعتمادات (رفض أو اعتماد الحساب)",
        edit: "تعديل بيانات الحساب",
        delete: "حذف الحساب",
        suspend: "تعليق حساب مستخدم"
      },
      suppliers: {
        view: "عرض قائمة الموردين",
        view_details: "عرض تفاصيل المورد",
        add: "إضافة مورد جديد",
        edit: "تعديل بيانات الموردين",
        approve: "اعتماد أو رفض مورد",
        suspend: "إيقاف المورد وإعادة تفعيله"
      },
      quotations: GENERAL_QUOTATION_LABELS,
      financial_approval: {
        progress_invoices: "عرض المستخلصات بانتظار الاعتماد",
        disbursement_requests: "عرض طلبات الصرف بانتظار الاعتماد",
        disbursement_orders: "عرض أوامر الصرف بانتظار الاعتماد",
        custody_requests: "عرض العهد المالية بانتظار الاعتماد",
        receipt_vouchers: "عرض سندات القبض بانتظار الاعتماد",
        contracts: "عرض العقود بانتظار الاعتماد",
        purchase_orders: "عرض أوامر الشراء بانتظار الاعتماد",
        progress_reports: "عرض تقارير الإنجاز بانتظار الاعتماد",
        approve: "اتخاذ إجراء الاعتماد أو الرفض"
      },
      contracts: {
        view: "عرض قسم العقود",
        create: "إنشاء عقد جديد",
        edit: "تعديل بيانات العقد",
        approve: "اعتماد العقد",
        edit_approved: "تعديل العقود المعتمدة",
        export: "تصدير وطباعة العقود"
      },
      contract_templates: {
        template_view: "عرض قوالب العقود",
        template_add: "إضافة قالب جديد",
        template_edit: "تعديل القالب",
        template_delete: "حذف القالب",
        preamble_add: "إضافة تمهيد",
        preamble_edit: "تعديل التمهيد",
        clause_add: "إضافة بند جديد للقالب",
        clause_edit: "تعديل بنود القالب",
        clause_delete: "حذف بنود القالب"
      },
      orders_and_letters: {
        disbursement_orders: "عرض أوامر الصرف",
        csr_letters: "عرض الخطاب المجتمعي",
        csr_letters_add: "إنشاء خطاب مجتمعي جديد",
        purchase_orders: "عرض أوامر الشراء",
        purchase_orders_add: "إنشاء أمر شراء جديد",
        purchase_orders_create_disbursement: "إنشاء أمر صرف لأمر الشراء",
      },
      purchase_orders: {
        view: "عرض أوامر الشراء",
        add: "إنشاء أمر شراء جديد",
        create_disbursement: "إنشاء أمر صرف لأمر الشراء",
      },
      csr_letters: {
        view: "عرض خطابات المسؤولية المجتمعية",
        add: "إنشاء خطاب مسؤولية مجتمعية جديد",
      },
      sedana_warehouse: {
        view: "عرض المستودع الافتراضي",
        inward: "تسجيل أمر إدخال بالمستودع",
        outbound: "إنشاء أمر إخراج ومسوغ صرف",
      },
      sedana_requests: {
        view: "عرض طلبات سدانة",
        desk_review: "مراجعة الطلب مكتبيا",
        manage: "ادارة طلب سدانة",
      },
      disbursements: {
        view: "عرض طلبات الصرف",
        create_project_linked: "إنشاء طلب صرف مرتبط بتقرير انجاز أو مستخلص معتمد",
        create_from_fund: "إنشاء طلب صرف تبرع فائض",
        create_donation: "إنشاء طلب صرف لفرصة تبرع",
        create_tamam_platform: "إنشاء طلب صرف مرتبط بالمنصة السابقة",
        create_custom: "إنشاء طلب صرف مخصص/عام",
        edit: "تعديل طلب صرف",
        approve: "اعتماد طلبات الصرف",
        exception_approve: "استثناء اعتماد مُعد الطلب",
        export: "تصدير بيانات طلبات الصرف"
      },
      receipt_vouchers: {
        view: "عرض سندات القبض",
        create_project: "تسجيل سند قبض مرتبط بمشروع موجود",
        create_restricted: "تسجيل سند قبض مقيد",
        create_unrestricted: "تسجيل سند قبض غير مقيد",
        edit: "تعديل سند القبض",
        print: "طباعة سند القبض",
        exception_approve: "استثناء اعتماد السند"
      },
      fund: {
        view: "عرض إحصائيات وسجلات الصندوق",
        export: "عرض سجلات حركات الصندوق"
      },
      disbursement_orders: {
        view: "عرض أوامر الصرف",
        view_details: "عرض تفاصيل أوامر الصرف",
        create_direct: "إنشاء أمر صرف مباشر",
        approve: "اعتماد أوامر الصرف",
        reject: "رفض أوامر الصرف",
        exception_approve: "استثناء اعتماد مُعد الأمر",
        remind: "إرسال تذكير بالاعتماد",
        cancel_executed: "الغاء اعتماد أوامر الصرف المنفذة",
        export: "تصدير أوامر الصرف"
      },
      progress_reports: {
        view: "عرض تقارير الإنجاز",
        add: "إضافة تقرير إنجاز",
        edit: "تعديل التقرير",
        approve: "اعتماد تقارير الإنجاز",
        revoke_approval: "إلغاء الاعتماد",
        exception_approve: "استثناء اعتماد مدير المشروع",
        view_revoke_reason: "عرض سبب إلغاء الاعتماد",
      },
      progress_invoices: {
        view: "عرض المستخلصات",
        add: "إضافة مستخلص",
        edit: "تعديل المستخلص",
        approve: "اعتماد المستخلصات",
        revoke_approval: "إلغاء الاعتماد",
        exception_approve: "استثناء اعتماد مدير المشروع",
      },
      project_reports: {
        view: "عرض تقارير المشاريع",
        create: "إنشاء تقارير مشاريع"
      },
      financial_reports: {
        projects: "عرض تقارير المشاريع",
        disbursements: "عرض تقارير طلبات الصرف",
        contracts: "عرض تقارير العقود",
        disbursement_orders: "عرض تقارير أوامر الصرف",
        receipt_vouchers: "عرض تقارير سندات القبض",
        export: "تصدير التقارير المالية Excel"
      },
      custody_requests: {
        view: "عرض قسم العهدة المالية",
        create: "طلب عهدة مالية",
        request_exception: "طلب استثناء",
        edit: "تعديل طلب العهدة",
        delete: "حذف طلب العهدة",
        approve: "اعتماد العهدة المالية",
        settle: "تسوية العهدة المالية",
        print: "طباعة طلب العهدة"
      },
      sedana_quotations: {
        export_pdf: "تصدير ملف pdf للبنود",
        add: "إضافة عروض الأسعار",
        recommend: "التوصية (اعتماد واختيار البند)",
        approve: "اعتماد عروض الاسعار",
        view: "عرض عروض أسعار سدانة",
      },
      reports: {
        view_stats: "عرض احصائيات الطلبات",
        export_data: "تصدير البيانات"
      },
      staff_users: {
        view: "عرض قائمة المستخدمين",
        add: "إضافة موظف جديد",
        edit: "تعديل البيانات",
        customize: "تخصيص الصلاحيات",
        suspend: "إيقاف الحساب",
        activate: "تنشيط الحساب",
        delete: "حذف"
      },
      staff_roles: {
        view: "عرض الأدوار والصلاحيات",
        customize: "تخصيص الدور",
        suspend: "إيقاف الدور"
      },
      staff_custom_roles: {
        view: "عرض الأدوار المخصصة",
        add: "إضافة دور",
        edit: "تعديل الدور",
        delete: "حذف الدور"
      },
      requester_accounts: {
        view: "عرض حسابات طالبي الخدمة",
        view_details: "عرض تفاصيل الحساب",
        create: "إضافة مستفيد",
        approve: "اعتماد الحساب",
        suspend: "إيقاف الحساب",
        delete: "حذف المستفيد"
      },
      requester_exceptions: {
        view: "عرض طلبات الاستثناء",
        approve: "قبول طلب الاستثناء",
        reject: "رفض طلب الاستثناء"
      },
      requester_donations: {
        view: "عرض طلبات التبرعات",
        review: "مراجعة الطلب",
        approve: "اعتماد الطلب",
        send_email: "إرسال Email",
        send_whatsapp: "إرسال WhatsApp",
      },
      requester_inquiries: {
        view: "عرض الاستفسارات العامة",
        review: "مراجعة",
        mark_reviewed: "تمت المراجعة",
        send_email: "إرسال Email",
        send_whatsapp: "إرسال WhatsApp",
      },
      requester_sedana: {
        view: "عرض طلبات برنامج سدانة",
        review: "اتخاذ إجراء واعتماد الطلب",
        send_email: "إرسال Email",
        send_whatsapp: "إرسال WhatsApp",
      },
      staff_notifications: {
        view: "استعراض إعدادات وقوالب الإشعارات",
        by_role: "تخصيص الإشعارات حسب الدور",
        by_department: "تخصيص الإشعارات حسب القسم",
        edit_message_formats: "تعديل صياغة رسائل الإشعارات",
        by_person: "تخصيص الإشعارات حسب الشخص",
        beneficiary: "تخصيص إشعارات المستفيد",
        beneficiary_message_formats: "تعديل صياغة رسائل المستفيد",
        edit: "تعديل تخصيص الإشعارات"
      },
      staff_notifications_by_role: {
        by_role: "تخصيص الإشعارات حسب الدور",
        by_department: "تخصيص الإشعارات حسب القسم",
        edit_message_formats: "تعديل صياغة رسائل الإشعارات",
      },
      staff_notifications_by_person: {
        by_person: "تخصيص الإشعارات حسب الشخص",
      },
      staff_notifications_beneficiary: {
        beneficiary: "تخصيص إشعارات المستفيد",
        beneficiary_message_formats: "تعديل صياغة رسائل المستفيد",
      },
      notification_center: {
        view: "عرض واستعراض مركز الإشعارات (سجل الإرسال)",
        direct_send_staff: "إرسال إشعار مباشر لمسؤول",
        direct_send_beneficiary: "إرسال إشعار مباشر لمستفيد",
        direct_send: "إرسال إشعار مباشر وفوري",
        send_logs: "استعراض سجل وحالات إرسال الإشعارات"
      },
      roles: {
        view: "عرض قائمة الأدوار",
        create: "إنشاء دور جديد",
        edit: "تعديل صلاحيات الدور",
        delete: "حذف دور"
      },
      logs: {
        view: "عرض سجل العمليات",
        export: "تصدير سجل العمليات"
      },
      settings_org: {
        view: "عرض إعدادات الجمعية",
        edit_basic: "تعديل معلومات الجمعية الأساسية",
        edit_supervision: "تعديل جهات الإشراف",
        edit_officials: "تعديل أسماء المسؤولين",
        signers_view: "عرض قائمة مفوضي التوقيع",
        signers_add: "إضافة مفوض توقيع جديد",
        signers_edit: "تعديل بيانات المفوض والتوقيع الرقمي",
        signers_set_default: "تعيين مفوض التوقيع كافتراضي",
        signers_delete: "حذف مفوض التوقيع",
        edit_banks: "تعديل البيانات والحسابات البنكية",
        edit_contracts: "تعديل إعدادات وصياغة العقود الرسمية",
        edit_signers: "تعديل المفوضين بالتوقيع"
      },
      settings_org_basic: {
        edit_basic: "تعديل معلومات الجمعية الأساسية",
        edit_supervision: "تعديل جهات الإشراف",
        edit_officials: "تعديل أسماء المسؤولين",
      },
      settings_org_signers: {
        signers_view: "عرض قائمة مفوضي التوقيع",
        signers_add: "إضافة مفوض توقيع جديد",
        signers_edit: "تعديل بيانات المفوض والتوقيع الرقمي",
        signers_set_default: "تعيين مفوض التوقيع كافتراضي",
        signers_delete: "حذف مفوض التوقيع",
      },
      settings_org_banks: {
        edit_banks: "تعديل البيانات والحسابات البنكية",
      },
      settings_org_contracts: {
        edit_contracts: "تعديل إعدادات وصياغة العقود الرسمية",
      },
      settings_branding: {
        view: "عرض إعدادات الهوية والشعارات",
        edit_colors: "تعديل وحفظ الألوان والمظهر العام",
        upload_logos: "رفع وتحديث الشعارات والختم الرسمي",
        delete_logos: "حذف الشعارات والأختام المرفوعة",
        edit: "تعديل الهوية البصرية للمنصة"
      },
      settings_home_banner: Object.fromEntries(HOME_BANNER_PERMISSIONS.map(p => [p.action, p.nameAr])),
      settings_contracts: {
        view: "عرض قوالب العقود",
        edit: "تعديل قوالب العقود"
      },
      settings_categories: {
        view: "عرض وتصفح التصنيفات",
        add: "إضافة تصنيف جديد",
        edit: "تعديل مسميات وبيانات التصنيف",
        reorder: "إعادة ترتيب وتسلسل التصنيفات",
        delete: "حذف التصنيفات"
      },
      services: {
        view: "عرض واستعراض البرامج والخدمات",
        add: "إضافة برنامج أو خدمة جديدة",
        edit: "تعديل مواصفات وبيانات البرامج",
        toggle_status: "تفعيل أو تعطيل حالة البرامج",
        reorder: "إعادة ترتيب وتسلسل البرامج",
        delete: "حذف البرامج والخدمات"
      },
      mosque_map: {
        view: "عرض الخريطة الجغرافية للمساجد",
        view_details: "عرض التفاصيل"
      },
      appointments: Object.fromEntries(CALENDAR_PERMISSIONS.map(p => [p.action, p.nameAr])),
      technical_support: {
        view: "عرض التذاكر",
        create: "إرسال التذاكر"
      }
    };

    return mapping[moduleId]?.[action] || action;
  };

  const isCustomRole = roleId?.startsWith("custom_role_") || (!isCorporateComm && !isFieldTeam && !isFinance && !isProjectsOffice && !isQuickResponse && !isSuperAdmin && !role.isSystem);

  // الهيكل الثابت للأدوار المخصصة (نفس المستخدم في صفحة الإنشاء)
  const customRoleStructure = [
    {
      title: "المساجد والطلبات",
      subsections: [
        { id: "mawasim", nameAr: "مواسم" },
        { id: "mosques", nameAr: "المساجد" },
        { id: "mosques_map", nameAr: "خريطة المساجد" },
        { id: "requests", nameAr: "الطلبات" },
        { id: "sedana_requests", nameAr: "طلبات سدانة" },
        { id: "escalation", nameAr: "التصعيد الإداري" },
        { id: "appointments_calendar", nameAr: "تقويم المواعيد" },
        { id: "projects", nameAr: "المشاريع" },
        { id: "service_requester_accounts", nameAr: "حسابات طالبي الخدمة" },
      ],
    },
    {
      title: "المالية والعقود",
      subsections: [
        { id: "suppliers", nameAr: "الموردون" },
        { id: "quotations", nameAr: "عروض الأسعار" },
        { id: "financial_approval", nameAr: "قسم الاعتمادات" },
        { id: "contracts", nameAr: "العقود" },
        { id: "disbursement_requests", nameAr: "طلبات الصرف" },
        { id: "disbursement_orders", nameAr: "أوامر الصرف" },
        { id: "progress_reports", nameAr: "تقارير الإنجاز" },
        { id: "project_reports", nameAr: "تقارير المشاريع" },
        { id: "financial_report", nameAr: "التقرير المالي" },
      ],
    },
    {
      title: "إدارة المخزون",
      subsections: [
        { id: "sedana_quotations", nameAr: "عروض أسعار سدانة" },
        { id: "purchase_orders", nameAr: "أوامر الشراء" },
        { id: "csr_letters", nameAr: "المسؤولية المجتمعية" },
        { id: "sedana_warehouse", nameAr: "المستودع الافتراضي" },
      ],
    },
    {
      title: "الدعم الفني",
      subsections: [
        { id: "technical_support", nameAr: "الدعم الفني" },
      ],
    },
    {
      title: "إدارة المستخدمين",
      subsections: [
        { id: "staff_management", nameAr: "إدارة المستخدمين" },
      ],
    },
    {
      title: "الإعدادات",
      subsections: [
        { id: "settings_center", nameAr: "مركز الإعدادات" },
        { id: "programs_services", nameAr: "البرامج والخدمات" },
      ],
    },
  ];

  // الهيكل الموحد الشامل لجميع الأدوار
  const universalDisplayGroups = superAdminGroups.map(group => ({
    title: group.title,
    modules: group.modules.map(m => {
      let perms = m.perms;
      return {
        id: m.id,
        nameAr: m.nameAr,
        icon: m.icon,
        permissions: perms.map(p => {
          if (p === mawasimDirectOrderCardPermission.id) return mawasimDirectOrderCardPermission;
          let id = `${m.id}.${p}`;
          if (m.id === "contract_templates") {
            id = `contracts.${p}`;
          }
          if (m.id.startsWith("settings_org")) {
            id = `settings_org.${p}`;
          }
          if (m.id.startsWith("staff_notifications")) {
            id = `staff_notifications.${p}`;
          }
          if (m.id.startsWith("forms_customization")) {
            id = `forms_customization.${p}`;
          }
          if (m.id === "board_leadership") {
            const boardIds: Record<string, string> = {
              board_chairman: "board_chairman",
              board_member: "board_member",
              remind: "board_leadership.remind",
              bank_transfers: "board_leadership.bank_transfers",
              bank_transfers_view_order: "board_leadership.bank_transfers_view_order",
                        bank_transfers_view_order_report: "board_leadership.bank_transfers_view_order_report",
                        bank_transfers_view_request: "board_leadership.bank_transfers_view_request",
              bank_transfers_notes: "board_leadership.bank_transfers_notes",
              bank_transfers_view_justification: "board_leadership.bank_transfers_view_justification",
              bank_transfers_approve: "board_leadership.bank_transfers_approve",
              bank_transfers_reject: "board_leadership.bank_transfers_reject",
            };
            id = boardIds[p] || id;
          }
          if (m.id === "technical_support") {
            id = p === "view" ? "View_Tickets" : "Create_Ticket";
          }
          // Signing module: use explicit full permission IDs
          if (m.id === "signing") {
            const signingIds: Record<string, string> = {
              disbursements_sign: "disbursements.sign",
              disbursement_orders_sign: "disbursement_orders.sign",
              final_reports_sign: "final_reports.sign",
              progress_reports_sign: "progress_reports.sign",
            };
            id = signingIds[p] || id;
          }
          return {
            id,
            nameAr: getDescriptiveLabel(m.id, p),
          };
        })
      };
    })
  }));

  const finalDisplayGroups = universalDisplayGroups;

  // منطق التحقق من الصلاحية
  const isPermissionGranted = (permId: string) => {
    if (isRuntimeLogPermission(permId)) return selectedPerms.includes(permId);
    if (permId.startsWith("projects.") || permId.startsWith("progress_reports.") || permId.startsWith("progress_invoices.") || permId.startsWith("board_analytics.") || permId.startsWith("information_dashboard.")) return validSelectedPerms.includes(permId);
    if (permId.startsWith("mawasim.") || permId.startsWith("mosques.") || permId.startsWith("settings_home_banner.")) return validSelectedPerms.includes(permId);
    if (permId.startsWith("requester_") || permId.startsWith("escalation.") || permId.startsWith("requests.") || permId.startsWith("sedana_requests.") || permId.startsWith("pending_reports.") || permId.startsWith("beneficiary_evaluations.") || permId.startsWith("appointments.")) return validSelectedPerms.includes(permId);
    const isInventory =
      permId.startsWith("sedana_quotations") ||
      permId.startsWith("orders_and_letters") ||
      permId.startsWith("purchase_orders") ||
      permId.startsWith("csr_letters") ||
      permId.startsWith("sedana_warehouse");
    if (isInventory) return selectedPerms.includes(permId);

    const excludedAdminPerms = [
      'requests.manage_as_field_team',
      'requests.manage_as_quick_response',
      'requests.upload_final_report',
      'orders_and_letters.disbursement_orders',
      'orders_and_letters.csr_letters',
      'orders_and_letters.purchase_orders',
    ];
    if (isSuperAdmin && !excludedAdminPerms.includes(permId)) return true;
    return selectedPerms.includes(permId);
  };

  return (
    <DashboardLayout>
      <div className="container py-8 max-w-7xl mx-auto" dir="rtl">
        {/* Header */}
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between mb-8 sm:mb-10">
          <div className="flex items-center gap-3 sm:gap-4 text-right min-w-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setLocation("/staff")}
              className="rounded-full hover:bg-slate-100 transition-colors shrink-0 h-9 w-9 sm:h-10 sm:w-10"
            >
              <ArrowRight className="h-5.5 w-5.5 sm:h-6 sm:w-6" />
            </Button>
            <div className="p-2 sm:p-3 bg-primary/10 rounded-xl sm:rounded-2xl shrink-0">
              <Shield className="h-6 w-6 sm:h-8 sm:w-8 text-primary" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate">صلاحيات الدور</h1>
              <p className="text-muted-foreground font-medium text-sm sm:text-base md:text-lg truncate">{role.nameAr}</p>
            </div>
          </div>

          <div className="flex flex-wrap lg:flex-nowrap items-center justify-end gap-2.5 sm:gap-3 w-full lg:w-auto">
            {hasChanges && (
              <span className="text-xs text-amber-600 dark:text-amber-400 font-bold animate-pulse w-full lg:w-auto text-left lg:text-right mb-1 lg:mb-0">
                توجد تغييرات غير محفوظة *
              </span>
            )}
            {role?.isSystem && (
              <Button
                variant="outline"
                onClick={() => {
                  if (confirm("هل أنت متأكد من رغبتك في إعادة الصلاحيات الافتراضية لهذا الدور؟ سيتم إلغاء أي تخصيص قمت به.")) {
                    restoreDefaultMutation.mutate({ roleId: roleId || "" });
                  }
                }}
                disabled={restoreDefaultMutation.isPending}
                className="w-full sm:w-auto text-xs sm:text-sm px-4 sm:px-5 font-bold rounded-xl border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 h-10 sm:h-11 text-slate-700 dark:text-slate-200 shrink-0"
              >
                {restoreDefaultMutation.isPending ? (
                  <>
                    <Loader2 className="ml-2 h-4 w-4 animate-spin animate-fade-in" />
                    جاري الاستعادة...
                  </>
                ) : (
                  "إعادة الصلاحيات الافتراضية"
                )}
              </Button>
            )}
            <Button
              onClick={handleSaveChanges}
              disabled={updateRoleMutation.isPending || !hasChanges}
              className={`w-full sm:w-auto text-xs sm:text-sm px-5 sm:px-6 font-bold rounded-xl shadow-md h-10 sm:h-11 transition-all ${hasChanges
                  ? "gradient-primary text-white scale-102 hover:scale-105"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700 cursor-not-allowed"
                }`}
            >
              {updateRoleMutation.isPending ? (
                <>
                  <Loader2 className="ml-2 h-4 w-4 animate-spin" />
                  جاري الحفظ...
                </>
              ) : (
                "حفظ التغييرات"
              )}
            </Button>
          </div>
        </div>

        <div className="border rounded-2xl p-5 mb-10 flex items-start gap-4 shadow-sm bg-primary/5 border-primary/10">
          <div className="p-2 rounded-lg bg-primary/10 shrink-0">
            <CheckCircle2 className="h-5 w-5 text-primary" />
          </div>
          <div className="text-right">
            <p className="font-semibold mb-1">
              {isSuperAdmin ? "صلاحيات الوصول المطلق" : `تخصيص صلاحيات دور: ${role.nameAr}`}
            </p>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {isSuperAdmin
                ? "يتمتع هذا الدور بصلاحيات كاملة وشاملة عبر كافة الأنظمة التشغيلية والمالية والإدارية بشكل تلقائي وثابت (حماية النظام)."
                : "يمكنك الآن التحكم الدقيق وتعديل صلاحيات الوصول لهذا الدور. حدد أو ألغِ تحديد الصلاحيات حسب الأقسام (عرض، إضافة، تعديل، حذف، اعتماد) ثم انقر على حفظ التغييرات."}
            </p>
          </div>
        </div>

        {/* Grouped Rendering */}
        <div className="space-y-12">
          {finalDisplayGroups && finalDisplayGroups.length > 0 ? (
            finalDisplayGroups.map((group, groupIdx) => (
              <div key={groupIdx} className="space-y-6">
                {group.title && (
                  <div className="flex items-center gap-3 px-2 text-right">
                    <div className="w-1.5 h-8 rounded-full bg-primary shrink-0" />
                    <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-100">{group.title}</h2>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {group.modules.map((module) => {
                    const Icon = (module as any).icon || Shield;
                    const rawPerms = module.permissions || [];
                    const modulePerms = rawPerms.filter((p: any) => {
                      // إظهار خيار "مواعيد الخاصة بي" فقط عند تخصيص الفريق الميداني
                      return true;
                    });
                    const activePerms = isSuperAdmin && module.id !== RUNTIME_LOG_MODULE.id && !module.id.startsWith("requester_") && !["mawasim", "settings_home_banner", "projects", "progress_reports", "progress_invoices", "board_analytics", "information_dashboard", "mosques", "escalation", "requests", "sedana_requests", "pending_reports", "beneficiary_evaluations", "appointments"].includes(module.id)
                      ? modulePerms.filter((p: any) => {
                        const isInventory =
                          p.id.startsWith("sedana_quotations") ||
                          p.id.startsWith("orders_and_letters") ||
                          p.id.startsWith("purchase_orders") ||
                          p.id.startsWith("csr_letters") ||
                          p.id.startsWith("sedana_warehouse");
                        if (isInventory) return selectedPerms.includes(p.id);

                        const excludedAdminPerms = [
                          'requests.manage_as_field_team',
                          'requests.manage_as_quick_response',
                          'requests.upload_final_report',
                          'orders_and_letters.disbursement_orders',
                          'orders_and_letters.csr_letters',
                          'orders_and_letters.purchase_orders'
                        ];
                        return !excludedAdminPerms.includes(p.id);
                      })
                      : modulePerms.filter((p: any) => selectedPerms.includes(p.id));
                    const grantedCount = activePerms.length;

                    return (
                      <Card key={module.id} className="overflow-hidden border-slate-200/60 dark:border-slate-800 shadow-lg shadow-slate-200/20 dark:shadow-none rounded-2xl transition-all hover:shadow-xl hover:shadow-slate-200/40">
                        <CardHeader className="bg-slate-50/80 dark:bg-slate-900/80 border-b border-slate-100 dark:border-slate-800 px-4 py-4 sm:px-6 sm:py-5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3" dir="rtl">
                            <div className="flex items-center gap-3 sm:gap-4 text-right">
                              <div className="p-2 bg-white dark:bg-slate-800 rounded-xl shadow-sm shrink-0">
                                <Icon className="h-5 w-5 text-primary" />
                              </div>
                              <CardTitle className="text-lg sm:text-xl font-bold truncate">{module.nameAr}</CardTitle>
                            </div>
                            <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto mt-1 sm:mt-0">
                              {modulePerms.length > 0 && (!isSuperAdmin || module.id === RUNTIME_LOG_MODULE.id || group.title === "إدارة المخزون" || module.id.startsWith("requester_") || ["mawasim", "settings_home_banner", "projects", "progress_reports", "progress_invoices", "board_analytics", "information_dashboard", "mosques", "escalation", "requests", "sedana_requests", "pending_reports", "beneficiary_evaluations", "appointments"].includes(module.id)) && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleModuleAll(modulePerms);
                                  }}
                                  className="text-[11px] sm:text-xs text-muted-foreground hover:text-primary hover:bg-primary/5 rounded-lg font-bold py-1 h-auto"
                                >
                                  {modulePerms.every((p: any) => selectedPerms.includes(p.id)) ? "إلغاء تحديد الكل" : "تحديد الكل"}
                                </Button>
                              )}
                              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-primary/10 text-primary rounded-xl font-bold text-xs sm:text-sm">
                                <span>{grantedCount}</span>
                                <span className="opacity-50">/</span>
                                <span>{modulePerms.length}</span>
                              </div>
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="p-6">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" dir="rtl">
                            {modulePerms.map((perm: any) => {
                              const isChecked = isPermissionGranted(perm.id);
                              const isDisabled =
                              (!!sectionPermissionPrerequisite(perm.id) && !selectedPerms.includes(sectionPermissionPrerequisite(perm.id)!)) ||
                              (perm.id.startsWith("custody_requests.") && !["custody_requests.view", "custody_requests.create", "custody_requests.request_exception"].includes(perm.id) && !selectedPerms.includes("custody_requests.view")) ||
                                  (perm.id.startsWith("receipt_vouchers.") && perm.id !== "receipt_vouchers.view" && !selectedPerms.includes("receipt_vouchers.view")) ||
                                  (perm.id.startsWith("fund.") && perm.id !== "fund.view" && !selectedPerms.includes("fund.view")) ||
                                  (perm.id.startsWith("contracts.") && ["contracts.create", "contracts.edit", "contracts.approve", "contracts.edit_approved", "contracts.export"].includes(perm.id) && !selectedPerms.includes("contracts.view")) || (perm.id.startsWith("contracts.") && ["contracts.template_add", "contracts.template_edit", "contracts.template_delete", "contracts.preamble_add", "contracts.preamble_edit", "contracts.clause_add", "contracts.clause_edit", "contracts.clause_delete"].includes(perm.id) && !selectedPerms.includes("contracts.template_view")) ||
                                  (perm.id.startsWith("disbursements.") && perm.id !== "disbursements.view" && perm.id !== "disbursements.sign" && !selectedPerms.includes("disbursements.view")) ||
                                  (perm.id.startsWith("disbursement_orders.") && perm.id !== "disbursement_orders.view" && perm.id !== "disbursement_orders.sign" && !selectedPerms.includes("disbursement_orders.view")) ||
                                  (perm.id === "board_leadership.remind" && !selectedPerms.includes("board_chairman")) ||
                                  (perm.id === "board_leadership.bank_transfers" && !selectedPerms.includes("board_chairman")) ||
                                  (perm.id.startsWith("board_leadership.bank_transfers_") && !selectedPerms.includes("board_chairman")) ||
                                (isMawasimSubPermission(perm.id) && !hasMawasimSeasonViewPermission(selectedPerms)) ||
                                (perm.id.startsWith("mosques.") && perm.id !== "mosques.view" && !selectedPerms.includes("mosques.view")) ||
                                (perm.id.startsWith("mosque_map.") && perm.id !== "mosque_map.view" && !selectedPerms.includes("mosque_map.view")) ||
                                (perm.id.startsWith("suppliers.") && perm.id !== "suppliers.view" && !selectedPerms.includes("suppliers.view")) ||
                                (perm.id.startsWith("boq.") && perm.id !== "boq.view" && !selectedPerms.includes("boq.view")) ||
                                (perm.id.startsWith("quotations.") && perm.id !== "quotations.view" && !selectedPerms.includes("quotations.view")) ||
                                (perm.id.startsWith("staff_users.") && perm.id !== "staff_users.view" && !selectedPerms.includes("staff_users.view")) ||
                                (perm.id.startsWith("staff_roles.") && perm.id !== "staff_roles.view" && !selectedPerms.includes("staff_roles.view")) ||
                                (perm.id.startsWith("staff_custom_roles.") && perm.id !== "staff_custom_roles.view" && !selectedPerms.includes("staff_custom_roles.view")) ||
                                (perm.id.startsWith("services.") && perm.id !== "services.view" && !selectedPerms.includes("services.view")) ||
                                (perm.id.startsWith("requests.") && perm.id !== "requests.view" && perm.id !== "requests.sign_final_report" && !selectedPerms.includes("requests.view")) ||
                                (perm.id.startsWith("projects.") && perm.id !== "projects.view" && !selectedPerms.includes("projects.view")) ||
                                (perm.id === "projects.financials" && !selectedPerms.includes("fund.view") && !selectedPerms.includes("projects.financials")) ||
                                ((perm.id === "projects.edit_support_and_fees" || perm.id === "projects.add_receipt_voucher") && !selectedPerms.includes("projects.financials")) ||
                                (perm.id.startsWith("progress_reports.") && perm.id !== "progress_reports.view" && !selectedPerms.includes("progress_reports.view")) ||
                                (perm.id.startsWith("progress_invoices.") && perm.id !== "progress_invoices.view" && !selectedPerms.includes("progress_invoices.view")) ||
                                (perm.id.startsWith("project_reports.") && perm.id !== "project_reports.view" && !selectedPerms.includes("project_reports.view")) ||
                                (perm.id.startsWith("requester_accounts.") && perm.id !== "requester_accounts.view" && !selectedPerms.includes("requester_accounts.view")) ||
                                (perm.id.startsWith("requester_exceptions.") && perm.id !== "requester_exceptions.view" && !selectedPerms.includes("requester_exceptions.view")) ||
                                (perm.id.startsWith("requester_donations.") && perm.id !== "requester_donations.view" && !selectedPerms.includes("requester_donations.view")) ||
                                (perm.id.startsWith("requester_inquiries.") && perm.id !== "requester_inquiries.view" && !selectedPerms.includes("requester_inquiries.view")) ||
                                (perm.id.startsWith("requester_sedana.") && perm.id !== "requester_sedana.view" && !selectedPerms.includes("requester_sedana.view")) ||
                                (perm.id.startsWith("reports.") && perm.id !== "reports.view_stats" && !selectedPerms.includes("reports.view_stats")) ||
                                (perm.id.startsWith("settings_org.signers_") && perm.id !== "settings_org.signers_view" && !selectedPerms.includes("settings_org.signers_view")) ||
                                (perm.id.startsWith("settings_branding.") && perm.id !== "settings_branding.view" && !selectedPerms.includes("settings_branding.view")) ||
                                (perm.id.startsWith("settings_home_banner.") && perm.id !== "settings_home_banner.view" && !selectedPerms.includes("settings_home_banner.view")) ||
                                (perm.id.startsWith("settings_categories.") && perm.id !== "settings_categories.view" && !selectedPerms.includes("settings_categories.view")) ||
                                (perm.id.startsWith("settings_escalation.") && perm.id !== "settings_escalation.view" && !selectedPerms.includes("settings_escalation.view")) ||
                                (perm.id.startsWith("sedana_quotations.") && perm.id !== "sedana_quotations.view" && !selectedPerms.includes("sedana_quotations.view")) ||
                                (perm.id.startsWith("orders_and_letters.disbursement_orders_") && !selectedPerms.includes("orders_and_letters.disbursement_orders")) ||
                                (perm.id.startsWith("orders_and_letters.csr_letters_") && !selectedPerms.includes("orders_and_letters.csr_letters")) ||
                                (perm.id.startsWith("orders_and_letters.purchase_orders_") && perm.id !== "orders_and_letters.purchase_orders_create_disbursement" && !selectedPerms.includes("orders_and_letters.purchase_orders"));
                              return (
                                <div
                                  key={perm.id}
                                  onClick={() => !isDisabled && handleTogglePermission(perm.id)}
                                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition-all select-none text-right ${isDisabled
                                      ? "border-slate-100 dark:border-slate-900 bg-slate-50/50 dark:bg-slate-900/10 text-slate-300 dark:text-slate-600 cursor-not-allowed pointer-events-none opacity-50"
                                      : isChecked
                                        ? "border-green-200 bg-green-50/40 dark:bg-green-900/10 dark:border-green-900/20 text-green-950 dark:text-green-400 hover:bg-green-50/60 cursor-pointer"
                                        : "border-slate-200 dark:border-slate-800 bg-background hover:bg-slate-50 dark:hover:bg-slate-900/50 text-slate-600 dark:text-slate-400 cursor-pointer"
                                    }`}
                                >
                                  <div className={`w-4.5 h-4.5 rounded flex items-center justify-center border shrink-0 transition-all ${isDisabled
                                      ? "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900"
                                      : isChecked
                                        ? "bg-green-600 border-green-600 text-white"
                                        : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                                    }`}>
                                    {isChecked && <CheckCircle2 className="h-3 w-3 stroke-[3]" />}
                                  </div>
                                  <div className="flex flex-col min-w-0">
                                    <span className="text-xs font-bold leading-snug">
                                      {perm.nameAr}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <div className="py-20 text-center">
              <Shield className="h-16 w-16 text-muted-foreground/20 mx-auto mb-4" />
              <p className="text-muted-foreground text-lg">لا توجد وحدات متاحة للعرض حالياً.</p>
            </div>
          )}
        </div>
      </div>

      {dependencyConfirmationDialog}
      <DisbursementPermConfirmationModal
        open={showDisbursementModal}
        onOpenChange={setShowDisbursementModal}
        onConfirm={() => {
          if (pendingDisbursementAction) {
            pendingDisbursementAction();
            setPendingDisbursementAction(null);
          }
        }}
        onCancel={() => {
          setPendingDisbursementAction(null);
        }}
      />
    </DashboardLayout>
  );
}

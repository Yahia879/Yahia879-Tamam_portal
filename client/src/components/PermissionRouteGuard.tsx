import { useAuth } from "@/_core/hooks/useAuth";
import { isDashboardViewerUser } from "@/lib/dashboardViewer";
import { useLocation, useSearch } from "wouter";
import { useEffect, useMemo } from "react";
import { hasRouteAccess, EXEMPT_ROUTES, REQUESTER_ROUTES } from "@/lib/routePermissions";
import { trpc } from "@/lib/trpc";
import { RUNTIME_LOG_PATH } from "@shared/runtimeLogPermission";
import { hasMawasimSeasonViewPermission, MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION, MAWASIM_CREATE_DISBURSEMENTS_PERMISSION } from "@shared/mawasimPermissions";
import { DIRECT_ORDER_PATH, isDirectMawasimSettlement, isDirectOrderTypeStep } from "@/features/disbursements/utils/directOrderRoute";

interface PermissionRouteGuardProps {
  children: React.ReactNode;
}

/**
 * حارس المسارات القائم على الصلاحيات (Permission-Based Route Guard)
 * 
 * يتحقق من صلاحيات المستخدم قبل السماح بالوصول لأي مسار محمي.
 * يعمل لكل من:
 * - الأدوار الأساسية (Base Roles): يتحقق من الصلاحيات المحددة مسبقاً لكل دور
 * - الأدوار المخصصة (Custom Roles): يتحقق من الصلاحيات المفعّلة عند إنشاء الدور
 * 
 * إذا لم يملك المستخدم الصلاحية، يتم توجيهه لصفحة 403.
 */
export default function PermissionRouteGuard({ children }: PermissionRouteGuardProps) {
  const { user, loading } = useAuth();
  const [location, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const source = params.get("source");
  const isDirectOrder = location.replace(/\/$/, "") === DIRECT_ORDER_PATH;
  const isDirectOrderStart = isDirectOrder && isDirectOrderTypeStep(params);
  const isDirectMawasim = isDirectOrder && isDirectMawasimSettlement(params);
  const isMawasimDisbursement = isDirectOrder && (isDirectMawasim || source === "mawasim" || source === "mawasim-settlement");
  const isRuntimeLogRoute = location.replace(/\/$/, "") === RUNTIME_LOG_PATH;
  const needsLivePermissions = isRuntimeLogRoute || isMawasimDisbursement || isDirectOrderStart || ((location === "/mawasim" || location.startsWith("/mawasim/") || location === "/projects" || location.startsWith("/projects/") || location.startsWith("/project/") || location === "/mosques" || location.startsWith("/mosques/") || location === "/requests" || location.startsWith("/requests/") || /^\/disbursement-orders\/\d+\/print$/.test(location) || /^\/disbursements\/orders\/\d+\/print$/.test(location) || ["/progress-reports", "/progress-invoices", "/board-executive", "/board-analytics", "/information-dashboard", "/pending-reports", "/beneficiary-satisfaction", "/field-visits/calendar"].includes(location.replace(/\/$/, ""))) &&
    user?.role !== "service_requester");
  const { data: livePermissions, isLoading: livePermissionsLoading } = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id ?? 0 },
    {
      enabled: !!user && needsLivePermissions,
      staleTime: 0,
      refetchOnMount: true,
      refetchOnWindowFocus: true,
      refetchInterval: needsLivePermissions ? 5000 : false,
    },
  );

  const accessResult = useMemo(() => {
    // أثناء التحميل، لا نحكم بعد
    if (loading) return { allowed: false, reason: "loading", pending: true };
    if (user && needsLivePermissions && livePermissionsLoading) {
      return { allowed: false, reason: "loading-permissions", pending: true };
    }

    // إذا لم يوجد مستخدم: المسارات العامة مسموحة، الباقي يتركه للمكونات الأخرى (مثل GuestGuard)
    if (!user) {
      if (EXEMPT_ROUTES.has(location)) return { allowed: true, reason: "exempt-no-user", pending: false };
      // مسارات تسجيل الدخول وأمثالها
      return { allowed: true, reason: "no-user-public", pending: false };
    }

    // المسارات العامة لا تحتاج تحقق
    if (EXEMPT_ROUTES.has(location)) return { allowed: true, reason: "exempt", pending: false };

    // مسارات طالب الخدمة
    if (REQUESTER_ROUTES.has(location)) {
      if (user.role === "service_requester") return { allowed: true, reason: "requester", pending: false };
      // المستخدمين الإداريين يمكنهم أيضاً الوصول إلى /my-requests
      if (location === "/my-requests") return { allowed: true, reason: "my-requests", pending: false };
    }

    // طالب الخدمة يحاول الوصول لصفحة إدارية
    // استثناء: إذا كان لديه دور مخصص (customRole)، نسمح له بالمرور للفحص الذي يليه
    if (user.role === "service_requester" && !isRuntimeLogRoute && !REQUESTER_ROUTES.has(location) && !((user as any)?.customRole)) {
      // نسمح بالوصول لبعض الصفحات المشتركة (الملف الشخصي، الإشعارات، وتفاصيل الطلبات/المساجد)
      const sharedPaths = ["/profile", "/notifications", "/evaluation", "/support"];
      const normalizedLocation = location.replace(/\/$/, "") || "/";
      const isDynamicSharedPath = 
        /^\/requests\/\d+$/.test(location) || 
        /^\/requests\/\d+\/evaluation$/.test(location) ||
        /^\/requester\/requests\/\d+\/evaluation$/.test(location) ||
        /^\/evaluation(\?.*)?$/.test(location) ||
        /^\/mosques\/\d+$/.test(location) || 
        /^\/final-report\/\d+$/.test(location);
      
      if (sharedPaths.includes(normalizedLocation) || location.startsWith("/requester/") || isDynamicSharedPath) {
        return { allowed: true, reason: "shared", pending: false };
      }
      return { allowed: false, reason: "requester-blocked", pending: false };
    }

    // التحقق من الصلاحيات — يشمل الأدوار الأساسية والمخصصة
    const userPerms: string[] = needsLivePermissions ? livePermissions ?? [] : (user as any)?.permissions ?? [];
    // يعتبر المستخدم لديه دور مخصص إذا كان لديه كائن customRole أو إذا كان دوره غير موجود في الأدوار الأساسية المعروفة
    const isBaseRole = ["super_admin", "system_admin", "board_chairman", "board_member", "general_manager", "executive_director", "projects_office", "field_team", "quick_response", "financial", "financial_manager", "project_manager", "corporate_comm", "service_requester", "procurement_officer", "dashboard_viewer"].includes(user.role);
    const hasCustom = !!(user as any)?.customRole || !isBaseRole;

    const routeRole = isDashboardViewerUser(user) ? "dashboard_viewer" : user.role;
    const canViewMawasim = routeRole !== "dashboard_viewer" && hasMawasimSeasonViewPermission(userPerms);
    const canCreateDirectMawasim = canViewMawasim && userPerms.includes(MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION);
    const allowed = isMawasimDisbursement
      ? (isDirectMawasim ? canCreateDirectMawasim : canViewMawasim && userPerms.includes(MAWASIM_CREATE_DISBURSEMENTS_PERMISSION))
      : (isDirectOrderStart && canCreateDirectMawasim) || hasRouteAccess(location, routeRole, userPerms, hasCustom, user);
    return { allowed, reason: allowed ? "permission-ok" : "permission-denied", pending: false };
  }, [user, loading, location, isRuntimeLogRoute, isMawasimDisbursement, isDirectMawasim, isDirectOrderStart, needsLivePermissions, livePermissions, livePermissionsLoading]);

  useEffect(() => {
    if (accessResult.pending) return;

    if (!accessResult.allowed) {
      console.warn(
        `[PermissionRouteGuard] Access denied for route "${location}" — reason: ${accessResult.reason}, role: ${user?.role}`
      );
      const target = isDashboardViewerUser(user) && (location === "/dashboard" || location === "/dashboard/")
        ? "/information-dashboard"
        : "/403";
      navigate(target, { replace: true });
    }
  }, [accessResult.allowed, accessResult.reason, accessResult.pending, location, navigate, user]);

  // أثناء التحميل، لا نعرض المحتوى (تجنب الوميض)
  if (loading || accessResult.pending) return null;

  // عند منع الوصول (غير المعلّق)، لا نعرض المحتوى
  if (!accessResult.pending && !accessResult.allowed) return null;

  return <>{children}</>;
}

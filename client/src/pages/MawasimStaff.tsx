import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePermission } from "@/hooks/usePermission";
import DashboardLayout from "@/components/DashboardLayout";
import EnhancedPagination, { usePersistedPage } from "@/components/EnhancedPagination";
import { displayQuantity, MawasimField } from "@/components/MawasimRequestForm";
import {
  createStaffExtraServiceDraft,
  MawasimExtraServicesEditor,
  validateStaffExtraServiceDrafts,
  type StaffExtraServiceDraft,
} from "@/components/MawasimExtraServicesEditor";
import { MawasimWorkOrdersSection } from "@/components/MawasimWorkflowModals";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { exportStyledExcel, type ExcelColumnDef } from "@/lib/excelExportHelper";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import {
  canRevokeSeasonalApproval,
  carpetArea,
  defaultSeasonalSettings,
  filterAndSortSeasonalRequests,
  formatSeasonalRequesterType,
  getApprovedServicesSummary,
  getExtraServiceApprovalStatus,
  getPendingApprovalSummary,
  getSeasonalCity,
  getSeasonalGovernorate,
  getServiceApprovalStatus,
  hasLegacySeasonalAppointment,
  isSeasonalCapacityExhausted,
  mergeSeasonalExtraServices,
  normalizeSeasonalReviewStatus,
  seasonalCapacity,
  seasonalMosqueLimit,
  seasonalServiceIds,
  seasonalServiceLimitLabel,
  seasonalServices,
  seasonalStatusLabels,
  summarizeSeasonalByGovernorateCity,
  type SeasonalExtraServiceItem,
  type SeasonalQuantities,
  type SeasonalRequestSort,
  type SeasonalService,
  type SeasonalSettings,
} from "@shared/mawasim";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  ArrowRight,
  BarChart3,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Droplets,
  FileText,
  Image as ImageIcon,
  Inbox,
  Info,
  Loader2,
  MapPin,
  MoonStar,
  Phone,
  Plus,
  Printer,
  Ruler,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  User,
  Users,
  Volume2,
  Wallet,
  Wind,
  Wrench,
  X,
  XCircle,
} from "lucide-react";

const PAGE_SIZE = 10;

type Dashboard = inferRouterOutputs<AppRouter>["mawasim"]["staff"];
type Season = NonNullable<Dashboard["season"]>;
type CompanyEmployee = Dashboard["employees"][number];
type SeasonRequest = Dashboard["requests"][number];
type RequestReviewChanges = Partial<Pick<SeasonRequest,
  "status" | "approved" | "extraServices" | "serviceApprovals" | "reviewNote" | "reviewedBy" | "scheduledFor" | "assignedTo"
>>;
type RequestStatus = SeasonRequest["status"];
type RequestSort = SeasonalRequestSort;

const reviewStatus = normalizeSeasonalReviewStatus;
export const requestGovernorate = getSeasonalGovernorate;
export const requestCity = getSeasonalCity;
export const filterAndSortSeasonRequests = filterAndSortSeasonalRequests;

function formatExcelQuantities(quantities: SeasonalQuantities | null | undefined): string {
  if (!quantities) return "-";
  const parts = seasonalServiceIds
    .filter(service => (quantities[service] ?? 0) > 0)
    .map(service => `${seasonalServices[service].label}: ${displayQuantity(service, quantities[service] ?? 0)} ${seasonalServices[service].unit}`);
  return parts.length > 0 ? parts.join(" | ") : "-";
}

function formatExcelExtraServices(extraServices: SeasonalExtraServiceItem[] | null | undefined): string {
  if (!extraServices || extraServices.length === 0) return "-";
  return extraServices
    .map(item => `${item.title} (${item.quantity} ${item.unit})${item.notes ? ` - ${item.notes}` : ""}`)
    .join(" | ");
}

export function buildSeasonalExcelPayload(
  requests: SeasonRequest[],
  season?: Pick<Season, "title" | "hijriYear"> | null,
) {
  const columns: ExcelColumnDef[] = [
    { header: "رقم الطلب", align: "center", minWidth: 12 },
    { header: "تاريخ الطلب", align: "center", minWidth: 14 },
    { header: "اسم المسجد", align: "right", minWidth: 24 },
    { header: "المحافظة", align: "center", minWidth: 16 },
    { header: "المدينة", align: "center", minWidth: 16 },
    { header: "الحي", align: "center", minWidth: 16 },
    { header: "العنوان", align: "right", minWidth: 26 },
    { header: "اسم طالب الخدمة", align: "right", minWidth: 24 },
    { header: "صفة طالب الخدمة", align: "center", minWidth: 18 },
    { header: "رقم جوال طالب الخدمة", align: "center", minWidth: 18 },
    { header: "البريد الإلكتروني لطالب الخدمة", align: "center", minWidth: 26 },
    { header: "رقم الهوية الوطنية لطالب الخدمة", align: "center", minWidth: 20 },
    { header: "مدينة طالب الخدمة", align: "center", minWidth: 16 },
    { header: "الخدمات والكميات المطلوبة", align: "right", minWidth: 32 },
    { header: "الكميات المعتمدة", align: "right", minWidth: 28 },
    { header: "الخدمات الإضافية", align: "right", minWidth: 32 },
    { header: "حالة الطلب", align: "center", minWidth: 16 },
    { header: "الملاحظات", align: "right", minWidth: 30 },
  ];

  const rows = requests.map(req => {
    const requesterName = req.applicantName?.trim() || req.contact?.name?.trim() || req.imamName?.trim() || "-";
    const requesterTypeLabel = formatSeasonalRequesterType(req.applicantRequesterType) || "-";
    const requesterPhone = req.applicantPhone?.trim() || req.contact?.phone?.trim() || req.imamPhone?.trim() || "-";
    const requesterEmail = req.applicantEmail?.trim() || req.contact?.email?.trim() || req.imamEmail?.trim() || "-";
    const requesterNationalId = req.applicantNationalId?.trim() || "-";
    const requesterCity = req.applicantCity?.trim() || "-";
    const dateValue = req.createdAt ? new Intl.DateTimeFormat("en-CA").format(new Date(req.createdAt)) : "-";
    const notes = [
      req.specialRequest ? `طلب خاص: ${req.specialRequest}` : "",
      req.reviewNote ? `ملاحظة المراجعة: ${req.reviewNote}` : "",
      req.contact?.reason ? `ملاحظة التسجيل: ${req.contact.reason}` : "",
    ].filter(Boolean).join(" | ") || "-";

    return [
      `#${req.id}`,
      dateValue,
      req.mosqueName || "-",
      requestGovernorate(req) || "-",
      requestCity(req) || "-",
      req.snapshot.district?.trim() || "-",
      req.snapshot.address?.trim() || "-",
      requesterName,
      requesterTypeLabel,
      requesterPhone,
      requesterEmail,
      requesterNationalId,
      requesterCity,
      formatExcelQuantities(req.requested),
      formatExcelQuantities(req.approved),
      formatExcelExtraServices(req.extraServices),
      seasonalStatusLabels[req.status] ?? req.status,
      notes,
    ];
  });

  const dateTag = new Intl.DateTimeFormat("en-CA").format(new Date());
  const yearTag = season?.hijriYear ? `_${season.hijriYear}` : "";

  return {
    sheetName: "طلبات الموسم",
    fileName: `طلبات_برنامج_مواسم${yearTag}_${dateTag}.xlsx`,
    columns,
    rows,
  };
}

const SERVICE_VISUALS: Record<
  SeasonalService,
  {
    icon: typeof Sparkles;
    iconBg: string;
    capacityCardBg: string;
    activeBorder: string;
    activeBg: string;
    badgeBg: string;
    description: string;
  }
> = {
  carpet: {
    icon: Sparkles,
    iconBg: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
    capacityCardBg: "bg-teal-700",
    activeBorder: "border-teal-500/40 dark:border-teal-500/50",
    activeBg: "bg-teal-50/40 dark:bg-teal-950/20",
    badgeBg: "bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/20",
    description: "غسيل وتعقيم سجاد مصليات الرجال والنساء بالمتر المربع",
  },
  water: {
    icon: Droplets,
    iconBg: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    capacityCardBg: "bg-sky-700",
    activeBorder: "border-sky-500/40 dark:border-sky-500/50",
    activeBg: "bg-sky-50/40 dark:bg-sky-950/20",
    badgeBg: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20",
    description: "تأمين كراتين المياه للمصلين خلال الشهر الكريم",
  },
  maintenance: {
    icon: Wrench,
    iconBg: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
    capacityCardBg: "bg-amber-700",
    activeBorder: "border-amber-500/40 dark:border-amber-500/50",
    activeBg: "bg-amber-50/40 dark:bg-amber-950/20",
    badgeBg: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
    description: "صيانة وتهيئة دورات المياه والإنارة والأعمال الكهربائية",
  },
  audio: {
    icon: Volume2,
    iconBg: "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300",
    capacityCardBg: "bg-indigo-700",
    activeBorder: "border-indigo-500/40 dark:border-indigo-500/50",
    activeBg: "bg-indigo-50/40 dark:bg-indigo-950/20",
    badgeBg: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20",
    description: "فحص وضبط أنظمة الصوتيات والمكبرات والميكروفونات",
  },
  fragrance: {
    icon: Wind,
    iconBg: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    capacityCardBg: "bg-emerald-700",
    activeBorder: "border-emerald-500/40 dark:border-emerald-500/50",
    activeBg: "bg-emerald-50/40 dark:bg-emerald-950/20",
    badgeBg: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
    description: "تطييب وتعطير المسجد وتهيئة أجواء رمضانية مريحة",
  },
};

const STATUS_STYLES: Record<RequestStatus, { badge: string; dot: string }> = {
  submitted: {
    badge: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
    dot: "bg-amber-500",
  },
  scheduled: {
    badge: "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800",
    dot: "bg-indigo-500",
  },
  approved: {
    badge: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
    dot: "bg-sky-500",
  },
  completed: {
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
    dot: "bg-emerald-500",
  },
  rejected: {
    badge: "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800",
    dot: "bg-rose-500",
  },
};

export default function MawasimStaff() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const linkedSeasonId = Number(new URLSearchParams(search).get("seasonId"));
  const seasonId = Number.isSafeInteger(linkedSeasonId) && linkedSeasonId > 0 ? linkedSeasonId : undefined;
  const hasViewPerm = usePermission("mawasim.view");
  const hasViewAssignedPerm = usePermission("mawasim.view_assigned");
  const hasCreatePerm = usePermission("mawasim.create");
  const hasManagePerm = usePermission("mawasim.manage");
  const hasViewRequestsPerm = usePermission("mawasim.view_requests");
  const hasApproveRequestsPerm = usePermission("mawasim.approve_requests");
  const hasRevokeApprovalPerm = usePermission("mawasim.revoke_approval");
  const hasScheduleExecutionPerm = usePermission("mawasim.schedule_execution");
  const hasIssueClosingOrderPerm = usePermission("mawasim.issue_closing_order");
  const hasDeleteRequestsPerm = usePermission("mawasim.delete_requests");
  const canView =
    hasViewPerm ||
    hasViewAssignedPerm ||
    hasCreatePerm ||
    hasManagePerm ||
    hasViewRequestsPerm ||
    hasApproveRequestsPerm ||
    hasRevokeApprovalPerm ||
    hasScheduleExecutionPerm ||
    hasIssueClosingOrderPerm ||
    hasDeleteRequestsPerm;
  const canCreate = hasCreatePerm;
  const canManage = hasManagePerm;
  const canViewRequests =
    hasViewRequestsPerm ||
    hasApproveRequestsPerm ||
    hasRevokeApprovalPerm ||
    hasScheduleExecutionPerm ||
    hasIssueClosingOrderPerm ||
    hasDeleteRequestsPerm;
  const canApproveRequests = hasApproveRequestsPerm;
  useEffect(() => {
    const requestId = Number(new URLSearchParams(search).get("requestId"));
    if (canViewRequests && seasonId && Number.isSafeInteger(requestId) && requestId > 0) {
      navigate(`/mawasim/requests/${seasonId}/${requestId}`, { replace: true });
    }
  }, [canViewRequests, navigate, search, seasonId]);
  const [statusFilter, setStatusFilter] = useState<"all" | RequestStatus>("all");
  const [governorateFilter, setGovernorateFilter] = useState<string>("all");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<RequestSort>("newest");
  const [page, setPage, resetPage] = usePersistedPage("mawasim_requests_page");
  const [isExporting, setIsExporting] = useState(false);

  const trimmedSearch = searchQuery.trim();
  useEffect(() => {
    if (!trimmedSearch) {
      if (debouncedSearch !== "") {
        setDebouncedSearch("");
        resetPage();
      }
      return;
    }
    if (trimmedSearch === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmedSearch);
      resetPage();
    }, 300);
    return () => clearTimeout(timer);
  }, [trimmedSearch, debouncedSearch, resetPage]);

  const isFirstFilterMount = useRef(true);
  useEffect(() => {
    if (isFirstFilterMount.current) {
      isFirstFilterMount.current = false;
      return;
    }
    resetPage();
  }, [seasonId, statusFilter, governorateFilter, cityFilter, sortBy, resetPage]);

  const utils = trpc.useUtils();
  const dashboard = trpc.mawasim.staff.useQuery(
    {
      seasonId,
      search: debouncedSearch || undefined,
      status: statusFilter,
      governorate: governorateFilter !== "all" ? governorateFilter : undefined,
      city: cityFilter !== "all" ? cityFilter : undefined,
      sortBy,
      page,
      limit: PAGE_SIZE,
    },
    {
      enabled: canView,
      placeholderData: previousData => previousData,
    },
  );
  const data = dashboard.data;
  const season = data?.season;
  const capacityExhausted = data?.season && isSeasonalCapacityExhausted(data.season.settings, data.capacity);

  const governorateOptions = useMemo(() => {
    if (data?.filterOptions?.governorates) return data.filterOptions.governorates;
    const set = new Set<string>();
    for (const row of data?.requests ?? []) {
      const gov = requestGovernorate(row);
      if (gov) set.add(gov);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
  }, [data?.filterOptions?.governorates, data?.requests]);

  const effectiveGovernorate = governorateFilter === "all" || governorateOptions.includes(governorateFilter)
    ? governorateFilter
    : "all";

  const cityOptions = useMemo(() => {
    if (data?.filterOptions?.cities) return data.filterOptions.cities;
    const set = new Set<string>();
    for (const row of data?.requests ?? []) {
      if (effectiveGovernorate !== "all" && requestGovernorate(row) !== effectiveGovernorate) continue;
      const city = requestCity(row);
      if (city) set.add(city);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
  }, [data?.filterOptions?.cities, data?.requests, effectiveGovernorate]);

  const effectiveCity = cityFilter === "all" || cityOptions.includes(cityFilter)
    ? cityFilter
    : "all";

  const hasActiveFilters = statusFilter !== "all"
    || effectiveGovernorate !== "all"
    || effectiveCity !== "all"
    || searchQuery.trim() !== ""
    || sortBy !== "newest";

  const byLocation = useMemo(
    () => data?.locationDistribution ?? summarizeSeasonalByGovernorateCity(data?.requests ?? []),
    [data?.locationDistribution, data?.requests],
  );

  const requestStats = useMemo(() => {
    if (data?.stats) {
      return {
        ...data.stats,
        completed: data.stats.completed ?? 0,
      };
    }
    const list = data?.requests ?? [];
    return {
      total: list.length,
      submitted: list.filter(row => row.status === "submitted").length,
      scheduled: list.filter(row => row.status === "scheduled").length,
      approved: list.filter(row => row.status === "approved").length,
      completed: list.filter(row => row.status === "completed").length,
      rejected: list.filter(row => row.status === "rejected").length,
    };
  }, [data?.requests, data?.stats]);

  const localFilteredRequests = useMemo(
    () => filterAndSortSeasonRequests(data?.requests ?? [], {
      statusFilter,
      governorateFilter: effectiveGovernorate,
      cityFilter: effectiveCity,
      searchQuery,
      sortBy,
    }),
    [data?.requests, statusFilter, effectiveGovernorate, effectiveCity, searchQuery, sortBy],
  );

  const hasBackendPagination = Boolean(data?.pagination);
  const totalFilteredItems = data?.pagination?.total ?? localFilteredRequests.length;
  const totalPages = data?.pagination?.totalPages ?? Math.max(1, Math.ceil(totalFilteredItems / PAGE_SIZE));
  const currentPage = Math.min(data?.pagination?.page ?? page, totalPages);
  const filteredRequests = hasBackendPagination
    ? (data?.requests ?? [])
    : localFilteredRequests.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages && newPage !== currentPage) {
      setPage(newPage);
    }
  };

  const enabledServicesCount = season
    ? seasonalServiceIds.filter(service => season.settings.services[service].enabled).length
    : 0;

  const clearAllFilters = () => {
    setStatusFilter("all");
    setGovernorateFilter("all");
    setCityFilter("all");
    setSearchQuery("");
    setDebouncedSearch("");
    setSortBy("newest");
    resetPage();
  };

  async function handleExportExcel() {
    if (isExporting || totalFilteredItems === 0) return;
    setIsExporting(true);
    try {
      let rowsToExport = filteredRequests;
      if (hasBackendPagination && (totalFilteredItems > filteredRequests.length || trimmedSearch !== debouncedSearch)) {
        const fetched = await utils.mawasim.exportRequests.fetch({
          seasonId: season?.id,
          search: trimmedSearch || undefined,
          status: statusFilter,
          governorate: effectiveGovernorate !== "all" ? effectiveGovernorate : undefined,
          city: effectiveCity !== "all" ? effectiveCity : undefined,
          sortBy,
        });
        if (Array.isArray(fetched)) {
          rowsToExport = fetched;
        }
      }
      const payload = buildSeasonalExcelPayload(rowsToExport, season);
      await exportStyledExcel({
        ...payload,
        includeIndex: true,
        showTotalRow: false,
      });
      toast.success("تم تصدير ملف Excel بنجاح");
    } catch (error) {
      console.error("Failed to export seasonal requests:", error);
      toast.error("حدث خطأ أثناء تصدير ملف Excel");
    } finally {
      setIsExporting(false);
    }
  }

  if (!canView) {
    return (
      <DashboardLayout>
        <div dir="rtl" className="mx-auto max-w-2xl p-6">
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="flex items-center gap-3 p-6 text-destructive">
              <AlertCircle className="size-5 shrink-0" />
              <p className="text-sm font-medium">ليس لديك صلاحية إدارة برنامج مواسم.</p>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
        {/* Hero Header */}
        <header className="relative overflow-hidden rounded-2xl border border-teal-700/20 bg-gradient-to-l from-teal-700 via-teal-600 to-emerald-700 p-5 text-white shadow-md sm:p-7">
          <div className="pointer-events-none absolute -left-12 -top-12 size-48 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-16 left-24 size-56 rounded-full bg-amber-300/15 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 sm:items-center">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm sm:size-14">
                <MoonStar className="size-6 text-amber-200 sm:size-7" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">برنامج مواسم</h1>
                  <Badge className="border-white/25 bg-white/15 text-xs font-semibold text-white hover:bg-white/20">
                    رمضان المبارك
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-white/85 sm:text-sm">
                  فتح الموسم ← تقديم الطلب ← الاعتماد (كلي أو جزئي) ← التكليف وأمر العمل ← الإغلاق الفعلي ← أمر الصرف
                </p>
              </div>
            </div>
            {canCreate && (
              <Button
                asChild
                className="h-10 gap-2 rounded-xl bg-white px-4 font-bold text-teal-900 hover:bg-white/95"
              >
                <Link href="/mawasim/settings"><Plus className="size-4" /> إضافة موسم</Link>
              </Button>
            )}
          </div>
        </header>

        {/* Loading & Error States */}
        {dashboard.isLoading && (
          <Card className="border-border/60 shadow-xs">
            <CardContent className="flex items-center justify-center gap-3 py-12 text-muted-foreground" role="status">
              <Loader2 className="size-5 animate-spin text-primary" />
              <span className="text-sm font-medium">جارٍ تحميل بيانات المواسم…</span>
            </CardContent>
          </Card>
        )}

        {dashboard.error && (
          <Card className="border-destructive/40 bg-destructive/5" role="alert">
            <CardContent className="flex items-center gap-3 p-4 text-sm text-destructive">
              <AlertCircle className="size-5 shrink-0" />
              <span>{dashboard.error.message}</span>
            </CardContent>
          </Card>
        )}

        {/* No Seasons Empty State */}
        {data && !season && (
          <Card className="border-dashed border-border/80 bg-card/60">
            <CardContent className="flex flex-col items-center justify-center py-14 text-center">
              <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <CalendarDays className="size-7" />
              </div>
              <h2 className="text-base font-bold text-foreground">
                {!hasViewPerm && hasViewAssignedPerm ? "لا توجد مواسم مسندة لك كمدير بعد" : "لا توجد مواسم محفوظة بعد"}
              </h2>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {canCreate
                  ? "ابدأ بإنشاء موسم جديد وتحديد الخدمات والسعات المتاحة لتأهيل المساجد."
                  : !hasViewPerm && hasViewAssignedPerm
                    ? "لم يتم إسناد أي موسم لك كمدير حتى الآن."
                    : "لم يتم إنشاء أي موسم حتى الآن."}
              </p>
              {canCreate && (
                <Button className="mt-5 gap-2 rounded-xl" asChild>
                  <Link href="/mawasim/settings"><Plus className="size-4" /> إضافة أول موسم</Link>
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {data && season && (
          <>
            {/* Season Control Toolbar */}
            <Card className="border-border/60 shadow-xs">
              <CardContent className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:flex-wrap">
                  <div className="flex items-center gap-2.5 min-w-0 sm:min-w-[260px]">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <CalendarDays className="size-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">الموسم المحدد</span>
                      <Select
                        value={String(season.id)}
                        onValueChange={val => {
                          navigate(`/mawasim?seasonId=${val}`);
                          setStatusFilter("all");
                        }}
                      >
                        <SelectTrigger className="h-9 w-full rounded-lg bg-background font-semibold">
                          <SelectValue placeholder="اختر الموسم" />
                        </SelectTrigger>
                        <SelectContent>
                          {data.seasons.map(item => (
                            <SelectItem key={item.id} value={String(item.id)}>
                              {item.title} ({item.hijriYear} هـ)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 sm:pt-4">
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-8 gap-1.5 rounded-lg px-3 text-xs font-semibold",
                        capacityExhausted
                          ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                          : season.isOpen
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300"
                      )}
                    >
                      <span
                        className={cn(
                          "size-2 rounded-full",
                          capacityExhausted ? "bg-rose-500" : season.isOpen ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                        )}
                      />
                      {capacityExhausted ? "نفدت كل كميات الموسم" : season.isOpen ? "التسجيل مفتوح" : "التسجيل مغلق"}
                    </Badge>

                    <Badge variant="outline" className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground">
                      <Calendar className="size-3.5 text-primary" />
                      عام {season.hijriYear} هـ
                    </Badge>

                    <Badge variant="outline" className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground">
                      <Sparkles className="size-3.5 text-amber-500" />
                      {enabledServicesCount} خدمات مفعّلة
                    </Badge>

                    {season.managerName && (
                      <Badge variant="outline" className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground">
                        <User className="size-3.5 text-primary" />
                        مدير الموسم: {season.managerName}
                      </Badge>
                    )}
                  </div>
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3 lg:border-t-0 lg:pt-0">
                    <Button asChild variant="outline" className="h-9 gap-2 rounded-xl">
                      <Link href={`/mawasim/settings/${season.id}`}><Settings2 className="size-4" /> إعدادات الموسم</Link>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* KPI Overview */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
              <StatCard
                label="المساجد المسجّلة"
                value={requestStats.total}
                icon={Building2}
                iconClass="bg-teal-500/12 text-teal-700 dark:text-teal-300"
              />
              <StatCard
                label="طلبات قيد المراجعة"
                value={requestStats.submitted}
                icon={Clock}
                iconClass="bg-amber-500/12 text-amber-700 dark:text-amber-300"
                valueClass="text-amber-600 dark:text-amber-400"
              />
              <StatCard
                label="الطلبات المعتمدة والمجدولة"
                value={(requestStats.approved ?? 0) + (requestStats.scheduled ?? 0)}
                icon={CheckCircle2}
                iconClass="bg-sky-500/12 text-sky-700 dark:text-sky-300"
                valueClass="text-sky-600 dark:text-sky-400"
              />
              <StatCard
                label="المغلقة والمنفّذة"
                value={requestStats.completed ?? 0}
                icon={CheckCircle2}
                iconClass="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                valueClass="text-emerald-600 dark:text-emerald-400"
              />
              <StatCard
                label="الطلبات المعتذر عنها"
                value={requestStats.rejected}
                icon={XCircle}
                iconClass="bg-rose-500/12 text-rose-700 dark:text-rose-300"
                valueClass="text-rose-600 dark:text-rose-400"
              />
            </div>

            {/* Capacity & Tracking */}
            <Card className="overflow-hidden border-border/60 shadow-xs">
              <CardHeader className="border-b border-border/50 bg-muted/25 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <BarChart3 className="size-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-bold">السعة والمتابعة</CardTitle>
                      <CardDescription className="text-xs">
                        متابعة السعة المتاحة والمحجوزة لكل خدمة في الموسم
                      </CardDescription>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {(() => {
                  const rows = data.capacity.filter(row => row.limit > 0 || row.requested > 0);
                  if (rows.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center py-10 px-4 text-center text-sm text-muted-foreground">
                        <Sparkles className="mb-2 size-7 text-muted-foreground/50" />
                        {canManage
                          ? "لم يتم تفعيل سعات للخدمات في هذا الموسم بعد. افتح «إعدادات الموسم» لضبط السعات."
                          : "لم يتم تفعيل سعات للخدمات في هذا الموسم بعد."}
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-3 px-4 pb-4 sm:gap-4 sm:px-5 sm:pb-5">
                      {rows.map(row => {
                        const meta = seasonalServices[row.service];
                        const visual = SERVICE_VISUALS[row.service];
                        const Icon = visual.icon;
                        const pct = row.limit > 0 ? Math.min(100, Math.round((row.reserved / row.limit) * 100)) : 0;
                        const serviceExhausted = season.settings.services[row.service].enabled && row.available === 0;
                        const remainingTone =
                          row.available === 0
                            ? "border-rose-200"
                            : pct >= 80
                              ? "border-amber-200"
                              : "border-emerald-200";

                        return (
                          <Card key={row.service} className={cn("gap-4 border-transparent p-4 text-white shadow-xs", visual.capacityCardBg)}>
                            <div className="flex items-center gap-2.5">
                              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15">
                                <Icon className="size-4" />
                              </span>
                              <div>
                                <CardTitle className="text-sm leading-snug">{meta.label}</CardTitle>
                                <CardDescription className="text-[11px] text-white">الوحدة: {meta.unit}</CardDescription>
                              </div>
                            </div>
                            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-black/10 p-3 text-xs tabular-nums [&_dd]:mt-1 [&_dd]:text-sm [&_dd]:font-semibold">
                              <div>
                                <dt>السعة</dt>
                                <dd>{displayQuantity(row.service, row.limit)}</dd>
                              </div>
                              <div>
                                <dt>المطلوب القائم</dt>
                                <dd>{displayQuantity(row.service, row.requested)}</dd>
                              </div>
                              <div>
                                <dt>المعتمد</dt>
                                <dd>{displayQuantity(row.service, row.approved)}</dd>
                              </div>
                              <div>
                                <dt>المتبقي</dt>
                                <dd>
                                  <Badge variant="outline" className={cn("rounded-lg bg-black/10 font-bold text-white", remainingTone)}>
                                    {displayQuantity(row.service, row.available)}
                                  </Badge>
                                </dd>
                              </div>
                            </dl>
                            <div className="mt-auto space-y-1.5">
                              <div className="flex items-center justify-between text-xs">
                                <span>الاستهلاك</span>
                                <span className="font-semibold tabular-nums">
                                  {serviceExhausted ? "نفدت الكمية" : `${pct}% محجوز`}
                                </span>
                              </div>
                              <Progress
                                value={pct}
                                aria-valuenow={pct}
                                aria-label={`الاستهلاك - ${meta.label}`}
                                className="h-1.5 bg-white/25 dark:bg-white/25 [&_[data-slot=progress-indicator]]:bg-white"
                              />
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            {/* Season Extra Services Expenses Card */}
            {canViewRequests && (() => {
              const extraExpenses = data.extraExpenses ?? { totalHalalas: 0, approvedHalalas: 0, pendingHalalas: 0, items: [] };
              return (
                <Card className="overflow-hidden border-border/60 shadow-xs">
                  <CardHeader className="border-b border-border/50 bg-muted/25 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                          <Wallet className="size-4" />
                        </div>
                        <div>
                          <CardTitle className="text-base font-bold">مصارف الموسم الإضافية</CardTitle>
                          <CardDescription className="text-xs">
                            الخدمات الإضافية المرفقة مع الطلبات (مثل الصوتيات أو الفرش أو الاحتياجات الخاصة) ومسجّلة كمصرف على الموسم
                          </CardDescription>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    {extraExpenses.items.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-8 px-4 text-center text-sm text-muted-foreground">
                        <Wallet className="mb-2 size-6 text-muted-foreground/50" />
                        لا توجد خدمات إضافية مسجلة كمصرف على هذا الموسم حتى الآن.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[44rem] text-start text-sm">
                          <thead>
                            <tr className="border-b bg-muted/30 text-xs font-semibold text-muted-foreground">
                              <th scope="col" className="px-5 py-3 text-start">الخدمة الإضافية</th>
                              <th scope="col" className="px-3 py-3 text-start">الطلب والمسجد</th>
                              <th scope="col" className="px-3 py-3 text-start">الكمية</th>
                              <th scope="col" className="px-3 py-3 text-start">حالة الطلب</th>
                              <th scope="col" className="px-5 py-3 text-start">ملاحظات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {extraExpenses.items.map(entry => {
                              const st = reviewStatus(entry.requestStatus);
                              return (
                                <tr key={`${entry.requestId}-${entry.id}`} className="transition-colors hover:bg-muted/25">
                                  <th scope="row" className="px-5 py-3 text-start font-semibold text-foreground">
                                    {entry.title}
                                  </th>
                                  <td className="px-3 py-3 text-xs">
                                    <Link
                                      href={`/mawasim/requests/${season.id}/${entry.requestId}`}
                                      className="font-semibold text-primary hover:underline cursor-pointer text-start"
                                    >
                                      #{entry.requestId} · {entry.mosqueName}
                                    </Link>
                                  </td>
                                  <td className="px-3 py-3 text-xs tabular-nums text-muted-foreground">
                                    {entry.quantity} {entry.unit}
                                  </td>
                                  <td className="px-3 py-3">
                                    <Badge variant="outline" className={cn("rounded-full text-[11px]", STATUS_STYLES[st].badge)}>
                                      {seasonalStatusLabels[st]}
                                    </Badge>
                                  </td>
                                  <td className="px-5 py-3 text-xs text-muted-foreground">
                                    {entry.notes || "—"}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })()}

            {byLocation.length > 0 && (
              <Card className="rounded-3xl border-border/60 shadow-xs p-5 sm:p-6">
                <CardHeader className="p-0 mb-5 text-right">
                  <CardTitle className="flex items-center gap-2 text-base sm:text-lg font-bold">
                    <MapPin className="size-5 text-emerald-500 shrink-0" />
                    <span>توزيع طلبات برنامج مواسم</span>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    توزيع الطلبات المسجلة في الموسم المحدد حسب المحافظة والمدينة
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0 space-y-4">
                  <div className="h-72" dir="ltr">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={byLocation} margin={{ top: 10, right: 16, left: 8, bottom: 24 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis
                          dataKey="name"
                          stroke="#64748b"
                          fontSize={12}
                          tickLine={false}
                          interval={0}
                          height={44}
                        />
                        <YAxis stroke="#64748b" fontSize={12} tickLine={false} allowDecimals={false} />
                        <Tooltip
                          formatter={(value: any) => [`${value} طلب`, "عدد الطلبات"]}
                          contentStyle={{
                            borderRadius: "14px",
                            backgroundColor: "#ffffff",
                            borderColor: "#cbd5e1",
                            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.15)",
                            color: "#0f172a",
                            padding: "10px 14px",
                            textAlign: "right",
                            direction: "rtl",
                          }}
                          itemStyle={{ color: "#0f172a", fontWeight: "bold", fontSize: "13px" }}
                          labelStyle={{ color: "#475569", fontWeight: "bold", fontSize: "12px", marginBottom: "4px" }}
                        />
                        <Bar dataKey="value" name="عدد الطلبات" fill="#10b981" barSize={46} radius={[10, 10, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-3 border-t border-border/50">
                    {byLocation.map((item) => (
                      <span
                        key={item.name}
                        className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-muted/30 px-3 py-1 text-xs font-medium text-foreground"
                      >
                        <span>{item.name}</span>
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                          {item.value}
                        </span>
                      </span>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Season Requests List */}
            {canViewRequests && (
              <section className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-foreground">
                      طلبات الموسم
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {canApproveRequests
                        ? "مراجعة الطلبات الموسمية واعتماد الكميات وحجز السعة"
                        : "عرض الطلبات الموسمية ومتابعة حالاتها"}
                    </p>
                  </div>

                {(requestStats.total > 0 || hasActiveFilters) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {([
                        ["all", "الكل", requestStats.total],
                        ["submitted", seasonalStatusLabels.submitted, requestStats.submitted],
                        ["approved", seasonalStatusLabels.approved, requestStats.approved],
                        ["scheduled", seasonalStatusLabels.scheduled, requestStats.scheduled ?? 0],
                        ["completed", seasonalStatusLabels.completed, requestStats.completed ?? 0],
                        ["rejected", seasonalStatusLabels.rejected, requestStats.rejected],
                      ] as const).map(([key, label, count]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStatusFilter(key)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all cursor-pointer",
                            statusFilter === key
                              ? "border-primary bg-primary text-primary-foreground shadow-2xs"
                              : "border-border/70 bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          <span>{label}</span>
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.2 text-[10px] tabular-nums",
                              statusFilter === key ? "bg-white/20 text-white" : "bg-muted text-foreground"
                            )}
                          >
                            {count}
                          </span>
                        </button>
                      ))}
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isExporting || totalFilteredItems === 0}
                      onClick={handleExportExcel}
                      className="h-8 gap-1.5 rounded-xl border-[#1a5f4a]/30 bg-transparent px-3 text-xs font-bold text-[#1a5f4a] hover:bg-[#1a5f4a]/5 hover:text-[#1a5f4a] cursor-pointer"
                    >
                      {isExporting ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Download className="size-3.5" />
                      )}
                      <span dir="rtl">تصدير إلى Excel</span>
                    </Button>
                  </div>
                )}
              </div>

              {(requestStats.total > 0 || hasActiveFilters) && (
                <div className="grid gap-2.5 rounded-2xl border border-border/60 bg-card p-3 sm:grid-cols-2 lg:grid-cols-12">
                  <div className="relative lg:col-span-4">
                    <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={event => setSearchQuery(event.target.value)}
                      placeholder="ابحث برقم الطلب، اسم الطلب، اسم المسجد، المحافظة، المدينة..."
                      aria-label="بحث في طلبات الموسم"
                      aria-describedby="mawasim-requests-search-hint"
                      className="h-9 rounded-xl bg-background pr-9 pl-9 text-xs sm:text-sm"
                    />
                    {dashboard.isFetching && (trimmedSearch !== "" || debouncedSearch !== "") ? (
                      <Loader2
                        aria-label="جارٍ البحث"
                        className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground"
                      />
                    ) : searchQuery.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setDebouncedSearch("");
                          resetPage();
                        }}
                        aria-label="مسح البحث"
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>

                  <div className="lg:col-span-3">
                    <Select
                      value={effectiveGovernorate}
                      onValueChange={val => {
                        setGovernorateFilter(val);
                        setCityFilter("all");
                      }}
                    >
                      <SelectTrigger aria-label="تصفية حسب المحافظة" className="h-9 w-full rounded-xl bg-background text-xs">
                        <SelectValue placeholder="كل المحافظات" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">كل المحافظات</SelectItem>
                        {governorateOptions.map(gov => (
                          <SelectItem key={gov} value={gov}>
                            {gov}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="lg:col-span-2">
                    <Select
                      value={effectiveCity}
                      onValueChange={setCityFilter}
                    >
                      <SelectTrigger aria-label="تصفية حسب المدينة" className="h-9 w-full rounded-xl bg-background text-xs">
                        <SelectValue placeholder="كل المدن" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">كل المدن</SelectItem>
                        {cityOptions.map(city => (
                          <SelectItem key={city} value={city}>
                            {city}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className={cn(hasActiveFilters ? "lg:col-span-2" : "lg:col-span-3")}>
                    <Select value={sortBy} onValueChange={val => setSortBy(val as RequestSort)}>
                      <SelectTrigger aria-label="ترتيب الطلبات" className="h-9 w-full rounded-xl bg-background text-xs">
                        <ArrowUpDown className="ml-1.5 size-3.5 shrink-0 text-muted-foreground" />
                        <SelectValue placeholder="الترتيب" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="newest">الأحدث أولاً</SelectItem>
                        <SelectItem value="governorate_asc">المحافظة (أ - ي)</SelectItem>
                        <SelectItem value="governorate_desc">المحافظة (ي - أ)</SelectItem>
                        <SelectItem value="city_asc">المدينة (أ - ي)</SelectItem>
                        <SelectItem value="city_desc">المدينة (ي - أ)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {hasActiveFilters && (
                    <div className="lg:col-span-1 flex items-center justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearAllFilters}
                        className="h-9 w-full gap-1 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="size-3.5" />
                        <span>مسح</span>
                      </Button>
                    </div>
                  )}

                  <p
                    id="mawasim-requests-search-hint"
                    className="flex flex-wrap items-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground sm:col-span-2 lg:col-span-12"
                  >
                    <Info className="size-3.5 shrink-0 text-primary/70" />
                    <span>
                      آلية البحث: يتم البحث حسب{" "}
                      <strong className="font-semibold text-foreground">رقم الطلب</strong> (مثل #12 أو 12)،{" "}
                      <strong className="font-semibold text-foreground">اسم الطلب</strong>،{" "}
                      <strong className="font-semibold text-foreground">اسم المسجد</strong>،{" "}
                      <strong className="font-semibold text-foreground">المحافظة</strong>، أو{" "}
                      <strong className="font-semibold text-foreground">المدينة</strong>.
                    </span>
                  </p>
                </div>
              )}

              {filteredRequests.length === 0 ? (
                <Card className="border-dashed border-border/80 bg-card/60">
                  <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                    <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                      <Inbox className="size-6" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                      {requestStats.total === 0
                        ? "لا توجد طلبات في هذا الموسم بعد"
                        : trimmedSearch
                          ? "لا توجد طلبات مطابقة لعبارة البحث المحددة"
                          : "لا توجد طلبات تطابق الفلتر المحدد"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {requestStats.total === 0
                        ? "يمكنك تسجيل طلب موسمي جديد من صفحة إدارة الطلبات عبر زر «طلب موسمي»."
                        : "جرّب تغيير كلمات البحث أو اختيار حالة أخرى لعرض الطلبات."}
                    </p>
                    {requestStats.total > 0 && hasActiveFilters && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={clearAllFilters}
                        className="mt-4 gap-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        <X className="size-3.5" />
                        <span>مسح البحث والتصفية</span>
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-3">
                  {filteredRequests.map(request => {
                    const detailsPath = `/mawasim/requests/${request.seasonId}/${request.id}`;
                    const status = reviewStatus(request.status);
                    const statusStyle = STATUS_STYLES[status];
                    const requestedServices = seasonalServiceIds.filter(service => (request.requested[service] ?? 0) > 0);

                    return (
                      <Card
                        key={request.id}
                        className="relative overflow-hidden border-border/60 transition-all hover:border-primary/30 hover:shadow-xs"
                      >
                        <CardContent className="p-4 sm:p-5">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                <Building2 className="size-5" />
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-bold text-muted-foreground">
                                    #{request.id}
                                  </span>
                                  <h3 className="truncate text-base font-bold text-foreground">
                                    <Link href={detailsPath} className="after:absolute after:inset-0 hover:text-primary hover:underline">{request.mosqueName}</Link>
                                  </h3>
                                  <Badge variant="outline" className={cn("gap-1.5 rounded-full text-xs font-semibold", statusStyle.badge)}>
                                    <span className={cn("size-1.5 rounded-full", statusStyle.dot)} />
                                    {seasonalStatusLabels[status]}
                                  </Badge>
                                  {(() => {
                                    const pendingInfo = getPendingApprovalSummary(request);
                                    const approvedInfo = getApprovedServicesSummary(request);
                                    if (approvedInfo.hasApproved && pendingInfo.hasPending) {
                                      return (
                                        <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                                          اعتماد جزئي ({pendingInfo.pendingServices.length + pendingInfo.pendingExtras.length} مؤجل)
                                        </Badge>
                                      );
                                    }
                                    return null;
                                  })()}
                                  {(request.workOrders ?? []).filter(wo => wo.status !== "cancelled").length > 0 && (
                                    <Badge variant="outline" className="rounded-full border-indigo-200 bg-indigo-50/70 text-[10px] font-semibold text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-300">
                                      {(request.workOrders ?? []).filter(wo => wo.status !== "cancelled").length} أمر عمل
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="size-3.5 text-primary/70" />
                                    {[requestGovernorate(request), requestCity(request), request.snapshot.district].filter(Boolean).join(" · ")}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Users className="size-3.5 text-primary/70" />
                                    {request.snapshot.worshippers.toLocaleString("ar-SA")} مصلٍ
                                  </span>
                                </div>
                                {(requestedServices.length > 0 || (request.extraServices && request.extraServices.length > 0)) && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {requestedServices.map(service => (
                                      <Badge
                                        key={service}
                                        variant="outline"
                                        className={cn("rounded-md text-[11px] font-medium", SERVICE_VISUALS[service].badgeBg)}
                                      >
                                        {seasonalServices[service].label} ({displayQuantity(service, request.requested[service] ?? 0)} {seasonalServices[service].unit})
                                      </Badge>
                                    ))}
                                    {request.extraServices?.map(extra => (
                                      <Badge
                                        key={extra.id}
                                        variant="outline"
                                        className="rounded-md border-amber-200 bg-amber-50/80 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                      >
                                        + {extra.title} ({extra.quantity} {extra.unit})
                                      </Badge>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="relative z-10 flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
                              <Button asChild variant="outline" size="sm" className="rounded-xl font-semibold">
                                <Link href={detailsPath}>عرض التفاصيل</Link>
                              </Button>
                            </div>
                          </div>

                        </CardContent>
                      </Card>
                    );
                  })}

                  <EnhancedPagination
                    page={currentPage}
                    totalPages={totalPages}
                    onPageChange={handlePageChange}
                    totalItems={totalFilteredItems}
                    itemsPerPage={PAGE_SIZE}
                    itemName="طلب"
                    itemNamePlural="طلبات"
                    className="rounded-2xl border border-border/60"
                  />
                </div>
              )}
              </section>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

function formatRequestDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === "string" ? value : null;
  return new Intl.DateTimeFormat("ar-SA", { year: "numeric", month: "short", day: "numeric" }).format(date);
}

export function MawasimRequestDetailsPage() {
  const params = useParams<{ seasonId: string; requestId: string }>();
  const seasonId = Number(params.seasonId);
  const requestId = Number(params.requestId);
  const backHref = `/mawasim?seasonId=${seasonId}`;
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const canView = usePermission("mawasim.view_requests");
  const canApprove = usePermission("mawasim.approve_requests");
  const canRevokeApproval = usePermission("mawasim.revoke_approval");
  const canScheduleExecution = usePermission("mawasim.schedule_execution");
  const canIssueClosingOrder = usePermission("mawasim.issue_closing_order");
  const canManage = usePermission("mawasim.manage");
  const canDelete = usePermission("mawasim.delete_requests");
  const canCreateDisbursement = usePermission("disbursement_orders.create_direct");
  const canViewDisbursement = usePermission("disbursement_orders.view");
  const valid = Number.isSafeInteger(seasonId) && seasonId > 0 && Number.isSafeInteger(requestId) && requestId > 0;
  const canViewDetails = canView || canApprove || canRevokeApproval || canScheduleExecution || canIssueClosingOrder || canDelete;
  const detailsInput = { seasonId, requestId, forDetails: true };
  const query = trpc.mawasim.workOrder.useQuery(detailsInput, { enabled: valid && canViewDetails });
  const utils = trpc.useUtils();
  const [receipt, setReceipt] = useState<{ id: number; mosqueName: string } | null>(null);
  const refresh = (changes?: RequestReviewChanges) => {
    if (changes) {
      utils.mawasim.workOrder.setData(detailsInput, current =>
        current ? { ...current, request: { ...current.request, ...changes } } : current,
      );
    }
    void utils.mawasim.workOrder.invalidate({ seasonId, requestId });
    void utils.mawasim.staff.invalidate();
    void utils.mawasim.portal.invalidate();
    void utils.calendar.getUnifiedEvents.invalidate();
    void utils.calendar.getCalendarSummaryStats.invalidate();
  };
  const { data } = query;
  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
        <Button asChild variant="outline"><Link href={valid ? backHref : "/mawasim"}><ArrowRight className="size-4" /> رجوع إلى طلبات الموسم</Link></Button>
        {!canViewDetails ? <p role="alert">ليس لديك صلاحية عرض تفاصيل الطلب.</p>
          : !valid || query.error ? <p role="alert">{query.error?.message || "تعذّر العثور على الطلب."}</p>
          : query.isLoading ? <MawasimRequestDetailsSkeleton />
          : data && (
            <>
              <header className="relative overflow-hidden rounded-2xl border border-teal-700/20 bg-gradient-to-l from-teal-700 via-teal-600 to-emerald-700 p-5 text-white shadow-md sm:p-6">
                <div className="pointer-events-none absolute -left-10 -top-10 size-44 rounded-full bg-white/10 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-14 left-20 size-48 rounded-full bg-amber-300/15 blur-3xl" />
                <div className="relative flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 backdrop-blur-sm sm:size-12">
                      <Building2 className="size-5 text-amber-200 sm:size-6" />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-lg font-extrabold tracking-tight text-white sm:text-xl">
                          {data.request.mosqueName} <bdi dir="ltr" className="font-mono text-amber-200">#{data.request.id}</bdi>
                        </h1>
                        <Badge
                          variant="outline"
                          className="gap-1.5 rounded-full border-white/30 bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white backdrop-blur-xs"
                        >
                          <span className={cn("size-1.5 rounded-full", STATUS_STYLES[reviewStatus(data.request.status)].dot)} />
                          {seasonalStatusLabels[reviewStatus(data.request.status)]}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/85">
                        <span className="inline-flex items-center gap-1">
                          <MoonStar className="size-3.5 text-amber-200" />
                          {data.season.title}
                        </span>
                        {data.request.linkedMosqueName && data.request.linkedMosqueName !== data.request.mosqueName && (
                          <span className="inline-flex items-center gap-1">
                            <span>·</span>
                            <span>المسجد: <strong className="font-bold text-white">{data.request.linkedMosqueName}</strong></span>
                          </span>
                        )}
                        {formatRequestDate(data.request.createdAt) && (
                          <span className="inline-flex items-center gap-1">
                            <span>·</span>
                            <CalendarDays className="size-3.5 text-teal-100" />
                            <span>تاريخ الطلب: {formatRequestDate(data.request.createdAt)}</span>
                          </span>
                        )}
                        {data.request.scheduledFor && (
                          <span className="inline-flex items-center gap-1">
                            <span>·</span>
                            <Calendar className="size-3.5 text-amber-200" />
                            <span>موعد التنفيذ: {data.request.scheduledFor}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {data.request.status !== "rejected" && data.request.workOrders?.some(order => order.status !== "cancelled") && (
                    <Button asChild variant="outline" className="border-white/30 bg-white/95 font-bold text-teal-900 hover:bg-white">
                      <Link href={`/mawasim/requests/${seasonId}/${requestId}/orders`}><Printer className="size-4" /> تجميع أوامر عمل هذا الطلب</Link>
                    </Button>
                  )}
                </div>
              </header>
              <RequestDetails key={`${data.request.id}-${data.request.status}-${JSON.stringify(data.request.approved)}-${JSON.stringify(data.request.serviceApprovals)}-${JSON.stringify(data.request.extraServices)}`}
                request={data.request} season={data.season} employees={data.employees}
                canApprove={canApprove} canRevokeApproval={canRevokeApproval}
                canScheduleExecution={canScheduleExecution} canIssueClosingOrder={canIssueClosingOrder}
                canManage={canManage} canDelete={canDelete} canAdjustQuantities={user?.role === "projects_office"}
                canIssueDisbursement={canCreateDisbursement && canViewDisbursement}
                onApproved={() => setReceipt({ id: requestId, mosqueName: data.request.mosqueName })}
                onDeleted={() => navigate(backHref)} refresh={refresh} />
            </>
          )}
        <MawasimApprovalReceipt receipt={receipt} onClose={() => setReceipt(null)} />
      </div>
    </DashboardLayout>
  );
}

export function MawasimSettingsPage() {
  const { seasonId: seasonParam } = useParams<{ seasonId?: string }>();
  const [, navigate] = useLocation();
  const seasonId = Number(seasonParam);
  const isEditing = Boolean(seasonParam);
  const valid = !isEditing || (Number.isSafeInteger(seasonId) && seasonId > 0);
  const canCreate = usePermission("mawasim.create");
  const canManage = usePermission("mawasim.manage");
  const canEdit = isEditing ? canManage : canCreate;
  const query = trpc.mawasim.staff.useQuery({ seasonId: isEditing && valid ? seasonId : undefined }, { enabled: valid && canEdit });
  const utils = trpc.useUtils();
  const backHref = isEditing && valid ? `/mawasim?seasonId=${seasonId}` : "/mawasim";
  const season = isEditing && query.data?.season?.id === seasonId ? query.data.season : undefined;
  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        <Button asChild variant="outline"><Link href={backHref}><ArrowRight className="size-4" /> رجوع إلى مواسم</Link></Button>
        {!canEdit ? <p role="alert">ليس لديك صلاحية لهذه الإعدادات.</p>
          : query.isLoading ? <MawasimSettingsSkeleton isEditing={isEditing} />
          : !valid || query.error || (isEditing && !season) ? <p role="alert">{query.error?.message || "تعذّر العثور على الموسم."}</p>
          : query.data && <SeasonEditor key={season?.id ?? "new"} season={season} employees={query.data.employees}
            onCancel={() => navigate(backHref)} onSave={id => {
              void utils.mawasim.staff.invalidate();
              void utils.mawasim.portal.invalidate();
              navigate(`/mawasim?seasonId=${id}`);
            }} />}
      </div>
    </DashboardLayout>
  );
}

function MawasimRequestDetailsSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <Card className="rounded-2xl border-border/60 bg-card shadow-xs">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Loader2 className="size-5 animate-spin" />
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-6 w-48 rounded-lg" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
              <p className="text-xs font-medium text-muted-foreground">جارٍ تحميل تفاصيل الطلب…</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            </div>
          </div>
          <Skeleton className="h-9 w-40 rounded-xl" />
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-border/60 bg-card shadow-xs">
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Skeleton className="h-6 w-24 rounded-full" />
              <Skeleton className="h-4 w-28" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-28 rounded-xl" />
              <Skeleton className="h-8 w-28 rounded-xl" />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map(step => (
              <div key={step} className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="size-6 rounded-full" />
                  <Skeleton className="h-4 w-28" />
                </div>
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map(panel => (
          <Card key={panel} className="rounded-2xl border-border/60 bg-card shadow-xs">
            <CardHeader className="border-b border-border/50 pb-3">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-3.5 w-52" />
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Skeleton className="h-14 rounded-xl" />
                <Skeleton className="h-14 rounded-xl" />
              </div>
              <Skeleton className="h-20 w-full rounded-xl" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function MawasimSettingsSkeleton({ isEditing }: { isEditing: boolean }) {
  return (
    <Card role="status" aria-live="polite" className="overflow-hidden rounded-2xl border-primary/20 bg-card shadow-sm">
      <CardHeader className="border-b border-border/60 bg-gradient-to-l from-primary/5 via-primary/[0.02] to-transparent px-5 py-4 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Loader2 className="size-5 animate-spin" />
            </div>
            <div className="space-y-1.5">
              <CardTitle className="text-lg font-bold text-foreground">
                {isEditing ? "إعدادات الموسم" : "إنشاء موسم جديد"}
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                جارٍ تحميل إعدادات الموسم…
              </CardDescription>
            </div>
          </div>
          <Skeleton className="size-8 rounded-lg" />
        </div>
      </CardHeader>
      <CardContent className="space-y-6 p-5 sm:p-6">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Skeleton className="size-6 rounded-full" />
            <Skeleton className="h-4 w-44" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map(field => (
              <div key={field} className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
            ))}
          </div>
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Skeleton className="size-6 rounded-full" />
            <Skeleton className="h-4 w-52" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4].map(item => (
              <div key={item} className="space-y-3 rounded-xl border border-border/60 bg-muted/15 p-4">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-5 w-10 rounded-full" />
                </div>
                <Skeleton className="h-9 w-full rounded-lg" />
                <Skeleton className="h-9 w-full rounded-lg" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border/50 pt-4">
          <Skeleton className="h-9 w-24 rounded-xl" />
          <Skeleton className="h-9 w-36 rounded-xl" />
        </div>
      </CardContent>
    </Card>
  );
}

export function MawasimApprovalReceipt({ receipt, onClose }: { receipt: { id: number; mosqueName: string } | null; onClose: () => void }) {
  return (
    <Dialog open={receipt !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent dir="rtl" className="rounded-2xl">
        <DialogHeader className="text-right sm:text-right">
          <DialogTitle className="flex items-center gap-2 pe-8">
            <CheckCircle2 className="size-5 text-emerald-600" /> تم الاعتماد بنجاح
          </DialogTitle>
          <DialogDescription>
            تم حفظ الخدمات والكميات المعتمدة للطلب <bdi>#{receipt?.id}</bdi> الخاص بمسجد {receipt?.mosqueName}.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:justify-start">
          <Button type="button" onClick={onClose}>تم</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  iconClass,
  valueClass,
}: {
  label: string;
  value: number;
  icon: typeof Building2;
  iconClass: string;
  valueClass?: string;
}) {
  return (
    <Card className="border-border/60 shadow-xs transition-all hover:shadow-sm">
      <CardContent className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
          <p className={cn("mt-1 text-2xl font-extrabold tabular-nums text-foreground", valueClass)}>
            {value.toLocaleString("ar-SA")}
          </p>
        </div>
        <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", iconClass)}>
          <Icon className="size-5" />
        </div>
      </CardContent>
    </Card>
  );
}

export function SeasonEditor({
  season,
  employees = [],
  onSave,
  onCancel,
}: {
  season?: Season;
  employees?: CompanyEmployee[];
  onSave: (id: number) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(season?.title ?? "");
  const [year, setYear] = useState(season?.hijriYear ?? 1448);
  const [managerId, setManagerId] = useState<number | null>(season?.managerId ?? null);
  const [open, setOpen] = useState(season?.isOpen ?? false);
  const [settings, setSettings] = useState<SeasonalSettings>(season?.settings ?? defaultSeasonalSettings);

  const managerOptions = useMemo(() => {
    const list = [...employees];
    if (season?.managerId && !list.some(emp => emp.id === season.managerId)) {
      list.unshift({
        id: season.managerId,
        name: season.managerName?.trim() || `موظف #${season.managerId}`,
        email: null,
        role: "",
        roleNameAr: null,
        position: null,
        department: null,
      });
    }
    return list;
  }, [employees, season?.managerId, season?.managerName]);

  const save = trpc.mawasim.saveSeason.useMutation({
    onSuccess: data => {
      toast.success(season ? "تم تحديث إعدادات الموسم بنجاح." : "تم إنشاء الموسم الجديد بنجاح.");
      onSave(data.id);
    },
    onError: error => toast.error(error.message),
  });

  const configure = (service: SeasonalService, updates: Partial<SeasonalSettings["services"][SeasonalService]>) =>
    setSettings(current => ({
      ...current,
      services: {
        ...current.services,
        [service]: {
          ...current.services[service],
          ...updates,
          ...(service === "maintenance" ? { perMosqueLimit: 0 } : {}),
        },
      },
    }));

  const enabledCount = seasonalServiceIds.filter(service => settings.services[service].enabled).length;

  return (
    <Card className="overflow-hidden border-primary/25 shadow-md">
      <CardHeader className="border-b border-border/60 bg-gradient-to-l from-primary/10 via-primary/5 to-transparent px-5 py-4 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
              {season ? <Settings2 className="size-5" /> : <MoonStar className="size-5" />}
            </div>
            <div>
              <CardTitle className="text-lg font-bold text-foreground">
                {season ? "إعدادات الموسم" : "إنشاء موسم جديد"}
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                {season
                  ? "تعديل بيانات الموسم وحالة التسجيل وسعات الخدمات والميزانية المخصصة"
                  : "أدخل البيانات الأساسية للموسم وحدد الخدمات المفعّلة والسعات المتاحة لكل خدمة"}
              </CardDescription>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onCancel}
            className="size-8 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="size-4" />
          </Button>
        </div>
      </CardHeader>

      <form
        onSubmit={event => {
          event.preventDefault();
          save.mutate({ id: season?.id, title, hijriYear: year, managerId, isOpen: open, settings });
        }}
      >
        <CardContent className="space-y-6 p-5 sm:p-6">
          {/* Step 1: Basic Info & Registration Toggle */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <span className="flex size-6 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">
                1
              </span>
              <span>البيانات الأساسية وحالة التسجيل</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <MawasimField label="اسم الموسم">
                <Input
                  required
                  minLength={3}
                  maxLength={160}
                  placeholder="مثال: موسم رمضان المبارك 1448 هـ"
                  className="h-10 rounded-xl bg-background"
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                />
              </MawasimField>
              <MawasimField label="العام الهجري">
                <div className="relative">
                  <Input
                    required
                    type="number"
                    min="1400"
                    max="1600"
                    className="h-10 rounded-xl bg-background pl-10 tabular-nums"
                    value={year}
                    onChange={event => setYear(Number(event.target.value))}
                  />
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-semibold text-muted-foreground">
                    هـ
                  </span>
                </div>
              </MawasimField>
              <MawasimField label="تعيين مدير للموسم">
                <Select
                  value={managerId ? String(managerId) : ""}
                  onValueChange={val => setManagerId(val === "none" || !val ? null : Number(val))}
                >
                  <SelectTrigger aria-label="تعيين مدير للموسم" className="h-10 w-full rounded-xl bg-background">
                    <SelectValue placeholder="اختر مدير الموسم" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">بدون مدير محدد</SelectItem>
                    {managerOptions.map(emp => {
                      const detail = emp.position?.trim() || emp.roleNameAr?.trim() || emp.email?.trim() || "";
                      return (
                        <SelectItem key={emp.id} value={String(emp.id)}>
                          {detail ? `${emp.name} — ${detail}` : emp.name}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </MawasimField>
            </div>

            <div
              className={cn(
                "flex items-center justify-between gap-4 rounded-xl border p-4 transition-colors",
                open
                  ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30"
                  : "border-border/70 bg-muted/30"
              )}
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-foreground">فتح التسجيل للموسم</span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "rounded-full text-[11px] font-semibold",
                      open
                        ? "border-emerald-300 bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-200"
                        : "border-border bg-background text-muted-foreground"
                    )}
                  >
                    {open ? "مفتوح الآن" : "مغلق"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {open
                    ? "يمكن تسجيل الطلبات الموسمية للمساجد ضمن الخدمات المفعّلة أدناه."
                    : "عند إغلاق التسجيل يُحفظ الموسم وإعداداته دون استقبال طلبات جديدة."}
                </p>
              </div>
              <Switch
                checked={open}
                onCheckedChange={setOpen}
                aria-label="فتح التسجيل"
                className="cursor-pointer"
              />
            </div>
          </div>

          {/* Step 2: Seasonal Services Configuration */}
          <div className="space-y-3.5 border-t border-border/60 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <span className="flex size-6 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">
                  2
                </span>
                <span>الخدمات الموسمية والسعات والميزانية</span>
              </div>
              <Badge variant="outline" className="rounded-full text-xs font-semibold">
                {enabledCount} من {seasonalServiceIds.length} خدمات مفعّلة
              </Badge>
            </div>

            <div className="space-y-3">
              {seasonalServiceIds.map(service => {
                const limits = settings.services[service];
                const meta = seasonalServices[service];
                const visual = SERVICE_VISUALS[service];
                const Icon = visual.icon;
                const computed = seasonalCapacity(service, limits);
                const needsCapacity = limits.enabled && computed === 0;

                return (
                  <div
                    key={service}
                    className={cn(
                      "rounded-2xl border transition-all",
                      limits.enabled
                        ? cn(visual.activeBorder, visual.activeBg, "shadow-2xs")
                        : "border-border/60 bg-muted/15 hover:bg-muted/30"
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cn(
                            "flex size-10 shrink-0 items-center justify-center rounded-xl transition-opacity",
                            visual.iconBg,
                            !limits.enabled && "opacity-60"
                          )}
                        >
                          <Icon className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-foreground">{meta.label}</span>
                            <Badge variant="outline" className="rounded-md bg-background/80 text-[11px] font-medium">
                              {meta.unit}
                            </Badge>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">{visual.description}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        {limits.enabled && (
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums",
                              needsCapacity
                                ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                : visual.badgeBg
                            )}
                          >
                            السعة المحسوبة: {displayQuantity(service, computed)} {meta.unit}
                          </Badge>
                        )}
                        <Switch
                          checked={limits.enabled}
                          onCheckedChange={checked => configure(service, { enabled: checked })}
                          aria-label={`تفعيل ${meta.label}`}
                          className="cursor-pointer"
                        />
                      </div>
                    </div>

                    {limits.enabled && (() => {
                      const limitLabel = seasonalServiceLimitLabel(service);
                      const fields = [
                        ["capacity", `السعة (${meta.unit})`, meta.scale, "الحد الأقصى للخدمة"],
                        ...(limitLabel ? [["perMosqueLimit", `${limitLabel} (${meta.unit})`, meta.scale, "0 = بدون حد"] as const] : []),
                        ["budgetHalalas", "الميزانية (ريال)", 100, "اختياري"],
                        ["unitPriceHalalas", "تكلفة الوحدة (ريال)", 100, "مطلوب مع الميزانية"],
                      ] as const;
                      return (
                      <div className="border-t border-border/50 bg-background/70 px-4 pb-4 pt-3.5 rounded-b-2xl">
                        <div className={cn("grid gap-3 sm:grid-cols-2", limitLabel ? "xl:grid-cols-4" : "xl:grid-cols-3")}>
                          {fields.map(([key, label, scale, hint]) => (
                            <MawasimField key={key} label={label}>
                              <Input
                                type="number"
                                min="0"
                                step={1 / scale}
                                placeholder={hint}
                                className="h-9 rounded-lg bg-background tabular-nums"
                                value={limits[key] / scale}
                                onChange={event =>
                                  configure(service, { [key]: Math.round(Number(event.target.value) * scale) })
                                }
                              />
                            </MawasimField>
                          ))}
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-muted-foreground">
                            السعة المحسوبة تلقائياً وفق السعة المباشرة والميزانية:{" "}
                            <strong className="text-foreground tabular-nums">
                              {displayQuantity(service, computed)} {meta.unit}
                            </strong>
                          </span>
                          {needsCapacity && (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                              <AlertCircle className="size-3.5" />
                              أدخل سعة موجبة أو ميزانية وتكلفة وحدة لتفعيل الخدمة
                            </span>
                          )}
                        </div>
                      </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
            <p className="text-xs text-muted-foreground">
              {enabledCount === 0
                ? "فعّل خدمة واحدة على الأقل قبل فتح التسجيل."
                : `جاهز للحفظ مع ${enabledCount} ${enabledCount === 1 ? "خدمة مفعّلة" : "خدمات مفعّلة"}.`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={onCancel}
                className="h-10 rounded-xl px-5 font-semibold cursor-pointer"
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={save.isPending}
                className="h-10 gap-2 rounded-xl px-6 font-bold shadow-xs cursor-pointer"
              >
                {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                <span>{save.isPending ? "جارٍ الحفظ…" : "حفظ الموسم"}</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </form>
    </Card>
  );
}

export function RequestDetails({
  request,
  season,
  employees = [],
  canApprove,
  canRevokeApproval = false,
  canScheduleExecution = false,
  canIssueClosingOrder = false,
  canManage = false,
  canIssueDisbursement = false,
  canDelete = false,
  canAdjustQuantities = false,
  onApproved,
  onDeleted,
  refresh,
}: {
  request: SeasonRequest;
  season: Season;
  employees?: CompanyEmployee[];
  canApprove: boolean;
  canRevokeApproval?: boolean;
  canScheduleExecution?: boolean;
  canIssueClosingOrder?: boolean;
  canManage?: boolean;
  canIssueDisbursement?: boolean;
  canDelete?: boolean;
  canAdjustQuantities?: boolean;
  onApproved?: () => void;
  onDeleted?: () => void;
  refresh: (changes?: RequestReviewChanges) => void;
}) {
  const [showPhotos, setShowPhotos] = useState(false);
  const [activeTab, setActiveTab] = useState<"info" | "services" | "execution" | "attachments" | "settings">("info");
  const hasPhotos = Boolean(request.hasPhotos);
  const { men, women } = request.snapshot;
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [approvalConfirmation, setApprovalConfirmation] = useState<
    | { action: "approve"; quantities: SeasonalQuantities; extraIds: string[]; newExtras: SeasonalExtraServiceItem[]; note: string }
    | { action: "revoke" }
    | null
  >(null);
  const [draftExtras, setDraftExtras] = useState<StaffExtraServiceDraft[]>([]);
  const [showExtraErrors, setShowExtraErrors] = useState(false);
  const [showPostApprovalExtraEditor, setShowPostApprovalExtraEditor] = useState(false);
  const [revokeDraftExtras, setRevokeDraftExtras] = useState<StaffExtraServiceDraft[]>([]);
  const [showRevokeExtraErrors, setShowRevokeExtraErrors] = useState(false);

  const pendingSummary = useMemo(() => getPendingApprovalSummary(request), [request]);
  const approvedSummary = useMemo(() => getApprovedServicesSummary(request), [request]);
  const showRevokeApproval = canRevokeApproval && canRevokeSeasonalApproval(request);

  const [editingApproved, setEditingApproved] = useState(false);
  const editableApprovedServices = canAdjustQuantities && !["completed", "rejected"].includes(request.status)
    ? approvedSummary.approvedServices.filter(service => (service !== "carpet" || men) &&
        !(request.workOrders ?? []).some(order => (order.status === "completed" || order.closure) && order.services.includes(service)))
    : [];
  const reviewableServices = seasonalServiceIds.filter(service => {
    if (service === "carpet" && !men) return false;
    const pending = getServiceApprovalStatus(request, service) === "pending" &&
      ((request.requested[service] ?? 0) > 0 || Boolean(request.specialRequest));
    return pending || (editingApproved && editableApprovedServices.includes(service));
  });

  const [selectedServices, setSelectedServices] = useState<SeasonalService[]>(() =>
    reviewableServices.filter(s => (request.requested[s] ?? 0) > 0 && getServiceApprovalStatus(request, s) === "pending"),
  );
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>(() =>
    pendingSummary.pendingExtras.map(ex => ex.id),
  );
  const [approved, setApproved] = useState<SeasonalQuantities>(() => ({ ...request.requested, ...request.approved }));
  const [note, setNote] = useState("");
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const key = { seasonId: request.seasonId, requestId: request.id };
  const photos = trpc.mawasim.photos.useQuery(key, { enabled: hasPhotos && showPhotos });

  const review = trpc.mawasim.review.useMutation({
    onSuccess: (changes, input) => {
      setApprovalConfirmation(null);
      setEditingApproved(false);
      setDraftExtras([]);
      setShowExtraErrors(false);
      refresh(changes);
      if (input.approved === null) toast.success("تم الاعتذار عن الطلب.");
      else if (onApproved) onApproved();
      else toast.success("تم اعتماد الخدمات المحددة بنجاح.");
      setNote("");
    },
    onError: (error: { message: string }) => toast.error(error.message),
  });

  const addExtraServices = trpc.mawasim.addExtraServices?.useMutation?.({
    onSuccess: changes => {
      toast.success("تمت إضافة الخدمات الإضافية إلى الطلب بنجاح.");
      setDraftExtras([]);
      setShowExtraErrors(false);
      setShowPostApprovalExtraEditor(false);
      refresh(changes);
    },
    onError: (error: { message: string }) => toast.error(error.message),
  }) ?? { mutate: () => undefined, isPending: false };

  const revokeApproval = trpc.mawasim.revokeApproval.useMutation({
    onSuccess: result => {
      toast.success("تم إلغاء الاعتماد وإعادة الطلب للمراجعة.");
      setApprovalConfirmation(null);
      setRevokeDraftExtras([]);
      setShowRevokeExtraErrors(false);
      refresh(result.changes);
    },
    onError: error => toast.error(error.message),
  });

  const deleteRequest = trpc.mawasim.deleteRequest.useMutation({
    onSuccess: () => {
      toast.success("تم حذف الطلب بنجاح.");
      setShowDeleteModal(false);
      refresh();
      onDeleted?.();
    },
    onError: (error: { message: string }) => toast.error(error.message),
  });
  const isReviewPending = review.isPending || revokeApproval.isPending || addExtraServices.isPending;

  const showReviewSection =
    canApprove &&
    !["completed", "rejected"].includes(request.status) &&
    (request.status === "submitted" || pendingSummary.hasPending || editingApproved);

  const handleDeclineClick = () => {
    if (!note.trim()) {
      toast.error("يرجى كتابة سبب الاعتذار في خانة الملاحظة أولاً.");
      noteInputRef.current?.focus();
      return;
    }
    review.mutate({ ...key, approved: null, note });
  };

  const extraValidation = useMemo(
    () => validateStaffExtraServiceDrafts(draftExtras, request.extraServices?.length ?? 0),
    [draftExtras, request.extraServices?.length],
  );
  const revokeExtraValidation = useMemo(
    () => validateStaffExtraServiceDrafts(revokeDraftExtras, request.extraServices?.length ?? 0),
    [revokeDraftExtras, request.extraServices?.length],
  );

  const quantitiesToSave: SeasonalQuantities = {};
  const selectedStandard = reviewableServices.filter(service => selectedServices.includes(service));
  const extrasToSave = pendingSummary.pendingExtras.filter(extra => selectedExtraIds.includes(extra.id)).map(extra => extra.id);
  const invalidQuantity = selectedStandard.some(service => !Number.isSafeInteger(approved[service]) || (approved[service] ?? 0) <= 0);
  for (const service of selectedStandard) {
    const quantity = approved[service] ?? 0;
    if (quantity > 0 && (getServiceApprovalStatus(request, service) !== "approved" || quantity !== request.approved?.[service])) {
      quantitiesToSave[service] = quantity;
    }
  }
  const hasNewExtrasToSave = draftExtras.length > 0;
  const hasApprovedDraftExtras = extraValidation.approvedIds.length > 0;
  const canSaveQuantities = !invalidQuantity && (Object.keys(quantitiesToSave).length > 0 || extrasToSave.length > 0 || hasApprovedDraftExtras);

  const handleSaveDraftExtrasOnly = () => {
    if (!canApprove || isReviewPending || deleteRequest.isPending || draftExtras.length === 0) return;
    if (!extraValidation.valid) {
      setShowExtraErrors(true);
      toast.error(extraValidation.limitError || "يرجى استكمال بيانات الخدمات الإضافية بشكل صحيح.");
      return;
    }
    addExtraServices.mutate({
      ...key,
      extraServices: extraValidation.items,
      approvedExtraServiceIds: extraValidation.approvedIds,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  };

  const handleApproveSelected = () => {
    if (!canSaveQuantities || isReviewPending || deleteRequest.isPending) return;
    if (hasNewExtrasToSave && !extraValidation.valid) {
      setShowExtraErrors(true);
      toast.error(extraValidation.limitError || "يرجى استكمال بيانات الخدمات الإضافية بشكل صحيح.");
      return;
    }
    setApprovalConfirmation({
      action: "approve",
      quantities: quantitiesToSave,
      extraIds: [...extrasToSave, ...extraValidation.approvedIds],
      newExtras: extraValidation.items,
      note,
    });
  };

  const confirmApprovalAction = () => {
    if (!approvalConfirmation || isReviewPending) return;
    if (approvalConfirmation.action === "revoke") {
      if (!canRevokeApproval) return;
      if (revokeDraftExtras.length > 0 && !revokeExtraValidation.valid) {
        setShowRevokeExtraErrors(true);
        toast.error(revokeExtraValidation.limitError || "يرجى استكمال بيانات الخدمات الإضافية بشكل صحيح.");
        return;
      }
      revokeApproval.mutate({
        ...key,
        ...(revokeExtraValidation.items.length > 0
          ? { extraServices: mergeSeasonalExtraServices(request.extraServices, revokeExtraValidation.items) }
          : {}),
      });
      return;
    }
    const mergedExtras = approvalConfirmation.newExtras.length > 0
      ? mergeSeasonalExtraServices(request.extraServices, approvalConfirmation.newExtras)
      : undefined;
    review.mutate({
      ...key,
      approved: approvalConfirmation.quantities,
      approvedExtraServiceIds: approvalConfirmation.extraIds,
      ...(mergedExtras ? { extraServices: mergedExtras } : {}),
      note: approvalConfirmation.note,
    });
  };

  const toggleApprovalService = (service: SeasonalService) => {
    setSelectedServices(prev =>
      prev.includes(service) ? prev.filter(s => s !== service) : [...prev, service],
    );
  };

  const toggleApprovalExtra = (extraId: string) => {
    setSelectedExtraIds(prev =>
      prev.includes(extraId) ? prev.filter(id => id !== extraId) : [...prev, extraId],
    );
  };

  const activeServices = seasonalServiceIds.filter(
    service => request.requested[service] || request.approved?.[service]
  );

  const activeOrdersCount = (request.workOrders ?? []).filter(wo => wo.status !== "cancelled").length;
  const closedOrdersCount = (request.workOrders ?? []).filter(wo => wo.status === "completed").length;
  const disbursedOrdersCount = (request.workOrders ?? []).filter(wo => wo.closure?.disbursementOrderId).length;
  const isRevocation = approvalConfirmation?.action === "revoke";

  const hasNotes = Boolean(
    request.contact.reason ||
      request.specialRequest ||
      request.reviewNote ||
      request.execution?.notes,
  );
  const serviceApprovalEntries = [
    ...activeServices.map(service => ({
      key: service,
      label: seasonalServices[service].label,
      state: getServiceApprovalStatus(request, service),
    })),
    ...(request.extraServices ?? []).map(item => ({
      key: `extra:${item.id}`,
      label: item.title,
      state: getExtraServiceApprovalStatus(request, item.id),
    })),
  ];

  const effectiveStatus = reviewStatus(request.status);
  const statusStyle = STATUS_STYLES[effectiveStatus];
  const hasEditableApproved = canApprove && editableApprovedServices.length > 0;
  const hasPrintableOrder = Boolean(request.scheduledFor && request.status !== "rejected");
  const hasSettingsActions = Boolean(
    hasEditableApproved ||
      showRevokeApproval ||
      hasPrintableOrder ||
      canDelete,
  );
  const effectiveTab = activeTab === "settings" && !hasSettingsActions ? "info" : activeTab;
  const totalServicesCount = activeServices.length + (request.extraServices?.length ?? 0);
  const requesterDisplayName = request.applicantName?.trim() || request.contact.name;
  const requesterDisplayPhone = request.applicantPhone?.trim() || request.contact.phone;
  const requesterDisplayEmail = request.applicantEmail?.trim() || request.contact.email;
  const requesterRoleLabel = formatSeasonalRequesterType(request.applicantRequesterType);
  const linkedMosqueTitle = request.linkedMosqueName?.trim();
  const displayCarpetArea = men ? carpetArea(men, women) : 0;
  const hasExecutionContent = Boolean(
    request.scheduledFor ||
      (request.execution && (request.execution.men || request.execution.notes)) ||
      approvedSummary.hasApproved ||
      (request.workOrders?.length ?? 0) > 0 ||
      hasLegacySeasonalAppointment(request),
  );

  return (
    <div className="space-y-4">
      {/* 1. Flat Summary Strip & 3-Stage Stepper (No heavy stacked cards) */}
      <section aria-label="ملخص الطلب والإجراءات الرئيسية" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-bold text-primary">
              <Sparkles className="size-3.5" />
              <span>{totalServicesCount} خدمة مطلوبة</span>
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Wrench className="size-3.5 text-primary/80" />
              <span>{activeOrdersCount > 0 ? `${activeOrdersCount} أمر عمل` : "لا توجد أوامر عمل بعد"}</span>
            </span>
          </div>
          {showReviewSection && effectiveTab !== "services" && (
            <Button
              type="button"
              size="sm"
              onClick={() => setActiveTab("services")}
              className="h-8 gap-1.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              <ClipboardList className="size-3.5" />
              <span>مراجعة واعتماد الخدمات</span>
            </Button>
          )}
        </div>

        {/* 3-Stage Interactive Flat Stepper */}
        {request.status !== "rejected" && (
          <div className="grid gap-3 rounded-xl border-y border-border/60 bg-muted/25 px-3 py-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setActiveTab("services")}
              className={cn(
                "flex items-start gap-2.5 text-right text-xs transition-opacity hover:opacity-100 cursor-pointer",
                effectiveTab === "services" ? "opacity-100" : "opacity-85",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold",
                  approvedSummary.hasApproved
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-primary/15 text-primary ring-1 ring-primary/35",
                )}
              >
                {approvedSummary.hasApproved ? <CheckCircle2 className="size-3.5" /> : "1"}
              </span>
              <div className="min-w-0">
                <div className="font-bold text-foreground">1. نقطة الاعتماد</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {approvedSummary.hasApproved
                    ? pendingSummary.hasPending
                      ? `اعتماد جزئي (${approvedSummary.approvedServices.length + approvedSummary.approvedExtras.length} معتمد · ${pendingSummary.pendingServices.length + pendingSummary.pendingExtras.length} مؤجل)`
                      : "تم اعتماد جميع الخدمات (بدون إلزام تاريخ)"
                    : "بانتظار مراجعة واعتماد الخدمات"}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("execution")}
              className={cn(
                "flex items-start gap-2.5 text-right text-xs transition-opacity hover:opacity-100 cursor-pointer",
                effectiveTab === "execution" ? "opacity-100" : "opacity-85",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold",
                  activeOrdersCount > 0
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : approvedSummary.hasApproved
                      ? "bg-primary/15 text-primary ring-1 ring-primary/35"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {activeOrdersCount > 0 ? <CheckCircle2 className="size-3.5" /> : "2"}
              </span>
              <div className="min-w-0">
                <div className="font-bold text-foreground">2. نقطة التكليف وأمر العمل</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {activeOrdersCount > 0
                    ? `${activeOrdersCount} أمر عمل صادر ومجدول`
                    : approvedSummary.hasApproved
                      ? "جاهز للجدولة وتفكيك أوامر العمل"
                      : "تُفعّل بعد اعتماد خدمة واحدة على الأقل"}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("execution")}
              className="flex items-start gap-2.5 text-right text-xs transition-opacity hover:opacity-100 cursor-pointer"
            >
              <span
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold",
                  closedOrdersCount > 0 || request.status === "completed"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {closedOrdersCount > 0 || request.status === "completed" ? <CheckCircle2 className="size-3.5" /> : "3"}
              </span>
              <div className="min-w-0">
                <div className="font-bold text-foreground">3. نقطة الإغلاق وأمر الصرف</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {closedOrdersCount > 0
                    ? `${closedOrdersCount} تقرير إغلاق · ${disbursedOrdersCount} أمر صرف`
                    : "رفع الكميات والتكاليف الفعلية ثم إصدار أمر الصرف"}
                </div>
              </div>
            </button>
          </div>
        )}
      </section>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="أقسام تفاصيل الطلب"
        className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border/60 bg-muted/60 p-1.5 shadow-2xs"
      >
        <button
          type="button"
          role="tab"
          id="mawasim-tab-info"
          aria-selected={effectiveTab === "info"}
          aria-controls="mawasim-panel-info"
          onClick={() => setActiveTab("info")}
          className={cn(
            "inline-flex flex-1 min-w-[160px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer",
            effectiveTab === "info"
              ? "bg-background text-primary shadow-xs ring-1 ring-border/60"
              : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
          )}
        >
          <Building2 className="size-4 shrink-0" />
          <span>بيانات المسجد وطالب الخدمة</span>
        </button>

        <button
          type="button"
          role="tab"
          id="mawasim-tab-services"
          aria-selected={effectiveTab === "services"}
          aria-controls="mawasim-panel-services"
          onClick={() => setActiveTab("services")}
          className={cn(
            "inline-flex flex-1 min-w-[150px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer",
            effectiveTab === "services"
              ? "bg-background text-primary shadow-xs ring-1 ring-border/60"
              : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
          )}
        >
          <ClipboardList className="size-4 shrink-0" />
          <span>خدمات وكميات الطلب</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
              effectiveTab === "services"
                ? "bg-primary/12 text-primary"
                : "bg-background/80 text-muted-foreground",
            )}
          >
            {totalServicesCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          id="mawasim-tab-execution"
          aria-selected={effectiveTab === "execution"}
          aria-controls="mawasim-panel-execution"
          onClick={() => setActiveTab("execution")}
          className={cn(
            "inline-flex flex-1 min-w-[145px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer",
            effectiveTab === "execution"
              ? "bg-background text-primary shadow-xs ring-1 ring-border/60"
              : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
          )}
        >
          <Wrench className="size-4 shrink-0" />
          <span>التنفيذ وأوامر العمل</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums",
              activeOrdersCount > 0
                ? "bg-primary/12 text-primary"
                : "bg-background/80 text-muted-foreground",
            )}
          >
            {activeOrdersCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          id="mawasim-tab-attachments"
          aria-selected={effectiveTab === "attachments"}
          aria-controls="mawasim-panel-attachments"
          onClick={() => setActiveTab("attachments")}
          className={cn(
            "inline-flex flex-1 min-w-[130px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer",
            effectiveTab === "attachments"
              ? "bg-background text-primary shadow-xs ring-1 ring-border/60"
              : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
          )}
        >
          <FileText className="size-4 shrink-0" />
          <span>المرفقات والسجل</span>
        </button>

        {hasSettingsActions && (
          <button
            type="button"
            role="tab"
            id="mawasim-tab-settings"
            aria-selected={effectiveTab === "settings"}
            aria-controls="mawasim-panel-settings"
            onClick={() => setActiveTab("settings")}
            className={cn(
              "inline-flex flex-1 min-w-[125px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all cursor-pointer",
              effectiveTab === "settings"
                ? "bg-background text-primary shadow-xs ring-1 ring-border/60"
                : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
            )}
          >
            <Settings2 className="size-4 shrink-0" />
            <span>إعدادات الطلب</span>
          </button>
        )}
      </div>

      {/* Tab 1: Mosque and Requester Core Information */}
      <div
        role="tabpanel"
        id="mawasim-panel-info"
        aria-labelledby="mawasim-tab-info"
        hidden={effectiveTab !== "info"}
        className="space-y-3"
      >
        <section aria-label="بيانات المسجد ومقدم الطلب" className="grid gap-3 md:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-border/60 bg-card text-sm shadow-2xs">
            <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-4 py-3">
              <div className="flex items-center gap-2 font-bold text-foreground">
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <MapPin className="size-4" />
                </span>
                <span>بيانات الموقع والقياسات</span>
              </div>
              <Badge variant="outline" className="gap-1 rounded-full border-primary/25 bg-primary/5 text-[11px] font-bold text-primary">
                <Users className="size-3" />
                {request.snapshot.worshippers.toLocaleString("ar-SA")} مصلٍ
              </Badge>
            </div>
            <div className="space-y-3 p-4">
              <div className="grid gap-2.5 text-xs sm:grid-cols-2">
                <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5">
                  <p className="text-[11px] text-muted-foreground">اسم المسجد</p>
                  <p className="mt-0.5 font-bold text-foreground">{linkedMosqueTitle || request.mosqueName}</p>
                </div>
                <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5">
                  <p className="text-[11px] text-muted-foreground">المحافظة والمدينة</p>
                  <p className="mt-0.5 font-semibold text-foreground">
                    {[requestGovernorate(request), requestCity(request)].filter(Boolean).join(" · ") || "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5 sm:col-span-2">
                  <p className="text-[11px] text-muted-foreground">الحي والعنوان</p>
                  <p className="mt-0.5 text-foreground">
                    {[request.snapshot.district, request.snapshot.address].filter(Boolean).join(" · ") || "لا يوجد عنوان مسجّل"}
                  </p>
                </div>
              </div>
              {men ? (
                <div className="space-y-1.5 pt-0.5">
                  <p className="text-[11px] font-semibold text-muted-foreground">قياسات المصليات:</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-1 text-foreground">
                      <Ruler className="size-3.5 text-primary" />
                      مصلى الرجال: {men.lengthCm / 100} × {men.widthCm / 100} م
                    </span>
                    {women && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-1 text-foreground">
                        <Ruler className="size-3.5 text-primary" />
                        مصلى النساء: {women.lengthCm / 100} × {women.widthCm / 100} م
                      </span>
                    )}
                    {displayCarpetArea > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 font-bold text-primary">
                        الإجمالي: {displayQuantity("carpet", displayCarpetArea)} {seasonalServices.carpet.unit}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-dashed border-border/70 bg-muted/15 px-3 py-2 text-xs text-muted-foreground">
                  <Ruler className="size-4 text-muted-foreground/70" />
                  <span>لا توجد قياسات مصليات مسجلة لهذا الطلب.</span>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border/60 bg-card text-sm shadow-2xs">
            <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-4 py-3">
              <div className="flex items-center gap-2 font-bold text-foreground">
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <User className="size-4" />
                </span>
                <span>بيانات مقدم الطلب والمتابعة</span>
              </div>
              {requesterRoleLabel && (
                <Badge variant="outline" className="rounded-full border-primary/25 bg-primary/5 text-[11px] font-bold text-primary">
                  {requesterRoleLabel}
                </Badge>
              )}
            </div>
            <div className="grid gap-2.5 p-4 text-xs sm:grid-cols-2">
              <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5 sm:col-span-2">
                <p className="text-[11px] text-muted-foreground">الاسم</p>
                <p className="mt-0.5 text-sm font-bold text-foreground">{requesterDisplayName}</p>
              </div>
              <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5">
                <p className="text-[11px] text-muted-foreground">رقم الجوال</p>
                {requesterDisplayPhone ? (
                  <p className="mt-0.5 inline-flex items-center gap-1.5 font-semibold text-foreground tabular-nums" dir="ltr">
                    <Phone className="size-3.5 text-primary" />
                    {requesterDisplayPhone}
                  </p>
                ) : (
                  <p className="mt-0.5 text-muted-foreground">لا يوجد</p>
                )}
              </div>
              <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5">
                <p className="text-[11px] text-muted-foreground">البريد الإلكتروني</p>
                <p className="mt-0.5 break-all font-medium text-foreground">{requesterDisplayEmail || "لا يوجد"}</p>
              </div>
              {request.applicantCity && (
                <div className="rounded-xl border border-border/50 bg-muted/20 p-2.5 sm:col-span-2">
                  <p className="text-[11px] text-muted-foreground">مدينة مقدم الطلب</p>
                  <p className="mt-0.5 font-medium text-foreground">{request.applicantCity}</p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Tab 2: Requested Items, Approved Quantities, Additional Services & Review */}
      <div
        role="tabpanel"
        id="mawasim-panel-services"
        aria-labelledby="mawasim-tab-services"
        hidden={effectiveTab !== "services"}
        className="space-y-4"
      >
      <section aria-label="الخدمات والكميات والخدمات الإضافية" className="space-y-4">
      {hasEditableApproved && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/20 bg-primary/[0.03] px-4 py-2.5">
          <p className="text-xs text-muted-foreground">
            يمكنك تعديل الكميات المعتمدة للخدمات غير المغلقة في هذا الطلب.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              if (editingApproved) setSelectedServices(services => services.filter(service => !editableApprovedServices.includes(service)));
              setEditingApproved(!editingApproved);
            }}
            className="gap-1.5 rounded-xl bg-background cursor-pointer"
          >
            {editingApproved ? "إخفاء تعديل الكميات" : "تعديل الكميات المعتمدة"}
          </Button>
        </div>
      )}

      {/* Services Quantities Summary */}
      {activeServices.length > 0 ? (
        <div className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/25 px-4 py-2.5">
            <h4 className="flex items-center gap-2 text-xs font-bold text-foreground">
              <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ClipboardList className="size-3.5" />
              </span>
              <span>ملخص الخدمات والكميات</span>
            </h4>
            <Badge variant="outline" className="rounded-full border-primary/25 bg-primary/5 text-[11px] font-bold text-primary">
              {activeServices.length} خدمة
            </Badge>
          </div>
          <div className="grid gap-2.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {activeServices.map(service => {
              const meta = seasonalServices[service];
              const visual = SERVICE_VISUALS[service];
              const ServiceIcon = visual.icon;
              const requestedAmount = request.requested[service] ?? 0;
              const limitLabel = seasonalServiceLimitLabel(service);
              const ceiling = seasonalMosqueLimit(service, season.settings, request.snapshot.worshippers);
              const exceedsCeiling = Boolean(limitLabel) && Number.isFinite(ceiling) && requestedAmount > ceiling;
              const approvalState = getServiceApprovalStatus(request, service);
              return (
                <div key={service} className="rounded-xl border border-border/60 bg-muted/20 p-3 text-xs transition-colors hover:border-primary/30">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <p className="flex items-center gap-2 font-bold text-foreground">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <ServiceIcon className="size-3.5" />
                      </span>
                      <span>{meta.label}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      {approvalState === "approved" && (
                        <Badge variant="outline" className="border-primary/30 bg-primary/10 text-[10px] text-primary">
                          معتمد
                        </Badge>
                      )}
                      {approvalState === "pending" && approvedSummary.hasApproved && (
                        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                          مؤجل
                        </Badge>
                      )}
                      {exceedsCeiling && (
                        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[10px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                          يتجاوز الكمية المسموحة
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                    <span>
                      المطلوب: <strong className="text-foreground">{displayQuantity(service, requestedAmount)}</strong> {meta.unit}
                    </span>
                    {limitLabel && Number.isFinite(ceiling) && (
                      <span>
                        {limitLabel}: <strong className="text-foreground">{displayQuantity(service, ceiling)}</strong> {meta.unit}
                      </span>
                    )}
                    {request.approved && (
                      <span>
                        المعتمد: <strong className="text-primary">{displayQuantity(service, request.approved[service] ?? 0)}</strong>
                      </span>
                    )}
                    {request.execution && (
                      <span>
                        المنفّذ: <strong className="text-emerald-700 dark:text-emerald-400">{displayQuantity(service, request.execution.performed[service] ?? 0)}</strong>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border/70 bg-muted/15 px-4 py-8 text-center">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Inbox className="size-5" />
          </div>
          <p className="text-xs font-semibold text-foreground">لا توجد خدمات أساسية مطلوبة</p>
        </div>
      )}

      {/* Extra Services & Season Expense Summary */}
      {((request.extraServices && request.extraServices.length > 0) ||
        (canApprove && !showReviewSection && !["completed", "rejected"].includes(request.status))) && (
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Wallet className="size-3.5 text-amber-600 dark:text-amber-400" />
              <span>خدمات إضافية مرفقة (مصرف على الموسم)</span>
            </h4>
            {canApprove && !showReviewSection && !["completed", "rejected"].includes(request.status) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  if (!showPostApprovalExtraEditor) {
                    if (draftExtras.length === 0) {
                      setDraftExtras([createStaffExtraServiceDraft("other", true)]);
                    }
                    setShowExtraErrors(false);
                    setShowPostApprovalExtraEditor(true);
                  } else {
                    setShowPostApprovalExtraEditor(false);
                  }
                }}
                className="h-8 gap-1.5 rounded-xl border-amber-300 bg-background text-xs font-bold text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-200 cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>{showPostApprovalExtraEditor ? "إخفاء نموذج الإضافة" : "إضافة خدمة إضافية"}</span>
              </Button>
            )}
          </div>
          {request.extraServices && request.extraServices.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {request.extraServices.map(item => (
                <div key={item.id} className="rounded-lg border border-amber-200/70 bg-background p-2.5 text-xs dark:border-amber-900/50">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <p className="font-bold text-foreground">{item.title}</p>
                    {request.status !== "submitted" && request.status !== "rejected" && (
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-full text-[10px]",
                          getExtraServiceApprovalStatus(request, item.id) === "approved"
                            ? "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                            : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
                        )}
                      >
                        {getExtraServiceApprovalStatus(request, item.id) === "approved" ? "معتمد" : "مؤجل"}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                    <span>
                      الكمية: <strong className="text-foreground tabular-nums">{item.quantity} {item.unit}</strong>
                    </span>
                  </div>
                  {item.notes && <p className="mt-1 text-[11px] text-muted-foreground">{item.notes}</p>}
                </div>
              ))}
            </div>
          )}
          {canApprove && !showReviewSection && showPostApprovalExtraEditor && !["completed", "rejected"].includes(request.status) && (
            <div className="mt-3">
              <MawasimExtraServicesEditor
                hideHeader
                addLabel="إضافة خدمة أخرى"
                drafts={draftExtras}
                onChange={next => {
                  setDraftExtras(next);
                  if (next.length === 0) setShowPostApprovalExtraEditor(false);
                }}
                existingCount={request.extraServices?.length ?? 0}
                showErrors={showExtraErrors}
                disabled={isReviewPending || deleteRequest.isPending}
                onSaveOnly={handleSaveDraftExtrasOnly}
                savePending={addExtraServices.isPending}
              />
            </div>
          )}
        </div>
      )}

      {/* Review Actions (Stage 1: Partial or Full Approval — NO Mandatory Date!) */}
      {showReviewSection && (
        <section className="space-y-3 rounded-2xl border border-primary/25 bg-primary/[0.03] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-foreground">
                {approvedSummary.hasApproved
                  ? editingApproved ? "مراجعة الكميات المعتمدة والخدمات المؤجلة" : "استكمال اعتماد الخدمات المؤجلة في الطلب"
                  : "1. مراجعة الطلب والاعتماد وحجز السعة (كلي أو جزئي)"}
              </h4>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {canAdjustQuantities
                  ? "حدّد الخدمات التي تريد اعتمادها أو تحديث كمياتها، ثم أدخل الكمية المطلوبة للحفظ."
                  : "ضع علامة صح على الخدمات التي ترغب باعتمادها الآن. الاعتماد لا يتطلب تحديد تاريخ تنفيذ."}
              </p>
            </div>
          </div>

          {/* Standard services with per-service partial approval checkboxes */}
          {reviewableServices.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {reviewableServices.map(service => {
                const { label, unit, scale } = seasonalServices[service];
                const isChecked = selectedServices.includes(service);
                const currentVal = approved[service] ?? request.requested[service] ?? 0;
                return (
                  <div
                    key={service}
                    className={cn(
                      "rounded-xl border p-3 transition-colors",
                      isChecked
                        ? "border-primary/45 bg-background shadow-2xs"
                        : "border-border/60 bg-muted/20 opacity-80",
                    )}
                  >
                    <label className="mb-2 flex cursor-pointer items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => toggleApprovalService(service)}
                        />
                        <span className="text-xs font-bold text-foreground">{label}</span>
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-full text-[10px]",
                          isChecked
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
                        )}
                      >
                        {isChecked ? "سيُحفظ الآن" : (request.approved?.[service] ?? 0) > 0 ? "معتمد" : "مؤجل لاحقاً"}
                      </Badge>
                    </label>
                    <MawasimField label={`الكمية المعتمدة (${unit})`}>
                      <Input
                        type="number"
                        min="0"
                        step={1 / scale}
                        disabled={!isChecked}
                        className="h-9 rounded-lg bg-background tabular-nums"
                        value={currentVal === undefined ? "" : currentVal / scale}
                        onChange={event =>
                          setApproved(prev => ({
                            ...prev,
                            [service]: Math.round(Number(event.target.value) * scale),
                          }))
                        }
                      />
                    </MawasimField>
                  </div>
                );
              })}
            </div>
          )}

          {/* Extra services pending approval */}
          {pendingSummary.pendingExtras.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-foreground">خدمات إضافية بانتظار الاعتماد:</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {pendingSummary.pendingExtras.map(extra => {
                  const isChecked = selectedExtraIds.includes(extra.id);
                  return (
                    <label
                      key={extra.id}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-2.5 text-xs transition-colors",
                        isChecked
                          ? "border-amber-400 bg-background shadow-2xs"
                          : "border-border/60 bg-muted/20 opacity-80",
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => toggleApprovalExtra(extra.id)}
                        />
                        <span className="font-bold text-foreground">
                          {extra.title} ({extra.quantity} {extra.unit})
                        </span>
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {isChecked ? "سيُعتمد الآن" : "مؤجل"}
                      </Badge>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <MawasimExtraServicesEditor
            drafts={draftExtras}
            onChange={setDraftExtras}
            existingCount={request.extraServices?.length ?? 0}
            showErrors={showExtraErrors}
            disabled={isReviewPending || deleteRequest.isPending}
            title={editingApproved ? "إضافة خدمات إضافية أثناء اعتماد الكميات" : "إضافة خدمات إضافية للطلب"}
            description="يمكنك إرفاق خدمات إضافية مع المراجعة أو حفظها مباشرة دون التأثير على الكميات الحالية."
            onSaveOnly={handleSaveDraftExtrasOnly}
            savePending={addExtraServices.isPending}
          />

          <MawasimField label="ملاحظة الاعتماد أو سبب الاعتذار">
            <Textarea
              ref={noteInputRef}
              maxLength={2000}
              className="rounded-xl bg-background"
              placeholder="اكتب ملاحظة الاعتماد أو سبب الاعتذار عن الطلب..."
              value={note}
              onChange={event => setNote(event.target.value)}
            />
          </MawasimField>
          <p className="text-[11px] text-muted-foreground">
            بعد الاعتماد يمكنك الانتقال مباشرة لقسم «التكليف وأوامر العمل» أدناه لتحديد موعد وفترة تنفيذ كل خدمة على حدة أو مجتمعة.
          </p>
          {!canSaveQuantities && (
            <p className="text-xs text-muted-foreground" role="status">
              {invalidQuantity ? "أدخل كمية أكبر من صفر لكل خدمة محددة." : "حدّد خدمة للاعتماد أو عدّل كمية معتمدة لتفعيل الحفظ."}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={isReviewPending || deleteRequest.isPending || !canSaveQuantities}
              onClick={handleApproveSelected}
              className="gap-1.5 rounded-xl cursor-pointer"
            >
              {review.isPending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
              <span>{approvedSummary.hasApproved ? editingApproved ? "حفظ الكميات المحددة" : "اعتماد الخدمات المؤجلة المحددة" : "اعتماد الكميات المحددة"}</span>
            </Button>
            {!approvedSummary.hasApproved && (
              <Button
                type="button"
                variant="outline"
                disabled={isReviewPending || deleteRequest.isPending}
                onClick={handleDeclineClick}
                className="gap-1.5 rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 cursor-pointer"
              >
                <XCircle className="size-4" />
                الاعتذار عن الطلب
              </Button>
            )}
          </div>
        </section>
      )}
      </section>
      </div>

      {/* Tab 3: Execution and Closing Details */}
      <div
        role="tabpanel"
        id="mawasim-panel-execution"
        aria-labelledby="mawasim-tab-execution"
        hidden={effectiveTab !== "execution"}
        className="space-y-3"
      >
      <section aria-label="تفاصيل التنفيذ والإغلاق" className="space-y-3">
        {(request.scheduledFor || (request.execution && (request.execution.men || request.execution.notes))) && (
          <div className="space-y-2.5 rounded-2xl border bg-card p-4 text-sm shadow-2xs">
            <div className="flex items-center gap-2 border-b border-border/50 pb-2 font-bold text-foreground">
              <Wrench className="size-4 text-primary" />
              <span>تفاصيل التنفيذ والجدولة</span>
            </div>
            {request.scheduledFor && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200/70 bg-indigo-50/50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                <span>
                  <strong>موعد التنفيذ المجدول:</strong> {request.scheduledFor}
                  {request.assignee ? ` · المكلّف: ${request.assignee}` : ""}
                </span>
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 rounded-lg border-[#1a5f4a]/35 bg-background px-2.5 text-[11px] font-bold text-[#1a5f4a] hover:bg-[#1a5f4a]/5 cursor-pointer"
                >
                  <Link href={`/mawasim/requests/${request.seasonId}/${request.id}/print`}>
                    <FileText className="size-3.5" />
                    <span>أمر العمل</span>
                  </Link>
                </Button>
              </div>
            )}
            {request.execution && (request.execution.men || request.execution.notes) && (
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                {request.execution.men
                  ? `قياسات التنفيذ الفعلية: الرجال ${request.execution.men.lengthCm / 100} × ${request.execution.men.widthCm / 100} م`
                  : "تم تسجيل بيانات التنفيذ الفعلي"}
                {request.execution.women &&
                  ` · النساء ${request.execution.women.lengthCm / 100} × ${request.execution.women.widthCm / 100} م`}
                {request.execution.notes && ` · ${request.execution.notes}`}
              </p>
            )}
          </div>
        )}

        {/* Stage 2, 3, 4: Work Orders (Scheduling/Splitting), Closure Reports, Disbursement Orders */}
        <MawasimWorkOrdersSection
          request={request}
          season={season}
          employees={employees}
          canScheduleExecution={canScheduleExecution}
          canIssueClosingOrder={canIssueClosingOrder}
          canIssueDisbursement={canIssueDisbursement}
          refresh={refresh}
        />

        {!hasExecutionContent && (
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-border/70 bg-muted/15 px-5 py-10 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Wrench className="size-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">لا توجد أوامر تنفيذ أو جدولة حالياً</p>
              <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                {request.status === "rejected"
                  ? "تم الاعتذار عن هذا الطلب، ولن يتم إصدار أوامر عمل له."
                  : "تُفعّل الجدولة وإصدار أوامر العمل تلقائياً بعد اعتماد خدمة واحدة على الأقل من تبويب «خدمات وكميات الطلب»."}
              </p>
            </div>
            {showReviewSection && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setActiveTab("services")}
                className="mt-1 gap-1.5 rounded-xl border-primary/30 bg-background text-xs font-bold text-primary hover:bg-primary/5 cursor-pointer"
              >
                <ClipboardList className="size-3.5" />
                <span>الانتقال لاعتماد الخدمات</span>
              </Button>
            )}
          </div>
        )}
      </section>
      </div>

      {/* Tab 4: Attachments, Notes & Status/Approval History */}
      <div
        role="tabpanel"
        id="mawasim-panel-attachments"
        aria-labelledby="mawasim-tab-attachments"
        hidden={effectiveTab !== "attachments"}
        className="space-y-3"
      >
      <section aria-label="المرفقات والملاحظات وسجل الحالة" className="space-y-3">
        {/* Attachments & Prayer Hall Photos */}
        {hasPhotos ? (
          <div className="space-y-3 rounded-2xl border border-border/60 bg-card p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ImageIcon className="size-4" />
                </span>
                <span>المرفقات وصور المصليات</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowPhotos(!showPhotos)}
                className="h-8 gap-1.5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <ImageIcon className="size-3.5" />
                {showPhotos ? "إخفاء الصور" : "عرض صور المصليات"}
              </Button>
            </div>
            {showPhotos && photos.isLoading && (
              <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                جارٍ تحميل الصور…
              </p>
            )}
            {showPhotos && photos.error && (
              <p role="alert" className="text-xs text-destructive">{photos.error.message}</p>
            )}
            {showPhotos && photos.data && (
              <div className="grid gap-3 sm:grid-cols-2">
                {photos.data.menPhoto && (
                  <div className="overflow-hidden rounded-xl border bg-muted/20 p-2">
                    <p className="mb-1.5 text-xs font-semibold text-muted-foreground">صورة مصلى الرجال</p>
                    <img className="max-h-64 w-full rounded-lg object-contain" src={photos.data.menPhoto} alt="مصلى الرجال" />
                  </div>
                )}
                {photos.data.womenPhoto && (
                  <div className="overflow-hidden rounded-xl border bg-muted/20 p-2">
                    <p className="mb-1.5 text-xs font-semibold text-muted-foreground">صورة مصلى النساء</p>
                    <img className="max-h-64 w-full rounded-lg object-contain" src={photos.data.womenPhoto} alt="مصلى النساء" />
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-border/70 bg-muted/15 px-4 py-4">
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ImageIcon className="size-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-foreground">المرفقات وصور المصليات</p>
                <p className="text-[11px] text-muted-foreground">لا توجد صور مرفقة للمصليات في هذا الطلب.</p>
              </div>
            </div>
          </div>
        )}

        {/* Notes & Status History */}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-border/60 bg-card text-xs shadow-2xs">
            <div className="flex items-center gap-2 border-b border-border/60 bg-muted/25 px-4 py-2.5 text-sm font-bold text-foreground">
              <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <FileText className="size-3.5" />
              </span>
              <span>الملاحظات</span>
            </div>
            <div className="p-4">
              {hasNotes ? (
                <div className="space-y-2">
                  {request.contact.reason && (
                    <p className="text-muted-foreground">
                      <strong className="text-foreground">ملاحظة التسجيل:</strong> {request.contact.reason}
                    </p>
                  )}
                  {request.specialRequest && (
                    <p className="rounded-xl border border-primary/20 bg-primary/[0.04] p-2.5 text-foreground">
                      <strong className="text-primary">طلب خاص:</strong> {request.specialRequest}
                    </p>
                  )}
                  {request.reviewNote && (
                    <p className="text-muted-foreground">
                      <strong className="text-foreground">ملاحظة المراجعة:</strong> {request.reviewNote}
                    </p>
                  )}
                  {request.execution?.notes && (
                    <p className="text-emerald-700 dark:text-emerald-300">
                      <strong>ملاحظات التنفيذ:</strong> {request.execution.notes}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 py-2 text-muted-foreground">
                  <Inbox className="size-4 text-muted-foreground/70" />
                  <span>لا توجد ملاحظات مسجلة.</span>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border/60 bg-card text-xs shadow-2xs">
            <div className="flex items-center gap-2 border-b border-border/60 bg-muted/25 px-4 py-2.5 text-sm font-bold text-foreground">
              <span className="flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Clock className="size-3.5" />
              </span>
              <span>سجل الحالة والاعتماد</span>
            </div>
            <div className="space-y-2.5 p-4">
              <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                <span>تاريخ تقديم الطلب: <strong className="text-foreground">{formatRequestDate(request.createdAt) || "—"}</strong></span>
                <span>·</span>
                <span>الحالة الحالية: <strong className="text-foreground">{seasonalStatusLabels[effectiveStatus]}</strong></span>
              </div>
              {serviceApprovalEntries.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {serviceApprovalEntries.map(entry => (
                    <Badge
                      key={entry.key}
                      variant="outline"
                      className={cn(
                        "rounded-full text-[10px]",
                        entry.state === "approved"
                          ? "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                          : "border-border/70 bg-muted/30 text-muted-foreground",
                      )}
                    >
                      {entry.label}: {entry.state === "approved" ? "معتمد" : "مؤجل"}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      </div>

      {/* Tab 5: Request Settings & Destructive Actions */}
      {hasSettingsActions && (
        <div
          role="tabpanel"
          id="mawasim-panel-settings"
          aria-labelledby="mawasim-tab-settings"
          hidden={effectiveTab !== "settings"}
          className="space-y-4"
        >
          <section aria-label="إعدادات وإجراءات الطلب" className="space-y-4">
            {(hasEditableApproved || hasPrintableOrder || showRevokeApproval) && (
              <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-2xs sm:p-5">
                <div className="flex items-center gap-2 border-b border-border/50 pb-2.5 text-sm font-bold text-foreground">
                  <Settings2 className="size-4 text-primary" />
                  <span>إعدادات الاعتماد والطباعة</span>
                </div>
                <div className="divide-y divide-border/50">
                  {hasEditableApproved && (
                    <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-foreground">تعديل الكميات المعتمدة</p>
                        <p className="text-xs text-muted-foreground">
                          فتح وضع تعديل الكميات للخدمات غير المغلقة والانتقال إلى تبويب الخدمات.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingApproved(true);
                          setActiveTab("services");
                        }}
                        className="gap-1.5 rounded-xl cursor-pointer"
                      >
                        <ClipboardList className="size-3.5" />
                        <span>فتح تعديل الكميات</span>
                      </Button>
                    </div>
                  )}

                  {hasPrintableOrder && (
                    <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-foreground">طباعة أمر العمل</p>
                        <p className="text-xs text-muted-foreground">
                          عرض وطباعة نموذج أمر العمل الرسمي وجدول التنفيذ لهذا الطلب.
                        </p>
                      </div>
                      <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="gap-1.5 rounded-xl border-[#1a5f4a]/35 bg-background text-xs font-bold text-[#1a5f4a] hover:bg-[#1a5f4a]/5 cursor-pointer"
                      >
                        <Link href={`/mawasim/requests/${request.seasonId}/${request.id}/print`}>
                          <Printer className="size-3.5" />
                          <span>طباعة أمر العمل</span>
                        </Link>
                      </Button>
                    </div>
                  )}

                  {showRevokeApproval && (
                    <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-foreground">إلغاء اعتماد الطلب</p>
                        <p className="text-xs text-muted-foreground">
                          يعيد الطلب إلى حالة «قيد المراجعة» مع إتاحة تعديل أو إعادة اعتماد الخدمات وإشعار المستفيد.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isReviewPending || deleteRequest.isPending}
                        onClick={() => {
                          setRevokeDraftExtras([]);
                          setShowRevokeExtraErrors(false);
                          setApprovalConfirmation({ action: "revoke" });
                        }}
                        className="gap-1.5 rounded-xl border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/30 cursor-pointer"
                      >
                        <RotateCcw className="size-3.5" />
                        <span>إلغاء الاعتماد</span>
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {canDelete && (
              <div className="rounded-2xl border border-destructive/35 bg-destructive/[0.03] p-4 shadow-2xs sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                      <AlertTriangle className="size-4" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-destructive">منطقة الخطر — حذف الطلب</p>
                      <p className="text-xs text-muted-foreground">
                        حذف الطلب نهائياً من سجل برنامج مواسم. لا يمكن التراجع عن هذا الإجراء بعد التأكيد.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isReviewPending || deleteRequest.isPending}
                    onClick={() => setShowDeleteModal(true)}
                    className="gap-1.5 rounded-xl border-destructive/40 bg-background text-destructive hover:bg-destructive/10 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                    حذف الطلب
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <AlertDialog open={approvalConfirmation !== null} onOpenChange={open => {
        if (!open && !isReviewPending) setApprovalConfirmation(null);
      }}>
        <AlertDialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto rounded-2xl">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>{isRevocation ? "تأكيد إلغاء الاعتماد" : "تأكيد اعتماد الخدمات"}</AlertDialogTitle>
            <AlertDialogDescription>
              {isRevocation
                ? "سيعود الطلب إلى قيد المراجعة، وتُتاح الكميات للاعتماد من جديد. سيُشعَر المستفيد بإلغاء الاعتماد."
                : <>راجع الخدمات والكميات لطلب <bdi>#{request.id}</bdi> الخاص بمسجد {request.mosqueName}. سيُشعَر المستفيد بالكميات المعتمدة.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {approvalConfirmation?.action === "approve" && (
            <ul className="space-y-1.5 rounded-xl border p-3 text-sm">
              {seasonalServiceIds.filter(service => (approvalConfirmation.quantities[service] ?? 0) > 0).map(service => (
                <li key={service} className="flex flex-wrap justify-between gap-x-3">
                  <span>{seasonalServices[service].label}</span>
                  <span className="font-semibold">{displayQuantity(service, approvalConfirmation.quantities[service] ?? 0)} {seasonalServices[service].unit}</span>
                </li>
              ))}
              {pendingSummary.pendingExtras.filter(extra => approvalConfirmation.extraIds.includes(extra.id)).map(extra => (
                <li key={extra.id} className="flex flex-wrap justify-between gap-x-3">
                  <span>{extra.title}</span>
                  <span className="font-semibold">{extra.quantity.toLocaleString("ar-SA", { maximumSignificantDigits: 21 })} {extra.unit}</span>
                </li>
              ))}
              {approvalConfirmation.newExtras
                .filter(extra => approvalConfirmation.extraIds.includes(extra.id))
                .map(extra => (
                  <li key={extra.id} className="flex flex-wrap justify-between gap-x-3">
                    <span>+ {extra.title}</span>
                    <span className="font-semibold">{extra.quantity.toLocaleString("ar-SA", { maximumSignificantDigits: 21 })} {extra.unit}</span>
                  </li>
                ))}
            </ul>
          )}
          {isRevocation && (
            <MawasimExtraServicesEditor
              drafts={revokeDraftExtras}
              onChange={setRevokeDraftExtras}
              existingCount={request.extraServices?.length ?? 0}
              showErrors={showRevokeExtraErrors}
              showApprovalToggle={false}
              disabled={isReviewPending}
              title="إضافة خدمات إضافية عند إلغاء الاعتماد (اختياري)"
              description="تُحفظ هذه الخدمات مع الطلب وتظهر في حالة قيد المراجعة فور إلغاء الاعتماد."
            />
          )}
          {(isRevocation ? revokeApproval.error : review.error) && (
            <p role="alert" className="text-sm text-destructive">{(isRevocation ? revokeApproval.error : review.error)?.message}</p>
          )}
          <AlertDialogFooter className="sm:justify-start">
            <Button type="button" variant={isRevocation ? "destructive" : "default"} onClick={confirmApprovalAction} disabled={isReviewPending}>
              {isReviewPending && <Loader2 className="size-4 animate-spin" />}
              {isRevocation ? "تأكيد إلغاء الاعتماد" : "تأكيد الاعتماد"}
            </Button>
            <AlertDialogCancel disabled={isReviewPending}>رجوع</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal تأكيد حذف الطلب */}
      <Dialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
        <DialogContent
          dir="rtl"
          className="max-h-[calc(100dvh-1rem)] max-w-[calc(100%-1rem)] gap-5 overflow-y-auto rounded-2xl p-5 sm:max-w-2xl sm:p-8"
        >
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle className="flex items-center gap-2 pe-8 text-lg font-bold text-destructive">
              <Trash2 className="size-4 shrink-0" />
              <span>تأكيد حذف الطلب</span>
            </DialogTitle>
            <DialogDescription dir="rtl" className="space-y-2 text-right text-sm leading-relaxed sm:text-base">
              <span className="block">
                هل تريد حذف طلب مسجد{" "}
                <strong className="wrap-anywhere text-foreground"><bdi>{request.mosqueName}</bdi></strong>{" "}
                نهائيًا؟
              </span>
              <span className="block">
                رقم الطلب <bdi dir="ltr" className="font-semibold tabular-nums text-foreground">#{request.id}</bdi>
              </span>
              <span className="block">لا يمكن التراجع عن هذا الإجراء.</span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              type="button"
              variant="destructive"
              disabled={deleteRequest.isPending}
              onClick={() => deleteRequest.mutate(key)}
              className="gap-1.5 rounded-xl cursor-pointer"
            >
              {deleteRequest.isPending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              <span>تأكيد الحذف النهائي</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={deleteRequest.isPending}
              onClick={() => setShowDeleteModal(false)}
              className="rounded-xl cursor-pointer"
            >
              إلغاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

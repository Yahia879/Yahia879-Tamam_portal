import { useState, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePermission } from "@/hooks/usePermission";
import { MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION } from "@shared/mawasimPermissions";
import DashboardLayout from "@/components/DashboardLayout";
import { BoqOrderSettlement } from "@/components/BoqOrderSettlement";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import EnhancedPagination, { usePersistedPage } from "@/components/EnhancedPagination";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SaudiRiyal } from "@/components/SaudiRiyal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Eye,
  CheckCircle,
  XCircle,
  Clock,
  Banknote,
  FileText,
  Search,
  Filter,
  Printer,
  PlayCircle,
  ChevronLeft,
  MoreVertical,
  Plus,
  Loader2,
  Download,
  ExternalLink,
  ShieldAlert,
  AlertCircle,
  Info,
  BadgeCheck,
  MessageSquare,
  Send,
  CheckCircle2,
  Bell,
  Mail,
  Smartphone,
  PenLine,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { exportStyledExcel } from "@/lib/excelExportHelper";
import { DisbursementOrderNotesDialog } from "@/components/DisbursementOrderNotesDialog";

const STATUS_MAP: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; className: string }> = {
  draft: { label: "مسودة", variant: "outline", className: "border-slate-300 text-slate-600 bg-slate-50 dark:bg-slate-900/20 dark:text-slate-400 dark:border-slate-800" },
  pending: { label: "قيد الاعتماد", variant: "outline", className: "border-amber-400 text-amber-700 bg-amber-50/50 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/30" },
  pending_executive: { label: "بانتظار اعتماد المدير التنفيذي", variant: "outline", className: "border-amber-500 text-amber-800 bg-amber-50 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-900/50" },
  approved: { label: "معتمد", variant: "outline", className: "border-emerald-500 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/50" },
  rejected: { label: "ملغي", variant: "outline", className: "border-red-500 text-red-700 bg-red-50 dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/50" },
  edited: { label: "تم التعديل", variant: "outline", className: "border-purple-500 text-purple-700 bg-purple-50 dark:bg-purple-950/20 dark:text-purple-400 dark:border-purple-900/50" },
  executed: { label: "منفذ", variant: "outline", className: "border-blue-500 text-blue-700 bg-blue-50 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-900/50" },
  paid: { label: "مدفوع", variant: "outline", className: "border-blue-500 text-blue-700 bg-blue-50 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-900/50" },
  cancelled: { label: "مرفوض", variant: "outline", className: "border-slate-500 text-slate-700 bg-slate-50 dark:bg-slate-900/20 dark:text-slate-400 dark:border-slate-800" },
};

const PAYMENT_METHOD_MAP: Record<string, string> = {
  bank_transfer: "تحويل بنكي",
  check: "إصدار شيك",
  custody: "صرف من العهدة",
  sadad: "سداد",
};

export interface DisbursementOrdersViewProps {
  requestId?: number;
  isEmbedded?: boolean;
}

export function DisbursementOrdersView({ requestId, isEmbedded = false }: DisbursementOrdersViewProps) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const [isExporting, setIsExporting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const isSolayani = user?.email?.toLowerCase().trim() === "solayani@manarah.org.sa";

  const handleExportExcel = async () => {
    try {
      setIsExporting(true);
      const allData = await utils.disbursements.listOrders.fetch({
        status: statusFilter !== "all" ? statusFilter as any : undefined,
        search: debouncedSearch || undefined,
        page: 1,
        limit: 5000,
        requestId: requestId || undefined,
      });

      const columns = [
        { header: "رقم الأمر", align: "center" as const, minWidth: 16 },
        { header: "رقم طلب الصرف المرتبط", align: "center" as const, minWidth: 22 },
        { header: "العنوان", align: "right" as const, minWidth: 28 },
        { header: "المشروع", align: "right" as const, minWidth: 26 },
        { header: "المستفيد", align: "right" as const, minWidth: 24 },
        { header: "المبلغ (ريال)", align: "center" as const, isAmount: true, numFmt: "#,##0.00", minWidth: 18 },
        { header: "طريقة الدفع", align: "center" as const, minWidth: 16 },
        { header: "الحالة", align: "center" as const, minWidth: 16 },
        { header: "البنك / رقم السداد", align: "center" as const, minWidth: 20 },
        { header: "الآيبان / رقم المفوتر", align: "center" as const, minWidth: 26 },
      ];

      const rows = (allData?.orders || []).map((order: any) => {
        const isCustomOrder = order.isDirect || !order.requestNumber;
        const paymentMethodText = order.paymentMethod === "bank_transfer" ? "تحويل بنكي" :
                                  order.paymentMethod === "check" ? "شيك" :
                                  order.paymentMethod === "custody" ? "عهدة" : 
                                  order.paymentMethod === "sadad" ? "سداد" : order.paymentMethod || "-";

        const statusText = order.status === "pending" ? "قيد الاعتماد" :
                           order.status === "approved" ? "معتمد" :
                           order.status === "executed" ? "منفذ" :
                           order.status === "rejected" ? "مرفوض" : order.status || "-";

        const bankOrSadad = order.paymentMethod === "sadad" ? (order.sadadNumber || "-") : (order.beneficiaryBank || "-");
        const ibanOrBiller = order.paymentMethod === "sadad" ? (order.billerCode || "-") : (order.beneficiaryIban || "-");

        const reqNumText = isCustomOrder ? "مخصص" : order.requestNumber;
        const orderTitle = (order.requestTitle || order.requestDescription || (isCustomOrder ? "أمر صرف مخصص" : "-")).trim();

        return [
          order.orderNumber || "-",
          reqNumText,
          orderTitle,
          order.projectName || "-",
          order.beneficiaryName || "-",
          Number(order.amount) || 0,
          paymentMethodText,
          statusText,
          bankOrSadad,
          ibanOrBiller,
        ];
      });

      await exportStyledExcel({
        sheetName: "أوامر الصرف",
        fileName: `تقرير_أوامر_الصرف_${new Intl.DateTimeFormat('en-CA').format(new Date())}.xlsx`,
        columns,
        rows,
        includeIndex: true,
        showTotalRow: true,
      });

      toast.success("تم تصدير ملف Excel بنجاح");
    } catch (error) {
      console.error("Failed to export excel:", error);
      toast.error("حدث خطأ أثناء تصدير ملف Excel");
    } finally {
      setIsExporting(false);
    }
  };
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [page, setPage, resetPage] = usePersistedPage(isEmbedded ? `disbursement_orders_page_${requestId || "embedded"}` : "disbursement_orders_page", 1);
  const limit = 10;

  const [showApproveDialog, setShowApproveDialog] = useState(false);
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [showExecuteDialog, setShowExecuteDialog] = useState(false);
  const [showDetailsDialog, setShowDetailsDialog] = useState(false);
  const [showExceptionDialog, setShowExceptionDialog] = useState(false);
  const [showViewExceptionDialog, setShowViewExceptionDialog] = useState(false);
  const [showNotesDialog, setShowNotesDialog] = useState(false);
  const [showCancelExecutedDialog, setShowCancelExecutedDialog] = useState(false);
  const [showConfirmCancelDialog, setShowConfirmCancelDialog] = useState(false);
  const [cancelType, setCancelType] = useState<"order_only" | "both">("both");
  const [cancelReason, setCancelReason] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [approvalNotes, setApprovalNotes] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [transactionReference, setTransactionReference] = useState("");
  const [exceptionNotes, setExceptionNotes] = useState("");
  const [replyText, setReplyText] = useState("");

  // مؤقت لتأخير البحث (Debounce) لضمان أفضل أداء للاستعلامات
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      if (searchTerm) {
        resetPage(); // إعادة التعيين للصفحة الأولى فقط عند وجود بحث نشط
      }
    }, 400);

    return () => {
      clearTimeout(handler);
    };
  }, [searchTerm, resetPage]);

  // جلب قائمة أوامر الصرف المفلترة والمسحوبة من الخادم
  const { data: ordersData, isLoading, refetch: refetchOrders } = trpc.disbursements.listOrders.useQuery({
    status: statusFilter !== "all" ? statusFilter as any : undefined,
    search: debouncedSearch || undefined,
    page,
    limit,
    requestId: requestId || undefined,
  });

  // Mutations
  const approveOrderMutation = trpc.disbursements.approveOrder.useMutation({
    onSuccess: () => {
      toast.success("تم اعتماد أمر الصرف بنجاح");
      setShowApproveDialog(false);
      setApprovalNotes("");
      refetchOrders();
      utils.disbursements.listOrders.invalidate();
      utils.procurement.listPurchaseOrders.invalidate();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء اعتماد أمر الصرف");
    },
  });

  const rejectOrderMutation = trpc.disbursements.rejectOrder.useMutation({
    onSuccess: () => {
      toast.success("تم رفض أمر الصرف");
      setShowRejectDialog(false);
      setRejectionReason("");
      refetchOrders();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء رفض أمر الصرف");
    },
  });

  const executeOrderMutation = trpc.disbursements.executeOrder.useMutation({
    onSuccess: () => {
      toast.success("تم تنفيذ أمر الصرف بنجاح");
      setShowExecuteDialog(false);
      setTransactionReference("");
      refetchOrders();
      void utils.projects.getBOQ.invalidate();
      void utils.contracts.getById.invalidate();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء تنفيذ أمر الصرف");
    },
  });

  const replyToOrderNotesMutation = trpc.disbursements.replyToOrderNotes.useMutation({
    onSuccess: () => {
      toast.success("تم حفظ الرد على الملاحظات بنجاح");
      refetchOrders();
      if (selectedOrder) {
        setSelectedOrder((prev: any) => ({
          ...prev,
          executiveNotesReply: replyText.trim(),
          executiveNotesRepliedByName: user?.name || "المسؤول",
          executiveNotesRepliedAt: new Date().toISOString(),
        }));
      }
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء حفظ الرد على الملاحظات");
    },
  });

  const requestCancelExecutedMutation = trpc.disbursements.requestCancelExecutedOrder.useMutation({
    onSuccess: (data) => {
      toast.success(data.message || "تم إرسال طلب إلغاء الاعتماد بنجاح، بانتظار تأكيد المدير التنفيذي");
      setShowCancelExecutedDialog(false);
      setSelectedOrder(null);
      setCancelReason("");
      refetchOrders();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء إرسال طلب إلغاء الاعتماد");
    },
  });

  const confirmCancelExecutedMutation = trpc.disbursements.confirmCancelExecutedOrder.useMutation({
    onSuccess: (data) => {
      toast.success(data.message || "تم إلغاء اعتماد أمر الصرف بنجاح");
      setShowConfirmCancelDialog(false);
      setSelectedOrder(null);
      refetchOrders();
      void utils.projects.getBOQ.invalidate();
      void utils.contracts.getById.invalidate();
      void utils.disbursements.getOrderBoqSettlement.invalidate();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء تأكيد إلغاء الاعتماد");
    },
  });

  const rejectCancelExecutedMutation = trpc.disbursements.rejectCancelExecutedOrder.useMutation({
    onSuccess: (data) => {
      toast.success(data.message || "تم رفض طلب إلغاء الاعتماد والإبقاء على أمر الصرف منفذاً");
      setShowConfirmCancelDialog(false);
      setSelectedOrder(null);
      refetchOrders();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء رفض طلب إلغاء الاعتماد");
    },
  });

  const handleOpenNotesDialog = (order: any) => {
    setSelectedOrder(order);
    setReplyText(order.executiveNotesReply || "");
    setShowNotesDialog(true);
  };

  // التحقق من الصلاحيات (استدعاء جميع الـ Hooks بشكل ثابت لمنع الـ short-circuit)
  const permOrdersSign = usePermission("disbursement_orders.sign");
  const permDisbursementsSign = usePermission("disbursements.sign");
  const permOrdersViewDetails = usePermission("disbursement_orders.view_details");
  const permOrdersCreateDirect = usePermission("disbursement_orders.create_direct");
  const permMawasimCreateDirect = usePermission(MAWASIM_CREATE_DIRECT_DISBURSEMENTS_PERMISSION);
  const permOrdersCreateDirectOL = usePermission("orders_and_letters.disbursement_orders_create_direct");
  const permOrdersExceptionApprove = usePermission("disbursement_orders.exception_approve");
  const permOrdersExceptionApproveOL = usePermission("orders_and_letters.disbursement_orders_exception_approve");
  const permOrdersRemind = usePermission("disbursement_orders.remind");
  const permOrdersRemindOL = usePermission("orders_and_letters.disbursement_orders_remind");
  const permOrdersCancelExecuted = usePermission("disbursement_orders.cancel_executed");
  const permOrdersCancelExecutedOL = usePermission("orders_and_letters.disbursement_orders_cancel_executed");
  const canExport = usePermission("disbursement_orders.export");

  const canViewDetails = permOrdersViewDetails;
  const canCreateDirectOrder = isEmbedded ? (permOrdersCreateDirectOL || permOrdersCreateDirect) : permOrdersCreateDirect;
  const canExceptionApproveOrder = isEmbedded ? (permOrdersExceptionApproveOL || permOrdersExceptionApprove) : permOrdersExceptionApprove;
  const canRemind = isEmbedded ? (permOrdersRemindOL || permOrdersRemind) : permOrdersRemind;
  const canCancelExecuted = isEmbedded ? (permOrdersCancelExecutedOL || permOrdersCancelExecuted) : permOrdersCancelExecuted;

  // نافذة إرسال تذكير بالاعتماد
  const [reminderModal, setReminderModal] = useState<{
    open: boolean;
    order: any | null;
    isCustomizing: boolean;
    customMessage: string;
    channels: {
      inApp: boolean;
      sms: boolean;
      email: boolean;
    };
  }>({
    open: false,
    order: null,
    isCustomizing: false,
    customMessage: "",
    channels: {
      inApp: true,
      email: true,
      sms: false,
    },
  });

  const sendReminderMutation = trpc.disbursements.sendApprovalReminder.useMutation({
    onSuccess: (res) => {
      toast.success(res.message || "تم إرسال التذكير بنجاح");
      setReminderModal({
        open: false,
        order: null,
        isCustomizing: false,
        customMessage: "",
        channels: {
          inApp: true,
          email: true,
          sms: false,
        },
      });
    },
    onError: (err) => {
      toast.error(err.message || "حدث خطأ أثناء إرسال التذكير");
    },
  });

  const exceptionApproveOrderMutation = trpc.disbursements.exceptionApproveOrder.useMutation({
    onSuccess: () => {
      toast.success("تم اعتماد المرحلة الأولى باستثناء اعتماد مُعد الأمر بنجاح");
      setShowExceptionDialog(false);
      setExceptionNotes("");
      refetchOrders();
    },
    onError: (error) => {
      toast.error(error.message || "حدث خطأ أثناء تنفيذ استثناء الاعتماد");
    },
  });

  const isFinancialUser = 
    user?.email === "solayani@manarah.org.sa" ||
    user?.email === "test2@gmail.com" ||
    ["financial", "financial_manager"].includes(user?.role || "") ||
    (user as any)?.customRole?.nameAr === "الإدارة المالية" ||
    (user as any)?.customRole?.nameAr === "المدير المالي";

  const isExecutiveDirector = 
    ["general_manager", "executive_director"].includes(user?.role || "") ||
    (user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
    (user as any)?.customRole?.nameAr === "الرئيس التنفيذي" ||
    (user as any)?.customRole?.nameEn?.toLowerCase() === "executive director" ||
    user?.email === "ceo@manarah.org.sa" ||
    user?.email === "test10@gmail.com";

  const isSuperAdmin = ["super_admin", "system_admin"].includes(user?.role || "");

  // التحقق الحصري للمدير التنفيذي فقط دون المدير العام (super_admin) أو أي دور آخر
  const isExecutiveDirectorStrict = 
    !["super_admin", "system_admin"].includes(user?.role || "") &&
    (
      user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa" ||
      user?.role === "executive_director" ||
      user?.role === "general_manager" ||
      (user as any)?.customRole?.nameAr === "المدير التنفيذي" ||
      (user as any)?.customRole?.nameAr === "الرئيس التنفيذي" ||
      (user as any)?.customRole?.nameEn?.toLowerCase() === "executive director"
    );

  const isApproverOrRejecter = isSolayani || user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa" || isExecutiveDirectorStrict;
  const canPerformAnyAction = isApproverOrRejecter || canExceptionApproveOrder || canRemind || canCancelExecuted;

  // ترتيب الأوامر بحيث تظهر الأوامر التي بانتظار اعتماد المستخدم أولاً
  const sortedOrders = useMemo(() => {
    if (!ordersData?.orders) return [];

    return [...ordersData.orders].sort((a: any, b: any) => {
      const checkPendingMyAction = (o: any) => {
        if ((o.status === "pending" || o.status === "edited" || o.status === "draft") && (isSolayani || (!isEmbedded && isSuperAdmin))) {
          return true;
        }
        if (!isEmbedded && o.status === "pending_executive" && (isExecutiveDirector || isSuperAdmin)) {
          return true;
        }
        if (!isEmbedded && o.status === "executed" && o.cancellationRequested && isExecutiveDirectorStrict) {
          return true;
        }
        return false;
      };

      const aPendingMyAction = checkPendingMyAction(a);
      const bPendingMyAction = checkPendingMyAction(b);

      if (aPendingMyAction && !bPendingMyAction) return -1;
      if (!aPendingMyAction && bPendingMyAction) return 1;

      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [ordersData?.orders, isSolayani, isExecutiveDirector, isExecutiveDirectorStrict, isSuperAdmin, isEmbedded]);

  const filteredOrders = sortedOrders;

  // إحصائيات عامة وعالمية دقيقة من الخادم
  const pendingCount = ordersData?.stats?.pendingCount || 0;
  const approvedCount = ordersData?.stats?.approvedCount || 0;
  const executedCount = ordersData?.stats?.executedCount || 0;
  const rejectedCount = ordersData?.stats?.rejectedCount || 0;
  const totalAmount = ordersData?.stats?.totalAmount || 0;

  const total = ordersData?.total || 0;
  const totalPages = Math.ceil(total / limit);

  const content = (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden space-y-5 sm:space-y-6">
      {/* العنوان والإحصائيات */}
      {isEmbedded ? (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between text-right" dir="rtl">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 shrink-0">
                <Banknote className="w-5 h-5" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-foreground">
                {requestId ? `أوامر الصرف المرتبطة بالطلب #${requestId}` : "أوامر الصرف"}
              </h2>
              <Badge variant="outline" className="text-amber-700 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-xs">
                برنامج سدانة
              </Badge>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              متابعة حالة أوامر الصرف الناتجة عن أوامر الشراء المعتمدة لهذا الطلب واعتمادها كمسؤول مالي
            </p>
          </div>
          {canCreateDirectOrder && (
            <div className="w-full md:w-auto flex justify-end shrink-0">
              <Button 
                size="sm"
                onClick={() => {
                  const returnUrl = encodeURIComponent(`/orders-and-letters?tab=disbursement_orders${requestId ? `&requestId=${requestId}` : ""}`);
                  navigate(`/disbursement-orders/new-direct${requestId ? `?requestId=${requestId}&returnUrl=${returnUrl}` : `?returnUrl=${returnUrl}`}`);
                }} 
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 text-xs font-bold gap-1.5 bg-cyan-600 hover:bg-cyan-700 text-white shadow-xs cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>إنشاء أمر صرف مخصص</span>
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold">أوامر الصرف</h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">إدارة واعتماد وتنفيذ أوامر الصرف المالية</p>
          </div>
          {(canCreateDirectOrder || permMawasimCreateDirect) && (
            <div className="w-full sm:w-auto flex justify-end shrink-0">
              <Button 
                onClick={() => navigate("/disbursement-orders/new-direct")} 
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 gradient-primary text-white font-bold"
              >
                <Plus className="ml-2 h-4 w-4" />
                إنشاء أمر صرف
              </Button>
            </div>
          )}
        </div>
      )}

        {/* بطاقات الإحصائيات المحدثة والأنيقة */}
        <div className="grid gap-3 sm:gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-5" dir="rtl">
          <Card className="border-0 shadow-sm overflow-hidden bg-background hover:shadow-md transition-shadow relative py-0 gap-0">
            <CardContent className="p-3.5 sm:p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 text-amber-600 dark:text-amber-400">
                <Clock className="w-5 h-5" />
              </div>
              <div className="min-w-0 text-right">
                <p className="text-xs text-muted-foreground font-semibold">قيد الاعتماد</p>
                <p className="text-lg sm:text-2xl font-black text-foreground mt-0.5">{pendingCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm overflow-hidden bg-background hover:shadow-md transition-shadow relative py-0 gap-0">
            <CardContent className="p-3.5 sm:p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-green-50 dark:bg-green-950/30 border border-green-100 dark:border-green-900/50 text-green-600 dark:text-green-400">
                <CheckCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 text-right">
                <p className="text-xs text-muted-foreground font-semibold">معتمدة</p>
                <p className="text-lg sm:text-2xl font-black text-foreground mt-0.5">{approvedCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm overflow-hidden bg-background hover:shadow-md transition-shadow relative py-0 gap-0">
            <CardContent className="p-3.5 sm:p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 text-blue-600 dark:text-blue-400">
                <BadgeCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 text-right">
                <p className="text-xs text-muted-foreground font-semibold">منفذة</p>
                <p className="text-lg sm:text-2xl font-black text-foreground mt-0.5">{executedCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-0 shadow-sm overflow-hidden bg-background hover:shadow-md transition-shadow relative py-0 gap-0">
            <CardContent className="p-3.5 sm:p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 text-red-600 dark:text-red-400">
                <XCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0 text-right">
                <p className="text-xs text-muted-foreground font-semibold">مرفوضة</p>
                <p className="text-lg sm:text-2xl font-black text-foreground mt-0.5">{rejectedCount}</p>
              </div>
            </CardContent>
          </Card>

          <Card className="col-span-2 md:col-span-2 lg:col-span-1 border-0 shadow-sm overflow-hidden bg-background hover:shadow-md transition-shadow relative py-0 gap-0">
            <CardContent className="p-3.5 sm:p-5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 text-emerald-600 dark:text-emerald-400">
                <Banknote className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 text-right">
                <p className="text-xs text-muted-foreground font-semibold">إجمالي المبالغ</p>
                <div 
                  className="mt-0.5 flex flex-wrap items-baseline gap-1.5 min-w-0"
                  title={`${Number(totalAmount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ريال`}
                >
                  <span className="text-base sm:text-lg xl:text-xl font-mono font-black text-emerald-600 dark:text-emerald-400 tabular-nums break-all sm:break-normal">
                    {Number(totalAmount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <SaudiRiyal className="w-3.5 h-3.5 inline self-center shrink-0" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* أدوات البحث والتصفية */}
        <Card className="border-0 shadow-sm py-0 gap-0">
          <CardHeader className="p-4 sm:p-6 pb-2">
            <CardTitle className="text-lg sm:text-xl">قائمة أوامر الصرف</CardTitle>
            <CardDescription className="text-xs sm:text-sm">عرض وإدارة جميع أوامر الصرف</CardDescription>
          </CardHeader>
          <CardContent className="p-3.5 sm:p-6 pt-3 sm:pt-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center mb-5 sm:mb-6">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="بحث برقم الأمر أو اسم المستفيد..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pr-10 max-md:text-base h-10 max-lg:min-h-11"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex gap-2.5 w-full lg:w-auto">
                <Select value={statusFilter} onValueChange={(val) => { setStatusFilter(val); resetPage(); }}>
                  <SelectTrigger className="w-full lg:w-[240px] h-10 max-lg:min-h-11">
                    <Filter className="ml-2 h-4 w-4 shrink-0" />
                    <SelectValue placeholder="جميع الحالات" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">جميع الحالات</SelectItem>
                    <SelectItem value="pending">بانتظار اعتماد الإدارة المالية</SelectItem>
                    <SelectItem value="pending_executive">بانتظار اعتماد المدير التنفيذي</SelectItem>
                    <SelectItem value="approved">معتمد</SelectItem>
                    <SelectItem value="rejected">ملغي</SelectItem>
                    <SelectItem value="executed">منفذ</SelectItem>
                    <SelectItem value="edited">تم التعديل</SelectItem>
                  </SelectContent>
                </Select>

                {canExport && (
                  <Button 
                    onClick={handleExportExcel} 
                    disabled={isExporting}
                    variant="outline"
                    className="w-full lg:w-auto min-h-10 max-lg:min-h-11 border-[#1a5f4a]/30 text-[#1a5f4a] bg-transparent hover:bg-[#1a5f4a]/5 hover:text-[#1a5f4a] font-bold rounded-lg shrink-0 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {isExporting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    <span dir="rtl">تصدير إلى Excel</span>
                  </Button>
                )}
              </div>
            </div>

            {isLoading ? (
              <div className="text-center py-8">جاري التحميل...</div>
            ) : filteredOrders?.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                لا توجد أوامر صرف
              </div>
            ) : (
              <Card className="border-0 shadow-sm overflow-hidden p-0 py-0 gap-0">
                {/* Desktop & iPad Landscape View Table */}
                <div className="hidden xl:block overflow-x-auto">
                  <Table dir="rtl" className="w-full min-w-full">
                    <TableHeader className="bg-slate-50/70 dark:bg-slate-900/70 border-b border-border">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">رقم الأمر</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">رقم طلب الصرف المرتبط</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">العنوان</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">المشروع</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">المستفيد</TableHead>
                        <TableHead className="py-2.5 px-3 text-right min-w-[130px] font-bold text-slate-700 dark:text-slate-200">المبلغ</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">طريقة الدفع</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">الحالة</TableHead>
                        <TableHead className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-200">التاريخ</TableHead>
                        {canPerformAnyAction && (
                          <TableHead className="py-2.5 px-3 text-center font-bold text-slate-700 dark:text-slate-200">الإجراءات</TableHead>
                        )}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredOrders?.map((order) => {
                        const isCancellationPending = order.status === "executed" && !!order.cancellationRequested;
                        const isCancellationPendingMyAction = isCancellationPending && isExecutiveDirectorStrict;
                        const isPendingMyAction = 
                          ((order.status === "pending" || order.status === "edited" || order.status === "draft") && (isSolayani || (!isEmbedded && isSuperAdmin))) ||
                          (!isEmbedded && order.status === "pending_executive" && (isExecutiveDirector || isSuperAdmin));

                        return (
                          <TableRow 
                            key={order.id} 
                            className={
                              isCancellationPending
                                ? "bg-rose-100/75 dark:bg-rose-950/60 hover:bg-rose-200/70 dark:hover:bg-rose-900/70 border-r-4 border-r-rose-600 dark:border-r-rose-500 transition-all shadow-xs"
                                : isPendingMyAction 
                                  ? "bg-emerald-100/75 dark:bg-emerald-950/60 hover:bg-emerald-200/70 dark:hover:bg-emerald-900/70 border-r-4 border-r-emerald-700 dark:border-r-emerald-400 transition-all shadow-xs" 
                                  : ""
                            }
                          >
                            <TableCell className="py-2.5 px-3 font-sans text-xs text-right font-bold whitespace-nowrap">
                              <div className="flex items-center gap-2 justify-start">
                                {isCancellationPendingMyAction ? (
                                  <TooltipProvider>
                                    <Tooltip delayDuration={50}>
                                      <TooltipTrigger asChild>
                                        <div className="relative inline-flex items-center justify-center shrink-0 cursor-pointer">
                                          <div className="relative flex items-center justify-center w-6 h-6 rounded-full bg-gradient-to-tr from-rose-700 via-rose-600 to-red-500 text-white shadow-sm border border-rose-400/40 transition-transform duration-200 hover:scale-110">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-60"></span>
                                            <RotateCcw className="w-3.5 h-3.5 text-rose-100 animate-spin relative z-10" style={{ animationDuration: '4s' }} />
                                          </div>
                                        </div>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" className="bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-xl border border-slate-700/60 flex items-center gap-1.5 z-50">
                                        <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse"></span>
                                        <span>
                                          {isExecutiveDirector ? "بانتظار تأكيدك لإلغاء الاعتماد (المدير التنفيذي)" : "بانتظار تأكيد المدير التنفيذي لإلغاء الاعتماد"}
                                        </span>
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                ) : isPendingMyAction ? (
                                  <TooltipProvider>
                                    <Tooltip delayDuration={50}>
                                      <TooltipTrigger asChild>
                                        <div className="relative inline-flex items-center justify-center shrink-0 cursor-pointer">
                                          <div className="relative flex items-center justify-center w-6 h-6 rounded-full bg-gradient-to-tr from-[#1a5f4a] via-emerald-600 to-teal-500 text-white shadow-sm border border-emerald-400/40 transition-transform duration-200 hover:scale-110">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60"></span>
                                            <Clock className="w-3.5 h-3.5 text-amber-200 animate-spin relative z-10" style={{ animationDuration: '4s' }} />
                                          </div>
                                        </div>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" className="bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-xl border border-slate-700/60 flex items-center gap-1.5 z-50">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
                                        <span>
                                          {order.status === "pending_executive" 
                                            ? (isExecutiveDirector ? "بانتظار اعتمادك (المدير التنفيذي)" : "بانتظار اعتماد المدير التنفيذي") 
                                            : (isSolayani ? "بانتظار اعتمادك (الإدارة المالية)" : "بانتظار الاعتماد المالي")}
                                        </span>
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                ) : null}
                                <span>{order.orderNumber}</span>
                                {(order.executiveNotes || (order.notesCount ?? 0) > 0) && (
                                  <span
                                    onClick={() => handleOpenNotesDialog(order)}
                                    className={`inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 cursor-pointer transition-colors ${
                                      order.lastNoteSide === "finance" || order.executiveNotesReply 
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25" 
                                        : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25"
                                    }`}
                                  >
                                    {order.lastNoteSide === "finance" || order.executiveNotesReply ? (
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <MessageSquare className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                    )}
                                    <span>
                                      {order.lastNoteSide === "finance" || order.executiveNotesReply
                                        ? `تم الرد عدد الملاحظات ${order.notesCount || 1}`
                                        : (order.notesCount ?? 0) > 1
                                          ? `ملاحظات (${order.notesCount})`
                                          : "ملاحظات"}
                                    </span>
                                  </span>
                                )}
                                {order.isException && (
                                  <TooltipProvider>
                                    <Tooltip delayDuration={100}>
                                      <TooltipTrigger asChild>
                                        <span className="inline-flex items-center justify-center p-0.5 rounded bg-amber-100/80 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400 shrink-0 cursor-help">
                                          <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" className="bg-amber-900 text-amber-50 text-[11px] font-medium px-2.5 py-1 rounded-md shadow-lg border border-amber-700 z-50">
                                        تم اعتماد المرحلة الأولى باستثناء اعتماد مُعد الأمر
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="py-2.5 px-3 text-xs text-right whitespace-nowrap">
                              {order.isDirect || !order.requestNumber ? (
                                <Badge variant="outline" className="font-sans bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/30 dark:text-purple-300 dark:border-purple-800 font-bold text-[11px] px-2.5 py-0.5">
                                  مخصص
                                </Badge>
                              ) : (
                                <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{order.requestNumber}</span>
                              )}
                            </TableCell>
                            <TableCell className="py-2.5 px-3 max-w-[220px] text-right text-xs">
                              <TooltipProvider delayDuration={150}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="block truncate font-medium text-slate-800 dark:text-slate-200 cursor-default">
                                      {(order.requestTitle || order.requestDescription || (order.isDirect || !order.requestNumber ? "أمر صرف مخصص" : "-")).trim()}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-xl border border-slate-700/60 max-w-sm text-right z-50">
                                    {(order.requestTitle || order.requestDescription || (order.isDirect || !order.requestNumber ? "أمر صرف مخصص" : "-")).trim()}
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableCell>
                            <TableCell className="py-2.5 px-3 max-w-[180px] text-right text-xs">
                              {order.projectName ? (
                                <TooltipProvider delayDuration={150}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span className="block truncate cursor-default">
                                        {order.projectName}
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-xl border border-slate-700/60 max-w-xs text-right z-50">
                                      {order.projectName}
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              ) : (
                                "-"
                              )}
                            </TableCell>
                            <TableCell className="py-2.5 px-3 max-w-[180px] text-right text-xs font-semibold text-slate-800 dark:text-slate-200">
                              <TooltipProvider delayDuration={150}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="block truncate cursor-default">
                                      {order.beneficiaryName}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="bg-slate-900 text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-xl border border-slate-700/60 max-w-xs text-right z-50">
                                    {order.beneficiaryName}
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableCell>
                            <TableCell className="py-2.5 px-3 whitespace-nowrap text-right font-semibold text-xs">
                              <span className="inline-flex items-center gap-1">
                                {Number(order.amount).toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5" />
                              </span>
                            </TableCell>
                            <TableCell className="py-2.5 px-3 text-right text-xs">{PAYMENT_METHOD_MAP[order.paymentMethod || "bank_transfer"]}</TableCell>
                            <TableCell className="py-2.5 px-3 text-right">
                              <div className="flex flex-col gap-1 items-start">
                                <Badge variant={STATUS_MAP[order.status || "draft"]?.variant} className={`whitespace-nowrap ${STATUS_MAP[order.status || "draft"]?.className}`}>
                                  {STATUS_MAP[order.status || "draft"]?.label}
                                </Badge>
                                {order.cancellationRequested && (
                                  <Badge variant="outline" className="border-rose-500 text-rose-700 bg-rose-50 dark:bg-rose-950/30 dark:text-rose-400 text-[10px] whitespace-nowrap flex items-center gap-1 font-semibold">
                                    <RotateCcw className="w-2.5 h-2.5 text-rose-600 dark:text-rose-400 animate-pulse" />
                                    <span>بانتظار تأكيد الإلغاء</span>
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="py-2.5 px-3 whitespace-nowrap text-right text-xs text-muted-foreground">
                              {order.createdAt ? new Date(order.createdAt).toLocaleDateString("ar-SA") : "-"}
                            </TableCell>
                            {canPerformAnyAction && (
                              <TableCell className="py-2.5 px-3 text-center">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full hover:bg-muted shrink-0">
                                    <MoreVertical className="h-4 w-4 text-muted-foreground" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" className="w-56 text-right font-medium">
                                  {(() => {
                                    const isStage1Pending = order.status === "pending" || order.status === "draft" || order.status === "edited";
                                    const isStage2Pending = order.status === "pending_executive";
                                    const canApproveStage1 = isStage1Pending && isSolayani;
                                    const canApproveStage2 = isStage2Pending && user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa";
                                    const canShowExceptionOption = isStage1Pending && canExceptionApproveOrder && !isSolayani;
                                    const canReject = (isStage1Pending && isSolayani) || (isStage2Pending && user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa");

                                    return (
                                      <>
                                        {(canApproveStage1 || canApproveStage2) && (
                                          <DropdownMenuItem
                                            onClick={() => {
                                              setSelectedOrder(order);
                                              setShowApproveDialog(true);
                                            }}
                                            className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-green-600 focus:text-green-600 focus:bg-green-50 dark:focus:bg-green-950/30 font-bold"
                                          >
                                            <CheckCircle className="h-4 w-4 text-green-600" />
                                            <span>اعتماد أمر الصرف</span>
                                          </DropdownMenuItem>
                                        )}

                                        {canShowExceptionOption && (
                                          <DropdownMenuItem
                                            onClick={() => {
                                              setSelectedOrder(order);
                                              setExceptionNotes("");
                                              setShowExceptionDialog(true);
                                            }}
                                            className="flex items-center gap-2 cursor-pointer text-amber-700 dark:text-amber-400 hover:text-amber-800 focus:text-amber-800 focus:bg-amber-50 dark:focus:bg-amber-950/40 font-bold"
                                          >
                                            <ShieldAlert className="h-4 w-4 text-amber-600" />
                                            <span>استثناء الاعتماد</span>
                                          </DropdownMenuItem>
                                        )}

                                        {canReject && (
                                          <DropdownMenuItem
                                            onClick={() => {
                                              setSelectedOrder(order);
                                              setShowRejectDialog(true);
                                            }}
                                            className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-red-600 focus:text-red-600 focus:bg-red-50 dark:focus:bg-red-950/30 font-bold"
                                          >
                                            <XCircle className="h-4 w-4 text-red-600" />
                                            <span>رفض أمر الصرف</span>
                                          </DropdownMenuItem>
                                        )}

                                        {(order.executiveNotes || (order.notesCount ?? 0) > 0) && (
                                          <DropdownMenuItem
                                            onClick={() => handleOpenNotesDialog(order)}
                                            className="flex items-center gap-2 cursor-pointer text-amber-800 dark:text-amber-300 hover:text-amber-900 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-semibold"
                                          >
                                            <MessageSquare className="h-4 w-4 text-amber-600" />
                                            <span>
                                              {order.lastNoteSide === "finance" || order.executiveNotesReply
                                                ? `تم الرد عدد الملاحظات ${order.notesCount || 1}`
                                                : (order.notesCount ?? 0) > 1
                                                  ? `ملاحظات (${order.notesCount})`
                                                  : "ملاحظات"}
                                            </span>
                                          </DropdownMenuItem>
                                        )}

                                        {order.isException && (
                                          <DropdownMenuItem
                                            onClick={() => {
                                              setSelectedOrder(order);
                                              setShowViewExceptionDialog(true);
                                            }}
                                            className="flex items-center gap-2 cursor-pointer text-amber-800 dark:text-amber-300 hover:text-amber-900 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-semibold"
                                          >
                                            <Info className="h-4 w-4 text-amber-600" />
                                            <span>عرض مبررات استثناء الاعتماد</span>
                                          </DropdownMenuItem>
                                        )}

                                        {order.status === "rejected" && order.rejectionReason && (
                                          <DropdownMenuItem
                                            onClick={() => {
                                              setSelectedOrder(order);
                                              setShowDetailsDialog(true);
                                            }}
                                            className="flex items-center gap-2 cursor-pointer text-rose-600 hover:text-rose-700 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30 font-bold"
                                          >
                                            <AlertCircle className="h-4 w-4 text-rose-500" />
                                            <span>عرض سبب الرفض</span>
                                          </DropdownMenuItem>
                                        )}


                                       {canRemind && order.status === "approved" && (
                                         <DropdownMenuItem
                                           onClick={() => {
                                             const defMsg = `نود تذكيركم بوجود أمر صرف رقم "${order.orderNumber}" بمبلغ ${Number(order.amount || 0).toLocaleString("ar-SA")} ريال بانتظار اعتمادكم الكريم.`;
                                             setReminderModal({
                                                open: true,
                                                order,
                                                isCustomizing: false,
                                                customMessage: defMsg,
                                                channels: {
                                                  inApp: true,
                                                  email: true,
                                                  sms: false,
                                                },
                                              });
                                           }}
                                           className="flex items-center gap-2 cursor-pointer text-amber-700 dark:text-amber-400 hover:text-amber-800 focus:text-amber-800 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-semibold"
                                         >
                                           <Bell className="h-4 w-4 text-amber-600" />
                                           <span>تذكير الاعتماد</span>
                                         </DropdownMenuItem>
                                       )}

                                        {/* خيار إلغاء الاعتماد لأوامر الصرف المنفذة */}
                                        {order.status === "executed" && (
                                          <>
                                            {order.cancellationRequested ? (
                                              isExecutiveDirectorStrict ? (
                                                <DropdownMenuItem
                                                  onClick={() => {
                                                    setSelectedOrder(order);
                                                    setShowConfirmCancelDialog(true);
                                                  }}
                                                  className="flex items-center gap-2 cursor-pointer text-amber-700 dark:text-amber-400 hover:text-amber-800 focus:text-amber-800 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-bold"
                                                >
                                                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                                                  <span>تأكيد / رفض إلغاء الاعتماد</span>
                                                </DropdownMenuItem>
                                              ) : (
                                                <DropdownMenuItem
                                                  disabled
                                                  className="flex items-center gap-2 text-rose-600/80 dark:text-rose-400/80 font-medium cursor-not-allowed"
                                                >
                                                  <RotateCcw className="h-4 w-4 text-rose-500 animate-spin" style={{ animationDuration: '6s' }} />
                                                  <span>بانتظار تأكيد المدير التنفيذي</span>
                                                </DropdownMenuItem>
                                              )
                                            ) : (
                                              canCancelExecuted && (
                                                <DropdownMenuItem
                                                  onClick={() => {
                                                    setSelectedOrder(order);
                                                    setCancelType("both");
                                                    setCancelReason("");
                                                    setShowCancelExecutedDialog(true);
                                                  }}
                                                  className="flex items-center gap-2 cursor-pointer text-rose-600 hover:text-rose-700 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30 font-bold"
                                                >
                                                  <RotateCcw className="h-4 w-4 text-rose-600" />
                                                  <span>إلغاء الاعتماد</span>
                                                </DropdownMenuItem>
                                              )
                                            )}
                                          </>
                                        )}

                                        <DropdownMenuItem
                                          onClick={() => {
                                            navigate(`/disbursement-orders/${order.id}/print`);
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900 focus:bg-muted/50 font-semibold"
                                        >
                                          <Printer className="h-4 w-4 text-emerald-600" />
                                          <span>عرض تقرير أمر الصرف</span>
                                        </DropdownMenuItem>

                                        {canViewDetails && (
                                          <DropdownMenuItem
                                            onClick={() => {
                                              setSelectedOrder(order);
                                              setShowDetailsDialog(true);
                                            }}
                                            className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900 focus:bg-muted/50 font-semibold"
                                          >
                                            <Eye className="h-4 w-4 text-blue-500" />
                                            <span>عرض التفاصيل</span>
                                          </DropdownMenuItem>
                                        )}
                                      </>
                                    );
                                  })()}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                            )}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                {/* Modernized Mobile & iPad View Cards Grid */}
                <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 p-3 sm:p-4 bg-muted/15" dir="rtl">
                  {filteredOrders?.map((order) => {
                    const isCancellationPending = order.status === "executed" && !!order.cancellationRequested;
                    const isCancellationPendingMyAction = isCancellationPending && isExecutiveDirectorStrict;
                    const isPendingMyAction = 
                      ((order.status === "pending" || order.status === "edited" || order.status === "draft") && (isSolayani || (!isEmbedded && isSuperAdmin))) ||
                      (!isEmbedded && order.status === "pending_executive" && (isExecutiveDirector || isSuperAdmin));

                    return (
                      <Card 
                        key={order.id} 
                        className={`border shadow-sm overflow-hidden bg-background hover:shadow-md transition-all rounded-xl py-0 gap-0 ${
                          isCancellationPending
                            ? "bg-rose-100/75 dark:bg-rose-950/60 border-2 border-rose-600 dark:border-rose-400 shadow-md"
                            : isPendingMyAction
                              ? "bg-emerald-100/75 dark:bg-emerald-950/60 border-2 border-emerald-700 dark:border-emerald-400 shadow-md"
                              : "border-border/80"
                        }`}
                      >
                        <div className="p-3.5 sm:p-4 space-y-3.5">
                          {/* Card Header */}
                          <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-3">
                            <div className="flex items-center gap-1.5">
                              {isCancellationPendingMyAction ? (
                                <TooltipProvider>
                                  <Tooltip delayDuration={50}>
                                    <TooltipTrigger asChild>
                                      <div className="relative inline-flex items-center justify-center shrink-0 cursor-pointer">
                                        <div className="relative flex items-center justify-center w-6 h-6 rounded-full bg-gradient-to-tr from-rose-700 via-rose-600 to-red-500 text-white shadow-sm border border-rose-400/40">
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-60"></span>
                                          <RotateCcw className="w-3.5 h-3.5 text-rose-100 animate-spin relative z-10" style={{ animationDuration: '4s' }} />
                                        </div>
                                      </div>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-xl border border-slate-700/60 flex items-center gap-1.5 z-50">
                                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse"></span>
                                      <span>
                                        {isExecutiveDirector ? "بانتظار تأكيدك لإلغاء الاعتماد (المدير التنفيذي)" : "بانتظار تأكيد المدير التنفيذي لإلغاء الاعتماد"}
                                      </span>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              ) : isPendingMyAction ? (
                                <TooltipProvider>
                                  <Tooltip delayDuration={50}>
                                    <TooltipTrigger asChild>
                                      <div className="relative inline-flex items-center justify-center shrink-0 cursor-pointer">
                                        <div className="relative flex items-center justify-center w-6 h-6 rounded-full bg-gradient-to-tr from-[#1a5f4a] via-emerald-600 to-teal-500 text-white shadow-sm border border-emerald-400/40">
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60"></span>
                                          <Clock className="w-3.5 h-3.5 text-amber-200 animate-spin relative z-10" style={{ animationDuration: '4s' }} />
                                        </div>
                                      </div>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="bg-slate-900 text-white text-[11px] font-bold px-2.5 py-1 rounded-md shadow-xl border border-slate-700/60 flex items-center gap-1.5 z-50">
                                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
                                      <span>
                                        {order.status === "pending_executive" 
                                          ? (isExecutiveDirector ? "بانتظار اعتمادك (المدير التنفيذي)" : "بانتظار اعتماد المدير التنفيذي") 
                                          : (isSolayani ? "بانتظار اعتمادك (الإدارة المالية)" : "بانتظار الاعتماد المالي")}
                                      </span>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              ) : null}
                              <span className="font-mono text-xs font-bold text-amber-700 bg-amber-50 dark:bg-amber-950/20 px-2.5 py-1 rounded-md">
                                {order.orderNumber}
                              </span>
                            {order.isException && (
                              <TooltipProvider>
                                <Tooltip delayDuration={100}>
                                  <TooltipTrigger asChild>
                                    <span className="inline-flex items-center justify-center p-0.5 rounded bg-amber-100/80 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400 shrink-0 cursor-help">
                                      <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="bg-amber-900 text-amber-50 text-[11px] font-medium px-2.5 py-1 rounded-md shadow-lg border border-amber-700 z-50">
                                    تم اعتماد المرحلة الأولى باستثناء اعتماد مُعد الأمر
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge variant={STATUS_MAP[order.status || "draft"]?.variant} className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold ${STATUS_MAP[order.status || "draft"]?.className}`}>
                              {STATUS_MAP[order.status || "draft"]?.label}
                            </Badge>
                            {order.cancellationRequested && (
                              <Badge variant="outline" className="border-rose-500 text-rose-700 bg-rose-50 dark:bg-rose-950/30 dark:text-rose-400 text-[10px] px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                                <RotateCcw className="w-2.5 h-2.5 text-rose-600 dark:text-rose-400 animate-pulse" />
                                <span>بانتظار تأكيد الإلغاء</span>
                              </Badge>
                            )}
                          </div>
                        </div>

                        {/* Card Body */}
                        <div className="space-y-3">
                          <div className="flex items-center justify-between text-xs bg-slate-50/80 dark:bg-slate-900/40 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                            <span className="text-muted-foreground font-medium text-[11px]">رقم طلب الصرف المرتبط:</span>
                            {order.isDirect || !order.requestNumber ? (
                              <Badge variant="outline" className="font-sans bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/30 dark:text-purple-300 dark:border-purple-800 font-bold text-[10px] px-2 py-0.5">
                                مخصص
                              </Badge>
                            ) : (
                              <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{order.requestNumber}</span>
                            )}
                          </div>

                          <div>
                            <p className="text-[10px] text-muted-foreground mb-0.5 font-medium">المستفيد</p>
                            <h4 className="font-bold text-sm text-foreground leading-tight">{order.beneficiaryName}</h4>
                          </div>

                          <div className="flex items-start gap-2 bg-muted/30 p-2 rounded-lg">
                            <span className="w-1.5 h-1.5 bg-blue-500 rounded-full mt-1.5 shrink-0" />
                            <div className="min-w-0 text-right">
                              <p className="text-[9px] text-muted-foreground font-medium">العنوان</p>
                              <p className="text-xs text-foreground font-semibold truncate">
                                {(order.requestTitle || order.requestDescription || (order.isDirect || !order.requestNumber ? "أمر صرف مخصص" : "—")).trim()}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-start gap-2 bg-muted/30 p-2 rounded-lg">
                            <span className="w-1.5 h-1.5 bg-amber-500 rounded-full mt-1.5 shrink-0" />
                            <div className="min-w-0 text-right">
                              <p className="text-[9px] text-muted-foreground font-medium">المشروع</p>
                              <p className="text-xs text-foreground font-semibold truncate">{order.projectName || "—"}</p>
                            </div>
                          </div>

                          {(order.executiveNotes || (order.notesCount ?? 0) > 0) && (
                            <div 
                              onClick={() => handleOpenNotesDialog(order)}
                              className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 cursor-pointer transition-colors ${
                                order.lastNoteSide === "finance" || order.executiveNotesReply 
                                  ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-300" 
                                  : "bg-amber-500/10 border-amber-500/20 text-amber-800 dark:text-amber-300"
                              }`}
                            >
                              {order.lastNoteSide === "finance" || order.executiveNotesReply ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              ) : (
                                <MessageSquare className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                              )}
                              <div className="min-w-0 text-right space-y-0.5 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold block text-[10px]">ملاحظات:</span>
                                  {(order.lastNoteSide === "finance" || order.executiveNotesReply) && (
                                    <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0.2 rounded">
                                      تم الرد عدد الملاحظات {order.notesCount || 1}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs line-clamp-2 leading-relaxed text-foreground">{order.executiveNotes || "عرض سجل الملاحظات والردود"}</p>
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-3 text-right">
                            <div className="bg-emerald-50/20 dark:bg-emerald-950/10 border border-emerald-100/50 dark:border-emerald-900/30 p-2 rounded-lg min-w-0">
                              <p className="text-[9px] text-emerald-800 dark:text-emerald-400 font-semibold mb-0.5">المبلغ</p>
                              <div className="text-xs sm:text-sm font-semibold text-emerald-600 dark:text-emerald-400 flex flex-wrap items-center gap-1 tabular-nums break-all">
                                <span>{Number(order.amount).toLocaleString()}</span>
                                <SaudiRiyal className="w-3.5 h-3.5 shrink-0" />
                              </div>
                            </div>
                            <div className="bg-muted/40 p-2 rounded-lg min-w-0">
                              <p className="text-[9px] text-muted-foreground font-medium mb-0.5">طريقة الدفع</p>
                              <p className="text-xs font-semibold text-foreground truncate">{PAYMENT_METHOD_MAP[order.paymentMethod || "bank_transfer"]}</p>
                            </div>
                          </div>
                        </div>

                        {/* Card Actions Footer */}
                        <div className="flex items-center justify-between pt-3 border-t border-border/50">
                          <span className="text-[10px] text-muted-foreground font-medium">
                            {order.createdAt ? new Date(order.createdAt).toLocaleDateString("ar-SA") : "—"}
                          </span>
                          
                          {canPerformAnyAction && (
                            <div className="flex gap-1.5">
                              <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="h-8 w-8 p-0 hover:bg-muted rounded-full">
                                  <MoreVertical className="h-3.5 w-3.5 text-muted-foreground" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="start" className="w-56 text-right font-medium">
                                {(() => {
                                  const isStage1Pending = order.status === "pending" || order.status === "draft" || order.status === "edited";
                                  const isStage2Pending = order.status === "pending_executive";
                                  const canApproveStage1 = isStage1Pending && isSolayani;
                                  const canApproveStage2 = isStage2Pending && user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa";
                                  const canShowExceptionOption = isStage1Pending && canExceptionApproveOrder && !isSolayani;
                                  const canReject = (isStage1Pending && isSolayani) || (isStage2Pending && user?.email?.toLowerCase().trim() === "ceo@manarah.org.sa");

                                  return (
                                    <>
                                      {(canApproveStage1 || canApproveStage2) && (
                                        <DropdownMenuItem
                                          onClick={() => {
                                            setSelectedOrder(order);
                                            setShowApproveDialog(true);
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-green-600 focus:text-green-600 focus:bg-green-50 dark:focus:bg-green-950/30 font-bold"
                                        >
                                          <CheckCircle className="h-4 w-4 text-green-600" />
                                          <span>اعتماد أمر الصرف</span>
                                        </DropdownMenuItem>
                                      )}

                                      {canShowExceptionOption && (
                                        <DropdownMenuItem
                                          onClick={() => {
                                            setSelectedOrder(order);
                                            setExceptionNotes("");
                                            setShowExceptionDialog(true);
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-amber-700 dark:text-amber-400 hover:text-amber-800 focus:text-amber-800 focus:bg-amber-50 dark:focus:bg-amber-950/40 font-bold"
                                        >
                                          <ShieldAlert className="h-4 w-4 text-amber-600" />
                                          <span>استثناء الاعتماد</span>
                                        </DropdownMenuItem>
                                      )}

                                      {canReject && (
                                        <DropdownMenuItem
                                          onClick={() => {
                                            setSelectedOrder(order);
                                            setShowRejectDialog(true);
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-red-600 focus:text-red-600 focus:bg-red-50 dark:focus:bg-red-950/30 font-bold"
                                        >
                                          <XCircle className="h-4 w-4 text-red-600" />
                                          <span>رفض أمر الصرف</span>
                                        </DropdownMenuItem>
                                      )}

                                      {order.isException && (
                                        <DropdownMenuItem
                                          onClick={() => {
                                            setSelectedOrder(order);
                                            setShowViewExceptionDialog(true);
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-amber-800 dark:text-amber-300 hover:text-amber-900 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-semibold"
                                        >
                                          <Info className="h-4 w-4 text-amber-600" />
                                          <span>عرض مبررات استثناء الاعتماد</span>
                                        </DropdownMenuItem>
                                      )}


                                      {canRemind && order.status === "approved" && (
                                        <DropdownMenuItem
                                          onClick={() => {
                                            const defMsg = `نود تذكيركم بوجود أمر صرف رقم "${order.orderNumber}" بمبلغ ${Number(order.amount || 0).toLocaleString("ar-SA")} ريال بانتظار اعتمادكم الكريم.`;
                                            setReminderModal({
                                              open: true,
                                              order,
                                              isCustomizing: false,
                                              customMessage: defMsg,
                                              channels: {
                                                inApp: true,
                                                email: true,
                                                sms: false,
                                              },
                                            });
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-amber-700 dark:text-amber-400 hover:text-amber-800 focus:text-amber-800 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-semibold"
                                        >
                                          <Bell className="h-4 w-4 text-amber-600" />
                                          <span>تذكير الاعتماد</span>
                                        </DropdownMenuItem>
                                      )}

                                      {/* خيار إلغاء الاعتماد لأوامر الصرف المنفذة */}
                                      {order.status === "executed" && (
                                        <>
                                          {order.cancellationRequested ? (
                                            isExecutiveDirectorStrict ? (
                                              <DropdownMenuItem
                                                onClick={() => {
                                                  setSelectedOrder(order);
                                                  setShowConfirmCancelDialog(true);
                                                }}
                                                className="flex items-center gap-2 cursor-pointer text-amber-700 dark:text-amber-400 hover:text-amber-800 focus:text-amber-800 focus:bg-amber-50 dark:focus:bg-amber-950/30 font-bold"
                                              >
                                                <AlertTriangle className="h-4 w-4 text-amber-600" />
                                                <span>تأكيد / رفض إلغاء الاعتماد</span>
                                              </DropdownMenuItem>
                                            ) : (
                                              <DropdownMenuItem
                                                disabled
                                                className="flex items-center gap-2 text-rose-600/80 dark:text-rose-400/80 font-medium cursor-not-allowed"
                                              >
                                                <RotateCcw className="h-4 w-4 text-rose-500 animate-spin" style={{ animationDuration: '6s' }} />
                                                <span>بانتظار تأكيد المدير التنفيذي</span>
                                              </DropdownMenuItem>
                                            )
                                          ) : (
                                            canCancelExecuted && (
                                              <DropdownMenuItem
                                                onClick={() => {
                                                  setSelectedOrder(order);
                                                  setCancelType("both");
                                                  setCancelReason("");
                                                  setShowCancelExecutedDialog(true);
                                                }}
                                                className="flex items-center gap-2 cursor-pointer text-rose-600 hover:text-rose-700 focus:text-rose-700 focus:bg-rose-50 dark:focus:bg-rose-950/30 font-bold"
                                              >
                                                <RotateCcw className="h-4 w-4 text-rose-600" />
                                                <span>إلغاء الاعتماد</span>
                                              </DropdownMenuItem>
                                            )
                                          )}
                                        </>
                                      )}

                                      <DropdownMenuItem
                                        onClick={() => {
                                          navigate(`/disbursement-orders/${order.id}/print`);
                                        }}
                                        className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900 focus:bg-muted/50 font-semibold"
                                      >
                                        <Printer className="h-4 w-4 text-emerald-600" />
                                        <span>عرض تقرير أمر الصرف</span>
                                      </DropdownMenuItem>

                                      {canViewDetails && (
                                        <DropdownMenuItem
                                          onClick={() => {
                                            setSelectedOrder(order);
                                            setShowDetailsDialog(true);
                                          }}
                                          className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900 focus:bg-muted/50 font-semibold"
                                        >
                                          <Eye className="h-4 w-4 text-blue-500" />
                                          <span>عرض التفاصيل</span>
                                        </DropdownMenuItem>
                                      )}
                                    </>
                                  );
                                })()}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                          )}
                        </div>
                      </div>
                    </Card>
                    );
                  })}
                </div>

                {/* تذييل الصفحة مع الترقيم المحسن وخادم البحث */}
                <EnhancedPagination
                  page={page}
                  totalPages={totalPages}
                  onPageChange={(newPage) => {
                    setPage(newPage);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  totalItems={total}
                  itemsPerPage={limit}
                  itemName="أمر صرف"
                  itemNamePlural="أوامر صرف"
                  className="bg-muted/10 border-t max-sm:px-2 max-sm:[&_button]:px-2 pointer-coarse:[&_button]:min-h-11"
                />
              </Card>
            )}
          </CardContent>
        </Card>

        {/* نافذة اعتماد أمر الصرف */}
        <Dialog open={showApproveDialog} onOpenChange={setShowApproveDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6">
            <DialogHeader className="text-right">
              <DialogTitle>اعتماد أمر الصرف</DialogTitle>
              <DialogDescription>
                هل أنت متأكد من اعتماد أمر الصرف رقم {selectedOrder?.orderNumber}؟
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 text-right" dir="rtl">
              <div className="bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 p-3.5 sm:p-4 rounded-xl space-y-3 shadow-inner">
                <div className="flex justify-between items-center gap-2 border-b border-emerald-100/30 pb-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">المستفيد:</span>
                  <span className="text-sm font-bold text-foreground break-words text-left">{selectedOrder?.beneficiaryName}</span>
                </div>
                <div className="flex justify-between items-center gap-2 border-b border-emerald-100/30 pb-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">المبلغ الذي سوف يصرف:</span>
                  <span className="text-base font-black text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                    {Number(selectedOrder?.amount || 0).toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" />
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2 border-b border-emerald-100/30 pb-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">اسم البنك:</span>
                  <span className="text-sm font-bold text-foreground">{selectedOrder?.beneficiaryBank || "—"}</span>
                </div>
                <div className="flex flex-col gap-1 items-start justify-start pt-1">
                  <span className="text-xs text-muted-foreground font-semibold">رقم الآيبان (IBAN):</span>
                  <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300 bg-background px-2.5 py-1.5 rounded border border-border/80 w-full mt-1 text-left select-all break-all" dir="ltr">
                    {selectedOrder?.beneficiaryIban || "—"}
                  </span>
                </div>
              </div>
              <div className="space-y-2">
                <Label>ملاحظات (اختياري)</Label>
                <Textarea
                  value={approvalNotes}
                  onChange={(e) => setApprovalNotes(e.target.value)}
                  placeholder="أدخل ملاحظاتك..."
                  className="max-md:text-base"
                />
              </div>
            </div>
            <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
              <Button variant="outline" className="w-full sm:w-auto min-h-10 max-lg:min-h-11" onClick={() => setShowApproveDialog(false)}>
                إلغاء
              </Button>
              <Button
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
                onClick={() => {
                  if (selectedOrder) {
                    approveOrderMutation.mutate({
                      id: selectedOrder.id,
                      notes: approvalNotes,
                    });
                  }
                }}
                disabled={approveOrderMutation.isPending}
              >
                {approveOrderMutation.isPending ? "جاري الاعتماد..." : "اعتماد"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة رفض أمر الصرف */}
        <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6">
            <DialogHeader className="text-right">
              <DialogTitle>رفض أمر الصرف</DialogTitle>
              <DialogDescription>
                يرجى إدخال سبب رفض أمر الصرف رقم {selectedOrder?.orderNumber}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>سبب الرفض *</Label>
                <Textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="أدخل سبب الرفض..."
                  required
                  className="max-md:text-base"
                />
              </div>
            </div>
            <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
              <Button variant="outline" className="w-full sm:w-auto min-h-10 max-lg:min-h-11" onClick={() => setShowRejectDialog(false)}>
                إلغاء
              </Button>
              <Button
                variant="destructive"
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
                onClick={() => {
                  if (selectedOrder && rejectionReason) {
                    rejectOrderMutation.mutate({
                      id: selectedOrder.id,
                      reason: rejectionReason,
                    });
                  }
                }}
                disabled={!rejectionReason || rejectOrderMutation.isPending}
              >
                {rejectOrderMutation.isPending ? "جاري الرفض..." : "رفض"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة تنفيذ أمر الصرف */}
        <Dialog open={showExecuteDialog} onOpenChange={setShowExecuteDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6">
            <DialogHeader className="text-right">
              <DialogTitle>تنفيذ أمر الصرف</DialogTitle>
              <DialogDescription>
                تأكيد تنفيذ أمر الصرف رقم {selectedOrder?.orderNumber}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="bg-muted p-3.5 sm:p-4 rounded-lg space-y-1 text-sm">
                <p className="break-words"><strong>المستفيد:</strong> {selectedOrder?.beneficiaryName}</p>
                <p className="flex items-center gap-1"><strong>المبلغ:</strong> {Number(selectedOrder?.amount || 0).toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" /></p>
                <p><strong>طريقة الدفع:</strong> {PAYMENT_METHOD_MAP[selectedOrder?.paymentMethod || "bank_transfer"]}</p>
              </div>
              <div className="space-y-2">
                <Label>رقم العملية / المرجع (اختياري)</Label>
                <Input
                  value={transactionReference}
                  onChange={(e) => setTransactionReference(e.target.value)}
                  placeholder="أدخل رقم العملية البنكية..."
                  className="max-md:text-base h-10 max-lg:min-h-11"
                />
              </div>
            </div>
            <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
              <Button variant="outline" className="w-full sm:w-auto min-h-10 max-lg:min-h-11" onClick={() => setShowExecuteDialog(false)}>
                إلغاء
              </Button>
              <Button
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
                onClick={() => {
                  if (selectedOrder) {
                    executeOrderMutation.mutate({
                      id: selectedOrder.id,
                      transactionReference: transactionReference || undefined,
                    });
                  }
                }}
                disabled={executeOrderMutation.isPending}
              >
                {executeOrderMutation.isPending ? "جاري التنفيذ..." : "تنفيذ الصرف"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة تفاصيل أمر الصرف */}
        <Dialog open={showDetailsDialog} onOpenChange={setShowDetailsDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[500px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6">
            <DialogHeader className="text-right">
              <DialogTitle className="flex items-center gap-2 text-[#1a5f4a]">
                <FileText className="h-5 w-5 text-[#1a5f4a] shrink-0" />
                <span>تفاصيل أمر الصرف</span>
              </DialogTitle>
              <DialogDescription className="text-right">
                تفاصيل البيانات المالية والمعلومات البنكية للمورد الخاصة بأمر الصرف رقم {selectedOrder?.orderNumber}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-right py-2" dir="rtl">
              {/* قسم المبلغ */}
              <div className="bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100/30 dark:border-emerald-900/30 p-3.5 sm:p-4 rounded-xl flex flex-col items-center justify-center text-center space-y-1 shadow-sm">
                <span className="text-xs text-muted-foreground font-semibold">المبلغ المستحق للصرف</span>
                <span className="text-xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 flex flex-wrap items-center justify-center gap-1.5 tabular-nums break-all sm:break-normal">
                  <span>{Number(selectedOrder?.amount || 0).toLocaleString()}</span>
                  <SaudiRiyal className="w-4 h-4 sm:w-5 sm:h-5 inline shrink-0" />
                </span>
              </div>

              {/* قسم تفاصيل المورد والبنك */}
              <div className="border border-border/80 rounded-xl overflow-hidden divide-y divide-border/60">
                <div className="p-3 flex justify-between items-start gap-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">العنوان:</span>
                  <span className="text-sm font-bold text-foreground text-left break-words min-w-0">
                    {selectedOrder?.requestTitle || selectedOrder?.requestDescription || (selectedOrder?.isDirect || !selectedOrder?.requestNumber ? "أمر صرف مخصص" : "—")}
                  </span>
                </div>
                {selectedOrder?.projectName && (
                  <div className="p-3 flex justify-between items-start gap-2">
                    <span className="text-xs text-muted-foreground font-semibold shrink-0">المشروع:</span>
                    <span className="text-sm font-bold text-foreground text-left break-words min-w-0">{selectedOrder.projectName}</span>
                  </div>
                )}
                <div className="p-3 flex justify-between items-start gap-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">اسم المستفيد (المورد):</span>
                  <span className="text-sm font-bold text-foreground text-left break-words min-w-0">{selectedOrder?.beneficiaryName || "—"}</span>
                </div>
                <div className="p-3 flex justify-between items-center gap-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">اسم البنك:</span>
                  <span className="text-sm font-bold text-foreground">{selectedOrder?.beneficiaryBank || "—"}</span>
                </div>
                <div className="p-3 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 sm:gap-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">رقم الآيبان (IBAN):</span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-foreground select-all text-left break-all" dir="ltr">
                    {selectedOrder?.beneficiaryIban || "—"}
                  </span>
                </div>
                {selectedOrder?.beneficiaryAccountName && (
                  <div className="p-3 flex justify-between items-start gap-2">
                    <span className="text-xs text-muted-foreground font-semibold shrink-0">اسم صاحب الحساب:</span>
                    <span className="text-sm font-bold text-foreground text-left break-words min-w-0">{selectedOrder.beneficiaryAccountName}</span>
                  </div>
                )}
                <div className="p-3 flex justify-between items-center gap-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">طريقة الدفع:</span>
                  <span className="text-sm font-semibold text-foreground">
                    {PAYMENT_METHOD_MAP[selectedOrder?.paymentMethod || "bank_transfer"] || "—"}
                  </span>
                </div>
                <div className="p-3 flex justify-between items-center gap-2">
                  <span className="text-xs text-muted-foreground font-semibold shrink-0">حالة أمر الصرف:</span>
                  <Badge variant={STATUS_MAP[selectedOrder?.status || "draft"]?.variant} className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold ${STATUS_MAP[selectedOrder?.status || "draft"]?.className}`}>
                    {STATUS_MAP[selectedOrder?.status || "draft"]?.label}
                  </Badge>
                </div>
              </div>

              {selectedOrder?.status === "rejected" && selectedOrder?.rejectionReason && (
                <div className="p-3.5 bg-rose-50/80 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900 rounded-xl space-y-1 text-xs text-rose-900 dark:text-rose-200">
                  <span className="font-bold block text-rose-800 dark:text-rose-300">سبب الرفض / الإلغاء:</span>
                  <p className="whitespace-pre-wrap leading-relaxed text-rose-950 dark:text-rose-100">{selectedOrder.rejectionReason}</p>
                </div>
              )}

              {selectedOrder?.status === "executed" && <BoqOrderSettlement key={selectedOrder.id} orderId={selectedOrder.id} />}

              {(() => {
                const parsedAttachments = (() => {
                  if (!selectedOrder?.attachmentsJson) return [];
                  try {
                    return JSON.parse(selectedOrder.attachmentsJson);
                  } catch (e) {
                    return [];
                  }
                })();
                const linkAttachments = parsedAttachments.filter((att: any) => att.type === "link" || (att.url && att.url.startsWith("http")));

                if (linkAttachments.length === 0) return null;

                return (
                  <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800/40 space-y-3 mt-4 text-right">
                    <span className="text-xs text-muted-foreground font-bold block">الروابط المرفقة:</span>
                    <div className="flex flex-col gap-2">
                      {linkAttachments.map((link: any, idx: number) => {
                        let hostname = "";
                        try {
                          hostname = new URL(link.url).hostname;
                        } catch (e) {}

                        return (
                          <a
                            key={idx}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 p-2.5 bg-blue-50/40 hover:bg-blue-50/80 border border-blue-100/50 dark:bg-blue-950/20 dark:hover:bg-blue-950/30 dark:border-blue-900/30 rounded-xl transition-all group"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <ExternalLink className="h-4 w-4 text-blue-500 shrink-0 group-hover:text-blue-700 transition-colors" />
                              <span className="text-xs font-bold text-blue-700 dark:text-blue-400 truncate">{link.name || "رابط خارجي"}</span>
                            </div>
                            {hostname && (
                              <span className="text-[10px] text-muted-foreground font-mono bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-100 dark:border-slate-800 shrink-0">
                                {hostname}
                              </span>
                            )}
                          </a>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            <DialogFooter className="sm:justify-start">
              <Button variant="outline" onClick={() => setShowDetailsDialog(false)} className="w-full sm:w-auto font-semibold min-h-10 max-lg:min-h-11">
                إغلاق
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة استثناء اعتماد مُعد الأمر */}
        <Dialog open={showExceptionDialog} onOpenChange={setShowExceptionDialog}>
          <DialogContent dir="rtl" className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[480px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6">
            <DialogHeader className="text-right">
              <DialogTitle className="text-amber-800 dark:text-amber-400 flex items-center gap-2 text-base sm:text-lg">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                <span>استثناء اعتماد أمر الصرف</span>
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs">
                سيتم اعتماد المرحلة الأولى لأمر الصرف رقم ({selectedOrder?.orderNumber}) استثناءً نيابة عن مُعد الأمر، وتسجيل اسمك وتوقيعك في التقرير بدلاً من بيانات مُعد الأمر.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-right">
              <div className="p-3 bg-amber-50/80 border border-amber-200 dark:bg-amber-950/30 dark:border-amber-800/60 rounded-xl space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">المبلغ:</span>
                  <span className="font-bold text-amber-900 dark:text-amber-200 font-mono inline-flex items-center gap-1">{Number(selectedOrder?.amount || 0).toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" /></span>
                </div>
                <div className="flex justify-between items-center gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-400 font-medium shrink-0">المستفيد:</span>
                  <span className="font-bold text-amber-900 dark:text-amber-200 truncate">{selectedOrder?.beneficiaryName || "-"}</span>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="exception-notes" className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  سبب / مبرر الاستثناء <span className="text-rose-500">*</span>
                </Label>
                <Textarea
                  id="exception-notes"
                  value={exceptionNotes}
                  onChange={(e) => setExceptionNotes(e.target.value)}
                  placeholder="أدخل مبرر استثناء اعتماد مُعد الأمر بشكل واضح ومفصل..."
                  rows={4}
                  className="text-xs max-md:text-base text-right leading-relaxed"
                />
              </div>
            </div>

            <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
              <Button
                variant="outline"
                onClick={() => setShowExceptionDialog(false)}
                className="w-full sm:w-auto text-xs font-semibold min-h-10 max-lg:min-h-11"
              >
                إلغاء
              </Button>
              <Button
                onClick={() => {
                  if (selectedOrder && exceptionNotes.trim()) {
                    exceptionApproveOrderMutation.mutate({
                      id: selectedOrder.id,
                      notes: exceptionNotes.trim(),
                    });
                  }
                }}
                disabled={!exceptionNotes.trim() || exceptionApproveOrderMutation.isPending}
                className="w-full sm:w-auto bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs min-h-10 max-lg:min-h-11"
              >
                {exceptionApproveOrderMutation.isPending ? "جاري الاعتماد..." : "تأكيد استثناء الاعتماد"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة عرض مبررات استثناء الاعتماد */}
        <Dialog open={showViewExceptionDialog} onOpenChange={setShowViewExceptionDialog}>
          <DialogContent dir="rtl" className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[480px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6">
            <DialogHeader className="text-right">
              <DialogTitle className="text-amber-800 dark:text-amber-400 flex items-center gap-2 text-base sm:text-lg">
                <Info className="w-5 h-5 text-amber-600 shrink-0" />
                <span>مبررات استثناء اعتماد أمر الصرف</span>
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs">
                تفاصيل المبرر المدخل عند تنفيذ استثناء اعتماد المرحلة الأولى لأمر الصرف رقم ({selectedOrder?.orderNumber})
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-right">
              {selectedOrder?.creatorSignatureName && (
                <div className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">منفذ الاستثناء:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{selectedOrder.creatorSignatureName}</span>
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">نص المبرر:</Label>
                <div className="p-3.5 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 rounded-xl text-xs text-amber-950 dark:text-amber-200 leading-relaxed whitespace-pre-wrap">
                  {selectedOrder?.approvalNotes ? (
                    selectedOrder.approvalNotes.replace(/^\[مبرر استثناء اعتماد مُعد الأمر\]:\s*/, "")
                  ) : (
                    "لا يوجد مبرر مدون"
                  )}
                </div>
              </div>
            </div>

            <DialogFooter className="sm:justify-start">
              <Button variant="outline" onClick={() => setShowViewExceptionDialog(false)} className="w-full sm:w-auto text-xs font-semibold min-h-10 max-lg:min-h-11">
                إغلاق
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة عرض الملاحظات والرد عليها */}
        {/* نافذة الملاحظات والتوجيهات والردود غير المحدودة */}
        <DisbursementOrderNotesDialog
          open={showNotesDialog}
          onOpenChange={setShowNotesDialog}
          orderId={selectedOrder?.id || 0}
          orderNumber={selectedOrder?.orderNumber || ""}
          orderStatus={selectedOrder?.status}
          side="finance"
          onSuccess={() => {
            refetchOrders();
          }}
        />

        {/* نافذة إرسال تذكير بالاعتماد */}
        <Dialog
          open={reminderModal.open}
          onOpenChange={(open) => {
            if (!open) {
              setReminderModal({
                open: false,
                order: null,
                isCustomizing: false,
                customMessage: "",
                channels: {
                  inApp: true,
                  email: true,
                  sms: false,
                },
              });
            }
          }}
        >
          <DialogContent dir="rtl" className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[550px] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:rounded-3xl p-4 sm:p-7 text-right">
            <DialogHeader className="text-right sm:text-right border-b pb-3.5 sm:pb-4">
              <DialogTitle className="text-amber-800 dark:text-amber-400 flex items-center gap-2 text-base sm:text-xl font-bold">
                <Bell className="w-5 h-5 text-amber-600 shrink-0" />
                <span>تذكير الاعتماد</span>
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs sm:text-sm mt-1 font-medium">
                إرسال إشعار تذكيري لرئيس مجلس الإدارة لاعتماد أمر الصرف رقم ({reminderModal.order?.orderNumber})
              </DialogDescription>
            </DialogHeader>

            {reminderModal.order && (
              <div className="space-y-4 py-3">
                {/* ملخص أمر الصرف */}
                <div className="p-3.5 bg-muted/40 rounded-2xl border text-xs space-y-1.5 font-medium">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">رقم أمر الصرف:</span>
                    <span className="font-bold text-foreground">{reminderModal.order.orderNumber}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">المستفيد:</span>
                    <span className="font-bold text-foreground truncate max-w-[260px]">{reminderModal.order.beneficiaryName}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">المبلغ:</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono text-sm inline-flex items-center gap-1">
                      {Number(reminderModal.order.amount || 0).toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" />
                    </span>
                  </div>
                </div>

                {/* محتوى رسالة التذكير */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300">
                      نص رسالة التذكير:
                    </label>
                    {!reminderModal.isCustomizing ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setReminderModal((prev) => ({ ...prev, isCustomizing: true }))}
                        className="text-xs text-primary hover:text-primary/80 font-bold h-7 gap-1 cursor-pointer"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        <span>تعديل الرسالة</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const defMsg = `نود تذكيركم بوجود أمر صرف رقم "${reminderModal.order?.orderNumber}" بمبلغ ${Number(reminderModal.order?.amount || 0).toLocaleString("ar-SA")} ريال بانتظار اعتمادكم الكريم.`;
                          setReminderModal((prev) => ({ ...prev, isCustomizing: false, customMessage: defMsg }));
                        }}
                        className="text-xs text-muted-foreground hover:text-foreground font-bold h-7 gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>استعادة الافتراضية</span>
                      </Button>
                    )}
                  </div>

                  {!reminderModal.isCustomizing ? (
                    <div className="p-4 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 rounded-2xl text-xs sm:text-sm text-amber-950 dark:text-amber-200 leading-relaxed font-medium">
                      نود تذكيركم بوجود أمر صرف رقم "{reminderModal.order.orderNumber}" بمبلغ {Number(reminderModal.order.amount || 0).toLocaleString("ar-SA")} ريال بانتظار اعتمادكم الكريم.
                    </div>
                  ) : (
                    <Textarea
                      value={reminderModal.customMessage}
                      onChange={(e) => setReminderModal((prev) => ({ ...prev, customMessage: e.target.value }))}
                      placeholder="اكتب نص رسالة التذكير المخصصة..."
                      className="min-h-[100px] text-xs sm:text-sm rounded-2xl border-amber-300 dark:border-amber-800 focus:ring-amber-500 font-medium leading-relaxed resize-none"
                    />
                  )}
                </div>

                {/* تحديد قنوات إرسال الإشعار لرئيس مجلس الإدارة */}
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    حدد وجهات وقنوات الإرسال لرئيس مجلس الإدارة:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {/* 1. داخل الموقع */}
                    <div
                      onClick={() =>
                        setReminderModal((prev) => ({
                          ...prev,
                          channels: { ...prev.channels, inApp: !prev.channels.inApp },
                        }))
                      }
                      className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-bold cursor-pointer transition-all select-none ${
                        reminderModal.channels.inApp
                          ? "bg-amber-500/15 border-amber-500/40 text-amber-900 dark:text-amber-300 shadow-2xs"
                          : "bg-muted/30 border-border/70 text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={reminderModal.channels.inApp}
                        onChange={() => {}}
                        className="rounded text-amber-600 focus:ring-amber-500 h-4 w-4 shrink-0 pointer-events-none"
                      />
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Bell className="w-4 h-4 text-amber-600 shrink-0" />
                        <span className="truncate">داخل الموقع</span>
                      </div>
                    </div>

                    {/* 2. بريد إلكتروني */}
                    <div
                      onClick={() =>
                        setReminderModal((prev) => ({
                          ...prev,
                          channels: { ...prev.channels, email: !prev.channels.email },
                        }))
                      }
                      className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-bold cursor-pointer transition-all select-none ${
                        reminderModal.channels.email
                          ? "bg-amber-500/15 border-amber-500/40 text-amber-900 dark:text-amber-300 shadow-2xs"
                          : "bg-muted/30 border-border/70 text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={reminderModal.channels.email}
                        onChange={() => {}}
                        className="rounded text-amber-600 focus:ring-amber-500 h-4 w-4 shrink-0 pointer-events-none"
                      />
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Mail className="w-4 h-4 text-blue-600 shrink-0" />
                        <span className="truncate">بريد إلكتروني</span>
                      </div>
                    </div>

                    {/* 3. رسالة SMS */}
                    <div
                      onClick={() =>
                        setReminderModal((prev) => ({
                          ...prev,
                          channels: { ...prev.channels, sms: !prev.channels.sms },
                        }))
                      }
                      className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-bold cursor-pointer transition-all select-none ${
                        reminderModal.channels.sms
                          ? "bg-amber-500/15 border-amber-500/40 text-amber-900 dark:text-amber-300 shadow-2xs"
                          : "bg-muted/30 border-border/70 text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={reminderModal.channels.sms}
                        onChange={() => {}}
                        className="rounded text-amber-600 focus:ring-amber-500 h-4 w-4 shrink-0 pointer-events-none"
                      />
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="truncate">رسالة SMS</span>
                      </div>
                    </div>
                  </div>

                  {!reminderModal.channels.inApp && !reminderModal.channels.email && !reminderModal.channels.sms && (
                    <p className="text-[11px] text-destructive font-semibold">
                      * يرجى تحديد قناة إرسال واحدة على الأقل لإرسال التذكير.
                    </p>
                  )}
                </div>
              </div>
            )}

            <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-start items-stretch sm:items-center gap-2.5 pt-3 border-t border-border/60">
              <Button
                variant="outline"
                onClick={() => setReminderModal({
                  open: false,
                  order: null,
                  isCustomizing: false,
                  customMessage: "",
                  channels: {
                    inApp: true,
                    email: true,
                    sms: false,
                  },
                })}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 rounded-xl font-bold text-xs sm:text-sm px-6 cursor-pointer"
              >
                إلغاء
              </Button>
              <Button
                onClick={() => {
                  if (!reminderModal.order) return;
                  if (!reminderModal.channels.inApp && !reminderModal.channels.email && !reminderModal.channels.sms) {
                    toast.warning("يرجى اختيار قناة إرسال واحدة على الأقل");
                    return;
                  }
                  sendReminderMutation.mutate({
                    orderId: reminderModal.order.id,
                    customMessage: reminderModal.isCustomizing ? reminderModal.customMessage : undefined,
                    source: "disbursement_orders",
                    channels: reminderModal.channels,
                  });
                }}
                disabled={
                  sendReminderMutation.isPending ||
                  (!reminderModal.channels.inApp && !reminderModal.channels.email && !reminderModal.channels.sms)
                }
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 rounded-xl font-bold text-xs sm:text-sm px-6 bg-amber-600 hover:bg-amber-700 text-white shadow-sm cursor-pointer disabled:opacity-60"
              >
                {sendReminderMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin ml-2" /> : <Bell className="w-4 h-4 ml-1.5" />}
                <span>إرسال التذكير</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة طلب إلغاء اعتماد أمر الصرف المنفذ */}
        <Dialog open={showCancelExecutedDialog} onOpenChange={setShowCancelExecutedDialog}>
          <DialogContent dir="rtl" className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[500px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6 text-right">
            <DialogHeader className="text-right sm:text-right items-start">
              <DialogTitle className="text-rose-700 dark:text-rose-400 flex items-center gap-2 text-base sm:text-lg font-bold justify-start">
                <RotateCcw className="w-5 h-5 text-rose-600 shrink-0" />
                <span>إلغاء اعتماد أمر الصرف المنفذ</span>
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs mt-1 text-right sm:text-right w-full block">
                طلب إلغاء اعتماد أمر الصرف رقم ({selectedOrder?.orderNumber}) بمبلغ {Number(selectedOrder?.amount || 0).toLocaleString()} ريال
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              {/* خيارات نوع الإلغاء إذا كان الأمر مرتبطاً بطلب صرف */}
              {!selectedOrder?.isDirect && (!!selectedOrder?.requestNumber || !!selectedOrder?.disbursementRequestId) ? (
                <div className="space-y-2">
                  <Label className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    هل تريد إلغاء أمر الصرف فقط، أم طلب الصرف وأمر الصرف معاً؟
                  </Label>
                  <RadioGroup
                    value={cancelType}
                    onValueChange={(val: "order_only" | "both") => setCancelType(val)}
                    className="gap-2.5 pt-1"
                  >
                    <div
                      onClick={() => setCancelType("order_only")}
                      className={`flex items-start gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                        cancelType === "order_only"
                          ? "border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 shadow-xs"
                          : "border-border hover:bg-muted/40"
                      }`}
                    >
                      <RadioGroupItem value="order_only" id="cancel_order_only" className="mt-1" />
                      <div className="space-y-0.5">
                        <label htmlFor="cancel_order_only" className="text-xs font-bold cursor-pointer text-slate-800 dark:text-slate-100">
                          إلغاء أمر الصرف فقط
                        </label>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          إلغاء أمر الصرف الحالي وإعادة طلب الصرف المرتبط إلى حالة "معتمد" ليتسنى إعادة إصدار أمر صرف جديد له لاحقاً.
                        </p>
                      </div>
                    </div>

                    <div
                      onClick={() => setCancelType("both")}
                      className={`flex items-start gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
                        cancelType === "both"
                          ? "border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 shadow-xs"
                          : "border-border hover:bg-muted/40"
                      }`}
                    >
                      <RadioGroupItem value="both" id="cancel_both" className="mt-1" />
                      <div className="space-y-0.5">
                        <label htmlFor="cancel_both" className="text-xs font-bold cursor-pointer text-slate-800 dark:text-slate-100">
                          إلغاء طلب الصرف وأمر الصرف معاً
                        </label>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          إلغاء كل من أمر الصرف وطلب الصرف المرتبط نهائياً وإعادة حالة الدفعات المرتبطة بالعقد إلى معلقة.
                        </p>
                      </div>
                    </div>
                  </RadioGroup>
                </div>
              ) : (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-xl text-amber-800 dark:text-amber-300 text-xs leading-relaxed">
                  هذا أمر صرف مباشر/مخصص، سيتم إرسال طلب إلغاء اعتماده إلى المدير التنفيذي.
                </div>
              )}

              {/* سبب الإلغاء */}
              <div className="space-y-1.5">
                <Label htmlFor="cancel_reason" className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  سبب الإلغاء <span className="text-rose-500">*</span>
                </Label>
                <Textarea
                  id="cancel_reason"
                  rows={3}
                  placeholder="اكتب سبب طلب إلغاء الاعتماد بالتفصيل..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="text-xs max-md:text-base resize-none rounded-xl"
                />
              </div>

              {/* تنبيه إجراء المدير التنفيذي */}
              <div className="flex items-center gap-2 p-2.5 bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-xl text-[11px] text-muted-foreground font-medium">
                <Info className="w-4 h-4 text-blue-500 shrink-0" />
                <span>بعد إرسال الطلب، يتطلب إقرار الإلغاء تأكيد وموافقة المدير التنفيذي من صفحة أوامر الصرف.</span>
              </div>
            </div>

            <DialogFooter className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center sm:justify-start gap-2.5 pt-3 border-t">
              <Button
                variant="outline"
                onClick={() => {
                  setShowCancelExecutedDialog(false);
                  setCancelReason("");
                }}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 font-semibold text-xs rounded-xl px-5 cursor-pointer"
              >
                تراجع
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (!selectedOrder) return;
                  if (!cancelReason.trim()) {
                    toast.error("يرجى إدخال سبب الإلغاء");
                    return;
                  }
                  const isLinked = !selectedOrder.isDirect && (!!selectedOrder.requestNumber || !!selectedOrder.disbursementRequestId);
                  requestCancelExecutedMutation.mutate({
                    id: selectedOrder.id,
                    cancellationType: isLinked ? cancelType : "both",
                    reason: cancelReason.trim(),
                  });
                }}
                disabled={requestCancelExecutedMutation.isPending || !cancelReason.trim()}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 font-bold text-xs rounded-xl px-5 cursor-pointer"
              >
                {requestCancelExecutedMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin ml-1.5" />
                    جاري الإرسال...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 ml-1.5" />
                    إرسال طلب الإلغاء
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة تأكيد / رفض إلغاء الاعتماد بواسطة المدير التنفيذي */}
        <Dialog open={showConfirmCancelDialog} onOpenChange={setShowConfirmCancelDialog}>
          <DialogContent dir="rtl" className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[520px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6 text-right">
            <DialogHeader className="text-right sm:text-right items-start border-b pb-3">
              <DialogTitle className="text-amber-800 dark:text-amber-400 flex items-center gap-2 text-base sm:text-lg font-bold justify-start">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>مراجعة طلب إلغاء اعتماد أمر الصرف</span>
              </DialogTitle>
              <DialogDescription className="text-slate-600 dark:text-slate-400 text-xs mt-1 text-right sm:text-right w-full block">
                طلب وارد لإلغاء اعتماد أمر الصرف رقم ({selectedOrder?.orderNumber})
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-muted/30 rounded-xl border">
                <div>
                  <span className="text-muted-foreground block text-[11px]">المستفيد:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-100 break-words">{selectedOrder?.beneficiaryName || "-"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">المبلغ:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {Number(selectedOrder?.amount || 0).toLocaleString()} ريال
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">نوع الإلغاء المطلوب:</span>
                  <Badge variant="outline" className="font-semibold text-[10px] mt-0.5 border-amber-500 text-amber-700 bg-amber-50/50 whitespace-normal">
                    {selectedOrder?.cancellationType === "order_only" ? "إلغاء أمر الصرف فقط" : "إلغاء طلب وأمر الصرف معاً"}
                  </Badge>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[11px]">طالب الإلغاء:</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    {selectedOrder?.cancellationRequestedByName || "أحد المسؤولين"}
                  </span>
                </div>
              </div>

              <div className="space-y-1 p-3 bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-xl">
                <span className="font-bold text-rose-800 dark:text-rose-300 block text-xs">سبب الإلغاء الموضح:</span>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed text-xs">
                  {selectedOrder?.cancellationReason || "لم يتم توضيح سبب"}
                </p>
              </div>

              <div className="p-2.5 bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-xl text-[11px] text-muted-foreground leading-relaxed">
                {selectedOrder?.cancellationType === "order_only" ? (
                  <>عند التأكيد، سيتم إلغاء أمر الصرف وإرجاع حالة طلب الصرف إلى <strong>"معتمد"</strong> لإتاحة إصدار أمر صرف جديد، وتعديل التكاليف الفعلية.</>
                ) : (
                  <>عند التأكيد، سيتم إلغاء كل من أمر الصرف وطلب الصرف نهائياً، وإرجاع دفعات العقود إلى حالة <strong>"معلقة"</strong>.</>
                )}
              </div>
            </div>

            <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-between items-stretch sm:items-center gap-2 pt-3 border-t">
              <Button
                variant="ghost"
                onClick={() => setShowConfirmCancelDialog(false)}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 font-semibold text-xs rounded-xl"
              >
                إغلاق
              </Button>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <Button
                  variant="destructive"
                  onClick={() => {
                    if (!selectedOrder) return;
                    confirmCancelExecutedMutation.mutate({ id: selectedOrder.id });
                  }}
                  disabled={confirmCancelExecutedMutation.isPending || rejectCancelExecutedMutation.isPending}
                  className="w-full sm:w-auto min-h-10 max-lg:min-h-11 font-bold text-xs rounded-xl"
                >
                  {confirmCancelExecutedMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin ml-1.5" />
                      جاري التأكيد...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 ml-1.5" />
                      تأكيد إلغاء الاعتماد
                    </>
                  )}
                </Button>

                <Button
                  variant="outline"
                  onClick={() => {
                    if (!selectedOrder) return;
                    rejectCancelExecutedMutation.mutate({ id: selectedOrder.id });
                  }}
                  disabled={confirmCancelExecutedMutation.isPending || rejectCancelExecutedMutation.isPending}
                  className="w-full sm:w-auto min-h-10 max-lg:min-h-11 font-bold text-xs rounded-xl text-rose-700 hover:text-rose-800 hover:bg-rose-50 border-rose-200"
                >
                  {rejectCancelExecutedMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin ml-1.5" />
                      جاري الرفض...
                    </>
                  ) : (
                    <>
                      <XCircle className="w-3.5 h-3.5 ml-1.5" />
                      رفض طلب الإلغاء
                    </>
                  )}
                </Button>
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
  );

  if (isEmbedded) {
    return content;
  }

  return (
    <DashboardLayout tabletNavigation>
      {content}
    </DashboardLayout>
  );
}

export default function DisbursementOrders() {
  return <DisbursementOrdersView isEmbedded={false} />;
}

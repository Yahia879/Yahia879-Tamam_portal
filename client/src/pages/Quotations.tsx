import { canViewQuotationRequest, isSedanaQuotationRequest } from "@shared/quotationPermissions";
import { QuotationUnitInput } from "@/features/quotations/components/QuotationUnitInput";
import { useSaveQuotationBoqUnit } from "@/features/quotations/hooks/useSaveQuotationBoqUnit";
import { getBoqUnitOptions } from "@/components/BoqUnitPicker";
import { useState, useEffect, useMemo } from "react";
import { useLocation } from "wouter";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import DashboardLayout from "@/components/DashboardLayout";
import { SaudiRiyal } from "@/components/SaudiRiyal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { PROGRAM_LABELS } from "@shared/constants";
import { useAuth } from "@/_core/hooks/useAuth";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import BoqFormDialog from "@/components/BoqFormDialog";
import { SedanaExportPdfModal } from "@/components/sedana/SedanaExportPdfModal";
import {
  Receipt,
  Search,
  Plus,
  Eye,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  Building2,
  Send,
  FileText,
  Calendar,
  ClipboardList,
  AlertCircle,
  Upload,
  Download,
  FileSpreadsheet,
  FileDown,
  Link2,
  ExternalLink,
  RotateCcw,
  ArrowRight,
  Edit,
  Trash2,
  Sparkles,
  LayoutGrid,
  ListFilter,
  Check,
  TrendingDown,
  Store,
  ArrowRightLeft,
  Filter,
  X,
  SlidersHorizontal,
} from "lucide-react";

import { Handshake } from "lucide-react";
import { cn } from "@/lib/utils";

// حالات عروض الأسعار
const QUOTATION_STATUS: Record<string, { label: string; color: string; icon: any }> = {
  pending: { label: "قيد المراجعة", color: "bg-yellow-100 text-yellow-800", icon: Clock },
  negotiating: { label: "قيد التفاوض", color: "bg-blue-100 text-blue-800", icon: Handshake },
  accepted: { label: "معتمد", color: "bg-green-100 text-green-800", icon: CheckCircle2 },
  rejected: { label: "مرفوض", color: "bg-red-100 text-red-800", icon: XCircle },
  expired: { label: "منتهي", color: "bg-gray-100 text-gray-800", icon: Clock },
};

// نوع بند التسعير
interface QuotationItem {
  boqItemId: number;
  itemName: string;
  quantity: number;
  unit: string;
  unitPrice: string;
  totalPrice: number;
}

export interface QuotationsViewProps {
  requestId?: number;
  isEmbedded?: boolean;
  onBack?: () => void;
  hideAwardButton?: boolean;
  readOnlySuppliers?: boolean;
}

export function QuotationsView({
  requestId: propRequestId,
  isEmbedded = false,
  onBack,
  hideAwardButton = false,
  readOnlySuppliers = false,
}: QuotationsViewProps = {}) {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState("");

  // قراءة requestId من query parameter أو من props
  const urlParams = new URLSearchParams(window.location.search);
  const requestIdFromUrl = propRequestId ? String(propRequestId) : urlParams.get('requestId');

  // حماية الصفحة - منع طالب الخدمة من الوصول
  if (user?.role === "service_requester") {
    navigate("/requester");
    return null;
  }

  const { data: userPermissions = [] } = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id ?? 0 },
    { enabled: !!user, staleTime: 10000, refetchOnMount: true, refetchOnWindowFocus: true }
  );

  const perms = userPermissions as string[];
  // صفحة عروض أسعار سدانة المستقلة (مسار /sedana-quotations أو الوضع المضمن) مقابل صفحة عروض الأسعار العامة
  const isSedanaPage = isEmbedded || (typeof window !== "undefined" && window.location.pathname.includes("sedana-quotations"));

  const canViewGeneralQuotations = perms.includes("quotations.view");
  const canViewSedanaQuotations = perms.includes("sedana_quotations.view");
  const canViewQuotations = isSedanaPage ? canViewSedanaQuotations : canViewGeneralQuotations || canViewSedanaQuotations;
  const canApproveQuotations = canViewGeneralQuotations && perms.includes("quotations.approve");
  const canAddQuotation = canViewGeneralQuotations && perms.includes("quotations.add");
  const canExportSedanaPdf = canViewSedanaQuotations && perms.includes("sedana_quotations.export_pdf");
  const canAddSedanaQuotation = canViewSedanaQuotations && perms.includes("sedana_quotations.add");
  const canRecommendSedana = canViewSedanaQuotations && perms.includes("sedana_quotations.recommend");
  const canApproveSedanaQuotations = canViewSedanaQuotations && perms.includes("sedana_quotations.approve");
  const canGoToSedanaPage = canViewSedanaQuotations;

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showAddLinkDialog, setShowAddLinkDialog] = useState(false);
  const [linkName, setLinkName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState<string>(requestIdFromUrl || "");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [includeUnapproved, setIncludeUnapproved] = useState(true);

  useEffect(() => {
    if (propRequestId) {
      setSelectedRequestId(String(propRequestId));
    }
  }, [propRequestId]);

  // إذا تم فتح صفحة /quotations مع from=sedana-quotations نحوله إلى /sedana-quotations ليبقى بنفس الصفحة
  useEffect(() => {
    if (!isEmbedded) {
      const params = new URLSearchParams(window.location.search);
      if (params.get("from") === "sedana-quotations" && requestIdFromUrl) {
        navigate(`/sedana-quotations?requestId=${requestIdFromUrl}`);
      }
    }
  }, [isEmbedded, requestIdFromUrl, navigate]);
  
  // حالة نافذة اختيار المورد لتحميل قالب التسعير
  const [showDownloadTemplateDialog, setShowDownloadTemplateDialog] = useState(false);
  const [templateSupplierId, setTemplateSupplierId] = useState<string>("");

  // حالة نافذة الاعتماد المتقدمة
  const [showApproveDialog, setShowApproveDialog] = useState(false);
  const [selectedQuotationForApproval, setSelectedQuotationForApproval] = useState<any>(null);
  const [approvedAmount, setApprovedAmount] = useState("");
  const [approvalNotes, setApprovalNotes] = useState("");
  
  // حالة نافذة التفاوض
  const [showNegotiationDialog, setShowNegotiationDialog] = useState(false);
  const [selectedQuotationForNegotiation, setSelectedQuotationForNegotiation] = useState<any>(null);
  const [negotiatedAmount, setNegotiatedAmount] = useState("");
  const [negotiationNotes, setNegotiationNotes] = useState("");
  
  // حالة نموذج إضافة عرض سعر
  const [formData, setFormData] = useState({
    quotationNumber: "",
    validUntil: "",
    notes: "",
    // حقول الضريبة
    includesTax: false, // هل السعر شامل الضريبة
    taxRate: "15.00", // نسبة الضريبة (افتراضي 15%)
    // حقول الخصم
    discountType: "" as "" | "none" | "percentage" | "fixed", // نوع الخصم
    discountValue: "", // قيمة الخصم
  });

  // حالة تسعير البنود
  const [quotationItems, setQuotationItems] = useState<QuotationItem[]>([]);

  // جلب الطلبات في مرحلة التقييم المالي
  const { data: requests } = trpc.requests.search.useQuery({
    currentStage: "financial_eval_and_approval",
    quotationsView: true,
    programType: isSedanaPage ? "sedana" : undefined,
    limit: 1000,
  }, { enabled: canViewQuotations });

  // جلب تفاصيل الطلب المحدد برقم ID إذا تم تمريره عبر الرابط
  const { data: singleRequestData, refetch: refetchSingleRequest } = trpc.requests.getById.useQuery(
    { id: parseInt(selectedRequestId) },
    { enabled: canViewQuotations && !!selectedRequestId && !isNaN(parseInt(selectedRequestId)) }
  );

  const getMosqueDisplayName = (request: any) => {
    if (!request) return "غير محدد";

    // إذا كان مشروعاً متعدد المساجد
    if (request.isMultiMosque || (request.multiMosques && request.multiMosques.length > 1)) {
      if (request.projectName && typeof request.projectName === "string" && request.projectName.trim()) {
        return `مشروع ${request.projectName.trim()} (عدة مساجد)`;
      }
      if (request.multiMosques && request.multiMosques.length > 0) {
        return `مشروع لعدة مساجد (${request.multiMosques.map((m: any) => m.name).join("، ")})`;
      }
      return "مشروع مباشر لعدة مساجد";
    }

    // 1. إذا كان اسم المسجد موجود وصريح كنص
    if (typeof request.mosqueName === "string" && request.mosqueName.trim() && request.mosqueName !== "غير محدد") {
      const mName = request.mosqueName.trim();
      return mName.startsWith("مسجد") ? mName : `مسجد ${mName}`;
    }

    // 2. إذا كان كائن المسجد موجوداً وفيه اسم
    if (request.mosque?.name && typeof request.mosque.name === "string" && request.mosque.name.trim()) {
      const mName = request.mosque.name.trim();
      return mName.startsWith("مسجد") ? mName : `مسجد ${mName}`;
    }

    // 3. إذا كان في multiMosques مسجد واحد
    if (request.multiMosques && request.multiMosques.length === 1 && request.multiMosques[0]?.name) {
      const mName = String(request.multiMosques[0].name).trim();
      return mName.startsWith("مسجد") ? mName : `مسجد ${mName}`;
    }

    // 4. إذا كان الطلب من برنامج بنيان أو أي طلب بدون مسجد محدد، نأخذ اسم مقدم الطلب
    const reqName = request.requesterName || request.requester?.name || request.userName || request.user?.name || request.applicantName;
    if (typeof reqName === "string" && reqName.trim()) {
      const trimmed = reqName.trim();
      return `طلب ${trimmed}`;
    }

    // 5. إذا كان برنامج بنيان بدون اسم مقدم طلب
    if (request.programType === "bunyan" || request.programType === "bonyan") {
      return "طلب برنامج بنيان";
    }

    return "غير محدد";
  };

  const allRequestsList = useMemo(() => {
    const raw = requests?.requests || [];
    return raw.filter((request: any) => canViewQuotationRequest(perms, request) &&
      (!isSedanaPage || isSedanaQuotationRequest(request)));
  }, [requests?.requests, canViewGeneralQuotations, canViewSedanaQuotations, isSedanaPage]);

  const displayedRequestsList = useMemo(() => {
    if (!selectedRequestId) return allRequestsList;
    const foundInList = allRequestsList.filter((r: any) => r.id.toString() === selectedRequestId);
    if (foundInList.length > 0) return foundInList;
    if (singleRequestData) {
      const targetReq = (singleRequestData as any).request || singleRequestData;
      if (targetReq && targetReq.id) {
        if (!canViewQuotationRequest(perms, targetReq) || (isSedanaPage && !isSedanaQuotationRequest(targetReq))) {
          return allRequestsList;
        }
        // إذا كان الطلب المحدد قد تم اعتماده مسبقاً وانتقل لمرحلة أخرى (وليس في مرحلة التقييم المالي)،
        // فلا يتم عرضه كطلب نشط في عروض الأسعار العادية فقط (أما في سدانة أو الوضع المضمن فيُعرض دائماً)
        if (
          !isEmbedded &&
          !window.location.pathname.includes("sedana-quotations") &&
          targetReq.programType !== "sedana" &&
          targetReq.currentStage &&
          targetReq.currentStage !== "financial_eval_and_approval"
        ) {
          return allRequestsList;
        }

        const reqUser = (singleRequestData as any).requester || (singleRequestData as any).user;
        const reqName = reqUser?.name || targetReq.requesterName || (singleRequestData as any).requesterName;
        const mosqueNameStr = typeof targetReq.mosqueName === "string" 
          ? targetReq.mosqueName 
          : (targetReq.mosque?.name || null);

        return [{
          ...targetReq,
          id: targetReq.id,
          requestNumber: targetReq.requestNumber || `REQ-${targetReq.id}`,
          mosqueName: mosqueNameStr,
          programType: targetReq.programType || "other",
          createdAt: targetReq.createdAt || new Date().toISOString(),
          requesterName: reqName,
          user: reqUser,
          requester: reqUser,
          isMultiMosque: (singleRequestData as any).isMultiMosque || targetReq.isMultiMosque,
          multiMosques: (singleRequestData as any).multiMosques || targetReq.multiMosques,
          projectName: (singleRequestData as any).projectName || targetReq.projectName,
        }];
      }
    }
    return allRequestsList;
  }, [allRequestsList, selectedRequestId, singleRequestData, canViewGeneralQuotations, canViewSedanaQuotations, isSedanaPage]);

  // إذا تم فتح الصفحة برابط يحتوي على معرف طلب قد تم اعتماده مسبقاً وانتقل لمرحلة أخرى (للطلبات غير سدانة في الصفحة العامة)
  useEffect(() => {
    if (isEmbedded || window.location.pathname.includes("sedana-quotations")) {
      return;
    }
    if (singleRequestData && selectedRequestId) {
      const targetReq = (singleRequestData as any).request || singleRequestData;
      if (targetReq && targetReq.programType !== "sedana" && targetReq.currentStage && targetReq.currentStage !== "financial_eval_and_approval") {
        const stageLabel = targetReq.currentStage === "contracting" ? "التعاقد" : targetReq.currentStage;
        toast.info(`الطلب ${targetReq.requestNumber || selectedRequestId} تم اعتماد وترسية عروضه وانتقل لمرحلة ${stageLabel}`);
        setSelectedRequestId("");
        window.history.replaceState({}, "", "/quotations");
      }
    }
  }, [singleRequestData, selectedRequestId, isEmbedded]);

  // جلب الموردين النشطين (مع خيار إظهار غير المعتمدين)
  const { data: suppliers } = trpc.suppliers.getActiveSuppliers.useQuery({
    includeUnapproved: includeUnapproved,
  }, { enabled: canAddQuotation || canAddSedanaQuotation || (canViewGeneralQuotations && ["quotations.template_upload", "quotations.template_download", "quotations.link_add"].some(p => perms.includes(p))) });

  // جلب عروض الأسعار للطلب المحدد
  const { data: quotationsData, isLoading: quotationsLoading, refetch: refetchQuotations } = trpc.projects.getQuotationsByRequest.useQuery(
    { requestId: parseInt(selectedRequestId) || 0, permissionScope: "quotations" },
    { enabled: canViewQuotations && !!selectedRequestId && displayedRequestsList.some((r: any) => String(r.id) === selectedRequestId) }
  );

  const currentSelectedRequest = useMemo(() => {
    const fromSingle = (singleRequestData as any)?.request || singleRequestData;
    if (fromSingle && canViewQuotationRequest(perms, fromSingle) && (!isSedanaPage || isSedanaQuotationRequest(fromSingle))) return fromSingle;
    return displayedRequestsList.find((r: any) => r.id.toString() === selectedRequestId);
  }, [singleRequestData, displayedRequestsList, selectedRequestId, canViewGeneralQuotations, canViewSedanaQuotations, isSedanaPage]);

  const isSedanaProgram = 
    currentSelectedRequest?.programType === 'sedana' ||
    Boolean(currentSelectedRequest?.isSedana) ||
    Boolean(currentSelectedRequest?.parsedProgramData?.isSedana) ||
    (typeof window !== "undefined" && window.location.pathname.includes("sedana-quotations"));

  const canAddSelectedQuotation = isSedanaProgram ? canAddSedanaQuotation : canAddQuotation;
  const { data: quotationCategories = [] } = trpc.categories.getAllCategories.useQuery(undefined, {
    enabled: showAddDialog && canAddSelectedQuotation,
  });
  const quotationUnitOptions = getBoqUnitOptions(quotationCategories);

  const canAddLink = isSedanaProgram ? canAddSedanaQuotation : canViewGeneralQuotations && perms.includes("quotations.link_add");
  const canDownloadTemplate = isSedanaProgram ? canAddSedanaQuotation : canViewGeneralQuotations && perms.includes("quotations.template_download");
  const canUploadTemplate = isSedanaProgram ? canAddSedanaQuotation : canViewGeneralQuotations && perms.includes("quotations.template_upload");
  const canAddBoq = isSedanaProgram ? perms.includes("boq.add") : canViewGeneralQuotations && perms.includes("quotations.boq_add");
  const canEditBoq = isSedanaProgram ? perms.includes("boq.edit") : canViewGeneralQuotations && perms.includes("quotations.boq_edit");
  const canDeleteBoq = isSedanaProgram ? perms.includes("boq.delete") : canViewGeneralQuotations && perms.includes("quotations.boq_delete");

  // الطلب تجاوز مرحلة التقييم المالي واعتماد العرض (مثل التعاقد/اعتماد نوع التوريد، التنفيذ، إلخ)
  const isPastFinancialEval = useMemo(() => {
    if (!currentSelectedRequest?.currentStage) return false;
    const postStages = ["contracting", "execution", "handover", "closed"];
    return isSedanaProgram && postStages.includes(currentSelectedRequest.currentStage);
  }, [isSedanaProgram, currentSelectedRequest]);

  const isSuppliersReadOnly = isPastFinancialEval || Boolean(readOnlySuppliers);
  const isAwardingReadOnly = isSuppliersReadOnly || (isSedanaProgram ? !canRecommendSedana : !canApproveQuotations);

  const allQuotations = useMemo(() => quotationsData?.quotations ?? [], [quotationsData?.quotations]);
  const hasAcceptedQuotation = useMemo(() => {
    if (isSedanaProgram) return false;
    return allQuotations.some((q: any) => q.status === "accepted" || q.status === "approved") ||
      Boolean((singleRequestData as any)?.hasAcceptedQuotation || (singleRequestData as any)?.request?.hasAcceptedQuotation);
  }, [allQuotations, singleRequestData, isSedanaProgram]);
  const showBoqActions = !hasAcceptedQuotation && !(isSedanaProgram && isSuppliersReadOnly) && (canEditBoq || canDeleteBoq);
  const canSaveQuotationUnit = canAddSelectedQuotation && canEditBoq && !hasAcceptedQuotation && !isSuppliersReadOnly;
  const saveQuotationUnit = useSaveQuotationBoqUnit();

  // جلب جدول الكميات للطلب المحدد
  const { data: boqData, isLoading: boqLoading, refetch: refetchBOQ } = trpc.projects.getBOQ.useQuery(
    { requestId: parseInt(selectedRequestId) || 0 },
    { enabled: canViewQuotations && !!selectedRequestId && displayedRequestsList.some((r: any) => String(r.id) === selectedRequestId) }
  );

  const [showBoqDialog, setShowBoqDialog] = useState(false);
  const [editingBoqItem, setEditingBoqItem] = useState<any>(null);

  // دالة مساعدة لتحليل بنود عروض الأسعار بأمان سواء كانت كائن أو نص JSON
  const parseQuotationItems = (raw: any): any[] => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }
    return [];
  };

  // حالة اختيار المورد الفائز لكل بند في طلبات سدانة (boqItemId -> quotationId)
  const [selectedWinningVendors, setSelectedWinningVendors] = useState<Record<number, number>>({});

  // خيارات العرض والبحث والفلترة لمقارنة عروض أسعار سدانة متعددة الموردين
  const [sedanaItemSearch, setSedanaItemSearch] = useState("");
  const [sedanaFilterStatus, setSedanaFilterStatus] = useState<"all" | "unassigned" | "assigned" | "multiple">("all");
  const [sedanaViewMode, setSedanaViewMode] = useState<"matrix" | "table">("matrix");
  const [showExportPdfModal, setShowExportPdfModal] = useState(false);

  // إعادة ضبط التحديدات عند تغيير الطلب المحدد
  useEffect(() => {
    setSelectedWinningVendors({});
    setSedanaItemSearch("");
    setSedanaFilterStatus("all");
  }, [selectedRequestId]);

  // التحقق مما إذا كانت عروض سدانة معتمدة ومرساة مسبقاً
  const isSedanaAlreadyAwarded = useMemo(() => {
    if (!isSedanaProgram) return false;
    const stage = currentSelectedRequest?.currentStage;
    if (stage && stage !== "financial_eval_and_approval") return true;
    let pData: any = currentSelectedRequest?.programData;
    while (typeof pData === "string") {
      try { pData = JSON.parse(pData); } catch { break; }
    }
    const awarded = pData?.awardedItemVendors;
    if (Array.isArray(awarded) && awarded.length > 0) return true;
    return allQuotations.some((q: any) => q.status === "accepted" || q.status === "approved");
  }, [isSedanaProgram, currentSelectedRequest, allQuotations]);

  const utils = trpc.useUtils();

  // طفرة اعتماد عروض أسعار متعددة الموردين بحسب البنود
  const approveSedanaMultiVendorMutation = trpc.projects.approveSedanaMultiVendorQuotations.useMutation({
    onSuccess: () => {
      toast.success("تم اعتماد وترسية عروض الأسعار بنجاح، وانتقل الطلب إلى مرحلة اعتماد نوع التوريد");
      utils.requests.search.invalidate();
      if (selectedRequestId) {
        utils.requests.getById.invalidate({ id: parseInt(selectedRequestId) });
        utils.projects.getQuotationsByRequest.invalidate({ requestId: parseInt(selectedRequestId) });
      }
      setSelectedRequestId("");
      if (window.location.pathname.includes("sedana-quotations")) {
        window.history.replaceState({}, "", "/sedana-quotations");
        if (onBack) onBack();
      } else {
        window.history.replaceState({}, "", "/quotations");
      }
    },
    onError: (error: any) => {
      toast.error(error.message || "حدث خطأ أثناء اعتماد عروض الموردين");
    }
  });

  // المزامنة التلقائية للموردين المعتمدين مسبقاً أو المقترحين لكل بند
  useEffect(() => {
    if (isSedanaProgram && boqData?.items && allQuotations.length > 0) {
      setSelectedWinningVendors(prev => {
        // إذا كان المستخدم قد اختار موردين بالفعل أثناء عمله بالصفحة، لا نقوم بإعادة الكتابة عليها
        if (Object.keys(prev).length > 0) return prev;

        const initial: Record<number, number> = {};
        // 1. استعادة الترسية السابقة المحفوظة في بيانات الطلب إن وجدت
        let pData: any = currentSelectedRequest?.programData;
        while (typeof pData === "string") {
          try { pData = JSON.parse(pData); } catch { break; }
        }
        let awarded = pData?.awardedItemVendors;
        if (Array.isArray(awarded) && awarded.length > 0) {
          awarded.forEach((sel: any) => {
            if (sel.boqItemId && sel.quotationId) {
              initial[sel.boqItemId] = sel.quotationId;
            }
          });
        }

        // 2. للبنود التي لم يتم تحديدها، فحص العروض المعتمدة أو العرض الوحيد
        boqData.items.forEach((item: any) => {
          if (!initial[item.id]) {
            const acceptedQuote = allQuotations.find((q: any) => {
              if (q.status !== 'accepted' && q.status !== 'approved') return false;
              const offer = getOfferForItem(item, q, boqData.items.length);
              return offer !== null;
            });
            if (acceptedQuote) {
              initial[item.id] = acceptedQuote.id;
            } else {
              const offers = allQuotations.filter((q: any) => {
                const offer = getOfferForItem(item, q, boqData.items.length);
                return offer !== null;
              });
              if (offers.length === 1) {
                initial[item.id] = offers[0].id;
              }
            }
          }
        });

        return initial;
      });
    }
  }, [isSedanaProgram, boqData?.items, allQuotations, currentSelectedRequest]);


  // دالة موحدة لاستخراج عرض المورد الفعلي لبند معين (تقبل السعر 0 وتستبعد البنود غير المسعرة)
  const getOfferForItem = (item: any, quotation: any, totalBoqItemsCount: number = 1) => {
    if (!item || !quotation) return null;
    const itemsArr = parseQuotationItems(quotation.items);
    const qty = parseFloat(String(item.quantity || 1).replace(/,/g, '')) || 1;
    const totAmount = parseFloat(String(quotation.totalAmount || "0").replace(/,/g, ''));

    if (itemsArr && itemsArr.length > 0) {
      let itemOffer = itemsArr.find((it: any) => {
        if (!it) return false;
        const itBoqId = it.boqItemId ?? it.boq_item_id ?? it.itemId ?? it.id;
        if (itBoqId !== undefined && String(itBoqId) === String(item.id)) {
          return true;
        }
        const itName = String(it.itemName ?? it.item_name ?? it.name ?? it.title ?? "").trim().toLowerCase();
        const targetName = String(item.itemName || "").trim().toLowerCase();
        return itName && targetName && (itName === targetName || targetName.includes(itName) || itName.includes(targetName));
      });

      if (itemOffer) {
        const rawUnitPrice = itemOffer.unitPrice ?? itemOffer.unit_price ?? itemOffer.price ?? itemOffer.rate ?? itemOffer.amount;
        const rawTotPrice = itemOffer.totalPrice ?? itemOffer.total_price;

        // فحص ما إذا كان البند مسعراً فعلياً (يقبل السعر 0 كعرض صحيح)
        if (rawUnitPrice !== undefined && rawUnitPrice !== null && String(rawUnitPrice).trim() !== "") {
          const uPrice = parseFloat(String(rawUnitPrice).replace(/,/g, ''));
          if (!isNaN(uPrice) && uPrice >= 0) {
            let tPrice = rawTotPrice !== undefined && rawTotPrice !== null && String(rawTotPrice).trim() !== ""
              ? parseFloat(String(rawTotPrice).replace(/,/g, ''))
              : uPrice * qty;
            if (isNaN(tPrice) || tPrice < 0) tPrice = uPrice * qty;
            return {
              unitPrice: uPrice,
              totalPrice: tPrice,
            };
          }
        } else if (rawTotPrice !== undefined && rawTotPrice !== null && String(rawTotPrice).trim() !== "") {
          const tPrice = parseFloat(String(rawTotPrice).replace(/,/g, ''));
          if (!isNaN(tPrice) && tPrice >= 0) {
            return {
              unitPrice: qty > 0 ? tPrice / qty : 0,
              totalPrice: tPrice,
            };
          }
        }
      }

      // المورد أدخل قائمة بنود ولكن هذا البند لم يتم تسعيره، فيستثنى من الترسية ولا يظهر للمورد
      return null;
    }

    // إذا لم تكن هناك قائمة بنود تفصيلية، فقط لغير برنامج سدانة يمكن توزيع المبلغ الإجمالي
    if (!isSedanaProgram && totAmount > 0) {
      const itemsCount = totalBoqItemsCount || 1;
      const itemTotal = totAmount / itemsCount;
      const itemUnitPrice = itemTotal / qty;
      return {
        unitPrice: itemUnitPrice,
        totalPrice: itemTotal,
      };
    }

    return null;
  };

  // حساب إجمالي التكلفة بناءً على عروض الموردين الفائزين المحددين لكل بند أو الأسعار المعتمدة مسبقاً
  const totalSelectedItemsCost = useMemo(() => {
    if (!boqData?.items) return 0;
    return boqData.items.reduce((sum: number, item: any) => {
      const qId = selectedWinningVendors[item.id];
      if (qId) {
        const quotation = allQuotations.find((q: any) => q.id === qId);
        if (quotation) {
          const offer = getOfferForItem(item, quotation, boqData.items.length);
          if (offer && typeof offer.totalPrice === 'number') return sum + offer.totalPrice;
        }
      }
      const savedTot = item.totalPrice ? parseFloat(String(item.totalPrice).replace(/,/g, '')) : 0;
      if (savedTot > 0) return sum + savedTot;
      const savedUnit = item.unitPrice ? parseFloat(String(item.unitPrice).replace(/,/g, '')) : 0;
      const qty = parseFloat(String(item.quantity || 1).replace(/,/g, '')) || 1;
      return sum + (savedUnit * qty);
    }, 0);
  }, [boqData?.items, selectedWinningVendors, allQuotations]);

  // حفظ تفكيك الشراء واعتماد الموردين المحددين لكل بند
  const handleApproveItemSelections = () => {
    if (!selectedRequestId) return;
    if (!boqData?.items || boqData.items.length === 0) return;

    const selections: Array<{
      boqItemId: number;
      quotationId: number;
      unitPrice: number;
      totalPrice: number;
      supplierName?: string;
    }> = [];

    for (const item of boqData.items) {
      const qId = selectedWinningVendors[item.id];
      if (qId) {
        const quotation = allQuotations.find((q: any) => q.id === qId);
        if (!quotation) continue;
        const offer = getOfferForItem(item, quotation, boqData.items.length);
        if (offer) {
          selections.push({
            boqItemId: item.id,
            quotationId: qId,
            unitPrice: offer.unitPrice,
            totalPrice: offer.totalPrice,
            supplierName: quotation?.supplierName || undefined,
          });
        }
      }
    }

    if (selections.length === 0) {
      toast.error("يرجى اختيار مورد واحد على الأقل للبنود قبل الحفظ والاعتماد");
      return;
    }

    approveSedanaMultiVendorMutation.mutate({
      requestId: parseInt(selectedRequestId),
      itemVendorSelections: selections,
      advanceStage: true,
    });
  };

  // قائمة الموردين المشاركين بعروض أسعار وتفاصيل مشاركتهم وترسيتهم في سدانة
  const participatingVendors = useMemo(() => {
    if (!isSedanaProgram || !boqData?.items) return [];
    return allQuotations.map((quotation: any) => {
      let offeredCount = 0;
      let awardedCount = 0;
      let awardedTotal = 0;

      boqData.items.forEach((item: any) => {
        const offer = getOfferForItem(item, quotation, boqData.items.length);
        if (offer) {
          offeredCount++;
          if (selectedWinningVendors[item.id] === quotation.id) {
            awardedCount++;
            awardedTotal += offer.totalPrice;
          }
        }
      });

      return {
        quotation,
        quotationId: quotation.id,
        supplierId: quotation.supplierId,
        supplierName: quotation.supplierName || `عرض #${quotation.quotationNumber}`,
        quotationNumber: quotation.quotationNumber,
        offeredCount,
        awardedCount,
        awardedTotal,
        totalAmount: parseFloat(String(quotation.totalAmount || "0").replace(/,/g, '')),
      };
    }).filter(v => v.offeredCount > 0);
  }, [isSedanaProgram, boqData?.items, allQuotations, selectedWinningVendors]);

  // إحصائيات الترسية لبرنامج سدانة
  const totalBoqItemsCount = boqData?.items?.length || 0;
  const assignedItemsCount = useMemo(() => {
    if (!boqData?.items) return 0;
    return boqData.items.filter((item: any) => Boolean(selectedWinningVendors[item.id])).length;
  }, [boqData?.items, selectedWinningVendors]);
  const unassignedItemsCount = Math.max(0, totalBoqItemsCount - assignedItemsCount);
  const awardProgressPercentage = totalBoqItemsCount > 0 ? Math.round((assignedItemsCount / totalBoqItemsCount) * 100) : 0;
  const winningVendorsCount = useMemo(() => {
    const ids = new Set<number>();
    if (!boqData?.items) return 0;
    boqData.items.forEach((item: any) => {
      const qId = selectedWinningVendors[item.id];
      if (qId) ids.add(qId);
    });
    return ids.size;
  }, [boqData?.items, selectedWinningVendors]);

  // حساب إجمالي الوفر التقديري مقارنة بأعلى الأسعار المعروضة لكل بند
  const estimatedSavings = useMemo(() => {
    if (!boqData?.items) return 0;
    let maxCost = 0;
    let chosenCost = 0;

    boqData.items.forEach((item: any) => {
      const validOffers = allQuotations.flatMap((q: any) => {
        const offer = getOfferForItem(item, q, boqData.items.length);
        return offer ? [offer.totalPrice] : [];
      });

      if (validOffers.length > 1) {
        maxCost += Math.max(...validOffers);
        const qId = selectedWinningVendors[item.id];
        if (qId) {
          const quotation = allQuotations.find((q: any) => q.id === qId);
          const offer = quotation ? getOfferForItem(item, quotation, boqData.items.length) : null;
          if (offer && typeof offer.totalPrice === 'number') {
            chosenCost += offer.totalPrice;
          } else {
            chosenCost += Math.min(...validOffers);
          }
        } else {
          chosenCost += Math.min(...validOffers);
        }
      }
    });

    return Math.max(0, maxCost - chosenCost);
  }, [boqData?.items, selectedWinningVendors, allQuotations]);

  // عدد البنود التي يتنافس عليها أكثر من مورد
  const multipleOffersCount = useMemo(() => {
    if (!boqData?.items) return 0;
    return boqData.items.filter((item: any) => {
      const validOffers = allQuotations.filter((quote: any) => {
        const offer = getOfferForItem(item, quote, boqData.items.length);
        return offer !== null;
      });
      return validOffers.length > 1;
    }).length;
  }, [boqData?.items, allQuotations]);

  // الإجراء الذكي: الترسية التلقائية للأقل سعراً لجميع البنود
  const handleAutoSelectLowestPrices = () => {
    if (!boqData?.items || boqData.items.length === 0) return;
    const newSelections: Record<number, number> = { ...selectedWinningVendors };
    let count = 0;

    boqData.items.forEach((item: any) => {
      const offers = allQuotations.flatMap((quotation: any) => {
        const offer = getOfferForItem(item, quotation, boqData.items.length);
        if (offer) {
          return [{ quotationId: quotation.id, unitPrice: offer.unitPrice }];
        }
        return [];
      });

      if (offers.length > 0) {
        offers.sort((a, b) => a.unitPrice - b.unitPrice);
        newSelections[item.id] = offers[0].quotationId;
        count++;
      }
    });

    setSelectedWinningVendors(newSelections);
    toast.success(`تم اختيار العرض الأقل سعراً تلقائياً لـ ${count} بند بنجاح`);
  };

  // ترسية كافة بنود مورد معين
  const handleAwardAllForVendor = (quotationId: number) => {
    if (!boqData?.items) return;
    const vendor = participatingVendors.find(v => v.quotationId === quotationId);
    const newSelections: Record<number, number> = { ...selectedWinningVendors };
    let count = 0;

    boqData.items.forEach((item: any) => {
      const offer = getOfferForItem(item, vendor?.quotation, boqData.items.length);
      if (offer) {
        newSelections[item.id] = quotationId;
        count++;
      }
    });

    setSelectedWinningVendors(newSelections);
    toast.success(`تمت ترسية ${count} بند على ${vendor?.supplierName || "المورد"} بنجاح`);
  };

  // إلغاء ترسية بنود مورد معين
  const handleClearVendorAward = (quotationId: number) => {
    const newSelections = { ...selectedWinningVendors };
    let count = 0;
    Object.entries(newSelections).forEach(([itemId, qId]) => {
      if (qId === quotationId) {
        delete newSelections[Number(itemId)];
        count++;
      }
    });
    setSelectedWinningVendors(newSelections);
    toast.info(`تم إلغاء ترسية ${count} بند من هذا المورد`);
  };

  // إعادة ضبط اختيارات الترسية
  const handleResetAllSelections = () => {
    setSelectedWinningVendors({});
    toast.info("تمت إعادة ضبط جميع اختيارات الموردين");
  };

  // فلترة بنود جدول الكميات حسب البحث
  const filteredBoqItems = useMemo(() => {
    if (!boqData?.items) return [];
    return boqData.items.filter((item: any) => {
      if (sedanaItemSearch.trim()) {
        const q = sedanaItemSearch.trim().toLowerCase();
        const matchName = String(item.itemName || "").toLowerCase().includes(q);
        const matchDesc = String(item.itemDescription || "").toLowerCase().includes(q);
        const matchCat = String(item.category || "").toLowerCase().includes(q);
        if (!matchName && !matchDesc && !matchCat) return false;
      }

      return true;
    });
  }, [boqData?.items, sedanaItemSearch]);

  const deleteBoqItemMutation = trpc.projects.deleteBOQItem.useMutation({
    onSuccess: () => {
      toast.success("تم حذف البند بنجاح");
      refetchBOQ();
    },
    onError: (error: any) => {
      toast.error(error.message || "حدث خطأ أثناء حذف البند");
    },
  });

  const handleDeleteBoqItem = (id: number) => {
    if (!canDeleteBoq) return;
    if (hasAcceptedQuotation) {
      toast.error("لا يمكن حذف بند من جدول الكميات بعد اعتماد عرض السعر");
      return;
    }
    if (confirm("هل أنت متأكد من حذف هذا البند من جدول الكميات؟")) {
      deleteBoqItemMutation.mutate({ id, permissionScope: isSedanaProgram ? "boq" : "quotations" });
    }
  };

  // مزامنة بنود التسعير مع جدول الكميات مع الاحتفاظ بالأسعار المدخلة في العرض الحالي.
  useEffect(() => {
    if (!showAddDialog || !boqData?.items) {
      setQuotationItems(previous => previous.length ? [] : previous);
      return;
    }
    setQuotationItems(previous => {
      const pricedById = new Map(previous.map(item => [item.boqItemId, item]));
      return boqData.items.map(item => {
        const quantity = parseFloat(item.quantity);
        const priced = pricedById.get(item.id);
        const unitPrice = priced?.unitPrice ?? "";
        let totalPrice = priced?.totalPrice ?? 0;
        if (priced && priced.quantity !== quantity) totalPrice = (parseFloat(unitPrice) || 0) * quantity;
        return {
          boqItemId: item.id, itemName: item.itemName, quantity, unit: item.unit ?? "", unitPrice, totalPrice,
        };
      });
    });
  }, [showAddDialog, boqData]);

  // إضافة عرض سعر
  const addQuotationMutation = trpc.projects.createQuotation.useMutation({
    onSuccess: () => {
      if (showAddLinkDialog) {
        toast.success("تم إضافة الرابط بنجاح");
        setShowAddLinkDialog(false);
        setLinkName("");
        setLinkUrl("");
      } else {
        toast.success("تم إضافة عرض السعر بنجاح");
        setShowAddDialog(false);
        resetForm();
      }
      refetchQuotations();
    },
    onError: (error: any) => {
      const errorMessage = error.message?.substring(0, 200) || "حدث خطأ أثناء إضافة عرض السعر";
      toast.error(errorMessage);
    },
  });

  const downloadQuotationTemplate = async (supplierIdToUse?: string) => {
    if (!canDownloadTemplate) return;
    const targetSupplierId = supplierIdToUse || templateSupplierId;
    const selectedSupplier = (suppliers || []).find((s: any) => s.id.toString() === targetSupplierId);
    const supplierNameToUse = selectedSupplier?.name || "";

    if (!targetSupplierId || !supplierNameToUse) {
      toast.error("يرجى اختيار المورد من القائمة أولاً");
      return;
    }

    if (!boqData?.items || boqData.items.length === 0) {
      toast.error("لا توجد بنود في جدول الكميات لتسعيرها");
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet("QuotationTemplate", {
        views: [{ showGridLines: true, rightToLeft: true }]
      });

      // 1. تفعيل حماية ورقة العمل لمنع تعديل الخلايا المقفلة (اسم المورد والبنود)
      await worksheet.protect("Tamam2026", {
        selectLockedCells: true,
        selectUnlockedCells: true,
        formatCells: false,
        formatColumns: false,
        formatRows: false,
        insertColumns: false,
        insertRows: false,
        insertHyperlinks: false,
        deleteColumns: false,
        deleteRows: false,
        sort: false,
        autoFilter: false,
        pivotTables: false
      });

      // 2. ورقة عمل مخفية للموردين
      const supplierSheet = workbook.addWorksheet("SuppliersData");
      supplierSheet.state = "hidden";
      supplierSheet.getCell("A1").value = supplierNameToUse;

      // 3. تصميم الواجهة الرئيسية لعرض السعر
      const a1Cell = worksheet.getCell("A1");
      a1Cell.value = "المورد *";
      a1Cell.font = { bold: true };
      a1Cell.protection = { locked: true };

      const b1Cell = worksheet.getCell("B1");
      b1Cell.value = supplierNameToUse; // كتابة اسم المورد المختار
      b1Cell.font = { bold: true, color: { argb: "FF1E3A8A" } };
      b1Cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE0F2FE" }
      };
      b1Cell.protection = { locked: true }; // قفل الخلية كلياً لمنع التعديل

      const a2Cell = worksheet.getCell("A2");
      a2Cell.value = "تاريخ انتهاء صلاحية العرض";
      a2Cell.font = { bold: true };
      a2Cell.protection = { locked: true };

      const b2Cell = worksheet.getCell("B2");
      b2Cell.value = ""; // خلية التاريخ
      b2Cell.note = "يرجى كتابة التاريخ بصيغة السنة-الشهر-اليوم YYYY-MM-DD";
      b2Cell.protection = { locked: false }; // السماح بإدخال التاريخ

      // صف فارغ
      worksheet.addRow([]);

      // صف العناوين للبنود
      const headerRow = worksheet.addRow(["اسم البند", "الوحدة", "الكمية", "سعر الوحدة *"]);
      headerRow.font = { bold: true };
      headerRow.eachCell((cell) => {
        cell.protection = { locked: true };
      });

      // إدراج بنود جدول الكميات
      boqData.items.forEach((item: any) => {
        const row = worksheet.addRow([
          item.itemName,
          item.unit,
          parseFloat(item.quantity),
          "" // حقل سعر الوحدة فارغ للتعبئة
        ]);
        row.getCell(1).protection = { locked: true };
        row.getCell(2).protection = { locked: true };
        row.getCell(3).protection = { locked: true };
        row.getCell(4).protection = { locked: false }; // السماح بإدخال السعر
      });

      // تنسيقات الأعمدة
      worksheet.getColumn(1).width = 40;
      worksheet.getColumn(2).width = 15;
      worksheet.getColumn(3).width = 15;
      worksheet.getColumn(4).width = 20;

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = window.URL.createObjectURL(blob);
      const currentReq = (singleRequestData as any)?.request || allRequestsList.find((r: any) => r.id.toString() === selectedRequestId);
      const projectNameStr = currentReq?.projectName || currentReq?.mosqueName || currentReq?.title || currentReq?.requestNumber || "";

      let projectPart = "";
      if (projectNameStr) {
        const clean = projectNameStr.replace(/[\/\\?%*:|"<>]/g, "_").trim();
        projectPart = clean.startsWith("مشروع") ? clean : `مشروع_${clean}`;
      }
      const cleanSupplierName = supplierNameToUse.replace(/[\/\\?%*:|"<>]/g, "_").trim();
      const fileName = projectPart
        ? `قالب_عرض_سعر_${projectPart}_${cleanSupplierName}.xlsx`
        : `قالب_عرض_سعر_${cleanSupplierName}.xlsx`;

      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success(`تم تحميل قالب عرض السعر للمورد (${supplierNameToUse}) بنجاح`);
      setShowDownloadTemplateDialog(false);
    } catch (error) {
      console.error("Failed to generate Quotation template:", error);
      toast.error("حدث خطأ أثناء تحميل القالب");
    }
  };

  const handleQuotationExcelUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canUploadTemplate) return;
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        const workbook = XLSX.read(new Uint8Array(buffer), { type: "array" });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });

        if (rows.length < 4) {
          toast.error("الملف فارغ أو لا يحتوي على بنود التسعير");
          return;
        }

        // 1. قراءة المورد من خلية B1
        const row0 = rows[0] as any[];
        const supplierName = row0 && row0.length > 1 ? String(row0[1]).trim() : "";
        if (supplierName) {
          const matchedSupplier = (suppliers || []).find((s: any) => s.name.trim() === supplierName);
          if (matchedSupplier) {
            setSelectedSupplierId(matchedSupplier.id.toString());
            toast.info(`تم تحديد المورد: ${matchedSupplier.name}`);
          } else {
            toast.warning(`لم يتم العثور على مورد مطابق لـ "${supplierName}" في النظام`);
          }
        }

        // 2. قراءة تاريخ الانتهاء من خلية B2
        const row1 = rows[1] as any[];
        let validUntilStr = row1 && row1.length > 1 ? String(row1[1]).trim() : "";
        if (validUntilStr) {
          if (/^\d+(\.\d+)?$/.test(validUntilStr)) {
            const dateNum = parseFloat(validUntilStr);
            const dateObj = new Date(Math.round((dateNum - 25569) * 86400 * 1000));
            validUntilStr = dateObj.toISOString().split("T")[0];
          } else {
            const parsedDate = new Date(validUntilStr);
            if (!isNaN(parsedDate.getTime())) {
              validUntilStr = parsedDate.toISOString().split("T")[0];
            }
          }
          setFormData(prev => ({ ...prev, validUntil: validUntilStr }));
        }

        // 3. قراءة البنود والأسعار بدءاً من السطر الخامس
        const headers = (rows[3] as any[]).map(h => String(h || "").trim().toLowerCase());
        const nameIdx = headers.findIndex(h => h.includes("اسم البند") || h === "name");
        const priceIdx = headers.findIndex(h => h.includes("سعر الوحدة") || h === "price");

        if (nameIdx === -1 || priceIdx === -1) {
          toast.error("الملف غير مطابق للقالب. يجب وجود أعمدة: اسم البند وسعر الوحدة.");
          return;
        }

        const priceMap: Record<string, string> = {};
        for (let i = 4; i < rows.length; i++) {
          const row = rows[i] as any[];
          if (!row || row.length === 0) continue;

          const itemName = row[nameIdx];
          const priceVal = row[priceIdx];

          if (itemName && priceVal !== undefined && priceVal !== null && String(priceVal).trim() !== "") {
            const priceNum = parseFloat(String(priceVal));
            if (!isNaN(priceNum) && priceNum >= 0) {
              priceMap[String(itemName).trim()] = priceNum.toString();
            }
          }
        }

        setQuotationItems(prev => {
          let updatedCount = 0;
          const updated = prev.map(item => {
            const importedPrice = priceMap[item.itemName.trim()];
            if (importedPrice !== undefined) {
              updatedCount++;
              const price = parseFloat(importedPrice);
              return {
                ...item,
                unitPrice: importedPrice,
                totalPrice: price * item.quantity
              };
            }
            return item;
          });

          if (updatedCount > 0) {
            toast.success(`تم استيراد أسعار لـ ${updatedCount} بنود من ملف Excel بنجاح`);
          } else {
            toast.warning("لم يتم العثور على أي أسعار مطابقة لبنود جدول الكميات");
          }
          return updated;
        });

      } catch (error) {
        console.error("Failed to parse Excel file:", error);
        toast.error("فشل قراءة ملف Excel، يرجى التأكد من صيغة الملف وجودته");
      }
    };

    reader.readAsArrayBuffer(file);
    e.target.value = "";
  };

  const downloadBulkQuotationTemplate = async () => {
    if (!canDownloadTemplate) return;
    if (!boqData?.items || boqData.items.length === 0) {
      toast.error("لا توجد بنود في جدول الكميات لتسعيرها");
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet("QuotationsTemplate", {
        views: [{ showGridLines: true, rightToLeft: true }]
      });

      // 1. إضافة ورقة عمل مخفية للموردين
      const supplierSheet = workbook.addWorksheet("SuppliersData");
      supplierSheet.state = "hidden";
      
      const supplierNames = (suppliers || []).map((s: any) => s.name);
      if (supplierNames.length === 0) {
        supplierNames.push("لا يوجد موردين نشطين");
      }

      supplierNames.forEach((name, index) => {
        supplierSheet.getCell(`A${index + 1}`).value = name;
      });

      // 2. تصميم الواجهة الرئيسية لعروض الأسعار المتعددة
      const borderThin = {
        top: { style: "thin" as const, color: { argb: "FFD1D5DB" } },
        bottom: { style: "thin" as const, color: { argb: "FFD1D5DB" } },
        left: { style: "thin" as const, color: { argb: "FFD1D5DB" } },
        right: { style: "thin" as const, color: { argb: "FFD1D5DB" } }
      };

      // دالة لتوليد اسم العمود من الرقم (1 = A, 2 = B, 3 = C, 4 = D...)
      const getColLetter = (n: number): string => {
        let letter = "";
        while (n > 0) {
          let temp = (n - 1) % 26;
          letter = String.fromCharCode(65 + temp) + letter;
          n = Math.floor((n - temp) / 26);
        }
        return letter;
      };

      // عناوين الجنب
      const cellA1 = worksheet.getCell("A1");
      cellA1.value = "اسم المورد *";
      cellA1.font = { name: "Arial", size: 10, bold: true };
      cellA1.alignment = { horizontal: "right", vertical: "middle" };
      cellA1.border = borderThin;

      const cellA2 = worksheet.getCell("A2");
      cellA2.value = "تاريخ صلاحية العرض (YYYY-MM-DD)";
      cellA2.font = { name: "Arial", size: 10, bold: true };
      cellA2.alignment = { horizontal: "right", vertical: "middle" };
      cellA2.border = borderThin;

      // خلايا التوضيح للأعمدة B, C
      ["B1", "C1", "B2", "C2"].forEach(cellId => {
        const cell = worksheet.getCell(cellId);
        cell.border = borderThin;
      });

      // تحديد عدد الأعمدة للموردين: نمنحهم 50 عموداً كاملاً لتسعير عدد غير محدود من الموردين
      const activeSupplierCount = suppliers ? suppliers.length : 0;
      const totalSupplierCols = Math.max(activeSupplierCount + 30, 50); // إتاحة 50 عموداً على الأقل
      
      const supplierCols: string[] = [];
      for (let i = 0; i < totalSupplierCols; i++) {
        supplierCols.push(getColLetter(i + 4));
      }
      
      supplierCols.forEach((col, idx) => {
        const cellSupplier = worksheet.getCell(`${col}1`);
        if (suppliers && idx < suppliers.length) {
          cellSupplier.value = suppliers[idx].name;
        } else {
          // تركه فارغاً تماماً بدلاً من الكلمات الإرشادية ليكون الملف نظيفاً
          cellSupplier.value = "";
        }
        cellSupplier.font = { name: "Arial", size: 10, bold: true };
        cellSupplier.alignment = { horizontal: "center", vertical: "middle" };
        cellSupplier.border = borderThin;

        // القائمة المنسدلة متاحة للجميع
        cellSupplier.dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: [`SuppliersData!$A$1:$A$${supplierNames.length}`],
          showErrorMessage: true,
          errorTitle: "خطأ في اختيار المورد",
          error: "يرجى اختيار المورد من القائمة المنسدلة المتاحة"
        };
        
        const cellDate = worksheet.getCell(`${col}2`);
        cellDate.value = "";
        cellDate.alignment = { horizontal: "center", vertical: "middle" };
        cellDate.border = borderThin;
        cellDate.note = "يرجى كتابة التاريخ بصيغة السنة-الشهر-اليوم YYYY-MM-DD";
      });

      worksheet.addRow([]);

      const headers = ["اسم البند", "الوحدة", "الكمية"];
      supplierCols.forEach((col, idx) => {
        if (suppliers && idx < suppliers.length) {
          headers.push(`سعر ${suppliers[idx].name} (ريال)`);
        } else {
          headers.push(`سعر المورد (ريال)`);
        }
      });

      const headerRow = worksheet.addRow(headers);
      headerRow.height = 28;
      headerRow.eachCell((cell) => {
        cell.font = { name: "Arial", size: 10, bold: true };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = borderThin;
      });

      boqData.items.forEach((item: any) => {
        const rowData = [
          item.itemName,
          item.unit,
          parseFloat(item.quantity)
        ];
        for (let i = 0; i < totalSupplierCols; i++) {
          rowData.push("");
        }

        const row = worksheet.addRow(rowData);
        row.height = 24;
        row.eachCell((cell, colNum) => {
          cell.font = { name: "Arial", size: 10 };
          cell.border = borderThin;
          if (colNum === 1) {
            cell.alignment = { horizontal: "right", vertical: "middle" };
          } else if (colNum === 2 || colNum === 3) {
            cell.alignment = { horizontal: "center", vertical: "middle" };
          } else {
            cell.alignment = { horizontal: "center", vertical: "middle" };
            cell.numFmt = "#,##0.00";
          }
        });
      });

      worksheet.getColumn(1).width = 45;
      worksheet.getColumn(2).width = 15;
      worksheet.getColumn(3).width = 15;
      supplierCols.forEach((col, idx) => {
        const colNum = idx + 4;
        worksheet.getColumn(colNum).width = 25;
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = window.URL.createObjectURL(blob);
      const currentReq = (singleRequestData as any)?.request || allRequestsList.find((r: any) => r.id.toString() === selectedRequestId);
      const projectNameStr = currentReq?.projectName || currentReq?.mosqueName || currentReq?.title || currentReq?.requestNumber || "";

      let projectPart = "";
      if (projectNameStr) {
        const clean = projectNameStr.replace(/[\/\\?%*:|"<>]/g, "_").trim();
        projectPart = clean.startsWith("مشروع") ? clean : `مشروع_${clean}`;
      }
      const fileName = projectPart ? `قالب_عروض_أسعار_متعددة_${projectPart}.xlsx` : "قالب_عروض_أسعار_متعددة.xlsx";
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success("تم تحميل قالب عروض الأسعار المتعددة بنجاح");
    } catch (error) {
      console.error("Failed to generate bulk quotation template:", error);
      toast.error("حدث خطأ أثناء تحميل القالب");
    }
  };

  const handleBulkQuotationExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canUploadTemplate) return;
    const file = e.target.files?.[0];
    if (!file) return;
    if (!selectedRequestId) {
      toast.error("يرجى تحديد الطلب أولاً");
      return;
    }
    if (!boqData?.items || boqData.items.length === 0) {
      toast.error("لا توجد بنود في جدول الكميات لتسعيرها");
      return;
    }

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        const workbook = XLSX.read(new Uint8Array(buffer), { type: "array" });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });

        if (rows.length < 4) {
          toast.error("الملف فارغ أو لا يحتوي على بنود التسعير");
          return;
        }

        const row0 = rows[0] as any[];
        const row1 = rows[1] as any[];
        const headers = (rows[3] as any[]).map(h => String(h || "").trim().toLowerCase());

        const nameIdx = headers.findIndex(h => h.includes("اسم البند") || h === "name");

        if (nameIdx === -1) {
          toast.error("الملف غير مطابق للقالب. يجب وجود عمود اسم البند.");
          return;
        }

        const supplierColsIndices: number[] = [];
        for (let colIdx = 3; colIdx < row0.length; colIdx++) {
          const sName = row0[colIdx] ? String(row0[colIdx]).trim() : "";
          if (sName && !sName.includes("اختر المورد")) {
            supplierColsIndices.push(colIdx);
          }
        }

        if (supplierColsIndices.length === 0) {
          toast.error("لم يتم العثور على أي أسماء موردين في الصف الأول من الملف المرفوع");
          return;
        }

        toast.info(`جاري معالجة ${supplierColsIndices.length} عروض أسعار...`);
        let importedCount = 0;
        let failedCount = 0;
        const processedSupplierIds = new Set<number>();

        for (const colIdx of supplierColsIndices) {
          const supplierName = String(row0[colIdx]).trim();
          const matchedSupplier = (suppliers || []).find((s: any) => s.name.trim() === supplierName);

          if (!matchedSupplier) {
            toast.error(`المورد "${supplierName}" غير مسجل في النظام، تم تخطي هذا العمود`);
            failedCount++;
            continue;
          }

          // 1. التحقق مما إذا كان المورد لديه عرض سعر مسبق في النظام
          const alreadyInDb = quotationsData?.quotations?.some((q: any) => q.supplierId === matchedSupplier.id);
          if (alreadyInDb) {
            toast.error(`المورد "${supplierName}" لديه عرض سعر مسجل مسبقاً، تم تخطي هذا العمود`);
            failedCount++;
            continue;
          }

          // 2. التحقق من التكرار داخل نفس ملف الإكسل المرفوع (نأخذ أول عمود فقط)
          if (processedSupplierIds.has(matchedSupplier.id)) {
            toast.warning(`المورد "${supplierName}" مكرر في ملف Excel، تم أخذ عرض السعر الأول وتخطي المكرر`);
            continue;
          }

          processedSupplierIds.add(matchedSupplier.id);

          let validUntil: Date | undefined = undefined;
          let validUntilStr = row1 && row1.length > colIdx ? String(row1[colIdx]).trim() : "";
          if (validUntilStr) {
            if (/^\d+(\.\d+)?$/.test(validUntilStr)) {
              const dateNum = parseFloat(validUntilStr);
              validUntil = new Date(Math.round((dateNum - 25569) * 86400 * 1000));
            } else {
              const parsedDate = new Date(validUntilStr);
              if (!isNaN(parsedDate.getTime())) {
                validUntil = parsedDate;
              }
            }
          }

          const items: any[] = [];
          let totalAmount = 0;

          for (let i = 4; i < rows.length; i++) {
            const row = rows[i] as any[];
            if (!row || row.length === 0) continue;

            const itemName = row[nameIdx] ? String(row[nameIdx]).trim() : "";
            if (!itemName) continue;

            const boqItem = boqData.items.find((item: any) => item.itemName.trim() === itemName);
            if (!boqItem) continue;

            const priceVal = row[colIdx];
            const priceNum = priceVal !== undefined && priceVal !== null && String(priceVal).trim() !== "" 
              ? parseFloat(String(priceVal)) 
              : 0;

            const quantity = parseFloat(boqItem.quantity);
            const itemTotalPrice = (priceNum || 0) * quantity;
            totalAmount += itemTotalPrice;

            items.push({
              boqItemId: boqItem.id,
              itemName: boqItem.itemName,
              quantity,
              unit: boqItem.unit,
              unitPrice: priceNum || 0,
              totalPrice: itemTotalPrice
            });
          }

          if (items.length === 0) {
            toast.error(`لا توجد أسعار صالحة لعرض سعر المورد: ${supplierName}`);
            failedCount++;
            continue;
          }

          try {
            await addQuotationMutation.mutateAsync({
              entryMethod: "template",
              requestId: parseInt(selectedRequestId),
              supplierId: matchedSupplier.id,
              totalAmount,
              finalAmount: totalAmount,
              validUntil,
              items,
              includesTax: false,
              notes: "تم الاستيراد تلقائياً من ملف Excel متعدد"
            });
            importedCount++;
          } catch (error: any) {
            console.error(`Failed to create quotation for ${supplierName}:`, error);
            toast.error(`فشل حفظ عرض سعر المورد: ${supplierName}`);
            failedCount++;
          }
        }

        if (importedCount > 0) {
          toast.success(`تم بنجاح استيراد وحفظ ${importedCount} عروض أسعار للموردين`);
          refetchQuotations();
        }
        if (failedCount > 0) {
          toast.warning(`فشل استيراد ${failedCount} عروض أسعار`);
        }

      } catch (error) {
        console.error("Failed to parse bulk Excel file:", error);
        toast.error("فشل قراءة ملف Excel، يرجى التأكد من صيغة الملف وجودته");
      }
    };

    reader.readAsArrayBuffer(file);
    e.target.value = "";
  };

  // اعتماد عرض سعر
  const approveQuotationMutation = trpc.projects.updateQuotationStatus.useMutation({
    onSuccess: () => {
      toast.success("تم تحديث حالة عرض السعر بنجاح");
      refetchQuotations();
      setShowApproveDialog(false);
      setSelectedQuotationForApproval(null);
    },
    onError: (error: any) => {
      toast.error(error.message || "حدث خطأ أثناء تحديث حالة عرض السعر");
    },
  });

  // بدء التفاوض
  const startNegotiationMutation = trpc.projects.startNegotiation.useMutation({
    onSuccess: () => {
      toast.success("تم بدء التفاوض بنجاح");
      refetchQuotations();
    },
    onError: (error: any) => {
      toast.error(error.message || "حدث خطأ أثناء بدء التفاوض");
    },
  });

  // حفظ نتيجة التفاوض
  const saveNegotiationMutation = trpc.projects.saveNegotiationResult.useMutation({
    onSuccess: () => {
      toast.success("تم حفظ نتيجة التفاوض بنجاح");
      setShowNegotiationDialog(false);
      setSelectedQuotationForNegotiation(null);
      setNegotiatedAmount("");
      setNegotiationNotes("");
      refetchQuotations();
    },
    onError: (error: any) => {
      toast.error(error.message || "حدث خطأ أثناء حفظ نتيجة التفاوض");
    },
  });

  // اعتماد بعد التفاوض
  const approveAfterNegotiationMutation = trpc.projects.approveQuotationAfterNegotiation.useMutation({
    onSuccess: (data) => {
      toast.success(`تم اعتماد العرض بمبلغ ${data.approvedAmount?.toLocaleString()} ريال`);
      refetchQuotations();
    },
    onError: (error: any) => {
      toast.error(error.message || "حدث خطأ أثناء اعتماد العرض");
    },
  });

  const resetForm = () => {
    setFormData({
      quotationNumber: "",
      validUntil: "",
      notes: "",
      includesTax: false,
      taxRate: "15.00",
      discountType: "" as "" | "none" | "percentage" | "fixed",
      discountValue: "",
    });
    setSelectedSupplierId("");
    setQuotationItems([]);
  };

  // تحديث سعر بند
  const updateItemPrice = (index: number, unitPrice: string) => {
    setQuotationItems((prev) => {
      const updated = [...prev];
      const price = parseFloat(unitPrice) || 0;
      updated[index] = {
        ...updated[index],
        unitPrice,
        totalPrice: price * updated[index].quantity,
      };
      return updated;
    });
  };

  const updateItemUnit = (boqItemId: number, unit: string) => {
    const requestId = Number(selectedRequestId);
    if (!canSaveQuotationUnit || saveQuotationUnit.isPending || addQuotationMutation.isPending || !Number.isSafeInteger(requestId) || requestId < 1 ||
        !quotationItems.some(item => item.boqItemId === boqItemId && item.unit !== unit)) return;
    saveQuotationUnit.mutate({ id: boqItemId, requestId, unit, permissionScope: isSedanaProgram ? "boq" : "quotations" });
  };

  // حساب الإجمالي
  const totalAmount = useMemo(() => {
    return quotationItems.reduce((sum, item) => sum + item.totalPrice, 0);
  }, [quotationItems]);

  const handleAddLinkQuotation = () => {
    if (!canAddLink) return;
    if (!selectedRequestId) {
      toast.error("يرجى اختيار الطلب أولاً");
      return;
    }
    if (!linkName.trim()) {
      toast.error("يرجى إدخال اسم الرابط");
      return;
    }
    if (!linkUrl.trim()) {
      toast.error("يرجى إدخال الرابط");
      return;
    }

    try {
      if (!linkUrl.startsWith("http://") && !linkUrl.startsWith("https://")) {
        throw new Error();
      }
      new URL(linkUrl);
    } catch (_) {
      toast.error("يرجى إدخال رابط صحيح (يجب أن يبدأ بـ http:// أو https://)");
      return;
    }

    const supplierId = suppliers && suppliers.length > 0 ? suppliers[0].id : 1;

    addQuotationMutation.mutate({
      entryMethod: "link",
      requestId: parseInt(selectedRequestId),
      supplierId: supplierId,
      totalAmount: 0,
      finalAmount: 0,
      notes: linkName,
      documentUrl: linkUrl,
      includesTax: true,
      items: [],
    });
  };

  const handleAddQuotation = () => {
    if (!canAddSelectedQuotation || saveQuotationUnit.isPending) return;
    if (!selectedRequestId) {
      toast.error("يرجى اختيار الطلب أولاً");
      return;
    }
    if (!selectedSupplierId) {
      toast.error("يرجى اختيار المورد");
      return;
    }

    const hasExistingQuotation = quotationsData?.quotations?.some(
      (q: any) => q.supplierId === parseInt(selectedSupplierId)
    );
    if (hasExistingQuotation) {
      toast.error("تم إضافة عرض سعر لهذا المورد مسبقاً");
      return;
    }
    
    const isPriced = (item: typeof quotationItems[0]) =>
      item.unitPrice !== undefined &&
      item.unitPrice !== null &&
      item.unitPrice.trim() !== "" &&
      !isNaN(parseFloat(item.unitPrice)) &&
      parseFloat(item.unitPrice) >= 0;

    const pricedItems = quotationItems.filter(isPriced);
    if (isSedanaProgram) {
      if (pricedItems.length === 0) {
        toast.error("يرجى تسعير بند واحد على الأقل لهذا المورد");
        return;
      }
    } else {
      const unpriced = quotationItems.filter((item) => !isPriced(item));
      if (unpriced.length > 0) {
        toast.error(`يرجى تسعير جميع البنود (${unpriced.length} بند غير مسعر)`);
        return;
      }
    }

    if (isNaN(totalAmount) || totalAmount < 0) {
      toast.error("يرجى إدخال أسعار صحيحة للبنود");
      return;
    }

    // التحقق من نسبة الضريبة إذا لم يكن السعر شامل الضريبة
    if (!formData.includesTax && !formData.taxRate) {
      toast.error("يرجى إدخال نسبة الضريبة");
      return;
    }

    // حساب المبلغ النهائي بعد الخصم والضريبة
    let finalAmount = totalAmount;
    let discountAmount = 0;
    let taxAmount = 0;
    
    // حساب الخصم
    if (formData.discountType && formData.discountType !== "none" && formData.discountValue) {
      discountAmount = formData.discountType === "percentage" 
        ? (totalAmount * parseFloat(formData.discountValue) / 100)
        : parseFloat(formData.discountValue);
      finalAmount -= discountAmount;
    }
    
    // حساب الضريبة
    if (!formData.includesTax) {
      taxAmount = finalAmount * parseFloat(formData.taxRate || "15") / 100;
      finalAmount += taxAmount;
    }

    addQuotationMutation.mutate({
      requestId: parseInt(selectedRequestId),
      supplierId: parseInt(selectedSupplierId),
      totalAmount: totalAmount,
      finalAmount: finalAmount,
      validUntil: formData.validUntil ? new Date(formData.validUntil) : undefined,
      notes: formData.notes,
      // حقول الضريبة
      includesTax: formData.includesTax,
      taxRate: !formData.includesTax ? parseFloat(formData.taxRate || "15") : null,
      taxAmount: !formData.includesTax ? taxAmount : null,
      // حقول الخصم
      discountType: formData.discountType && formData.discountType !== "none" ? formData.discountType : null,
      discountValue: formData.discountType && formData.discountType !== "none" && formData.discountValue ? parseFloat(formData.discountValue) : null,
      discountAmount: discountAmount > 0 ? discountAmount : null,
      items: (isSedanaProgram ? pricedItems : quotationItems).filter(isPriced).map((item) => ({
        boqItemId: item.boqItemId,
        itemName: item.itemName,
        quantity: item.quantity,
        unit: item.unit.trim(),
        unitPrice: parseFloat(item.unitPrice),
        totalPrice: item.totalPrice,
      })),
    });
  };

  // فتح نافذة الاعتماد المتقدمة
  const openApproveDialog = (quotation: any) => {
    setSelectedQuotationForApproval(quotation);
    setApprovedAmount(quotation.approvedAmount?.toString() || quotation.negotiatedAmount?.toString() || quotation.finalAmount?.toString() || quotation.totalAmount?.toString() || "");
    setApprovalNotes("");
    setShowApproveDialog(true);
  };

  // تنفيذ الاعتماد مع المبلغ المعدل والمبرر
  const handleConfirmApproval = () => {
    if (!canApproveQuotations) return;
    if (!selectedQuotationForApproval) return;
    // استخدام approveAfterNegotiationMutation للاعتماد مع المبلغ
    approveAfterNegotiationMutation.mutate({
      id: selectedQuotationForApproval.id,
      useNegotiatedAmount: true,
      approvedAmount: approvedAmount || undefined,
      notes: approvalNotes || undefined,
    });
    setShowApproveDialog(false);
    setSelectedQuotationForApproval(null);
    setApprovedAmount("");
    setApprovalNotes("");
  };

  const handleRejectQuotation = (id: number) => {
    if (!canApproveQuotations) return;
    approveQuotationMutation.mutate({ id, status: "rejected" });
  };

  // إلغاء اعتماد عرض السعر (إعادته لحالة قيد المراجعة)
  const handleCancelApproval = (id: number) => {
    if (!canApproveQuotations) return;
    approveQuotationMutation.mutate({ id, status: "pending" });
  };

  // إعادة عرض مرفوض للمراجعة
  const handleReactivateQuotation = (id: number) => {
    if (!canApproveQuotations) return;
    approveQuotationMutation.mutate({ id, status: "pending" });
  };

  // بدء التفاوض على عرض
  const handleStartNegotiation = (quotation: any) => {
    startNegotiationMutation.mutate({ id: quotation.id });
  };

  // فتح نافذة التفاوض
  const openNegotiationDialog = (quotation: any) => {
    setSelectedQuotationForNegotiation(quotation);
    setNegotiatedAmount(quotation.negotiatedAmount?.toString() || quotation.totalAmount?.toString() || "");
    setNegotiationNotes(quotation.negotiationNotes || "");
    setShowNegotiationDialog(true);
  };

  // حفظ نتيجة التفاوض
  const handleSaveNegotiation = () => {
    if (!selectedQuotationForNegotiation) return;
    if (!negotiatedAmount || parseFloat(negotiatedAmount) <= 0) {
      toast.error("يرجى إدخال المبلغ بعد التفاوض");
      return;
    }
    saveNegotiationMutation.mutate({
      id: selectedQuotationForNegotiation.id,
      negotiatedAmount: parseFloat(negotiatedAmount),
      negotiationNotes: negotiationNotes || undefined,
    });
  };

  // اعتماد العرض بعد التفاوض
  const handleApproveAfterNegotiation = (quotation: any, useNegotiatedAmount: boolean = true) => {
    approveAfterNegotiationMutation.mutate({
      id: quotation.id,
      useNegotiatedAmount,
      notes: `تم الاعتماد بعد التفاوض`,
    });
  };

  // حساب إجمالي جدول الكميات
  const boqTotal = boqData?.items?.reduce((sum: number, item: any) => {
    return sum + (parseFloat(item.totalPrice) || 0);
  }, 0) || 0;

  // دالة تصدير عرض السعر كـ PDF
  const handleExportPDF = (quotation: any) => {
    try {
      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });

      // إعداد الخط العربي
      doc.setFont("helvetica");
      doc.setR2L(true);

      // العنوان الرئيسي
      doc.setFontSize(20);
      doc.setTextColor(0, 100, 80);
      doc.text("عرض سعر", 105, 20, { align: "center" });
      
      // خط فاصل
      doc.setDrawColor(0, 100, 80);
      doc.setLineWidth(0.5);
      doc.line(20, 25, 190, 25);

      // معلومات العرض
      doc.setFontSize(12);
      doc.setTextColor(0, 0, 0);
      
      let yPos = 35;
      const lineHeight = 8;

      // رقم العرض
      doc.text(`Quotation Number: ${quotation.quotationNumber}`, 190, yPos, { align: "right" });
      yPos += lineHeight;

      // اسم المورد
      doc.text(`Supplier: ${quotation.supplierName || "N/A"}`, 190, yPos, { align: "right" });
      yPos += lineHeight;

      // تاريخ التقديم
      const submitDate = quotation.submittedAt ? new Date(quotation.submittedAt).toLocaleDateString("ar-SA") : "N/A";
      doc.text(`Submission Date: ${submitDate}`, 190, yPos, { align: "right" });
      yPos += lineHeight;

      // تاريخ الصلاحية
      const validUntil = quotation.validUntil ? new Date(quotation.validUntil).toLocaleDateString("ar-SA") : "N/A";
      doc.text(`Valid Until: ${validUntil}`, 190, yPos, { align: "right" });
      yPos += lineHeight;

      // الحالة
      const statusLabels: Record<string, string> = {
        pending: "Pending Review",
        negotiating: "Under Negotiation",
        accepted: "Approved",
        rejected: "Rejected",
      };
      doc.text(`Status: ${statusLabels[quotation.status] || quotation.status}`, 190, yPos, { align: "right" });
      yPos += lineHeight * 2;

      // جدول البنود
      doc.setFontSize(14);
      doc.setTextColor(0, 100, 80);
      doc.text("Pricing Details", 105, yPos, { align: "center" });
      yPos += 10;

      // إعداد بيانات الجدول
      const items = quotation.items || [];
      const tableData = items.map((item: any, index: number) => [
        (index + 1).toString(),
        item.itemName || "N/A",
        item.unit || "N/A",
        parseFloat(item.quantity || 0).toLocaleString("en"),
        parseFloat(item.unitPrice || 0).toLocaleString("en") + " SAR",
        parseFloat(item.totalPrice || 0).toLocaleString("en") + " SAR",
      ]);

      // إضافة الجدول
      (doc as any).autoTable({
        startY: yPos,
        head: [["#", "Item", "Unit", "Quantity", "Unit Price", "Total"]],
        body: tableData,
        theme: "grid",
        headStyles: {
          fillColor: [0, 100, 80],
          textColor: 255,
          fontSize: 10,
          halign: "center",
        },
        bodyStyles: {
          fontSize: 9,
          halign: "center",
        },
        columnStyles: {
          0: { cellWidth: 15 },
          1: { cellWidth: 50, halign: "right" },
          2: { cellWidth: 25 },
          3: { cellWidth: 25 },
          4: { cellWidth: 30 },
          5: { cellWidth: 35 },
        },
        margin: { left: 20, right: 20 },
      });

      // الإجمالي
      const finalY = (doc as any).lastAutoTable.finalY + 10;
      doc.setFontSize(14);
      doc.setTextColor(0, 100, 80);
      doc.text(`Total: ${parseFloat(quotation.totalAmount || 0).toLocaleString("en")} SAR`, 190, finalY, { align: "right" });

      // إذا كان هناك مبلغ بعد التفاوض
      if (quotation.negotiatedAmount) {
        doc.text(`After Negotiation: ${parseFloat(quotation.negotiatedAmount).toLocaleString("en")} SAR`, 190, finalY + 8, { align: "right" });
      }

      // الملاحظات
      if (quotation.notes) {
        doc.setFontSize(10);
        doc.setTextColor(100, 100, 100);
        doc.text(`Notes: ${quotation.notes}`, 190, finalY + 20, { align: "right", maxWidth: 170 });
      }

      // التذييل
      doc.setFontSize(8);
      doc.setTextColor(150, 150, 150);
      doc.text("Tamam Portal - Mosque Care", 105, 285, { align: "center" });
      doc.text(`Generated: ${new Date().toLocaleDateString("en")}`, 105, 290, { align: "center" });

      // حفظ الملف
      doc.save(`quotation_${quotation.quotationNumber}.pdf`);
      toast.success("تم تصدير عرض السعر بنجاح");
    } catch (error) {
      console.error("PDF export error:", error);
      toast.error("حدث خطأ أثناء تصدير PDF");
    }
  };

  const mainContent = (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden space-y-4 sm:space-y-6" dir="rtl">
      {!isEmbedded && (
        <>
          {/* العنوان */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold">عروض الأسعار</h1>
              <p className="text-xs sm:text-sm text-muted-foreground">إدارة عروض الأسعار من الموردين</p>
            </div>
          </div>

          {/* قائمة الطلبات في مرحلة التقييم المالي */}
          <Card className="py-0 gap-0 overflow-hidden">
            <CardHeader className="p-4 sm:p-6 pb-3 sm:pb-4">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <FileText className="h-5 w-5 shrink-0" />
                الطلبات في مرحلة التقييم المالي
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm">اختر الطلب لعرض جدول الكميات وعروض الأسعار</CardDescription>
            </CardHeader>
            <CardContent className="p-3.5 sm:p-6 pt-0">
            {selectedRequestId && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-muted/40 p-3 rounded-lg border border-border/50 mb-4 transition-all">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Badge variant="secondary" className="text-[11px] font-medium px-2 py-0.5 bg-background border border-gray-200 text-muted-foreground shrink-0">
                    تصفية محددة
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    عرض عروض أسعار الطلب رقم <strong className="font-semibold text-foreground">#{selectedRequestId}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    hidden={!(isSedanaProgram && canGoToSedanaPage)}
                    className="flex-1 sm:flex-none min-h-9 max-lg:min-h-10 text-xs gap-1.5 px-3 bg-background hover:bg-muted text-gray-700 border-gray-200 rounded-md font-medium shadow-2xs"
                    onClick={() => {
                      navigate("/sedana-quotations");
                    }}
                  >
                    <ArrowRight className="h-3.5 w-3.5 text-gray-500 shrink-0" />
                    العودة لعروض أسعار سدانة
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="flex-1 sm:flex-none min-h-9 max-lg:min-h-10 text-xs gap-1.5 px-3 bg-background hover:bg-muted text-gray-700 border-gray-200 rounded-md font-medium shadow-2xs"
                    onClick={() => {
                      setSelectedRequestId("");
                      navigate("/quotations");
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-gray-500 shrink-0" />
                    إظهار كافة الطلبات
                  </Button>
                </div>
              </div>
            )}
            {displayedRequestsList && displayedRequestsList.length > 0 ? (
              <>
                {/* عرض البطاقات للموبايل والآيباد العمودي */}
                <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
                  {displayedRequestsList.map((request: any) => {
                    const isSelected = selectedRequestId === request.id.toString();
                    return (
                      <div
                        key={request.id}
                        onClick={() => setSelectedRequestId(request.id.toString())}
                        className={`rounded-xl border p-3.5 sm:p-4 transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                          isSelected
                            ? "bg-primary/5 border-primary/50 ring-1 ring-primary/30 shadow-xs"
                            : "bg-card border-border/80 hover:border-primary/40"
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-mono text-xs sm:text-sm font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                              {request.requestNumber}
                            </span>
                            <Badge variant="outline" className="text-[11px] shrink-0">
                              {PROGRAM_LABELS[request.programType as keyof typeof PROGRAM_LABELS] || request.programType}
                            </Badge>
                          </div>
                          <p className="font-semibold text-sm text-foreground leading-snug break-words">
                            {getMosqueDisplayName(request)}
                          </p>
                          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 shrink-0" />
                            {new Date(request.createdAt).toLocaleDateString('ar-SA')}
                          </p>
                        </div>
                        <div className="flex gap-2 pt-2 border-t border-border/50">
                          <Button
                            variant={isSelected ? "default" : "outline"}
                            size="sm"
                            className="flex-1 min-h-10 text-xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRequestId(request.id.toString());
                            }}
                          >
                            <Eye className="h-3.5 w-3.5 ml-1.5 shrink-0" />
                            {isSelected ? "محدد" : "عرض"}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1 min-h-10 text-xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/requests/${request.id}`);
                            }}
                          >
                            <FileText className="h-3.5 w-3.5 ml-1.5 shrink-0" />
                            تفاصيل الطلب
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* عرض الجدول لسطح المكتب والآيباد الأفقي */}
                <div className="hidden lg:block overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-right">رقم الطلب</TableHead>
                        <TableHead className="text-right">المسجد</TableHead>
                        <TableHead className="text-right">البرنامج</TableHead>
                        <TableHead className="text-right">تاريخ التقديم</TableHead>
                        <TableHead className="text-right">الإجراءات</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {displayedRequestsList.map((request: any) => (
                        <TableRow 
                          key={request.id} 
                          className={selectedRequestId === request.id.toString() ? "bg-primary/10" : "cursor-pointer hover:bg-muted/50"}
                          onClick={() => setSelectedRequestId(request.id.toString())}
                        >
                          <TableCell className="font-mono text-sm text-right whitespace-nowrap">{request.requestNumber}</TableCell>
                          <TableCell className="font-medium text-right">{getMosqueDisplayName(request)}</TableCell>
                          <TableCell className="text-right">
                            <Badge variant="outline">
                              {PROGRAM_LABELS[request.programType as keyof typeof PROGRAM_LABELS] || request.programType}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">{new Date(request.createdAt).toLocaleDateString('ar-SA')}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex gap-2 justify-start">
                              <Button
                                variant={selectedRequestId === request.id.toString() ? "default" : "outline"}
                                size="sm"
                                className="pointer-coarse:min-h-10"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedRequestId(request.id.toString());
                                }}
                              >
                                <Eye className="h-4 w-4 ml-1" />
                                {selectedRequestId === request.id.toString() ? "محدد" : "عرض"}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="pointer-coarse:min-h-10"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigate(`/requests/${request.id}`);
                                }}
                              >
                                <FileText className="h-4 w-4 ml-1" />
                                تفاصيل الطلب
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>لا توجد طلبات مطابقة للبحث</p>
              </div>
            )}
            {selectedRequestId && (
              <div className="mt-4 flex flex-col sm:flex-row sm:justify-end gap-2.5 sm:gap-3">
                {(isSedanaProgram ? canAddSedanaQuotation : canAddQuotation) && (
                  <Button onClick={() => setShowAddDialog(true)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                    <Plus className="h-4 w-4 ml-2 shrink-0" />
                    إضافة عرض سعر للطلب المحدد
                  </Button>
                )}
                {canAddLink && (
                  <Button variant="outline" onClick={() => setShowAddLinkDialog(true)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                    <Link2 className="h-4 w-4 ml-2 shrink-0" />
                    إضافة رابط
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </>
    )}

        {/* عرض جدول الكميات وتحديد الموردين للطلب المحدد */}
        {selectedRequestId && isSedanaProgram && !canViewSedanaQuotations ? (
          <Card className="mt-4 border-amber-200 bg-amber-50/50 dark:bg-amber-950/20 text-center p-6 sm:p-8">
            <AlertCircle className="h-10 w-10 text-amber-600 mx-auto mb-3" />
            <h3 className="font-bold text-base mb-1">غير مصرح لك بعرض عروض أسعار سدانة</h3>
            <p className="text-xs text-muted-foreground">تحتاج إلى صلاحية "عرض عروض أسعار سدانة" للاطلاع على عروض الأسعار لهذا الطلب.</p>
          </Card>
        ) : selectedRequestId && (
          <Card className="py-0 gap-0 overflow-hidden">
            <CardHeader className="p-4 sm:p-6 pb-3 sm:pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2 text-base sm:text-lg leading-snug">
                  <ClipboardList className={cn("h-5 w-5 shrink-0", isSedanaProgram && "text-cyan-600")} />
                  <span>{isSedanaProgram ? "جدول الكميات ومقارنة عروض أسعار الموردين (سدانة)" : "جدول الكميات للطلب"}</span>
                </CardTitle>
                <CardDescription className="text-xs sm:text-sm mt-1">
                  {isSedanaProgram 
                    ? "اختر المورد والعرض المناسب لكل بند من القائمة المنسدلة" 
                    : "البنود المطلوب تسعيرها من الموردين"}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                {isSedanaProgram ? (
                  <>
                    {canExportSedanaPdf && (
                      <Button
                        onClick={() => setShowExportPdfModal(true)}
                        size="sm"
                        variant="outline"
                        className="flex-1 sm:flex-none border-cyan-600 text-cyan-700 hover:bg-cyan-50 hover:text-cyan-800 dark:border-cyan-500 dark:text-cyan-300 dark:hover:bg-cyan-950/40 font-bold text-xs min-h-9 max-lg:min-h-10 px-3 gap-1.5 shadow-xs transition-colors"
                      >
                        <FileDown className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                        تصدير ملف PDF للبنود
                      </Button>
                    )}
                    {!isSuppliersReadOnly && canAddSedanaQuotation && (
                      <Button
                        onClick={() => setShowAddDialog(true)}
                        size="sm"
                        className="flex-1 sm:flex-none bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-xs min-h-9 max-lg:min-h-10 px-3 gap-1 shadow-xs"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        إضافة عرض سعر
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    {hasAcceptedQuotation ? (
                      <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-xs gap-1 py-1.5 px-2.5 whitespace-normal h-auto">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        عرض السعر معتمد (الجدول مقفل)
                      </Badge>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full sm:w-auto min-h-9 max-lg:min-h-10 gap-1.5" hidden={!canAddBoq}
                        onClick={() => {
                          setEditingBoqItem(null);
                          setShowBoqDialog(true);
                        }}
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        إضافة بند جديد
                      </Button>
                    )}
                  </>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-3.5 sm:p-6 pt-0">
              {boqLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              ) : boqData?.items && boqData.items.length > 0 ? (
                isSedanaProgram ? (
                  <div className="space-y-5" dir="rtl">
                    {isSuppliersReadOnly && (
                      <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-800 dark:text-amber-200 text-xs font-semibold flex items-center gap-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>تم اعتماد وترسية عروض الأسعار لهذا الطلب مسبقاً، والبيانات والموردون المعتمدون معروضون للقراءة والمراجعة فقط (غير قابلة لتعديل الموردين).</span>
                      </div>
                    )}
                    {/* 1. لوحة المؤشرات التنفيذية للترسية */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {/* بطاقة نسبة اكتمال الترسية */}
                      <div className="p-3.5 rounded-xl border border-cyan-100 dark:border-cyan-900/40 bg-card text-card-foreground shadow-xs">
                        <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                          <span className="font-semibold">اكتمال الترسية</span>
                          <span className="font-bold text-foreground">{assignedItemsCount} من {totalBoqItemsCount} بند</span>
                        </div>
                        <div className="flex items-center gap-2 mb-1.5">
                          <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                            <div 
                              className={cn(
                                "h-full transition-all duration-500 rounded-full",
                                awardProgressPercentage === 100 ? "bg-cyan-600" : "bg-amber-500"
                              )}
                              style={{ width: `${awardProgressPercentage}%` }}
                            />
                          </div>
                          <span className="text-xs font-bold shrink-0">{awardProgressPercentage}%</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {unassignedItemsCount > 0 
                            ? `متبقي ${unassignedItemsCount} بند دون تحديد مورد` 
                            : "مكتمل: تم تحديد موردين لكافة البنود"}
                        </p>
                      </div>

                      {/* بطاقة إجمالي تكلفة الترسية */}
                      <div className="p-3.5 rounded-xl border border-cyan-100 dark:border-cyan-900/40 bg-card text-card-foreground shadow-xs">
                        <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
                          <span className="font-semibold">إجمالي التكلفة المعتمدة</span>
                          <Receipt className="h-4 w-4 text-cyan-600" />
                        </div>
                        <div className="text-lg font-extrabold text-cyan-700 dark:text-cyan-400 flex items-center gap-1 my-1">
                          <span>{totalSelectedItemsCost.toLocaleString("ar-SA")}</span>
                          <SaudiRiyal className="w-4 h-4 inline" />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          مجموع أسعار البنود المعتمدة حالياً
                        </p>
                      </div>

                      {/* بطاقة الموردين المعتمدين */}
                      <div className="p-3.5 rounded-xl border border-cyan-100 dark:border-cyan-900/40 bg-card text-card-foreground shadow-xs">
                        <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
                          <span className="font-semibold">الموردين المعتمدين</span>
                          <Store className="h-4 w-4 text-cyan-600" />
                        </div>
                        <div className="text-lg font-extrabold text-foreground flex items-center gap-1.5 my-1">
                          <span>{winningVendorsCount}</span>
                          <span className="text-xs font-normal text-muted-foreground">
                            من أصل {participatingVendors.length} موردين مشاركين
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          تجزئة الشراء بين الموردين وفق البنود
                        </p>
                      </div>
                    </div>

                    {/* 2. توزيع الترسية على الموردين المشاركين مع إجراءات الترسية الفورية */}
                    {participatingVendors.length > 0 && (
                      <div className="p-4 bg-cyan-50/30 dark:bg-cyan-950/20 rounded-xl border border-cyan-200/70 dark:border-cyan-900/40">
                        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Store className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                            <h4 className="text-xs font-bold text-foreground">توزيع الترسية على الموردين المشاركين ({participatingVendors.length})</h4>
                          </div>
                          <span className="text-[11px] text-muted-foreground">يمكنك ترسية كافة بنود مورد محدد بنقرة واحدة أو إلغاء ترسيته</span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {participatingVendors.map((vendor) => {
                            const isFullyAwarded = vendor.awardedCount === vendor.offeredCount && vendor.offeredCount > 0;
                            const isPartiallyAwarded = vendor.awardedCount > 0 && vendor.awardedCount < vendor.offeredCount;
                            return (
                              <div 
                                key={vendor.quotationId}
                                className={cn(
                                  "p-3 rounded-lg border transition-all duration-200 flex flex-col justify-between gap-2.5",
                                  isFullyAwarded 
                                    ? "bg-cyan-50/90 dark:bg-cyan-950/40 border-cyan-300 dark:border-cyan-700 shadow-2xs ring-1 ring-cyan-400/30" 
                                    : isPartiallyAwarded
                                      ? "bg-cyan-50/40 dark:bg-cyan-950/20 border-cyan-200 dark:border-cyan-900/40"
                                      : "bg-background border-border"
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="font-bold text-xs text-foreground truncate" title={vendor.supplierName}>
                                      {vendor.supplierName}
                                    </p>
                                    <span className="text-[10px] text-muted-foreground block mt-0.5">
                                      رقم العرض: {vendor.quotationNumber}
                                    </span>
                                  </div>
                                  <Badge 
                                    variant="outline" 
                                    className={cn(
                                      "text-[10px] py-0 px-2 font-bold shrink-0",
                                      vendor.awardedCount > 0 
                                        ? "bg-cyan-100 dark:bg-cyan-900/60 text-cyan-800 dark:text-cyan-200 border-cyan-300 dark:border-cyan-800" 
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                                    )}
                                  >
                                    {vendor.awardedCount} من {vendor.offeredCount} بند معتمد
                                  </Badge>
                                </div>

                                <div className="flex items-center justify-between text-xs pt-1 border-t border-border/60">
                                  <div>
                                    <span className="text-[10px] text-muted-foreground block">مبلغ الترسية:</span>
                                    <span className="font-extrabold text-cyan-700 dark:text-cyan-400 inline-flex items-center gap-0.5">
                                      {vendor.awardedTotal.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3 inline" />
                                    </span>
                                  </div>
                                   {!isAwardingReadOnly && (
                                     <div className="flex items-center gap-1.5">
                                       {vendor.awardedCount < vendor.offeredCount && (
                                         <Button
                                           size="sm"
                                           variant="outline"
                                           onClick={() => handleAwardAllForVendor(vendor.quotationId)}
                                           className="h-7 text-[11px] px-2.5 bg-background border-cyan-600/40 text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-cyan-950/40 hover:border-cyan-500"
                                           title="ترسية جميع البنود التي قدم فيها هذا المورد عرضاً"
                                         >
                                           ترسية كل بنوده ({vendor.offeredCount})
                                         </Button>
                                       )}
                                       {vendor.awardedCount > 0 && (
                                         <Button
                                           size="sm"
                                           variant="ghost"
                                           onClick={() => handleClearVendorAward(vendor.quotationId)}
                                           className="h-7 text-[11px] px-2 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                                           title="إلغاء ترسية بنود هذا المورد"
                                         >
                                           إلغاء الترسية
                                         </Button>
                                       )}
                                     </div>
                                   )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 3. شريط التحكم الذكي والفلترة للبنود الكثيرة */}
                    <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 p-3 bg-muted/20 dark:bg-slate-900/60 rounded-xl border border-border">
                      {/* حقل البحث بالاسم والتصنيف */}
                      <div className="flex items-center gap-2 flex-1 md:max-w-md w-full">
                        <div className="relative w-full">
                          <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                          <Input 
                            value={sedanaItemSearch}
                            onChange={(e) => setSedanaItemSearch(e.target.value)}
                            placeholder="ابحث باسم البند، الوصف، أو التصنيف..."
                            className="pr-9 h-10 text-xs max-md:text-base bg-background"
                          />
                          {sedanaItemSearch && (
                            <button 
                              onClick={() => setSedanaItemSearch("")}
                              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* أزرار الإجراءات وتبديل العرض */}
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 justify-end">
                        {/* زر إعادة ضبط الاختيارات */}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleResetAllSelections}
                          hidden={isAwardingReadOnly}
                          className="min-h-9 max-lg:min-h-10 text-xs px-3 text-muted-foreground hover:text-red-600 hover:border-red-300 gap-1.5"
                          title="إلغاء كافة الاختيارات وإعادة ضبط الجدول"
                        >
                          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                          إعادة ضبط
                        </Button>

                        {/* مبدل نمط العرض: مصفوفة المقارنة مقابل جدول تفصيلي */}
                        <div className="grid grid-cols-2 sm:flex items-center border border-border rounded-lg p-1 bg-background gap-1">
                          <Button
                            size="sm"
                            variant={sedanaViewMode === "matrix" ? "default" : "ghost"}
                            onClick={() => setSedanaViewMode("matrix")}
                            className={cn(
                              "min-h-8 max-lg:min-h-9 px-2.5 text-xs gap-1 rounded-md",
                              sedanaViewMode === "matrix" && "bg-cyan-600 hover:bg-cyan-700 text-white shadow-2xs"
                            )}
                            title="عرض مصفوفة المقارنة الشاملة للموردين"
                          >
                            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                            مصفوفة المقارنة
                          </Button>
                          <Button
                            size="sm"
                            variant={sedanaViewMode === "table" ? "default" : "ghost"}
                            onClick={() => setSedanaViewMode("table")}
                            className={cn(
                              "min-h-8 max-lg:min-h-9 px-2.5 text-xs gap-1 rounded-md",
                              sedanaViewMode === "table" && "bg-cyan-600 hover:bg-cyan-700 text-white shadow-2xs"
                            )}
                            title="عرض الجدول التفصيلي للبنود"
                          >
                            <ListFilter className="h-3.5 w-3.5 shrink-0" />
                            جدول تفصيلي
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* 4. عرض المحتوى بناءً على نمط العرض المحدد */}
                    {filteredBoqItems.length === 0 ? (
                      <div className="text-center py-10 border border-dashed rounded-xl p-8 bg-muted/10">
                        <SlidersHorizontal className="h-10 w-10 mx-auto mb-3 text-muted-foreground/50" />
                        <p className="font-bold text-sm text-foreground">لا توجد بنود مطابقة لنص البحث</p>
                        <p className="text-xs text-muted-foreground mt-1">جرّب مسح نص البحث لعرض كافة البنود</p>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          className="mt-3 text-xs"
                          onClick={() => setSedanaItemSearch("")}
                        >
                          عرض جميع البنود ({totalBoqItemsCount})
                        </Button>
                      </div>
                    ) : sedanaViewMode === "matrix" ? (
                      /* ==================== نمط مصفوفة المقارنة ==================== */
                      <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs">
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow className="bg-muted/40 border-b-2 border-slate-300 dark:border-slate-700">
                                <TableHead className="w-12 text-center font-bold">#</TableHead>
                                <TableHead className="font-bold min-w-[220px]">البند والمواصفات</TableHead>
                                <TableHead className="text-center font-bold min-w-[100px]">{isSedanaProgram ? "الكمية المعتمدة" : "الكمية"}</TableHead>
                                
                                {/* أعمدة الموردين المشاركين في المصفوفة */}
                                {participatingVendors.map(vendor => (
                                  <TableHead key={vendor.quotationId} className="min-w-[190px] text-center p-2.5 border-r border-slate-200 dark:border-slate-800">
                                    <div className="font-bold text-xs text-foreground truncate" title={vendor.supplierName}>
                                      {vendor.supplierName}
                                    </div>
                                    <div className="text-[10px] text-muted-foreground mt-0.5 flex items-center justify-center gap-1.5">
                                      <span>إجمالي: {vendor.totalAmount.toLocaleString("ar-SA")} ر.س</span>
                                      <span className="text-cyan-700 dark:text-cyan-400 font-bold">({vendor.awardedCount} معتمد)</span>
                                    </div>
                                  </TableHead>
                                ))}

                                <TableHead className="text-center font-bold min-w-[190px] bg-cyan-500/10 dark:bg-cyan-950/30 border-r border-cyan-500/20 text-cyan-950 dark:text-cyan-200">
                                  المورد المعتمد حالياً
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {filteredBoqItems.map((item: any, index: number) => {
                                const itemOffers = allQuotations.flatMap((q: any) => {
                                  const offer = getOfferForItem(item, q, boqData.items.length);
                                  if (offer) {
                                    return [{ quotation: q, unitPrice: offer.unitPrice, totalPrice: offer.totalPrice }];
                                  }
                                  return [];
                                });

                                const minUnitPrice = itemOffers.length > 0 ? Math.min(...itemOffers.map(o => o.unitPrice)) : null;
                                const currentWinningQId = selectedWinningVendors[item.id];
                                const currentWinningOffer = itemOffers.find(o => o.quotation.id === currentWinningQId);

                                return (
                                  <TableRow key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                                    <TableCell className="text-center font-semibold text-muted-foreground">{index + 1}</TableCell>
                                    <TableCell className="align-middle">
                                      <div className="font-bold text-xs text-foreground leading-snug">{item.itemName}</div>
                                      {item.itemDescription && (
                                        <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1" title={item.itemDescription}>
                                          {item.itemDescription}
                                        </div>
                                      )}
                                      {item.category && (
                                        <Badge variant="outline" className="text-[9px] py-0 px-1.5 mt-1 bg-cyan-50/60 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800">
                                          {item.category}
                                        </Badge>
                                      )}
                                    </TableCell>
                                    <TableCell className="text-center align-middle">
                                      <span className="font-extrabold text-xs">
                                        {item.quantity ? parseFloat(item.quantity).toLocaleString("ar-SA") : 1}
                                      </span>
                                      <span className="text-[11px] text-muted-foreground block">{item.unit || "عدد"}</span>
                                    </TableCell>

                                    {/* خلايا الموردين لكل بند */}
                                      {participatingVendors.map(vendor => {
                                        const vOffer = getOfferForItem(item, vendor.quotation, boqData.items.length);
                                        const hasOffer = Boolean(vOffer);
                                        const isLowest = Boolean(vOffer && minUnitPrice !== null && vOffer.unitPrice === minUnitPrice);
                                        const isSelected = currentWinningQId === vendor.quotationId;

                                        return (
                                          <TableCell key={vendor.quotationId} className="p-2 align-middle border-r border-slate-200 dark:border-slate-800">
                                            {vOffer && hasOffer ? (
                                            <div
                                              onClick={() => {
                                                if (isAwardingReadOnly) return;
                                                setSelectedWinningVendors(prev => {
                                                  const updated = { ...prev };
                                                  if (isSelected) {
                                                    delete updated[item.id];
                                                  } else {
                                                    updated[item.id] = vendor.quotationId;
                                                  }
                                                  return updated;
                                                });
                                              }}
                                              className={cn(
                                                "p-2 rounded-lg border text-center transition-all duration-150 select-none group",
                                                isAwardingReadOnly ? "cursor-default" : "cursor-pointer",
                                                isSelected
                                                  ? "bg-cyan-50 dark:bg-cyan-950/40 border-cyan-500 ring-2 ring-cyan-500/80 shadow-2xs"
                                                  : isLowest
                                                    ? "bg-sky-50/50 dark:bg-sky-950/20 border-sky-300 dark:border-sky-800/60 hover:border-sky-400 hover:shadow-2xs"
                                                    : "bg-background border-border hover:border-slate-400 dark:hover:border-slate-600"
                                              )}
                                              title={isAwardingReadOnly ? (isSelected ? "المورد المعتمد لهذا البند" : "") : (isSelected ? "انقر لإلغاء الترسية" : "انقر لاختيار هذا المورد لهذا البند")}
                                            >
                                              <div className="flex items-center justify-between gap-1 mb-1">
                                                {isLowest ? (
                                                  <Badge className="bg-sky-600 hover:bg-sky-600 text-white text-[9px] py-0 px-1.5 h-4 gap-0.5 font-bold">
                                                    <Sparkles className="w-2.5 h-2.5" />
                                                    الأقل
                                                  </Badge>
                                                ) : <span />}
                                                {isSelected ? (
                                                  <Badge className="bg-cyan-600 hover:bg-cyan-600 text-white text-[9px] py-0 px-1.5 h-4 gap-0.5 font-bold">
                                                    <Check className="w-2.5 h-2.5" />
                                                    معتمد
                                                  </Badge>
                                                ) : !isAwardingReadOnly ? (
                                                  <span className="text-[10px] text-muted-foreground/60 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    اختر
                                                  </span>
                                                ) : null}
                                              </div>
                                              <div className="font-extrabold text-xs text-foreground flex items-center justify-center gap-0.5">
                                                <span>{vOffer.unitPrice.toLocaleString("ar-SA")}</span>
                                                <span className="text-[10px] text-muted-foreground font-normal">ر.س</span>
                                              </div>
                                              <div className="text-[10px] text-muted-foreground mt-0.5">
                                                الإجمالي: {vOffer.totalPrice.toLocaleString("ar-SA")}
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="p-2 text-center text-muted-foreground/40 text-[11px] italic">
                                              —
                                            </div>
                                          )}
                                        </TableCell>
                                      );
                                    })}

                                    {/* خانة المورد المعتمد حالياً */}
                                    <TableCell className="p-2 align-middle text-center bg-cyan-500/5 dark:bg-cyan-950/20 border-r border-cyan-500/20">
                                      {currentWinningOffer ? (
                                        <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-cyan-200 dark:border-cyan-800 shadow-2xs text-right relative group">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="font-bold text-xs text-cyan-800 dark:text-cyan-200 truncate" title={currentWinningOffer.quotation.supplierName}>
                                              {currentWinningOffer.quotation.supplierName || "المورد المعتمد"}
                                            </span>
                                            {!isAwardingReadOnly && (
                                              <button
                                                onClick={() => {
                                                  setSelectedWinningVendors(prev => {
                                                    const updated = { ...prev };
                                                    delete updated[item.id];
                                                    return updated;
                                                  });
                                                }}
                                                className="text-muted-foreground hover:text-red-600 p-0.5 rounded transition-colors"
                                                title="إلغاء الترسية لهذا البند"
                                              >
                                                <X className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          </div>
                                          <div className="text-[11px] text-foreground font-bold mt-1 flex items-center justify-between">
                                            <span className="text-[10px] text-muted-foreground font-normal">سعر الوحدة:</span>
                                            <span>{currentWinningOffer.unitPrice.toLocaleString("ar-SA")} ر.س</span>
                                          </div>
                                          <div className="text-[11px] text-cyan-700 dark:text-cyan-400 font-extrabold flex items-center justify-between mt-0.5">
                                            <span className="text-[10px] text-muted-foreground font-normal">الإجمالي:</span>
                                            <span>{currentWinningOffer.totalPrice.toLocaleString("ar-SA")} ر.س</span>
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="p-2 rounded-lg border border-dashed border-amber-300 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20 text-center">
                                          <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 block">بانتظار تحديد مورد</span>
                                          <span className="text-[9px] text-muted-foreground block mt-0.5">انقر على عرض المورد في الجدول</span>
                                        </div>
                                      )}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    ) : (
                      /* ==================== نمط الجدول التفصيلي ==================== */
                      <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-muted/40 border-b-2 border-slate-300 dark:border-slate-700">
                              <TableHead className="w-12 text-center font-bold">#</TableHead>
                              <TableHead className="font-bold">البند</TableHead>
                              <TableHead className="font-bold">الوصف والتصنيف</TableHead>
                              <TableHead className="font-bold">الوحدة</TableHead>
                              <TableHead className="text-center font-bold">{isSedanaProgram ? "الكمية المعتمدة" : "الكمية"}</TableHead>
                              <TableHead className="font-bold min-w-[280px]">المورد وعرض السعر المعتمد</TableHead>
                              <TableHead className="text-center font-bold">سعر الوحدة</TableHead>
                              <TableHead className="text-center font-bold">الإجمالي</TableHead>
                              {showBoqActions && (
                                <TableHead className="text-center font-bold w-20">الإجراءات</TableHead>
                              )}
                            </TableRow>
                          </TableHeader>
                          <TableBody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {filteredBoqItems.map((item: any, index: number) => {
                              const offersForItem = allQuotations.flatMap((quotation: any) => {
                                const offer = getOfferForItem(item, quotation, boqData.items.length);
                                if (offer) {
                                  return [{
                                    quotation,
                                    unitPrice: offer.unitPrice,
                                    totalPrice: offer.totalPrice,
                                  }];
                                }
                                return [];
                              });

                              const minPrice = offersForItem.length > 0 ? Math.min(...offersForItem.map(o => o.unitPrice)) : null;
                              const selectedQuotationId = selectedWinningVendors[item.id];
                              const selectedOffer = offersForItem.find(o => o.quotation.id === selectedQuotationId);
                              const lowestOffer = offersForItem.find(o => o.unitPrice === minPrice);

                              const itemUnitNum = item.unitPrice !== undefined && item.unitPrice !== null && String(item.unitPrice).trim() !== "" ? parseFloat(String(item.unitPrice).replace(/,/g, '')) : null;
                              const itemTotalNum = item.totalPrice !== undefined && item.totalPrice !== null && String(item.totalPrice).trim() !== "" ? parseFloat(String(item.totalPrice).replace(/,/g, '')) : null;

                              const displayUnitPrice = selectedOffer 
                                ? selectedOffer.unitPrice 
                                : (itemUnitNum !== null && !isNaN(itemUnitNum) && itemUnitNum >= 0 ? itemUnitNum : null);

                              const displayTotalPrice = selectedOffer 
                                ? selectedOffer.totalPrice 
                                : (itemTotalNum !== null && !isNaN(itemTotalNum) && itemTotalNum >= 0 ? itemTotalNum : null);

                              return (
                                <TableRow key={item.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                                  <TableCell className="text-center font-semibold text-muted-foreground">{index + 1}</TableCell>
                                  <TableCell className="font-bold text-xs align-middle max-w-[240px]">
                                    <div className="whitespace-normal break-words leading-relaxed" title={item.itemName}>
                                      {item.itemName}
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-muted-foreground text-xs">
                                    {item.itemDescription || "-"}
                                    {item.category && (
                                      <Badge variant="outline" className="text-[9px] py-0 px-1.5 block w-fit mt-1">
                                        {item.category}
                                      </Badge>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-xs">{item.unit}</TableCell>
                                  <TableCell className="text-center font-extrabold text-xs">
                                    {item.quantity ? parseFloat(item.quantity).toLocaleString("ar-SA") : ""}
                                  </TableCell>

                                  {/* قائمة الموردين المنسدلة لاختيار العرض المناسب */}
                                  <TableCell className="align-middle min-w-[280px]">
                                    {offersForItem.length > 0 ? (
                                      <div className="space-y-1.5">
                                        <Select
                                          value={selectedQuotationId ? String(selectedQuotationId) : ""}
                                          disabled={isAwardingReadOnly}
                                          onValueChange={(val) => {
                                            if (isAwardingReadOnly) return;
                                            setSelectedWinningVendors(prev => ({
                                              ...prev,
                                              [item.id]: parseInt(val)
                                            }));
                                          }}
                                        >
                                          <SelectTrigger className="h-9 text-xs bg-background text-right font-medium" dir="rtl">
                                            <SelectValue placeholder="اختر المورد والعرض المناسب..." />
                                          </SelectTrigger>
                                          <SelectContent dir="rtl" className="text-right">
                                            {offersForItem.map(({ quotation, unitPrice }: any) => {
                                              const isMin = minPrice !== null && unitPrice === minPrice;
                                              return (
                                                <SelectItem key={quotation.id} value={String(quotation.id)} className="text-xs text-right cursor-pointer">
                                                  <div className="flex items-center justify-between gap-3 w-full font-medium">
                                                    <div className="flex items-center gap-1.5 truncate">
                                                      <span>{quotation.supplierName || "مورد"}</span>
                                                      {isMin && (
                                                        <span className="text-[9px] font-bold text-cyan-700 bg-cyan-100 dark:bg-cyan-950/80 dark:text-cyan-300 px-1 rounded">
                                                          الأقل سعراً
                                                        </span>
                                                      )}
                                                    </div>
                                                    <span className="font-bold text-cyan-700 dark:text-cyan-400 mr-2 shrink-0">
                                                      {unitPrice.toLocaleString("ar-SA")} ر.س/وحدة
                                                    </span>
                                                  </div>
                                                </SelectItem>
                                              );
                                            })}
                                          </SelectContent>
                                        </Select>

                                        {/* زر سريع لاختيار الأقل سعراً إذا لم يكن محدداً */}
                                        {!isAwardingReadOnly && lowestOffer && selectedQuotationId !== lowestOffer.quotation.id && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setSelectedWinningVendors(prev => ({
                                                ...prev,
                                                [item.id]: lowestOffer.quotation.id
                                              }));
                                            }}
                                            className="text-[10px] text-cyan-700 hover:text-cyan-800 dark:text-cyan-400 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                                          >
                                            <Sparkles className="w-3 h-3" />
                                            اختيار الأقل سعراً: {lowestOffer.quotation.supplierName} ({lowestOffer.unitPrice.toLocaleString("ar-SA")} ر.س)
                                          </button>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-xs text-muted-foreground italic">لا توجد عروض أسعار بعد</span>
                                    )}
                                  </TableCell>

                                  <TableCell className="text-center font-bold text-xs">
                                    {displayUnitPrice !== null ? (
                                      <span className="inline-flex items-center gap-1 text-cyan-700 dark:text-cyan-400">
                                        {displayUnitPrice.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                      </span>
                                    ) : "-"}
                                  </TableCell>
                                  <TableCell className="text-center font-bold text-xs">
                                    {displayTotalPrice !== null ? (
                                      <span className="inline-flex items-center gap-1 text-cyan-700 dark:text-cyan-400">
                                        {displayTotalPrice.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                      </span>
                                    ) : "-"}
                                  </TableCell>
                                  {showBoqActions && (
                                    <TableCell className="text-center">
                                      <div className="flex items-center justify-center gap-1">
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 text-cyan-600 hover:text-cyan-700 hover:bg-cyan-50"
                                          title="تعديل البند"
                                          hidden={!canEditBoq}
                                          onClick={() => {
                                            setEditingBoqItem(item);
                                            setShowBoqDialog(true);
                                          }}
                                        >
                                          <Edit className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 text-red-600 hover:text-red-700 hover:bg-red-50"
                                          title="حذف البند"
                                          hidden={!canDeleteBoq}
                                          onClick={() => handleDeleteBoqItem(item.id)}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </div>
                                    </TableCell>
                                  )}
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    {/* 5. شريط الاعتماد النهائي لبرنامج سدانة */}
                    <div className="p-3.5 sm:p-4 bg-muted/40 dark:bg-slate-900/90 rounded-xl border border-border mt-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 shadow-sm" dir="rtl">
                      <div className="min-w-0">
                        <h4 className="font-bold text-sm flex items-center gap-2 text-foreground">
                          <CheckCircle2 className="h-4.5 w-4.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                          <span>اعتماد وترسية عروض الأسعار متعددة الموردين</span>
                        </h4>
                        <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-muted-foreground">
                          <span>تم تحديد موردين لـ <strong className="text-foreground font-extrabold">{assignedItemsCount}</strong> من أصل <strong className="text-foreground">{totalBoqItemsCount}</strong> بند.</span>
                          {winningVendorsCount > 0 && (
                            <span className="bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 font-bold px-2 py-0.5 rounded text-[11px]">
                              موزعة على {winningVendorsCount} موردين معتمدين
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 w-full lg:w-auto justify-between lg:justify-end">
                        <div className="text-right">
                          <span className="text-[11px] text-muted-foreground block">إجمالي مبالغ الترسية:</span>
                          <span className="text-lg font-extrabold text-cyan-700 dark:text-cyan-400 inline-flex items-center gap-1">
                            {totalSelectedItemsCost.toLocaleString("ar-SA")} <SaudiRiyal className="w-4 h-4 inline" />
                          </span>
                        </div>

                        {((isSedanaProgram && canApproveSedanaQuotations && !isSuppliersReadOnly) ||
                          (!isSedanaProgram && !hideAwardButton && !isAwardingReadOnly && !window.location.pathname.includes("sedana-quotations") && canApproveQuotations)) ? (
                          <Button
                            onClick={handleApproveItemSelections}
                            disabled={approveSedanaMultiVendorMutation.isPending || assignedItemsCount === 0}
                            className="w-full sm:w-auto font-bold text-xs min-h-11 h-auto py-2.5 px-4 sm:px-5 shadow-sm transition-all bg-cyan-600 hover:bg-cyan-700 text-white cursor-pointer whitespace-normal text-center leading-snug"
                          >
                            {approveSedanaMultiVendorMutation.isPending ? (
                              <>
                                <Loader2 className="h-4 w-4 ml-2 animate-spin shrink-0" />
                                <span>جاري حفظ وتحديث الترسية...</span>
                              </>
                            ) : isSedanaAlreadyAwarded ? (
                              <>
                                <CheckCircle2 className="h-4 w-4 ml-2 shrink-0" />
                                <span>تحديث واعتماد وترسية عروض الأسعار ({assignedItemsCount} بند)</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-4 w-4 ml-2 shrink-0" />
                                <span>اعتماد وترسية عروض الأسعار ({assignedItemsCount} بند)</span>
                              </>
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* عرض البطاقات لبنود جدول الكميات على الموبايل */}
                    <div className="md:hidden space-y-2.5">
                      {boqData.items.map((item: any, index: number) => {
                        const displayUnitPrice = item.unitPrice ? parseFloat(String(item.unitPrice).replace(/,/g, '')) : null;
                        const displayTotalPrice = item.totalPrice ? parseFloat(String(item.totalPrice).replace(/,/g, '')) : null;

                        return (
                          <div key={item.id} className="rounded-xl border border-border/80 bg-card p-3.5 shadow-2xs space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="text-[11px] font-bold text-muted-foreground">#{index + 1}</span>
                                <p className="font-bold text-sm text-foreground leading-snug break-words mt-0.5">
                                  {item.itemName}
                                </p>
                                {item.itemDescription && (
                                  <p className="text-xs text-muted-foreground mt-1 break-words">{item.itemDescription}</p>
                                )}
                              </div>
                              {showBoqActions && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-9 w-9 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                    title="تعديل البند"
                                    hidden={!canEditBoq}
                                    onClick={() => {
                                      setEditingBoqItem(item);
                                      setShowBoqDialog(true);
                                    }}
                                  >
                                    <Edit className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-9 w-9 text-red-600 hover:text-red-700 hover:bg-red-50"
                                    title="حذف البند"
                                    hidden={!canDeleteBoq}
                                    onClick={() => handleDeleteBoqItem(item.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs bg-muted/30 rounded-lg p-2.5 border border-border/50">
                              <div>
                                <span className="text-[11px] text-muted-foreground block">الكمية / الوحدة</span>
                                <span className="font-semibold text-foreground">
                                  {item.quantity ? parseFloat(item.quantity).toLocaleString("ar-SA") : "-"} {item.unit}
                                </span>
                              </div>
                              <div>
                                <span className="text-[11px] text-muted-foreground block">سعر الوحدة</span>
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                  {displayUnitPrice !== null ? (
                                    <span className="inline-flex items-center gap-1">
                                      {displayUnitPrice.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                    </span>
                                  ) : "-"}
                                </span>
                              </div>
                              <div className="col-span-2 pt-1 border-t border-border/40 flex items-center justify-between">
                                <span className="text-[11px] text-muted-foreground">الإجمالي</span>
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                  {displayTotalPrice !== null ? (
                                    <span className="inline-flex items-center gap-1">
                                      {displayTotalPrice.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                    </span>
                                  ) : "-"}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* جدول الكميات للآيباد وسطح المكتب */}
                    <div className="hidden md:block overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="border-b-2 border-slate-300 dark:border-slate-700">
                            <TableHead className="w-12 text-center font-bold">#</TableHead>
                            <TableHead className="font-bold">البند</TableHead>
                            <TableHead className="font-bold">الوصف</TableHead>
                            <TableHead className="font-bold">الوحدة</TableHead>
                            <TableHead className="text-center font-bold">الكمية</TableHead>
                            <TableHead className="text-center font-bold">سعر الوحدة</TableHead>
                            <TableHead className="text-center font-bold">الإجمالي</TableHead>
                            {showBoqActions && (
                              <TableHead className="text-center font-bold w-24">الإجراءات</TableHead>
                            )}
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-y divide-slate-300 dark:divide-slate-700">
                          {boqData.items.map((item: any, index: number) => {
                            const displayUnitPrice = item.unitPrice ? parseFloat(String(item.unitPrice).replace(/,/g, '')) : null;
                            const displayTotalPrice = item.totalPrice ? parseFloat(String(item.totalPrice).replace(/,/g, '')) : null;

                            return (
                              <TableRow key={item.id} className="border-b border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                <TableCell className="text-center">{index + 1}</TableCell>
                                <TableCell className="font-medium align-middle max-w-[300px] min-w-[160px]">
                                  <div className="whitespace-normal break-words leading-relaxed [overflow-wrap:anywhere]" title={item.itemName}>
                                    {item.itemName}
                                  </div>
                                </TableCell>
                                <TableCell className="text-muted-foreground text-sm">
                                  {item.itemDescription || "-"}
                                </TableCell>
                                <TableCell>{item.unit}</TableCell>
                                <TableCell className="text-center">
                                  {item.quantity ? parseFloat(item.quantity).toLocaleString("ar-SA") : ""}
                                </TableCell>
                                <TableCell className="text-center font-bold">
                                  {displayUnitPrice !== null ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                      {displayUnitPrice.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                    </span>
                                  ) : "-"}
                                </TableCell>
                                <TableCell className="text-center font-bold">
                                  {displayTotalPrice !== null ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                      {displayTotalPrice.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                    </span>
                                  ) : "-"}
                                </TableCell>
                                {showBoqActions && (
                                  <TableCell className="text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 pointer-coarse:min-h-10 pointer-coarse:min-w-10 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                        title="تعديل البند"
                                        hidden={!canEditBoq}
                                        onClick={() => {
                                          setEditingBoqItem(item);
                                          setShowBoqDialog(true);
                                        }}
                                      >
                                        <Edit className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 pointer-coarse:min-h-10 pointer-coarse:min-w-10 text-red-600 hover:text-red-700 hover:bg-red-50"
                                        title="حذف البند"
                                        hidden={!canDeleteBoq}
                                        onClick={() => handleDeleteBoqItem(item.id)}
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  </TableCell>
                                )}
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="flex justify-end">
                      <div className="w-full sm:w-auto text-center bg-primary/10 text-primary px-4 py-2.5 rounded-lg font-bold inline-flex items-center justify-center gap-1 text-sm sm:text-base">
                        <span>إجمالي جدول الكميات: {boqTotal.toLocaleString("ar-SA")}</span>
                        <SaudiRiyal className="w-3.5 h-3.5 inline shrink-0" />
                      </div>
                    </div>
                  </div>
                )
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <ClipboardList className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>لا يوجد جدول كميات لهذا الطلب</p>
                  <p className="text-sm mt-2">
                    {hasAcceptedQuotation
                      ? "لم يتم إعداد جدول كميات لهذا الطلب"
                      : "يمكنك إضافة بنود جدول الكميات للطلب مباشرة من هنا قبل طلب واعتماد عروض الأسعار"}
                  </p>
                  {!hasAcceptedQuotation && (
                    <Button
                      variant="outline"
                      className="mt-4 gap-1.5 min-h-10 max-lg:min-h-11" hidden={!canAddBoq}
                      onClick={() => {
                        setEditingBoqItem(null);
                        setShowBoqDialog(true);
                      }}
                    >
                      <Plus className="h-4 w-4 ml-2" />
                      إضافة بند جديد
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* نافذة إضافة وتعديل بند في جدول الكميات */}
        {showBoqDialog && (editingBoqItem ? canEditBoq : canAddBoq) && (
          <BoqFormDialog
            requestId={parseInt(selectedRequestId)}
            open={showBoqDialog}
            onClose={() => {
              setShowBoqDialog(false);
              setEditingBoqItem(null);
              refetchBOQ();
            }}
            permissionScope={isSedanaProgram ? "boq" : "quotations"}
            item={editingBoqItem}
          />
        )}

        {/* جدول عروض الأسعار الطلبات العادية (غير سدانة) */}
        {selectedRequestId && !isSedanaProgram && (
          <Card className="py-0 gap-0 overflow-hidden">
            <CardHeader className="p-4 sm:p-6 pb-3 sm:pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <Receipt className="h-5 w-5 shrink-0" />
                عروض الأسعار المقدمة
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input
                  type="file"
                  id="bulk-quotation-excel-upload"
                  className="hidden"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleBulkQuotationExcelUpload}
                />
                <Button
                  onClick={downloadBulkQuotationTemplate}
                  hidden={!canDownloadTemplate}
                  variant="outline"
                  className="flex-1 sm:flex-none min-h-10 border-green-600 text-green-600 hover:bg-green-50 text-xs sm:text-sm"
                  size="sm"
                >
                  <Download className="h-4 w-4 ml-1.5 shrink-0" />
                  تحميل قالب عروض الأسعار
                </Button>
                <Button
                  onClick={() => document.getElementById("bulk-quotation-excel-upload")?.click()}
                  hidden={!canUploadTemplate}
                  variant="outline"
                  className="flex-1 sm:flex-none min-h-10 border-green-600 text-green-600 hover:bg-green-50 text-xs sm:text-sm"
                  size="sm"
                >
                  <Upload className="h-4 w-4 ml-1.5 shrink-0" />
                  رفع قالب عروض الاسعار
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-3.5 sm:p-6 pt-0">
              {quotationsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                </div>
              ) : (() => {
                const linkQuotations = allQuotations.filter((q: any) => q.documentUrl && parseFloat(q.totalAmount) === 0);
                const normalQuotations = allQuotations.filter((q: any) => !q.documentUrl || parseFloat(q.totalAmount) > 0);

                return (
                  <div className="space-y-5 sm:space-y-6">
                    {/* روابط عروض الأسعار الخارجية المضافة */}
                    {linkQuotations.length > 0 && (
                      <div className="p-3.5 sm:p-5 bg-indigo-50/40 dark:bg-indigo-950/10 border border-indigo-100 dark:border-indigo-900/40 rounded-xl">
                        <h3 className="text-xs sm:text-sm font-bold text-indigo-900 dark:text-indigo-200 mb-3 flex items-center gap-2 justify-start">
                          <Link2 className="h-4.5 w-4.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          روابط مراجعة عروض الأسعار الخارجية المرفقة
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {linkQuotations.map((link: any) => (
                            <div 
                              key={link.id} 
                              className="bg-white dark:bg-slate-900/60 p-3.5 rounded-lg border border-indigo-100/80 dark:border-indigo-900/30 flex items-center justify-between gap-3 shadow-xs hover:shadow-md transition-all duration-300"
                            >
                              <div className="min-w-0 text-right">
                                <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{link.notes || "رابط خارجي"}</p>
                                <span className="text-[10px] text-muted-foreground block mt-1">تمت الإضافة: {new Date(link.createdAt).toLocaleDateString("ar-SA")}</span>
                              </div>
                              <Button variant="outline" size="sm" className="shrink-0 min-h-9 text-indigo-600 hover:text-indigo-700 border-indigo-200 hover:bg-indigo-50/50" asChild>
                                <a href={link.documentUrl} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="h-3.5 w-3.5 ml-1" />
                                  فتح الرابط
                                </a>
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {normalQuotations.length > 0 ? (
                      <>
                        {/* عرض البطاقات للموبايل والآيباد العمودي */}
                        <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-3">
                          {normalQuotations.map((quotation: any) => {
                            const statusConfig = QUOTATION_STATUS[quotation.status as keyof typeof QUOTATION_STATUS] || QUOTATION_STATUS.pending;
                            const finalAmt = parseFloat(quotation.approvedAmount || quotation.negotiatedAmount || quotation.finalAmount || quotation.totalAmount);
                            return (
                              <div key={quotation.id} className="rounded-xl border border-border/80 bg-card p-3.5 sm:p-4 shadow-2xs flex flex-col justify-between gap-3">
                                <div className="space-y-2.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono text-xs font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                                          {quotation.quotationNumber}
                                        </span>
                                        {quotation.documentUrl && (
                                          <a
                                            href={quotation.documentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600 hover:underline text-[11px] inline-flex items-center gap-1 font-medium"
                                          >
                                            <ExternalLink className="h-3 w-3 shrink-0" />
                                            مرفق العرض
                                          </a>
                                        )}
                                      </div>
                                      <p className="font-bold text-sm text-foreground mt-1.5 break-words">
                                        {quotation.supplierName || "غير محدد"}
                                      </p>
                                    </div>
                                    <Badge className={`${statusConfig.color} shrink-0 text-[11px]`}>
                                      {statusConfig.label}
                                    </Badge>
                                  </div>

                                  <div className="grid grid-cols-2 gap-2 text-xs bg-muted/30 rounded-lg p-2.5 border border-border/50">
                                    <div>
                                      <span className="text-[11px] text-muted-foreground block">المبلغ الأصلي</span>
                                      <span className="font-semibold text-foreground inline-flex items-center gap-1 mt-0.5">
                                        {parseFloat(quotation.totalAmount).toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[11px] text-muted-foreground block">المبلغ النهائي</span>
                                      <span className="font-bold text-primary inline-flex items-center gap-1 mt-0.5">
                                        {finalAmt.toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" />
                                      </span>
                                    </div>
                                    {quotation.validUntil && (
                                      <div className="col-span-2 pt-1 border-t border-border/40 flex items-center justify-between">
                                        <span className="text-[11px] text-muted-foreground">تاريخ الصلاحية</span>
                                        <span className="font-medium flex items-center gap-1.5">
                                          <span>{new Date(quotation.validUntil).toLocaleDateString("ar-SA")}</span>
                                          {new Date(quotation.validUntil) < new Date() && (
                                            <span className="text-[11px] text-red-500 font-semibold">(منتهي)</span>
                                          )}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {canApproveQuotations && (
                                  <div className="pt-2.5 border-t border-border/60 flex flex-wrap gap-2">
                                    {(quotation.status === "pending" || quotation.status === "negotiating") && (
                                      <>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="flex-1 min-h-10 text-xs font-bold text-green-700 border-green-200 hover:bg-green-50"
                                          onClick={() => openApproveDialog(quotation)}
                                          disabled={hasAcceptedQuotation}
                                        >
                                          <CheckCircle2 className="h-4 w-4 ml-1 shrink-0" />
                                          اعتماد
                                        </Button>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="flex-1 min-h-10 text-xs font-bold text-red-600 border-red-200 hover:bg-red-50"
                                          onClick={() => handleRejectQuotation(quotation.id)}
                                          disabled={hasAcceptedQuotation}
                                        >
                                          <XCircle className="h-4 w-4 ml-1 shrink-0" />
                                          رفض
                                        </Button>
                                      </>
                                    )}
                                    {quotation.status === "accepted" && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="w-full min-h-10 text-xs font-bold text-orange-600 border-orange-200 hover:bg-orange-50"
                                        onClick={() => handleCancelApproval(quotation.id)}
                                      >
                                        <XCircle className="h-4 w-4 ml-1 shrink-0" />
                                        إلغاء الاعتماد
                                      </Button>
                                    )}
                                    {quotation.status === "rejected" && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="w-full min-h-10 text-xs font-bold text-blue-600 border-blue-200 hover:bg-blue-50"
                                        onClick={() => handleReactivateQuotation(quotation.id)}
                                        disabled={hasAcceptedQuotation}
                                      >
                                        <Clock className="h-4 w-4 ml-1 shrink-0" />
                                        إعادة للمراجعة
                                      </Button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* عرض الجدول لسطح المكتب والآيباد الأفقي */}
                        <div className="hidden lg:block overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>رقم العرض</TableHead>
                                <TableHead>المورد</TableHead>
                                <TableHead>المبلغ الأصلي</TableHead>
                                <TableHead>المبلغ النهائي</TableHead>
                                <TableHead>تاريخ الصلاحية</TableHead>
                                <TableHead className="text-right">الحالة</TableHead>
                                <TableHead className="text-right">الإجراءات</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {normalQuotations.map((quotation: any) => {
                                const statusConfig = QUOTATION_STATUS[quotation.status as keyof typeof QUOTATION_STATUS] || QUOTATION_STATUS.pending;
                                return (
                                  <TableRow key={quotation.id}>
                                    <TableCell className="font-medium">
                                      <div className="flex flex-col">
                                        <div className="flex items-center gap-2 justify-start">
                                          <span>{quotation.quotationNumber}</span>
                                          {quotation.documentUrl && (
                                            <Badge variant="outline" className="text-[10px] py-0 px-1 bg-blue-50 text-blue-700 border-blue-200">
                                              مرفق العرض
                                            </Badge>
                                          )}
                                        </div>
                                        {quotation.documentUrl && (
                                          <a
                                            href={quotation.documentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600 hover:text-blue-800 hover:underline text-xs flex items-center gap-1 mt-1 justify-start font-normal"
                                          >
                                            <ExternalLink className="h-3 w-3" />
                                            فتح الملف المرفق
                                          </a>
                                        )}
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      <div className="space-y-1 text-right" dir="rtl">
                                        <span className="font-bold text-foreground block">{quotation.supplierName || "غير محدد"}</span>
                                        {isSedanaProgram && Array.isArray(quotation.items) && quotation.items.length > 0 && (
                                          <div className="flex flex-wrap gap-1 max-w-[250px] pt-0.5">
                                            {quotation.items.map((it: any, idx: number) => (
                                              <Badge key={idx} variant="outline" className="text-[10px] bg-cyan-50 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800 font-medium">
                                                {it.itemName || it.name}
                                              </Badge>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      <span className="inline-flex items-center gap-1">
                                        {parseFloat(quotation.totalAmount).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                                      </span>
                                    </TableCell>
                                    <TableCell className="font-medium text-primary">
                                      <span className="inline-flex items-center gap-1">
                                        {parseFloat(quotation.approvedAmount || quotation.negotiatedAmount || quotation.finalAmount || quotation.totalAmount).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                                      </span>
                                    </TableCell>
                                    <TableCell>
                                      {quotation.validUntil ? (
                                        <div className="flex flex-col text-right">
                                          <span>{new Date(quotation.validUntil).toLocaleDateString("ar-SA")}</span>
                                          {new Date(quotation.validUntil) < new Date() && (
                                            <span className="text-xs text-red-500 font-medium">منتهي</span>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-muted-foreground">-</span>
                                      )}
                                    </TableCell>
                                    <TableCell className="text-right">
                                      <Badge className={statusConfig.color}>
                                        {statusConfig.label}
                                      </Badge>
                                    </TableCell>
                                    <TableCell>
                                      <div className="flex gap-2 justify-start">
                                        {canApproveQuotations ? (
                                          <>
                                            {(quotation.status === "pending" || quotation.status === "negotiating") && (
                                              <>
                                                <Button
                                                  variant="ghost"
                                                  size="sm"
                                                  className="text-green-600 pointer-coarse:min-h-10"
                                                  onClick={() => openApproveDialog(quotation)}
                                                  disabled={hasAcceptedQuotation}
                                                >
                                                  <CheckCircle2 className="h-4 w-4 ml-1" />
                                                  اعتماد
                                                </Button>
                                                <Button
                                                  variant="ghost"
                                                  size="sm"
                                                  className="text-red-600 pointer-coarse:min-h-10"
                                                  onClick={() => handleRejectQuotation(quotation.id)}
                                                  disabled={hasAcceptedQuotation}
                                                >
                                                  <XCircle className="h-4 w-4 ml-1" />
                                                  رفض
                                                </Button>
                                              </>
                                            )}
                                            {quotation.status === "accepted" && (
                                              <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-orange-600 pointer-coarse:min-h-10"
                                                onClick={() => handleCancelApproval(quotation.id)}
                                              >
                                                <XCircle className="h-4 w-4 ml-1" />
                                                إلغاء الاعتماد
                                              </Button>
                                            )}
                                            {quotation.status === "rejected" && (
                                              <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-blue-600 pointer-coarse:min-h-10"
                                                onClick={() => handleReactivateQuotation(quotation.id)}
                                                disabled={hasAcceptedQuotation}
                                              >
                                                <Clock className="h-4 w-4 ml-1" />
                                                إعادة للمراجعة
                                              </Button>
                                            )}
                                          </>
                                        ) : (
                                          <span className="text-muted-foreground">-</span>
                                        )}
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      </>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-10 sm:py-12 text-center px-3">
                        <Receipt className="h-12 w-12 text-muted-foreground mb-4" />
                        <h3 className="text-base sm:text-lg font-semibold mb-2">لا توجد عروض أسعار مسجلة</h3>
                        <p className="text-xs sm:text-sm text-muted-foreground mb-6">يرجى إضافة عروض الأسعار أو مراجعة روابط عروض الأسعار الخارجية المرفقة أعلاه.</p>
                        <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3 justify-center w-full sm:w-auto">
                          {(isSedanaProgram ? canAddSedanaQuotation : canAddQuotation) && (
                            <Button onClick={() => setShowAddDialog(true)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                              <Plus className="h-4 w-4 ml-2" />
                              إضافة أول عرض سعر
                            </Button>
                          )}
                          {canAddLink && linkQuotations.length === 0 && (
                            <Button
                              variant="outline"
                              onClick={() => setShowAddLinkDialog(true)}
                              className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
                            >
                              <Link2 className="h-4 w-4 ml-2" />
                              إضافة رابط
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </CardContent>
          </Card>
        )}


        {/* Dialog إضافة عرض سعر مع تسعير البنود */}
        <Dialog open={showAddDialog && canAddSelectedQuotation} onOpenChange={setShowAddDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[96vw] !max-w-[96vw] xl:!max-w-6xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-3.5 sm:p-6" dir="rtl">
            <DialogHeader className="pb-3 sm:pb-4 border-b text-right sm:text-right">
              <DialogTitle className="text-lg sm:text-2xl flex items-center gap-2.5 sm:gap-3 justify-start">
                <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                  <Receipt className="h-5 w-5 sm:h-7 sm:w-7 text-primary" />
                </div>
                إضافة عرض سعر جديد
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-base text-right sm:text-right">أدخل تفاصيل عرض السعر من المورد مع تسعير كل بند</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 sm:space-y-6 py-3 sm:py-4 text-right">
              {/* خيارات الاستيراد والتصدير عبر Excel */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3.5 sm:p-4">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-primary shrink-0" />
                  <span className="font-semibold text-xs sm:text-sm">تعبئة عرض السعر عبر Excel</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <input
                    type="file"
                    id="quotation-excel-upload"
                    className="hidden"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleQuotationExcelUpload}
                  />
                  <Button
                    hidden={!canDownloadTemplate}
                    onClick={() => {
                      setTemplateSupplierId(selectedSupplierId || "");
                      setShowDownloadTemplateDialog(true);
                    }}
                    variant="outline"
                    className="flex-1 sm:flex-none min-h-10 border-primary text-primary hover:bg-primary/10 text-xs sm:text-sm"
                    size="sm"
                  >
                    <Download className="h-4 w-4 ml-1.5 shrink-0" />
                    تحميل قالب التسعير (Excel)
                  </Button>
                  <Button
                    hidden={!canUploadTemplate}
                    onClick={() => document.getElementById("quotation-excel-upload")?.click()}
                    variant="outline"
                    className="flex-1 sm:flex-none min-h-10 border-primary text-primary hover:bg-primary/10 text-xs sm:text-sm"
                    size="sm"
                  >
                    <Upload className="h-4 w-4 ml-1.5 shrink-0" />
                    رفع عرض السعر المسعر (Excel)
                  </Button>
                </div>
              </div>

              {/* معلومات المورد - في الأعلى */}
              <div className="p-3.5 sm:p-5 bg-gradient-to-r from-primary/5 to-primary/10 rounded-xl border-2 border-primary/20">
                <div className="flex items-center gap-2.5 sm:gap-3 mb-3 sm:mb-4 justify-start">
                  <Building2 className="h-5 w-5 sm:h-6 sm:w-6 text-primary shrink-0" />
                  <h3 className="text-base sm:text-lg font-bold text-primary">بيانات المورد</h3>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                  <div className="text-right">
                    <Label className="text-sm sm:text-base font-semibold mb-2 block text-right">اسم المورد *</Label>
                    <Select value={selectedSupplierId} onValueChange={setSelectedSupplierId}>
                      <SelectTrigger className="w-full h-11 sm:h-12 text-sm sm:text-base bg-white text-right" dir="rtl">
                        <SelectValue placeholder="اختر المورد..." />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        {suppliers?.map((supplier: any) => (
                          <SelectItem key={supplier.id} value={supplier.id.toString()} className="text-right">
                            <div className="flex items-center gap-2 justify-start">
                              <Building2 className="h-4 w-4 text-muted-foreground" />
                              <span className="font-medium">{supplier.name}</span>
                              {supplier.approvalStatus !== "approved" && (
                                <Badge variant="outline" className="text-xs bg-yellow-50 text-yellow-700 border-yellow-300">غير معتمد</Badge>
                              )}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedSupplierId && quotationsData?.quotations?.some((q: any) => q.supplierId === parseInt(selectedSupplierId)) && (
                      <p className="text-red-500 text-xs sm:text-sm mt-2 font-medium">تم إضافة عرض سعر لهذا المورد مسبقاً</p>
                    )}
                    <div className="flex items-center gap-2 mt-3 justify-start">
                      <Checkbox
                        id="includeUnapproved"
                        checked={includeUnapproved}
                        onCheckedChange={(checked) => setIncludeUnapproved(checked as boolean)}
                      />
                      <label htmlFor="includeUnapproved" className="text-xs sm:text-sm text-muted-foreground cursor-pointer">
                        إظهار الموردين غير المعتمدين
                      </label>
                    </div>
                  </div>
                  <div className="text-right">
                    <Label className="text-sm sm:text-base font-semibold mb-2 flex items-center gap-2 justify-start">
                      <Calendar className="h-4 w-4 sm:h-5 sm:w-5 text-orange-500 shrink-0" />
                      تاريخ انتهاء صلاحية العرض
                    </Label>
                    <Input
                      type="date"
                      value={formData.validUntil}
                      onChange={(e) => setFormData({ ...formData, validUntil: e.target.value })}
                      className="h-11 sm:h-12 text-base bg-white border-orange-200 focus:border-orange-400 text-right"
                      dir="rtl"
                    />
                    {formData.validUntil && (
                      <div className="mt-2 p-2 bg-orange-50 rounded-lg border border-orange-200">
                        <p className="text-xs sm:text-sm text-orange-700 font-medium flex items-center gap-2 justify-start">
                          <Calendar className="h-4 w-4 shrink-0" />
                          ينتهي في: {new Date(formData.validUntil).toLocaleDateString('ar-SA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* جدول تسعير البنود */}
              {quotationItems.length > 0 ? (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 sm:mb-4">
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                      <Label className="text-base sm:text-lg font-semibold flex items-center gap-2">
                        <ClipboardList className="h-5 w-5 text-primary shrink-0" />
                        تسعير البنود ({quotationItems.length} بند)
                      </Label>
                      <Badge variant="outline" className="text-xs sm:text-sm">
                        المسعر: {quotationItems.filter(i => i.unitPrice !== undefined && i.unitPrice !== null && i.unitPrice.trim() !== "" && !isNaN(parseFloat(i.unitPrice)) && parseFloat(i.unitPrice) >= 0).length} / {quotationItems.length}
                      </Badge>
                    </div>
                  </div>

                  {canSaveQuotationUnit && <p aria-live="polite" className="mb-2 text-xs text-muted-foreground">
                    {saveQuotationUnit.isPending ? "جارٍ حفظ الوحدة في جدول الكميات…" : "يتحدّث جدول الكميات فور اختيار وحدة جديدة."}
                  </p>}
                  {/* تسعير البنود كبطاقات للموبايل */}
                  <div className="md:hidden space-y-2.5">
                    {quotationItems.map((item, index) => {
                      const hasValidPrice = item.unitPrice.trim() !== "" && !isNaN(parseFloat(item.unitPrice)) && parseFloat(item.unitPrice) >= 0;
                      return (
                        <div key={item.boqItemId} className="rounded-xl border border-border/80 bg-card p-3.5 shadow-2xs space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-bold text-foreground leading-snug break-words flex-1">
                              <span className="text-muted-foreground ml-1">#{index + 1}</span>
                              {item.itemName}
                            </p>
                            <Badge variant="secondary" className="text-[11px] shrink-0">
                              {item.quantity.toLocaleString("ar-SA")}
                            </Badge>
                          </div>
                          <div className="grid grid-cols-2 gap-2.5 items-end pt-1">
                            <div>
                              <Label className="mb-1 block text-[11px] text-muted-foreground">الوحدة</Label>
                              <QuotationUnitInput itemName={item.itemName} unit={item.unit} options={quotationUnitOptions} disabled={!canSaveQuotationUnit || saveQuotationUnit.isPending || addQuotationMutation.isPending} onChange={unit => updateItemUnit(item.boqItemId, unit)} />
                            </div>
                            <div>
                              <Label className="text-[11px] text-muted-foreground mb-1 flex items-center gap-1">
                                سعر الوحدة (<SaudiRiyal className="w-3 h-3" />)
                              </Label>
                              <Input
                                type="number"
                                value={item.unitPrice}
                                onChange={(e) => updateItemPrice(index, e.target.value)}
                                placeholder="0.00"
                                className="text-center h-10 max-md:text-base font-medium"
                                min="0"
                                step="0.01"
                              />
                            </div>
                            <div className="col-span-2 text-left bg-muted/30 rounded-lg p-2 border border-border/50">
                              <span className="text-[11px] text-muted-foreground block">الإجمالي</span>
                              <span className={`font-bold text-sm ${hasValidPrice ? 'text-green-700' : 'text-muted-foreground'}`}>
                                {hasValidPrice ? `${item.totalPrice.toLocaleString("ar-SA")}` : "-"}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* تسعير البنود كجدول للآيباد وسطح المكتب */}
                  <div className="hidden md:block border rounded-lg overflow-x-auto shadow-sm">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-gradient-to-r from-primary/10 to-primary/5">
                          <TableHead className="w-14 text-center font-bold">#</TableHead>
                          <TableHead className="min-w-[220px] max-w-[450px] font-bold text-right">البند</TableHead>
                          <TableHead className="w-28 min-w-24 text-center font-bold">الوحدة</TableHead>
                          <TableHead className="w-28 text-center font-bold">{isSedanaProgram ? "الكمية المعتمدة" : "الكمية"}</TableHead>
                          <TableHead className="w-40 text-center font-bold">
                            <span className="inline-flex items-center justify-center gap-1">سعر الوحدة (<SaudiRiyal className="w-3.5 h-3.5" />)</span>
                          </TableHead>
                          <TableHead className="w-36 text-center font-bold">الإجمالي</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {quotationItems.map((item, index) => (
                          <TableRow key={item.boqItemId} className="hover:bg-muted/30">
                            <TableCell className="text-center text-muted-foreground font-medium align-middle">{index + 1}</TableCell>
                            <TableCell className="font-medium align-middle max-w-[450px] min-w-[200px]">
                              <div
                                className="text-sm font-semibold text-foreground whitespace-normal break-words leading-relaxed text-right [overflow-wrap:anywhere]"
                                title={item.itemName}
                              >
                                {item.itemName}
                              </div>
                            </TableCell>
                            <TableCell className="text-center align-middle">
                              <QuotationUnitInput itemName={item.itemName} unit={item.unit} options={quotationUnitOptions} disabled={!canSaveQuotationUnit || saveQuotationUnit.isPending || addQuotationMutation.isPending} onChange={unit => updateItemUnit(item.boqItemId, unit)} />
                            </TableCell>
                            <TableCell className="text-center font-medium align-middle">{item.quantity.toLocaleString("ar-SA")}</TableCell>
                            <TableCell className="align-middle">
                              <Input
                                type="number"
                                value={item.unitPrice}
                                onChange={(e) => updateItemPrice(index, e.target.value)}
                                placeholder="0.00"
                                className="text-center h-10 font-medium"
                                min="0"
                                step="0.01"
                              />
                            </TableCell>
                            <TableCell className="text-center align-middle">
                              <span className={`font-bold ${item.unitPrice.trim() !== "" && !isNaN(parseFloat(item.unitPrice)) && parseFloat(item.unitPrice) >= 0 ? 'text-green-700' : 'text-muted-foreground'}`}>
                                {item.unitPrice.trim() !== "" && !isNaN(parseFloat(item.unitPrice)) && parseFloat(item.unitPrice) >= 0 ? `${item.totalPrice.toLocaleString("ar-SA")}` : "-"}
                              </span>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* الإجمالي الكلي */}
                  <div className="flex justify-end mt-4">
                    <div className="w-full sm:w-auto bg-gradient-to-r from-primary to-primary/90 text-primary-foreground px-5 sm:px-8 py-3.5 sm:py-4 rounded-xl shadow-lg">
                      <div className="flex items-center justify-between sm:justify-start gap-4">
                        <Receipt className="h-6 w-6 shrink-0" />
                        <div>
                          <span className="text-xs sm:text-sm opacity-90">الإجمالي الكلي</span>
                          <p className="text-xl sm:text-2xl font-bold inline-flex items-center gap-1">{totalAmount.toLocaleString("ar-SA")} <SaudiRiyal className="w-5 h-5 inline" /></p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-10 sm:py-12 text-muted-foreground border-2 border-dashed rounded-lg bg-muted/10 px-4">
                  <AlertCircle className="h-12 w-12 sm:h-16 sm:w-16 mx-auto mb-4 opacity-40" />
                  <p className="text-base sm:text-lg font-medium">لا توجد بنود في جدول الكميات</p>
                  <p className="text-xs sm:text-sm mt-2">يجب إعداد جدول الكميات أولاً قبل إضافة عروض الأسعار</p>
                </div>
              )}

              {/* قسم الضريبة والخصم */}
              <div className="p-3.5 sm:p-5 bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl border-2 border-amber-200">
                <div className="flex items-center gap-2.5 sm:gap-3 mb-3 sm:mb-4">
                  <Receipt className="h-5 w-5 sm:h-6 sm:w-6 text-amber-600 shrink-0" />
                  <h3 className="text-base sm:text-lg font-bold text-amber-700">الضريبة والخصم</h3>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                  {/* قسم الضريبة */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <Checkbox
                        id="includesTax"
                        checked={formData.includesTax}
                        onCheckedChange={(checked) => setFormData({ 
                          ...formData, 
                          includesTax: checked as boolean,
                          taxRate: checked ? "" : "15.00"
                        })}
                      />
                      <label htmlFor="includesTax" className="text-sm sm:text-base font-medium cursor-pointer">
                        السعر شامل ضريبة القيمة المضافة
                      </label>
                    </div>
                    {!formData.includesTax && (
                      <div>
                        <Label className="text-sm font-semibold mb-2 block">نسبة الضريبة (%) *</Label>
                        <Input
                          type="number"
                          value={formData.taxRate}
                          onChange={(e) => setFormData({ ...formData, taxRate: e.target.value })}
                          placeholder="15.00"
                          className={`h-10 max-lg:min-h-11 max-md:text-base w-full sm:w-36 bg-white ${!formData.taxRate ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                          min="0"
                          max="100"
                          step="0.01"
                        />
                        {!formData.taxRate && (
                          <p className="text-xs text-destructive mt-1">نسبة الضريبة مطلوبة عند عدم شمول السعر للضريبة</p>
                        )}
                        <p className="text-xs text-muted-foreground mt-1">النسبة الافتراضية 15%</p>
                      </div>
                    )}
                  </div>
                  
                  {/* قسم الخصم */}
                  <div className="space-y-4">
                    <div>
                      <Label className="text-sm font-semibold mb-2 block">نوع الخصم</Label>
                      <Select 
                        value={formData.discountType} 
                        onValueChange={(value) => setFormData({ ...formData, discountType: value as "" | "none" | "percentage" | "fixed" })}
                      >
                        <SelectTrigger className="w-full h-10 max-lg:min-h-11 bg-white">
                          <SelectValue placeholder="بدون خصم" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">بدون خصم</SelectItem>
                          <SelectItem value="percentage">نسبة مئوية (%)</SelectItem>
                          <SelectItem value="fixed">مبلغ ثابت (<SaudiRiyal className="w-3.5 h-3.5 inline" />)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {formData.discountType && formData.discountType !== "none" && (
                      <div>
                        <Label className="text-sm font-semibold mb-2 block">
                          {formData.discountType === "percentage" ? "نسبة الخصم (%)" : <span className="inline-flex items-center gap-1">مبلغ الخصم (<SaudiRiyal className="w-3.5 h-3.5" />)</span>}
                        </Label>
                        <Input
                          type="number"
                          value={formData.discountValue}
                          onChange={(e) => setFormData({ ...formData, discountValue: e.target.value })}
                          placeholder={formData.discountType === "percentage" ? "0.00" : "0"}
                          className="h-10 max-lg:min-h-11 max-md:text-base w-full sm:w-44 bg-white"
                          min="0"
                          step={formData.discountType === "percentage" ? "0.01" : "1"}
                        />
                      </div>
                    )}
                  </div>
                </div>
                
                {/* ملخص الحسابات */}
                {(!formData.includesTax || (formData.discountType && formData.discountType !== "none" && formData.discountValue)) && (
                  <div className="mt-4 p-3.5 sm:p-4 bg-white rounded-lg border border-amber-200">
                    <h4 className="font-semibold text-amber-700 mb-3">ملخص الحسابات</h4>
                    <div className="space-y-2 text-xs sm:text-sm">
                      <div className="flex justify-between gap-2">
                        <span>المبلغ الأساسي:</span>
                        <span className="font-medium inline-flex items-center gap-1">{totalAmount.toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" /></span>
                      </div>
                      {formData.discountType && formData.discountType !== "none" && formData.discountValue && (
                        <div className="flex justify-between gap-2 text-red-600">
                          <span>الخصم ({formData.discountType === "percentage" ? `${formData.discountValue}%` : <span className="inline-flex items-center gap-1">{parseFloat(formData.discountValue).toLocaleString("ar-SA")} <SaudiRiyal className="w-3 h-3" /></span>}):</span>
                          <span className="font-medium inline-flex items-center gap-1">-{(() => {
                            const discount = formData.discountType === "percentage" 
                              ? (totalAmount * parseFloat(formData.discountValue || "0") / 100)
                              : parseFloat(formData.discountValue || "0");
                            return discount.toLocaleString("ar-SA");
                          })()} <SaudiRiyal className="w-3.5 h-3.5" /></span>
                        </div>
                      )}
                      {!formData.includesTax && (
                        <div className="flex justify-between gap-2 text-green-600">
                          <span>ضريبة القيمة المضافة ({formData.taxRate}%):</span>
                          <span className="font-medium inline-flex items-center gap-1">+{(() => {
                            let baseAmount = totalAmount;
                            if (formData.discountType && formData.discountType !== "none" && formData.discountValue) {
                              const discount = formData.discountType === "percentage" 
                                ? (totalAmount * parseFloat(formData.discountValue || "0") / 100)
                                : parseFloat(formData.discountValue || "0");
                              baseAmount -= discount;
                            }
                            const tax = baseAmount * parseFloat(formData.taxRate || "15") / 100;
                            return tax.toLocaleString("ar-SA");
                          })()} <SaudiRiyal className="w-3.5 h-3.5" /></span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2 pt-2 border-t border-amber-200 font-bold text-base sm:text-lg">
                        <span>المبلغ النهائي:</span>
                        <span className="text-primary inline-flex items-center gap-1">{(() => {
                          let finalAmount = totalAmount;
                          // حساب الخصم
                          if (formData.discountType && formData.discountType !== "none" && formData.discountValue) {
                            const discount = formData.discountType === "percentage" 
                              ? (totalAmount * parseFloat(formData.discountValue || "0") / 100)
                              : parseFloat(formData.discountValue || "0");
                            finalAmount -= discount;
                          }
                          // حساب الضريبة
                          if (!formData.includesTax) {
                            const tax = finalAmount * parseFloat(formData.taxRate || "15") / 100;
                            finalAmount += tax;
                          }
                          return finalAmount.toLocaleString("ar-SA");
                        })()} <SaudiRiyal className="w-3.5 h-3.5" /></span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* ملاحظات */}
              <div className="space-y-1.5">
                <Label>ملاحظات (اختياري)</Label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="أي ملاحظات إضافية على عرض السعر..."
                  className="max-md:text-base"
                />
              </div>
            </div>
            <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 pt-2 border-t">
              <Button variant="outline" onClick={() => setShowAddDialog(false)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                إلغاء
              </Button>
              <Button 
                onClick={handleAddQuotation} 
                disabled={addQuotationMutation.isPending || saveQuotationUnit.isPending || quotationItems.length === 0}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
              >
                {addQuotationMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
                إضافة عرض السعر
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Dialog إضافة رابط */}
        <Dialog open={showAddLinkDialog && canAddLink} onOpenChange={setShowAddLinkDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6" dir="rtl">
            <DialogHeader className="text-right sm:text-right">
              <DialogTitle className="text-lg sm:text-xl flex items-center gap-2 justify-start">
                <Link2 className="h-5 w-5 text-primary shrink-0" />
                <span>إضافة رابط جديد</span>
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-right sm:text-right">
                أدخل اسم الرابط والعنوان الإلكتروني لإضافته لعروض الأسعار
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-3 sm:py-4 text-right">
              <div className="space-y-2">
                <Label htmlFor="linkName" className="block text-sm font-semibold">اسم الرابط *</Label>
                <Input
                  id="linkName"
                  value={linkName}
                  onChange={(e) => setLinkName(e.target.value)}
                  placeholder="مثال: عرض شركة التقنية الحديثة"
                  className="text-right h-10 max-lg:min-h-11 max-md:text-base"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="linkUrl" className="block text-sm font-semibold">الرابط *</Label>
                <Input
                  id="linkUrl"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com/quotation-pdf"
                  className="text-left h-10 max-lg:min-h-11 max-md:text-base"
                  dir="ltr"
                />
              </div>
            </div>
            <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 justify-start">
              <Button 
                onClick={handleAddLinkQuotation} 
                disabled={addQuotationMutation.isPending}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
              >
                {addQuotationMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
                إضافة الرابط
              </Button>
              <Button variant="outline" onClick={() => setShowAddLinkDialog(false)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                إلغاء
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Dialog التفاوض */}
        <Dialog open={showNegotiationDialog} onOpenChange={setShowNegotiationDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6" dir="rtl">
            <DialogHeader className="text-right sm:text-right">
              <DialogTitle className="flex items-center gap-2 justify-start text-right w-full text-base sm:text-lg">
                <Handshake className="h-5 w-5 text-blue-600 shrink-0" />
                <span>التفاوض على عرض السعر</span>
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-right sm:text-right">
                أدخل المبلغ المتفق عليه بعد التفاوض مع المورد
              </DialogDescription>
            </DialogHeader>
            {selectedQuotationForNegotiation && (
              <div className="space-y-4">
                {/* معلومات العرض */}
                <div className="bg-muted/50 p-3.5 sm:p-4 rounded-lg space-y-2 text-xs sm:text-sm text-right">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground text-right">رقم العرض:</span>
                    <span className="font-medium text-left">{selectedQuotationForNegotiation.quotationNumber}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground text-right">المورد:</span>
                    <span className="font-medium text-left">{selectedQuotationForNegotiation.supplierName}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground text-right">المبلغ الأصلي:</span>
                    <span className="font-bold text-primary text-left inline-flex items-center gap-1">
                      {parseFloat(selectedQuotationForNegotiation.totalAmount || 0).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>

                {/* المبلغ بعد التفاوض */}
                <div className="text-right">
                  <Label className="mb-2 flex items-center gap-1">المبلغ بعد التفاوض (<SaudiRiyal className="w-3.5 h-3.5" />) *</Label>
                  <Input
                    type="number"
                    value={negotiatedAmount}
                    onChange={(e) => setNegotiatedAmount(e.target.value)}
                    placeholder="أدخل المبلغ بعد التفاوض..."
                    className="mt-1 text-right h-10 max-lg:min-h-11 max-md:text-base"
                  />
                  {negotiatedAmount && parseFloat(negotiatedAmount) < parseFloat(selectedQuotationForNegotiation.totalAmount || 0) && (
                    <div className="mt-2 p-2 bg-green-50 border border-green-200 rounded text-green-800 text-xs sm:text-sm flex items-center gap-2 justify-start">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <span>وفر: {(parseFloat(selectedQuotationForNegotiation.totalAmount || 0) - parseFloat(negotiatedAmount)).toLocaleString("ar-SA")}</span>
                        <SaudiRiyal className="w-3 h-3 inline" />
                        <span>({((1 - parseFloat(negotiatedAmount) / parseFloat(selectedQuotationForNegotiation.totalAmount || 1)) * 100).toFixed(1)}%)</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* ملاحظات التفاوض */}
                <div className="text-right">
                  <Label className="block mb-2">ملاحظات التفاوض</Label>
                  <Textarea
                    value={negotiationNotes}
                    onChange={(e) => setNegotiationNotes(e.target.value)}
                    placeholder="مثال: تم الاتفاق على تخفيض السعر مقابل..."
                    className="mt-1 text-right max-md:text-base"
                    rows={3}
                  />
                </div>
              </div>
            )}
            <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 justify-start">
              <Button 
                onClick={handleSaveNegotiation}
                disabled={!negotiatedAmount || saveNegotiationMutation.isPending}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 bg-blue-600 hover:bg-blue-700"
              >
                {saveNegotiationMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
                حفظ نتيجة التفاوض
              </Button>
              <Button variant="outline" onClick={() => setShowNegotiationDialog(false)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                إلغاء
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Dialog اعتماد عرض السعر المتقدمة */}
        <Dialog open={showApproveDialog && canApproveQuotations} onOpenChange={setShowApproveDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6" dir="rtl">
            <DialogHeader className="text-right sm:text-right">
              <DialogTitle className="text-right text-base sm:text-lg">اعتماد عرض السعر</DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-right sm:text-right">
                يمكنك تعديل المبلغ المعتمد بعد التفاوض مع المورد
              </DialogDescription>
            </DialogHeader>
            {selectedQuotationForApproval && (
              <div className="space-y-4">
                {/* معلومات العرض */}
                <div className="bg-muted/50 p-3.5 sm:p-4 rounded-lg space-y-2 text-xs sm:text-sm text-right">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground text-right">رقم العرض:</span>
                    <span className="font-medium text-left">{selectedQuotationForApproval.quotationNumber}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-muted-foreground text-right">المورد:</span>
                    <span className="font-medium text-left">{selectedQuotationForApproval.supplierName}</span>
                  </div>
                  {selectedQuotationForApproval.finalAmount && parseFloat(selectedQuotationForApproval.finalAmount) !== parseFloat(selectedQuotationForApproval.totalAmount) ? (
                    <>
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-muted-foreground text-right">المبلغ الأصلي:</span>
                        <span className="font-medium text-left inline-flex items-center gap-1">
                          {parseFloat(selectedQuotationForApproval.totalAmount || 0).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-muted-foreground text-right">المبلغ النهائي:</span>
                        <span className="font-bold text-primary text-left inline-flex items-center gap-1">
                          {parseFloat(selectedQuotationForApproval.finalAmount).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-muted-foreground text-right">المبلغ النهائي:</span>
                      <span className="font-bold text-primary text-left inline-flex items-center gap-1">
                        {parseFloat(selectedQuotationForApproval.finalAmount || selectedQuotationForApproval.totalAmount || 0).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  )}
                  {selectedQuotationForApproval.negotiatedAmount && (
                    <div className="flex justify-between items-center gap-2 text-blue-700 bg-blue-50 px-2 py-1 rounded">
                      <span className="font-semibold text-right">المبلغ بعد التفاوض:</span>
                      <span className="font-bold text-left inline-flex items-center gap-1">
                        {parseFloat(selectedQuotationForApproval.negotiatedAmount).toLocaleString("ar-SA")} <SaudiRiyal className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  )}
                </div>

                {/* المبلغ المعتمد */}
                <div className="text-right">
                  <Label className="mb-2 flex items-center gap-1">المبلغ المعتمد (<SaudiRiyal className="w-3.5 h-3.5" />) *</Label>
                  <Input
                    type="number"
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    placeholder="أدخل المبلغ المعتمد..."
                    className="mt-1 text-right h-10 max-lg:min-h-11 max-md:text-base"
                  />
                  {approvedAmount && parseFloat(approvedAmount) !== parseFloat(selectedQuotationForApproval.finalAmount || selectedQuotationForApproval.totalAmount || 0) && (
                    <div className="mt-2 p-2 bg-yellow-50 border border-yellow-200 rounded text-yellow-800 text-xs sm:text-sm flex items-center gap-2 justify-start">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>سيتم اعتماد مبلغ مختلف عن العرض النهائي</span>
                    </div>
                  )}
                </div>
              </div>
            )}
            <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 justify-start">
              <Button 
                onClick={handleConfirmApproval}
                disabled={!approvedAmount || approveQuotationMutation.isPending}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 bg-green-600 hover:bg-green-700"
              >
                {approveQuotationMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
                اعتماد العرض
              </Button>
              <Button variant="outline" onClick={() => setShowApproveDialog(false)} className="w-full sm:w-auto min-h-10 max-lg:min-h-11">
                إلغاء
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Dialog اختيار المورد لتحميل قالب التسعير */}
        <Dialog open={showDownloadTemplateDialog && canDownloadTemplate} onOpenChange={setShowDownloadTemplateDialog}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-[450px] max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6" dir="rtl">
            <DialogHeader className="text-right sm:text-right">
              <DialogTitle className="flex items-center gap-2 text-lg sm:text-xl font-bold">
                <FileSpreadsheet className="h-5 w-5 sm:h-6 sm:w-6 text-primary shrink-0" />
                تحميل قالب التسعير (Excel)
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                اختر المورد لإنشاء قالب عرض السعر الخاص به. سيكون اسم المورد ثابتاً ومكتوباً ولا يمكن تعديله داخل ملف الـ Excel.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3 text-right">
              <div className="space-y-2">
                <Label htmlFor="template-supplier-select" className="text-sm font-bold">
                  اختر المورد <span className="text-red-500">*</span>
                </Label>
                <Select value={templateSupplierId} onValueChange={setTemplateSupplierId}>
                  <SelectTrigger id="template-supplier-select" className="w-full h-10 max-lg:min-h-11 text-right bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700">
                    <SelectValue placeholder="-- اختر المورد من القائمة --" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[250px] z-[9999]">
                    {suppliers && suppliers.length > 0 ? (
                      suppliers.map((s: any) => (
                        <SelectItem key={s.id} value={s.id.toString()}>
                          {s.name}
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="none" disabled>
                        لا يوجد موردين نشطين
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2 border-t">
              <Button
                variant="outline"
                onClick={() => setShowDownloadTemplateDialog(false)}
                type="button"
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11"
              >
                إلغاء
              </Button>
              <Button
                onClick={() => downloadQuotationTemplate(templateSupplierId)}
                className="w-full sm:w-auto min-h-10 max-lg:min-h-11 bg-primary hover:bg-primary/90 text-primary-foreground font-bold gap-2"
                disabled={!templateSupplierId}
                type="button"
              >
                <Download className="h-4 w-4 shrink-0" />
                تحميل الملف (Excel)
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* نافذة تصدير بنود التسعير كملف PDF لطلبات سدانة حصراً */}
        {isSedanaProgram && (
          <SedanaExportPdfModal
            open={showExportPdfModal}
            onOpenChange={setShowExportPdfModal}
            request={currentSelectedRequest}
            items={boqData?.items || []}
          />
        )}
      </div>
    );

  const selectedRequest = (singleRequestData as any)?.request || singleRequestData;
  if (selectedRequest && (!canViewQuotationRequest(perms, selectedRequest) || (isSedanaPage && !isSedanaQuotationRequest(selectedRequest)))) {
    return <DashboardLayout tabletNavigation><p className="p-6" dir="rtl">ليس لديك صلاحية عرض عروض أسعار هذا الطلب.</p></DashboardLayout>;
  }

  if (!canViewQuotations) {
    return (
      <DashboardLayout tabletNavigation>
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center p-4 sm:p-6 space-y-4 font-sans" dir="rtl">
          <div className="p-4 rounded-full bg-rose-50 text-rose-600 border border-rose-100 dark:bg-rose-950/30 dark:border-rose-900">
            <AlertCircle className="h-10 w-10 text-rose-600" />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-200">عذراً، ليس لديك صلاحية لعرض صفحة عروض الأسعار</h2>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-md">يرجى التواصل مع مسؤول النظام لمنحك صلاحية "عرض عروض الأسعار".</p>
          <Button onClick={() => navigate("/dashboard")} className="mt-2 min-h-10 max-lg:min-h-11 bg-[#1a5f4a] hover:bg-[#154d3c] text-white font-bold text-xs sm:text-sm">
            العودة للوحة التحكم
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  if (isEmbedded) {
    return mainContent;
  }

  return (
    <DashboardLayout tabletNavigation>
      {mainContent}
    </DashboardLayout>
  );
}

export default function Quotations() {
  return <QuotationsView isEmbedded={false} />;
}

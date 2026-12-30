import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { numberToArabicText as baseNumberToArabicText } from "@shared/tafqeet";
import DashboardLayout from "@/components/DashboardLayout";
import {
  DisbursementLinksField,
  buildLinkAttachmentsPayload,
  createEmptyDisbursementLink,
  type DisbursementAttachmentLink,
} from "@/components/DisbursementLinksField";
import { SaudiRiyal } from "@/components/SaudiRiyal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ProjectSearchSelect } from "@/components/ProjectSearchSelect";
import { ProgressReportSearchSelect } from "@/components/ProgressReportSearchSelect";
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
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ArrowRight,
  Send,
  Plus,
  Trash2,
  Building2,
  FileText,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  ArrowLeft,
  Info,
  Eye,
  Check,
  Coins,
  HeartHandshake,
  FileCheck,
  Receipt,
  Layers,
  CreditCard,
  ShieldCheck,
  Link2,
} from "lucide-react";
import { toast } from "sonner";

function numberToArabicText(num: number): string {
  return baseNumberToArabicText(num, { prefix: "", suffix: " فقط لا غير", currency: "ريال سعودي" });
}



const SADAD_BILLERS: Record<string, string> = {
  "001": "شركة الاتصالات السعودية (STC)",
  "002": "الشركة السعودية للكهرباء",
  "003": "شركة المياه الوطنية",
  "050": "وزارة الداخلية - المرور",
  "085": "وزارة الموارد البشرية والتنمية الاجتماعية",
  "101": "وزارة التجارة",
  "144": "الهيئة السعودية للمواصفات والمقاييس والجودة",
  "166": "المؤسسة العامة للتأمينات الاجتماعية",
  "017": "موبايلي",
  "044": "زين",
  "022": "الخطوط السعودية",
  "090": "الشركة الوطنية للغاز والتصنيع (غازكو)"
};

interface SupplierEntry {
  id: string;
  name: string;
  work: string;
  amount: number;
  iban: string;
  bank: string;
  agreedAmount: number;
  isNew?: boolean;
}

interface ExternalLinkEntry {
  id: string;
  name: string;
  url: string;
}

function createEmptyExternalLink(): ExternalLinkEntry {
  return { id: crypto.randomUUID(), name: "", url: "" };
}

export function isInvoiceReport(r: any): boolean {
  if (!r) return false;
  const ws = r.workSummary || "";
  const title = (r.title || "").toLowerCase();
  return Boolean(
    ws.includes("[نوع: مستخلص") ||
    ws.includes("[معرف المستخلص:") ||
    title.includes("مستخلص")
  );
}

export default function NewLinkedDisbursementRequest() {
  const { user } = useAuth();
  const [, navigate] = useLocation();

  const { data: userPermsData } = trpc.permissions.getUserPermissions.useQuery(
    { userId: user?.id || 0 },
    { enabled: !!user?.id, staleTime: 30000 }
  );
  const effectivePermissions = (userPermsData as string[]) || (user as any)?.permissions || [];

  const canCreateProjectLinked = effectivePermissions.includes("disbursements.create_project_linked");
  const canCreateStandard = canCreateProjectLinked;
  const canCreateFromFund = effectivePermissions.includes("disbursements.create_from_fund");
  const canCreateDonationDisbursement = effectivePermissions.includes("disbursements.create_donation");
  const canCreateTamamPlatform = effectivePermissions.includes("disbursements.create_tamam_platform");
  const canCreateCustom = effectivePermissions.includes("disbursements.create_custom");

  const hasAnyCreationPerm = 
    canCreateProjectLinked || 
    canCreateFromFund || 
    canCreateDonationDisbursement || 
    canCreateTamamPlatform || 
    canCreateCustom;

  // استرجاع حالة الصفحة المحفوظة في حال العودة من صفحة معاينة التقرير
  const savedState = (() => {
    const saved = sessionStorage.getItem("new-linked-disbursement-state");
    if (saved) {
      try {
        sessionStorage.removeItem("new-linked-disbursement-state");
        return JSON.parse(saved);
      } catch (e) {
        console.error("Error loading saved state:", e);
      }
    }
    return null;
  })();

  // استرجاع معلمات الرابط عند التحويل المباشر من صفحة المشروع
  const initialUrlParams = useMemo(() => {
    if (typeof window === "undefined") return { projectId: 0, isAdvance: false, paymentId: "", reportId: 0 };
    const sp = new URLSearchParams(window.location.search);
    return {
      projectId: parseInt(sp.get("projectId") || "0") || 0,
      isAdvance: sp.get("isAdvance") === "true" || sp.get("paymentNumber") === "1",
      paymentId: sp.get("paymentId") || "",
      reportId: parseInt(sp.get("reportId") || "0") || 0,
    };
  }, []);

  // التحكم بالخطوات
  const [step, setStep] = useState(() => savedState?.step ?? 1);
  const [isDonationLinked, setIsDonationLinked] = useState(false);
  const [isFundProjectSurplus, setIsFundProjectSurplus] = useState(false);
  const [isTamamLinked, setIsTamamLinked] = useState(() => savedState?.isTamamLinked ?? false);
  const [requestType, setRequestType] = useState<string>(() => {
    if (initialUrlParams.projectId > 0) return "project_linked";
    if (savedState?.requestType) {
      const val = savedState.requestType;
      if (val === "project_linked" && !canCreateProjectLinked) {
        return "supplier_one_time";
      }
      if (val !== "project_linked" && !canCreateCustom) {
        return "project_linked";
      }
      return val;
    }
    return canCreateProjectLinked ? "project_linked" : "supplier_one_time";
  });
  const [isCustom, setIsCustom] = useState(() => {
    if (initialUrlParams.projectId > 0) return false;
    const val = savedState?.isCustom ?? (!canCreateProjectLinked);
    if (val && !canCreateCustom) {
      return false;
    }
    if (!val && !canCreateProjectLinked) {
      return true;
    }
    return val;
  });
  
  // بيانات النموذج
  const [formData, setFormData] = useState<{
    projectId: number;
    donationOpportunityId: number;
    mosqueRequestId: number;
    contractId: number;
    title: string;
    description: string;
    completionPercentage: number;
    dateMiladi: string;
    contractPaymentId: number;
    fundingSupport: string;
    mainProjectName: string;
    customProjectName: string;
    requiredWorksDesc: string;
    beneficiaryName: string;
    bankAccountName: string;
    bankName: string;
    iban: string;
    amount: number;
    adminFees: number;
    projectCity: string;
    customCity: string;
    billerName: string;
    sadadNumber: string;
    billerCode: string;
    actualProjectValue?: number;
    amountsSpent?: number;
    fundingSourceName?: string;
  }>(() => savedState?.formData ?? {
    projectId: initialUrlParams.projectId || 0,
    donationOpportunityId: 0,
    mosqueRequestId: 0,
    contractId: 0,
    title: "",
    description: "",
    completionPercentage: 0,
    dateMiladi: new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
    contractPaymentId: 0,
    fundingSupport: "",
    mainProjectName: "",
    customProjectName: "",
    requiredWorksDesc: "",
    beneficiaryName: "",
    bankAccountName: "",
    bankName: "",
    iban: "",
    amount: 0,
    adminFees: 0,
    projectCity: "",
    customCity: "",
    billerName: "",
    sadadNumber: "",
    billerCode: "",
    actualProjectValue: 0,
    amountsSpent: 0,
    fundingSourceName: "",
  });
  
  const [externalLinks, setExternalLinks] = useState<ExternalLinkEntry[]>(() => {
    if (Array.isArray(savedState?.externalLinks) && savedState.externalLinks.length > 0) {
      return savedState.externalLinks.map((item: any) => ({
        id: typeof item?.id === "string" && item.id ? item.id : crypto.randomUUID(),
        name: typeof item?.name === "string" ? item.name : "",
        url: typeof item?.url === "string" ? item.url : "",
      }));
    }
    if (savedState?.formData?.linkUrl || savedState?.formData?.linkName) {
      return [{
        id: crypto.randomUUID(),
        name: savedState.formData.linkName || "",
        url: savedState.formData.linkUrl || "",
      }];
    }
    return [createEmptyExternalLink()];
  });

  const [showAttachmentFields, setShowAttachmentFields] = useState<boolean>(() => {
    const hasSavedLinks = Array.isArray(savedState?.externalLinks)
      && savedState.externalLinks.some((item: any) => Boolean(item?.url?.trim() || item?.name?.trim()));
    return Boolean(hasSavedLinks || savedState?.formData?.linkUrl || savedState?.showAttachmentFields);
  });
  const [selectedReportId, setSelectedReportId] = useState<number | null>(() => (initialUrlParams.reportId > 0 ? initialUrlParams.reportId : savedState?.selectedReportId ?? null));
  const [isAdvanceSelected, setIsAdvanceSelected] = useState<boolean>(() => {
    if (initialUrlParams.reportId > 0) return false;
    if (initialUrlParams.projectId > 0 && initialUrlParams.isAdvance) return true;
    return savedState?.isAdvanceSelected ?? false;
  });
  const [isFinalClosingSelected, setIsFinalClosingSelected] = useState<boolean>(() => {
    if (initialUrlParams.reportId > 0) return false;
    return savedState?.isFinalClosingSelected ?? false;
  });
  const [showReportReviewDialog, setShowReportReviewDialog] = useState(false);
  const [billerSearch, setBillerSearch] = useState("");

  // معالجة معلمات الرابط في حال التغيير
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const qProjectId = parseInt(sp.get("projectId") || "0") || 0;
    const qReportId = parseInt(sp.get("reportId") || "0") || 0;
    const qIsAdvance = sp.get("isAdvance") === "true" || sp.get("paymentNumber") === "1";
    const qIsFinal = sp.get("isFinal") === "true" || sp.get("paymentType") === "final";
    if (qProjectId > 0) {
      setIsCustom(false);
      setIsDonationLinked(false);
      setIsTamamLinked(false);
      setRequestType("project_linked");
      setFormData(prev => ({
        ...prev,
        projectId: qProjectId,
      }));
      if (qReportId > 0) {
        setSelectedReportId(qReportId);
        setIsAdvanceSelected(false);
        setIsFinalClosingSelected(false);
      } else if (qIsAdvance) {
        setIsAdvanceSelected(true);
        setIsFinalClosingSelected(false);
        setSelectedReportId(null);
      } else if (qIsFinal) {
        setIsFinalClosingSelected(true);
        setIsAdvanceSelected(false);
        setSelectedReportId(null);
      }
    } else if (qReportId > 0) {
      setSelectedReportId(qReportId);
      setIsAdvanceSelected(false);
      setIsFinalClosingSelected(false);
    }
  }, []);

  // حالات التنبيه الذكي عند عدم كفاية مدفوعات الداعم المقبوضة فعلياً
  const [showSupporterDeficitDialog, setShowSupporterDeficitDialog] = useState(false);
  const [disburseFromGeneralAccount, setDisburseFromGeneralAccount] = useState(false);

  // حالة تنبيه وتأكيد كون طلب الصرف أقل من نسبة الإنجاز المعتمدة لتقرير المستخلص
  const [showUnderProgressDialog, setShowUnderProgressDialog] = useState(false);
  const [isUnderProgressConfirmed, setIsUnderProgressConfirmed] = useState(false);

  // حالة تنبيه وتأكيد كون طلب الصرف أعلى من نسبة الإنجاز المعتمدة لتقرير المستخلص
  const [showOverProgressDialog, setShowOverProgressDialog] = useState(false);
  const [isOverProgressConfirmed, setIsOverProgressConfirmed] = useState(false);

  // إعادة ضبط التغطيّة التلقائية عند دخول الخطوة الثانية أو تغيير المشروع أو تقرير الإنجاز لضمان إظهار النافذة المنبثقة
  useEffect(() => {
    if (step === 2) {
      setDisburseFromGeneralAccount(false);
    }
  }, [step, selectedReportId, isAdvanceSelected, formData.projectId]);

  useEffect(() => {
    setIsUnderProgressConfirmed(false);
    setIsOverProgressConfirmed(false);
  }, [selectedReportId]);

  // قائمة الموردين
  const [suppliers, setSuppliers] = useState<SupplierEntry[]>(() => savedState?.suppliers ?? [
    { id: crypto.randomUUID(), name: "", work: "", amount: 0, iban: "", bank: "", agreedAmount: 0 }
  ]);
  const lastAutoFilledReportId = useRef<number | null>(null);

  const handleNavigateToPrint = () => {
    if (selectedReport) {
      const stateToSave = {
        step,
        isCustom,
        formData,
        selectedReportId,
        isAdvanceSelected,
        isFinalClosingSelected,
        suppliers,
        isTamamLinked,
        showAttachmentFields,
        externalLinks,
      };
      sessionStorage.setItem("new-linked-disbursement-state", JSON.stringify(stateToSave));
      navigate(`/progress-reports/${selectedReport.id}/print`);
    }
  };

  // معالجة تغيير اسم المستفيد والبحث عن مورد متطابق للتعبئة التلقائية
  const handleBeneficiaryNameChange = (val: string) => {
    setFormData(prev => {
      const matched = allSuppliers?.find(s => s.name.trim() === val.trim());
      if (matched) {
        return {
          ...prev,
          beneficiaryName: val,
          bankAccountName: matched.bankAccountName || prev.bankAccountName,
          bankName: matched.bankName || prev.bankName,
          iban: matched.iban || prev.iban
        };
      }
      return {
        ...prev,
        beneficiaryName: val
      };
    });
  };

  // معالجة تغيير رمز المفوتر للبحث التلقائي في سداد والتعبئة التلقائية
  const handleBillerCodeChange = (val: string) => {
    const matchedBiller = sadadBillersData?.values?.find((v: any) => v.value === val);
    const matchedName = matchedBiller ? matchedBiller.valueAr : SADAD_BILLERS[val];
    setFormData(prev => ({
      ...prev,
      billerCode: val,
      billerName: matchedName || prev.billerName
    }));
  };

  const handleBillerSelect = (billerValue: string) => {
    const matchedBiller = sadadBillersData?.values?.find((v: any) => v.value === billerValue);
    if (matchedBiller) {
      setFormData(prev => ({
        ...prev,
        billerCode: matchedBiller.value,
        billerName: matchedBiller.valueAr
      }));
    }
  };

  const activeCategory = isDonationLinked 
    ? "donation_opportunity" 
    : isFundProjectSurplus
    ? "fund_project_surplus"
    : isTamamLinked 
    ? "tamam_platform" 
    : !isCustom 
    ? "approved_report" 
    : "custom";

  const handleCategoryChange = (cat: "donation_opportunity" | "fund_project_surplus" | "tamam_platform" | "approved_report" | "custom") => {
    setLinkFundChangeOrder(false);
    setSelectedChangeOrderId(null);
    setSelectedReportId(null);
    setIsAdvanceSelected(false);
    setIsFinalClosingSelected(false);
    if (cat === "fund_project_surplus") {
      setIsFundProjectSurplus(true);
      setIsDonationLinked(false);
      setIsTamamLinked(false);
      setIsCustom(true);
      setRequestType("supplier_one_time");
      setFormData(prev => ({ ...prev, projectId: 0, fundingSupport: "فائض المشروع في صندوق الجمعية", mainProjectName: "", customProjectName: "", title: "", description: "", amount: 0 }));
    } else if (cat === "donation_opportunity") {
      setIsFundProjectSurplus(false);
      setIsDonationLinked(true);
      setIsTamamLinked(false);
      setIsCustom(true);
      setRequestType("supplier_one_time");
      setFormData(prev => ({
        ...prev,
        projectId: 0,
        donationOpportunityId: 0,
        mosqueRequestId: 0,
        contractId: 0,
        contractPaymentId: 0,
        title: "",
        description: "",
        completionPercentage: 100,
        customProjectName: "",
        beneficiaryName: "",
        bankAccountName: "",
        bankName: "",
        iban: "",
        amount: 0,
        adminFees: 0,
        projectCity: "",
        customCity: "",
        billerName: "",
        sadadNumber: "",
        billerCode: "",
      }));
      setSuppliers([{ id: crypto.randomUUID(), name: "", work: "", amount: 0, iban: "", bank: "", agreedAmount: 0 }]);
    } else if (cat === "tamam_platform") {
      setIsFundProjectSurplus(false);
      setIsDonationLinked(false);
      setIsTamamLinked(true);
      setIsCustom(true);
      setRequestType("supplier_one_time");
      setFormData(prev => ({
        ...prev,
        projectId: 0,
        donationOpportunityId: 0,
        mosqueRequestId: 0,
        contractId: 0,
        contractPaymentId: 0,
        title: "",
        description: "",
        completionPercentage: 100,
        customProjectName: "",
        beneficiaryName: "",
        bankAccountName: "",
        bankName: "",
        iban: "",
        amount: 0,
        adminFees: 0,
        projectCity: "",
        customCity: "",
        billerName: "",
        sadadNumber: "",
        billerCode: "",
      }));
      setSuppliers([{ id: crypto.randomUUID(), name: "", work: "", amount: 0, iban: "", bank: "", agreedAmount: 0 }]);
    } else if (cat === "approved_report") {
      setIsFundProjectSurplus(false);
      setIsDonationLinked(false);
      setIsTamamLinked(false);
      setIsCustom(false);
      setRequestType("project_linked");
      setFormData(prev => ({
        ...prev,
        projectId: 0,
        donationOpportunityId: 0,
        mosqueRequestId: 0,
        contractId: 0,
        contractPaymentId: 0,
        title: "",
        description: "",
        completionPercentage: 0,
        customProjectName: "",
        beneficiaryName: "",
        bankAccountName: "",
        bankName: "",
        iban: "",
        amount: 0,
        adminFees: 0,
        projectCity: "",
        customCity: "",
        billerName: "",
        sadadNumber: "",
        billerCode: "",
      }));
      setSuppliers([{ id: crypto.randomUUID(), name: "", work: "", amount: 0, iban: "", bank: "", agreedAmount: 0 }]);
    } else if (cat === "custom") {
      setIsFundProjectSurplus(false);
      setIsDonationLinked(false);
      setIsTamamLinked(false);
      setIsCustom(true);
      if (requestType === "project_linked") {
        setRequestType("supplier_one_time");
      }
      setFormData(prev => ({
        ...prev,
        projectId: 0,
        donationOpportunityId: 0,
        mosqueRequestId: 0,
        contractId: 0,
        contractPaymentId: 0,
        title: "",
        description: "",
        completionPercentage: 100,
        customProjectName: "",
        beneficiaryName: "",
        bankAccountName: "",
        bankName: "",
        iban: "",
        amount: 0,
        adminFees: 0,
        projectCity: "",
        customCity: "",
        billerName: "",
        sadadNumber: "",
        billerCode: "",
      }));
      setSuppliers([{ id: crypto.randomUUID(), name: "", work: "", amount: 0, iban: "", bank: "", agreedAmount: 0 }]);
    }
  };

  // Auto-switch to allowed category if current selection is not permitted
  useEffect(() => {
    if (!effectivePermissions.length) return;
    const isCurrentAllowed = 
      (activeCategory === "approved_report" && canCreateProjectLinked) ||
      (activeCategory === "fund_project_surplus" && canCreateFromFund) ||
      (activeCategory === "donation_opportunity" && canCreateDonationDisbursement) ||
      (activeCategory === "tamam_platform" && canCreateTamamPlatform) ||
      (activeCategory === "custom" && canCreateCustom);

    if (!isCurrentAllowed && hasAnyCreationPerm) {
      if (canCreateProjectLinked) handleCategoryChange("approved_report");
      else if (canCreateFromFund) handleCategoryChange("fund_project_surplus");
      else if (canCreateDonationDisbursement) handleCategoryChange("donation_opportunity");
      else if (canCreateTamamPlatform) handleCategoryChange("tamam_platform");
      else if (canCreateCustom) handleCategoryChange("custom");
    }
  }, [
    activeCategory,
    effectivePermissions,
    canCreateProjectLinked,
    canCreateFromFund,
    canCreateDonationDisbursement,
    canCreateTamamPlatform,
    canCreateCustom,
    hasAnyCreationPerm
  ]);

  const handleDonationLinkedChange = (checked: boolean) => {
    setIsDonationLinked(checked);
    if (checked) {
      setIsFundProjectSurplus(false);
      setIsTamamLinked(false);
      setIsCustom(true);
      setRequestType("supplier_one_time");
      setFormData(prev => ({ ...prev, projectId: 0, donationOpportunityId: 0, mosqueRequestId: 0 }));
    } else {
      setIsCustom(!canCreateStandard);
      setRequestType(canCreateStandard ? "project_linked" : "supplier_one_time");
      setFormData(prev => ({ ...prev, projectId: 0, donationOpportunityId: 0, mosqueRequestId: 0 }));
    }
  };

  const handleTamamLinkedChange = (checked: boolean) => {
    setIsTamamLinked(checked);
    if (checked) {
      setIsCustom(true);
      setRequestType("supplier_one_time");
      setIsDonationLinked(false);
      setFormData(prev => ({ ...prev, projectId: 0, donationOpportunityId: 0, mosqueRequestId: 0 }));
    } else {
      setIsCustom(!canCreateStandard);
      setRequestType(canCreateStandard ? "project_linked" : "supplier_one_time");
      setFormData(prev => ({ ...prev, projectId: 0, donationOpportunityId: 0, mosqueRequestId: 0 }));
    }
  };

  // معالج تغيير نوع طلب الصرف وإعادة تهيئة الحقول المناسبة
  const handleRequestTypeChange = (type: string) => {
    setRequestType(type);
    const custom = type !== "project_linked";
    setIsCustom(custom);
    setSelectedReportId(null);

    setFormData(prev => ({
      ...prev,
      projectId: isDonationLinked ? prev.projectId : 0,
      donationOpportunityId: isDonationLinked ? prev.donationOpportunityId : 0,
      mosqueRequestId: isDonationLinked ? prev.mosqueRequestId : 0,
      contractId: 0,
      contractPaymentId: 0,
      title: "",
      description: "",
      completionPercentage: custom ? 100 : 0,
      customProjectName: isDonationLinked ? prev.customProjectName : "",
      beneficiaryName: "",
      bankAccountName: "",
      bankName: "",
      iban: "",
      amount: 0,
      adminFees: 0,
      projectCity: "",
      customCity: "",
      billerName: "",
      sadadNumber: "",
      billerCode: "",
    }));

    setSuppliers([{ id: crypto.randomUUID(), name: "", work: "", amount: 0, iban: "", bank: "", agreedAmount: 0 }]);
  };

  // مزامنة حقول الأنواع الجديدة مع حقول طلب الصرف الأساسية لضمان عمل الحفظ بسلاسة
  useEffect(() => {
    if (requestType === "supplier_one_time" || requestType === "misc_expenses") {
      const typeLabel = requestType === "supplier_one_time" ? "سداد مورد لمرة واحدة" : "مصروفات منوعة";
      setFormData(prev => {
        const newTitle = `${typeLabel} - ${prev.customProjectName || ""}`;
        const resolvedCity = prev.projectCity === "other" ? prev.customCity : prev.projectCity;
        const descriptionTamamFields = isTamamLinked
          ? `\nقيمة المشروع الفعلية: ${prev.actualProjectValue || 0}\nالمبالغ التي صرفت: ${prev.amountsSpent || 0}`
          : "";
        const newDesc = `التمويل/الدعم: ${prev.fundingSupport || ""}\nالمشروع الرئيسي: ${prev.mainProjectName || ""}\nالمشروع المخصص: ${prev.customProjectName || ""}\nالأعمال المطلوبة: ${prev.requiredWorksDesc || ""}\nعنوان المشروع: ${resolvedCity || ""}\nالمستفيد: ${prev.beneficiaryName || ""}\nالحساب البنكي: ${prev.bankAccountName || ""}\nالبنك: ${prev.bankName || ""}\nالآيبان: ${prev.iban || ""}\nالمبلغ: ${prev.amount || 0}${descriptionTamamFields}\nالأجور الإدارية: ${prev.adminFees || 0}`;
        if (prev.title === newTitle && prev.description === newDesc) return prev;
        return {
          ...prev,
          title: newTitle,
          description: newDesc,
          completionPercentage: 100
        };
      });

      setSuppliers(prev => {
        const first = prev[0];
        const newWork = formData.requiredWorksDesc || "";
        if (
          first &&
          first.name === formData.beneficiaryName &&
          first.work === newWork &&
          first.amount === formData.amount &&
          first.iban === formData.iban &&
          first.bank === formData.bankName
        ) {
          return prev;
        }
        return [
          {
            id: first?.id || crypto.randomUUID(),
            name: formData.beneficiaryName || "",
            work: newWork,
            amount: formData.amount || 0,
            iban: formData.iban || "",
            bank: formData.bankName || "",
            agreedAmount: formData.amount || 0,
            isNew: true
          }
        ];
      });
    } else if (requestType === "sadad_invoice") {
      setFormData(prev => {
        const newTitle = `فواتير نظام سداد - ${prev.customProjectName || ""}`;
        const resolvedCity = prev.projectCity === "other" ? prev.customCity : prev.projectCity;
        const newDesc = `التمويل/الدعم: ${prev.fundingSupport || ""}\nالمشروع الرئيسي: ${prev.mainProjectName || ""}\nالمشروع المخصص: ${prev.customProjectName || ""}\nالأعمال المطلوبة: ${prev.requiredWorksDesc || ""}\nعنوان المشروع: ${resolvedCity || ""}\nالمفوتر: ${prev.billerName || ""}\nرقم سداد: ${prev.sadadNumber || ""}\nرمز المفوتر: ${prev.billerCode || ""}\nالمبلغ: ${prev.amount || 0}\nالأجور الإدارية: ${prev.adminFees || 0}`;
        if (prev.title === newTitle && prev.description === newDesc) return prev;
        return {
          ...prev,
          title: newTitle,
          description: newDesc,
          completionPercentage: 100
        };
      });

      setSuppliers(prev => {
        const first = prev[0];
        const newWork = formData.requiredWorksDesc || "";
        if (
          first &&
          first.name === formData.billerName &&
          first.work === newWork &&
          first.amount === formData.amount &&
          first.iban === formData.sadadNumber &&
          first.bank === formData.billerCode
        ) {
          return prev;
        }
        return [
          {
            id: first?.id || crypto.randomUUID(),
            name: formData.billerName || "",
            work: newWork,
            amount: formData.amount || 0,
            iban: formData.sadadNumber || "",
            bank: formData.billerCode || "",
            agreedAmount: formData.amount || 0,
            isNew: true
          }
        ];
      });
    }
  }, [
    requestType,
    isTamamLinked,
    formData.fundingSupport,
    formData.mainProjectName,
    formData.customProjectName,
    formData.beneficiaryName,
    formData.bankAccountName,
    formData.bankName,
    formData.iban,
    formData.amount,
    formData.adminFees,
    formData.projectCity,
    formData.customCity,
    formData.billerName,
    formData.sadadNumber,
    formData.billerCode,
    formData.actualProjectValue,
    formData.amountsSpent
  ]);
  
  // جلب المشاريع (مع استبعاد المشاريع التي طلبها المرتبط مغلق)
  const { data: projects } = trpc.projects.getAll.useQuery({ excludeClosedRequests: !isFundProjectSurplus, limit: 200 });
  
  // جلب فرص التبرع النشطة (مع استبعاد الفرص التي طلبها المرتبط مغلق)
  const { data: donationOpportunities } = trpc.disbursements.getActiveDonations.useQuery(
    { excludeClosedRequests: true },
    { enabled: isDonationLinked }
  );

  // استبعاد أي مشروع يكون طلبه المرتبط مغلقاً أو مكتملاً
  const activeProjects = useMemo(() => {
    return (projects || []).filter((p: any) => {
      const isClosed =
        p.requestStage === 'closed' ||
        p.requestStatus === 'completed' ||
        p.requestClosureStatus === 'confirmed';
      return !isClosed;
    });
  }, [projects]);

  const [selectedChangeOrderId, setSelectedChangeOrderId] = useState<number | null>(null);
  const [linkFundChangeOrder, setLinkFundChangeOrder] = useState(false);
  const { data: fundSummary } = trpc.fund.summary.useQuery(undefined, {
    enabled: isFundProjectSurplus, staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true,
  });
  const { data: projectChangeOrdersData } = trpc.projectChangeOrders.list.useQuery(
    { projectId: formData.projectId },
    { enabled: isFundProjectSurplus && linkFundChangeOrder && formData.projectId > 0 }
  );
  const availableChangeOrders = useMemo(() => {
    return (projectChangeOrdersData?.orders || []).filter(
      (order: any) => Number(order.amount || 0) > 0 && !order.disbursementRequestId && order.status !== "rejected"
    );
  }, [projectChangeOrdersData]);
  const fundSurplusProjects = useMemo(() => {
    const balances = new Map(
      (fundSummary?.buckets || [])
        .filter((bucket) => bucket.restrictionType === "project" && bucket.restrictedProjectId && bucket.spendable > 0)
        .map((bucket) => [bucket.restrictedProjectId!, {
          fundAvailable: bucket.spendable,
          unlinkedFundAvailable: bucket.unlinkedSpendable,
          changeOrderReserved: bucket.changeOrderReserved,
        }])
    );
    return (projects || [])
      .filter((project: any) => balances.has(project.id))
      .map((project: any) => ({ ...project, ...balances.get(project.id) }));
  }, [projects, fundSummary]);
  const selectedFundProject = fundSurplusProjects.find((project: any) => project.id === formData.projectId);
  const selectedFundSurplus = useMemo(
    () => Number((linkFundChangeOrder ? selectedFundProject?.fundAvailable : selectedFundProject?.unlinkedFundAvailable) || 0),
    [selectedFundProject, linkFundChangeOrder]
  );
  const fundBalanceLabel = linkFundChangeOrder ? "الرصيد المتاح في الصندوق" : "المبلغ غير المخصص لأوامر التغيير";

  // استبعاد أي فرصة تبرع يكون طلبها المرتبط مغلقاً أو مكتملاً
  const activeDonationOpportunities = useMemo(() => {
    return (donationOpportunities || []).filter((opp: any) => {
      const isClosed =
        opp.requestStage === 'closed' ||
        opp.requestStatus === 'completed' ||
        opp.requestClosureStatus === 'confirmed';
      return !isClosed;
    });
  }, [donationOpportunities]);
  
  // جلب الموردين النشطين
  const { data: allSuppliers } = trpc.suppliers.getActiveSuppliers.useQuery({ includeUnapproved: true });

  // جلب التصنيفات لـ "التمويل / الدعم" و"اسم المشروع الرئيسي" ديناميكياً لتجهيز البيانات
  const { data: fundingSupportData } = trpc.categories.getCategoryByType.useQuery({ type: "funding_support" });
  const { data: mainProjectsData } = trpc.categories.getCategoryByType.useQuery({ type: "main_projects" });
  // جلب معلومات المفوتر ديناميكياً
  const { data: sadadBillersData } = trpc.categories.getCategoryByType.useQuery({ type: "sadad_billers" });
  // جلب المدن
  const { data: citiesData } = trpc.categories.getCategoryByType.useQuery({ type: "city" });
  const filteredBillers = sadadBillersData?.values?.filter((val: any) => {
    const term = billerSearch.trim().toLowerCase();
    if (!term) return true;
    return (val.valueAr || "").toLowerCase().includes(term) || (val.value || "").toLowerCase().includes(term);
  });

  // جلب العقود للمشروع المحدد
  const { data: projectContracts } = trpc.contracts.list.useQuery(
    { projectId: formData.projectId },
    { enabled: formData.projectId > 0 }
  );
  
  // جلب تفاصيل المشروع (بدون lightweight لجلب قائمة الدفعات والعقود)
  const { data: projectDetails } = trpc.projects.getById.useQuery(
    { id: formData.projectId, lightweight: false },
    { enabled: formData.projectId > 0 }
  );

  // جلب تقارير الإنجاز المعتمدة للمشروع المحدد
  const { data: rawApprovedReports } = trpc.progressReports.list.useQuery(
    { projectId: formData.projectId || undefined, status: "approved" },
    { enabled: formData.projectId > 0 }
  );

  // جلب طلبات الصرف الحالية للمشروع للتحقق من عدم التكرار
  const { data: projectRequests } = trpc.disbursements.getRequestsByProject.useQuery(
    { projectId: formData.projectId },
    { enabled: formData.projectId > 0 }
  );

  // تصفية التقارير لاستبعاد تقارير الزيارة الميدانية والتقارير الدورية (الشهرية والربعية) وإبقاء تقارير الإنجاز المعتمدة لهذا المشروع
  const approvedReports = useMemo(() => {
    if (!rawApprovedReports || !formData.projectId) return [];

    return rawApprovedReports.filter((report: any) => {
      // التأكد بشكل قاطع من أن التقرير معتمد فقط وتابع لنفس المشروع
      if (report.status !== "approved") return false;
      if (Number(report.projectId) !== Number(formData.projectId)) return false;

      const titleLower = (report.title || "").toLowerCase();
      const numUpper = (report.reportNumber || "").toUpperCase();
      const workSummaryRaw = report.workSummary || "";
      const workSummaryLower = workSummaryRaw.toLowerCase();

      // استبعاد تقارير الزيارة الميدانية
      const isVisit =
        titleLower.includes("زيارة") ||
        titleLower.includes("visit") ||
        numUpper.includes("VISIT") ||
        workSummaryLower.includes("الزيارة الميدانية") ||
        workSummaryLower.includes("تقرير زيارة");
      if (isVisit) return false;

      // استبعاد التقارير الشهرية والربعية ونصف الشهرية وأي تقرير دوري آخر
      // (هذه التقارير لا تكون مرتبطة بدفعة ولا تُستخدم لإنشاء طلبات صرف)
      const isPeriodic =
        titleLower.startsWith("التقرير الشهري") ||
        titleLower.startsWith("التقرير الربعي") ||
        titleLower.startsWith("تقرير نصف شهري") ||
        titleLower.startsWith("التقرير نصف الشهري") ||
        workSummaryLower.includes("تقرير شهري لفترة التنفيذ") ||
        workSummaryLower.includes("تقرير ربعي لفترة التنفيذ") ||
        workSummaryLower.includes("فترة التقرير الشهري") ||
        workSummaryLower.includes("فترة التقرير الربعي");
      if (isPeriodic) return false;

      return true;
    });
  }, [rawApprovedReports, formData.projectId]);

  // إلغاء تحديد التقرير في حال تغير المشروع أو لم يعد التقرير معتمداً
  useEffect(() => {
    if (selectedReportId !== null && approvedReports) {
      const exists = approvedReports.some((r: any) => r.id === selectedReportId);
      if (!exists) {
        setSelectedReportId(null);
      }
    }
  }, [approvedReports, selectedReportId]);


  // جلب البيانات المالية وسندات القبض للمشروع المحدد للتحقق الذكي من رصيد مدفوعات الداعم
  const { data: projectFinancials } = trpc.projects.getFinancialData.useQuery(
    { projectId: formData.projectId },
    { enabled: formData.projectId > 0 }
  );

  const generalAccountSupportAmount = useMemo(() => {
    const finDetail = projectFinancials?.financialDetail;
    if (!finDetail?.supportSourcesJson) return 0;
    try {
      const parsed = JSON.parse(finDetail.supportSourcesJson);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((s: any) => {
            const name = s.entity === "اخرى" ? s.customEntity : s.entity;
            if (!name) return false;
            const norm = name.trim().toLowerCase();
            return norm.includes("الحساب العام") || norm.includes("حساب عام");
          })
          .reduce((sum: number, s: any) => sum + (parseFloat(s.amount) || 0), 0);
      }
    } catch (e) {}
    return 0;
  }, [projectFinancials]);

  // استخراج جهات الدعم المسجلة للمشروع
  const supportSources = useMemo(() => {
    const list: Array<{ entity: string; amount?: number }> = [];
    const finDetail = projectFinancials?.financialDetail;
    if (finDetail?.supportSourcesJson) {
      try {
        const parsed = JSON.parse(finDetail.supportSourcesJson);
        if (Array.isArray(parsed)) {
          parsed.forEach((s: any) => {
            const name = s.entity === "اخرى" ? s.customEntity : s.entity;
            if (name && name.trim()) {
              list.push({ entity: name.trim(), amount: s.amount || 0 });
            }
          });
        }
      } catch (e) {
        console.error("Failed to parse supportSourcesJson", e);
      }
    }
    const singleSupport = (finDetail as any)?.supportEntity || (finDetail as any)?.supportingEntity;
    if (list.length === 0 && singleSupport && typeof singleSupport === "string" && singleSupport.trim()) {
      list.push({ entity: singleSupport.trim(), amount: 0 });
    }
    if (list.length === 0 && (projectDetails as any)?.supportingEntity) {
      list.push({ entity: (projectDetails as any).supportingEntity.trim(), amount: 0 });
    }
    return list;
  }, [projectFinancials, projectDetails]);

  const normalizeArabicText = (str?: string | null) => {
    if (!str) return "";
    return str
      .trim()
      .replace(/[\u064B-\u0652]/g, "") // tashkeel
      .replace(/[أإآ]/g, "ا") // Alif
      .replace(/ى/g, "ي") // Ya
      .replace(/ة/g, "ه") // Ta Marbouta
      .toLowerCase();
  };

  // إجمالي سندات القبض المقبوضة لجميع الداعمين + مبالغ جهات دعم الحساب العام المسجلة (مطابق تماماً لـ ProjectFinancialsTab)
  const totalSupporterPayments = useMemo(() => {
    const vouchers = projectFinancials?.receiptVouchers || [];
    const validVouchers = vouchers.filter((v: any) => v.status === "approved");
    const vouchersTotal = validVouchers.reduce((sum: number, v: any) => sum + parseFloat(v.amount || "0"), 0);

    // إضافة مبالغ جهات الدعم المصنفة كـ "حساب عام" (نفس منطق ProjectFinancialsTab)
    const finDetail = projectFinancials?.financialDetail;
    let genAccountTotal = 0;
    if (finDetail?.supportSourcesJson) {
      try {
        const parsed = JSON.parse(finDetail.supportSourcesJson);
        if (Array.isArray(parsed)) {
          genAccountTotal = parsed
            .filter((s: any) => {
              const name = s.entity === "اخرى" ? s.customEntity : s.entity;
              if (!name) return false;
              const norm = normalizeArabicText(name);
              return norm.includes("الحساب العام") || norm.includes("حساب عام");
            })
            .reduce((sum: number, s: any) => sum + (parseFloat(s.amount) || 0), 0);
        }
      } catch (e) {}
    }

    return vouchersTotal + genAccountTotal;
  }, [projectFinancials, normalizeArabicText]);





  // تنظيف ملخص الأعمال وإزالة وسوم المعرفات البرمجية والبيانات الوصفية
  const cleanWorkSummary = (text?: string | null): string => {
    if (!text) return "";
    return text
      .replace(/\[نوع:\s*[^\]]+\]/g, "")
      .replace(/\[معرف العقد:\s*[^\]]+\]/g, "")
      .replace(/\[رقم العقد:\s*[^\]]+\]/g, "")
      .replace(/\[قيمة العقد:\s*[^\]]+\]/g, "")
      .replace(/\[نسبة الإنجاز:\s*[^\]]+\]/g, "")
      .replace(/\[المبلغ المستحق:\s*[^\]]+\]/g, "")
      .replace(/\[(?:معرف المستخلص|معرف الدفعة):\s*[^\]]+\]/g, "")
      .replace(/^وصف الأعمال المنجزة:\s*/gm, "")
      .replace(/^الأعمال المنفذة فعلياً:\s*/gm, "")
      .replace(/\n\s*\n\s*\n/g, "\n\n")
      .trim();
  };

  // دالة للتحقق مما إذا كان تقرير الإنجاز مرتبطاً بطلب صرف سابق
  const isReportLinked = (report: any) => {
    if (!projectRequests || !projectRequests.requests) return false;
    const match = (report.workSummary || "").match(/\[(?:معرف الدفعة|معرف المستخلص):\s*([^\]]+)\]/);
    let paymentIdNumeric = 0;
    let isManual = false;
    if (match) {
      const paymentIdRaw = match[1];
      isManual = paymentIdRaw.startsWith("manual-");
      paymentIdNumeric = parseInt(paymentIdRaw.replace(/^(cp-|disb-|manual-)/i, "")) || 0;
    }

    if (!paymentIdNumeric && projectDetails?.payments) {
      const matchedP = projectDetails.payments.find((p: any) => p.description && report.title?.includes(p.description));
      if (matchedP) {
        isManual = String(matchedP.id).startsWith("manual-");
        paymentIdNumeric = parseInt(String(matchedP.id).replace(/^(cp-|disb-|manual-)/i, "")) || 0;
      }
    }
    
    return projectRequests.requests.some((req: any) => {
      if (req.status === "rejected" || req.status === "cancelled") return false;
      return req.contractPaymentId === paymentIdNumeric || req.paymentId === paymentIdNumeric;
    });
  };

  const isChangeOrderPayment = (payment: any) =>
    Boolean(
      payment?.isChangeOrder ||
        payment?.changeOrderId ||
        payment?.description?.includes("أمر التغيير") ||
        payment?.description?.includes("أمر تغيير")
    );

  // فحص ما إذا كانت الدفعة دفعة مقدمة (دفعات أوامر التغيير لا تُعد دفعة مقدمة حتى لو كانت أول دفعة تاريخياً)
  const isAdvancePayment = (payment: any) => {
    if (!payment || isChangeOrderPayment(payment)) return false;
    if (payment.paymentType === "advance") return true;
    if (payment.phaseOrder !== undefined && payment.phaseOrder === 0) return true;
    const desc = payment.description || "";
    if (desc.includes("مقدمة") || desc.includes("المقدمة")) return true;
    const firstNonCoPayment = (projectDetails?.payments || []).find(
      (p: any) => !isChangeOrderPayment(p)
    );
    if (firstNonCoPayment && firstNonCoPayment.id === payment.id) return true;
    return false;
  };

  // العثور على الدفعة المقدمة للمشروع (أول دفعة غير مرتبطة بأمر تغيير)
  const advancePayment = useMemo(() => {
    if (!projectDetails?.payments || projectDetails.payments.length === 0) return null;
    const nonCoPayments = projectDetails.payments.filter((p: any) => !isChangeOrderPayment(p));
    return nonCoPayments.find((p: any) => isAdvancePayment(p)) || nonCoPayments[0] || null;
  }, [projectDetails?.payments]);

  // قائمة تقارير الإنجاز المعتمدة مع إدراج الدفعة المقدمة كخيار أول
  // دالة للتحقق مما إذا كانت دفعة معينة قد تم صرفها مسبقاً
  const isPaymentDisbursed = (payment: any) => {
    if (!projectRequests || !projectRequests.requests || !payment) return false;
    const numId = parseInt(String(payment.id).replace(/^(cp-|disb-|manual-)/i, "")) || 0;
    return projectRequests.requests.some((req: any) => {
      if (req.status === "rejected" || req.status === "cancelled") return false;
      return req.contractPaymentId === numId || req.paymentId === numId;
    });
  };

  // فحص ما إذا كان العقد يتضمن دفعة ختامية
  const hasFinalClosingPaymentContract = useMemo(() => {
    const contractsList = projectContracts?.contracts || (projectDetails as any)?.contracts || [];
    return contractsList.some((c: any) => {
      let sched: any = null;
      try {
        sched = typeof c.paymentScheduleJson === "string" ? JSON.parse(c.paymentScheduleJson) : c.paymentScheduleJson;
      } catch (e) {}
      return sched?.hasFinalPayment === true;
    });
  }, [projectContracts, projectDetails]);

  // العثور على الدفعة الختامية للمشروع (إن وجدت)
  const finalClosingPayment = useMemo(() => {
    if (!projectDetails?.payments || projectDetails.payments.length === 0) return null;
    
    // 1. البحث عن دفعة تحمل اسم "الختامية"
    const foundByName = projectDetails.payments.find((p: any) => 
      p.description?.includes("الختامية") || p.description?.includes("ختامية") || p.phaseName?.includes("الختامية")
    );
    if (foundByName) return foundByName;

    // 2. إذا كان العقد يحدد hasFinalPayment: فالدفع الأخيرة في جدول دفعات العقد
    if (hasFinalClosingPaymentContract) {
      const contractPaymentsList = projectDetails.payments.filter((p: any) => 
        String(p.id).startsWith("cp-") || p.source === "contract"
      );
      if (contractPaymentsList.length >= 2) {
        return contractPaymentsList[contractPaymentsList.length - 1];
      }
    }
    return null;
  }, [projectDetails?.payments, hasFinalClosingPaymentContract]);

  // فحص ما إذا كانت الدفعة الختامية مسددة أو تم إنشاء طلب صرف لها
  const isFinalClosingDisbursed = useMemo(() => {
    if (!finalClosingPayment) return false;
    return isPaymentDisbursed(finalClosingPayment) || finalClosingPayment.status === "paid";
  }, [finalClosingPayment, projectRequests]);

  // التحقق من صرف كافة دفعات أعمال المشروع الأخرى قبل السماح بتحديد أو صرف الدفعة الختامية
  const isProjectWorkCompletedForFinalPayment = useMemo(() => {
    if (!projectDetails?.payments || projectDetails.payments.length === 0) return true;

    // دفعات أعمال المشروع باستثناء الدفعة الختامية
    const workPayments = projectDetails.payments.filter((p: any) => {
      if (finalClosingPayment && p.id === finalClosingPayment.id) return false;
      if (p.description?.includes("الختامية") || p.description?.includes("ختامية")) return false;
      return true;
    });

    const isMilestonesSystem = (projectContracts?.contracts || []).some((c: any) => {
      let sched: any = null;
      try {
        sched = typeof c.paymentScheduleJson === "string" ? JSON.parse(c.paymentScheduleJson) : c.paymentScheduleJson;
      } catch (e) {}
      return c.paymentSystem === "milestones" || sched?.paymentSystem === "milestones";
    });

    if (isMilestonesSystem) {
      const totalPaid = projectDetails.payments
        .filter((p: any) => (!finalClosingPayment || p.id !== finalClosingPayment.id) && (p.status === "paid" || isPaymentDisbursed(p)))
        .reduce((sum: number, p: any) => sum + parseFloat(String(p.amount || 0)), 0);
      const totalContractAmt = projectContracts?.contracts?.reduce((sum: number, c: any) => sum + parseFloat(String(c.contractAmount || 0)), 0) || 0;
      return totalPaid >= (totalContractAmt - 0.05);
    }

    if (workPayments.length === 0) return true;
    return workPayments.every((p: any) => p.status === "paid" || isPaymentDisbursed(p));
  }, [projectDetails?.payments, finalClosingPayment, projectContracts, projectRequests]);

  // مطابقة تقرير إنجاز مع دفعة معينة
  const isPaymentMatchingReport = (payment: any, report: any) => {
    if (!payment || !report) return false;
    const workSummary = report.workSummary || "";
    const title = report.title || "";
    
    // 1. استخراج معرف الدفعة أو المستخلص من الملخص
    const match = workSummary.match(/\[(?:معرف الدفعة|معرف المستخلص):\s*([^\]]+)\]/);
    if (match) {
      const rawId = match[1].trim();
      const numId = parseInt(rawId.replace(/^(cp-|disb-|manual-)/i, "")) || 0;
      const paymentNumId = parseInt(String(payment.id).replace(/^(cp-|disb-|manual-)/i, "")) || 0;
      if (payment.id === rawId || paymentNumId === numId) return true;
    }
    
    // 2. مطابقة الوصف
    if (payment.description && (title.includes(payment.description) || workSummary.includes(payment.description))) {
      return true;
    }
    
    // 3. مطابقة رقم الدفعة
    const reportNumMatch = title.match(/الدفعة\s*(\d+)/) || workSummary.match(/الدفعة\s*(\d+)/);
    if (reportNumMatch) {
      const num = reportNumMatch[1];
      if (payment.description?.includes(`الدفعة ${num}`) || payment.paymentNumber?.endsWith(`-${num}`) || payment.workDescription?.includes(`الدفعة ${num}`)) {
        return true;
      }
    }
    
    return false;
  };

  // قائمة تقارير الإنجاز المعتمدة مع إدراج الدفعة المقدمة كخيار أول في حال عدم وجود تقرير إنجاز معتمد لها
  const combinedReportsList = useMemo(() => {
    const list: any[] = [];
    const hasAdvanceReport = advancePayment && approvedReports?.some((r: any) => isPaymentMatchingReport(advancePayment, r));
    if (advancePayment && !hasAdvanceReport) {
      list.push({
        id: "advance",
        reportNumber: "دفعة مقدمة",
        title: advancePayment.description || "الدفعة الأولى",
        actualProgress: 0,
        plannedProgress: 0,
        budgetSpent: advancePayment.amount,
        agreedPaymentAmount: advancePayment.amount,
        isAdvance: true,
        hint: "دفعة مقدمة من دون تقرير إنجاز",
      });
    }
    if (approvedReports && approvedReports.length > 0) {
      list.push(...approvedReports);
    }
    if (finalClosingPayment || hasFinalClosingPaymentContract) {
      const finalAmt = finalClosingPayment ? parseFloat(String(finalClosingPayment.amount || "0")) : 0;
      list.push({
        id: "final_closing",
        reportNumber: "دفعة ختامية",
        title: finalClosingPayment?.description || "الدفعة الختامية للمشروع",
        actualProgress: 100,
        plannedProgress: 100,
        budgetSpent: finalAmt,
        agreedPaymentAmount: finalAmt,
        isFinalClosing: true,
        hint: "دفعة ختامية مستقلة من دون تقرير إنجاز",
      });
    }
    return list;
  }, [advancePayment, approvedReports, finalClosingPayment, hasFinalClosingPaymentContract]);

  const selectedReport = approvedReports?.find((r: any) => r.id === selectedReportId);
  
  // مطابقة الدفعة بدقة من قائمة دفعات المشروع (بالرقم أو الوصف أو المسمى)
  const paymentInfo = useMemo(() => {
    if (!selectedReport || !projectDetails?.payments || projectDetails.payments.length === 0) return null;

    const workSummary = selectedReport.workSummary || "";
    const title = selectedReport.title || "";

    // 1. استخراج معرف الدفعة أو المستخلص من ملخص الأعمال إذا وُجد
    const paymentIdMatch = workSummary.match(/\[(?:معرف الدفعة|معرف المستخلص):\s*([^\]]+)\]/);
    if (paymentIdMatch) {
      const rawId = paymentIdMatch[1].trim();
      const numId = parseInt(rawId.replace(/^(cp-|disb-|manual-)/i, "")) || 0;
      const found = projectDetails.payments.find((p: any) => 
        p.id === rawId || 
        p.id === numId || 
        p.id === `cp-${numId}` || 
        p.id === `manual-${numId}` ||
        String(p.id).replace(/^(cp-|disb-|manual-)/i, "") === String(numId)
      );
      if (found) return found;
    }

    // 2. البحث عن الدفعة بمطابقة المسمى والوصف مع عنوان التقرير أو نص الملخص (مثل: "الدفعة 1"، "الدفعة 2")
    const foundByDesc = projectDetails.payments.find((p: any) => {
      if (!p.description) return false;
      const desc = p.description.trim();
      return title.includes(desc) || workSummary.includes(desc);
    });
    if (foundByDesc) return foundByDesc;

    // 3. البحث برقم الدفعة (مثال: "الدفعة 1" أو "الدفعة 2")
    const reportNumMatch = title.match(/الدفعة\s*(\d+)/) || workSummary.match(/الدفعة\s*(\d+)/);
    if (reportNumMatch) {
      const num = reportNumMatch[1];
      const foundByNum = projectDetails.payments.find((p: any) => 
        p.description?.includes(`الدفعة ${num}`) || 
        p.paymentNumber?.endsWith(`-${num}`) ||
        p.workDescription?.includes(`الدفعة ${num}`)
      );
      if (foundByNum) return foundByNum;
    }

    // 4. إذا كان هناك دفعة واحدة فقط في المشروع
    if (projectDetails.payments.length === 1) {
      return projectDetails.payments[0];
    }

    return null;
  }, [selectedReport, projectDetails]);

  // الملء التلقائي بناءً على تقرير الإنجاز المختار
  useEffect(() => {
    if (selectedReport) {
      const workSummaryText = selectedReport.workSummary || "";
      
      // استخراج الأعمال المنفذة فعلياً فقط من تقرير الإنجاز أو المستخلص
      let actual = "";
      const milestoneMatch = workSummaryText.match(/وصف الأعمال المنجزة:\s*([\s\S]*?)$/);
      const actualMatch = workSummaryText.match(/الأعمال المنفذة فعلياً:\s*([\s\S]*?)(?:\r?\n\s*\[(?:معرف الدفعة|معرف المستخلص):|$)/);
      
      if (milestoneMatch && milestoneMatch[1].trim()) {
        actual = milestoneMatch[1]
          .replace(/\[(?:نوع|معرف العقد|رقم العقد|قيمة العقد|نسبة الإنجاز|المبلغ المستحق|معرف المستخلص|معرف الدفعة):\s*[^\]]+\]/g, "")
          .trim();
      } else if (actualMatch && actualMatch[1].trim()) {
        actual = actualMatch[1]
          .replace(/\[(?:معرف المستخلص|معرف الدفعة):\s*[^\]]+\]/g, "")
          .trim();
      } else {
        const parts = workSummaryText.split(/الأعمال المنفذة فعلياً:\s*/);
        if (parts.length > 1 && parts[1].trim()) {
          actual = parts[1]
            .replace(/\[(?:معرف المستخلص|معرف الدفعة):\s*[^\]]+\]/g, "")
            .trim();
        } else {
          actual = workSummaryText
            .replace(/الأعمال المجدولة (?:للدفعة|للمستخلص):\s*[\s\S]*?(?=الأعمال المنفذة فعلياً:|$)/g, "")
            .replace(/\[(?:نوع|معرف العقد|رقم العقد|قيمة العقد|نسبة الإنجاز|المبلغ المستحق|معرف المستخلص|معرف الدفعة):\s*[^\]]+\]/g, "")
            .replace(/^وصف الأعمال المنجزة:\s*/gm, "")
            .replace(/^الأعمال المنفذة فعلياً:\s*/gm, "")
            .trim();
        }
      }

      const targetPaymentId = paymentInfo ? (parseInt(String(paymentInfo.id).replace(/^(cp-|disb-|manual-)/i, "")) || 0) : 0;
      const targetContractId = (paymentInfo as any)?.contractId || (projectContracts?.contracts?.[0]?.id || 0);
      
      const reportDateFormatted = selectedReport.reportDate 
        ? new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(selectedReport.reportDate))
        : new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

      const finalDescription = actual || selectedReport.title || "";

      setFormData(prev => {
        if (
          prev.contractPaymentId === targetPaymentId && 
          prev.completionPercentage === selectedReport.actualProgress &&
          prev.dateMiladi === reportDateFormatted &&
          prev.description === finalDescription &&
          (targetContractId === 0 || prev.contractId === targetContractId)
        ) {
          return prev;
        }
        return {
          ...prev,
          title: `طلب صرف لـ ${selectedReport.title}`,
          description: finalDescription,
          completionPercentage: selectedReport.actualProgress || 0,
          dateMiladi: reportDateFormatted,
          contractPaymentId: targetPaymentId,
          contractId: targetContractId || prev.contractId,
        };
      });
    }
  }, [selectedReportId, projectDetails, paymentInfo, projectContracts]);

  // الملء التلقائي بناءً على الدفعة المقدمة المختارة
  useEffect(() => {
    if (isAdvanceSelected && advancePayment) {
      const targetPaymentId = parseInt(String(advancePayment.id).replace(/^(cp-|disb-|manual-)/i, "")) || 0;
      const paymentAmt = parseFloat(advancePayment.amount || "0");
      setFormData(prev => {
        if (
          prev.contractPaymentId === targetPaymentId &&
          prev.amount === paymentAmt &&
          prev.completionPercentage === 0 &&
          prev.title.includes("دفعة مقدمة")
        ) {
          return prev;
        }
        return {
          ...prev,
          title: `طلب صرف لـ ${advancePayment.description || "الدفعة الأولى"} (دفعة مقدمة)`,
          description: `صرف الدفعة الأولى (دفعة مقدمة) لمشروع ${projectDetails?.name || ""} وفق شروط العقد المبرم`,
          completionPercentage: 0,
          contractPaymentId: targetPaymentId,
          amount: paymentAmt,
          contractId: formData.contractId || (projectContracts?.contracts?.[0]?.id ?? 0),
        };
      });
    }
  }, [isAdvanceSelected, advancePayment, projectDetails, projectContracts]);

  // الملء التلقائي بناءً على الدفعة الختامية المختارة
  useEffect(() => {
    if (isFinalClosingSelected) {
      const targetPaymentId = finalClosingPayment 
        ? (parseInt(String(finalClosingPayment.id).replace(/^(cp-|disb-|manual-)/i, "")) || 0)
        : 0;
      const paymentAmt = finalClosingPayment ? parseFloat(String(finalClosingPayment.amount || "0")) : 0;
      const targetContractId = (finalClosingPayment as any)?.contractId || formData.contractId || (projectContracts?.contracts?.[0]?.id ?? 0);

      setFormData(prev => {
        if (
          prev.contractPaymentId === targetPaymentId &&
          (paymentAmt === 0 || prev.amount === paymentAmt) &&
          prev.completionPercentage === 100 &&
          prev.title.includes("الدفعة الختامية")
        ) {
          return prev;
        }
        return {
          ...prev,
          title: `طلب صرف لـ ${finalClosingPayment?.description || "الدفعة الختامية"} (دفعة ختامية)`,
          description: `صرف الدفعة الختامية لمشروع ${projectDetails?.name || ""} بعد استكمال كافة أعمال ومراحل المشروع وتسليمه رسمياً`,
          completionPercentage: 100,
          contractPaymentId: targetPaymentId,
          amount: paymentAmt > 0 ? paymentAmt : prev.amount,
          contractId: targetContractId,
        };
      });
    }
  }, [isFinalClosingSelected, finalClosingPayment, projectDetails, projectContracts]);
  
  // جلب تفاصيل العقد
  const { data: contractDetails } = trpc.contracts.getById.useQuery(
    { id: formData.contractId, lightweight: true },
    { enabled: formData.contractId > 0 }
  );
  
  const utils = trpc.useUtils();

  // mutation لإنشاء طلب الصرف
  const createMutation = trpc.disbursements.createRequest.useMutation({
    onSuccess: (data) => {
      // إبطال كاش المشروع لتحديث قسم الدفعات فوراً
      if (formData.projectId) {
        utils.projects.getById.invalidate({ id: formData.projectId });
      }
      toast.success("تم إنشاء طلب الصرف بنجاح");
      navigate("/disbursements");
    },
    onError: (error) => {
      toast.error(`خطأ: ${error.message}`);
    },
  });
  const createFundSurplusMutation = trpc.fund.createDisbursementRequest.useMutation({
    onSuccess: () => {
      toast.success("تم إنشاء طلب الصرف من فائض المشروع في الصندوق");
      navigate("/disbursements");
    },
    onError: (error) => toast.error(`خطأ: ${error.message}`),
  });
  
  // تحديث بيانات المورد من العقد وتقرير الإنجاز والبيانات المالية تلقائياً
  useEffect(() => {
    if (isFundProjectSurplus) return;
    const isInvoice = Boolean(
      (selectedReport?.workSummary && /\[نوع:\s*مستخلص/i.test(selectedReport.workSummary)) ||
      (selectedReport?.title && selectedReport.title.includes("مستخلص")) ||
      ((contractDetails as any)?.contract?.paymentSystem === "milestones") ||
      ((contractDetails as any)?.paymentSystem === "milestones") ||
      (projectContracts?.contracts?.some((c: any) => c.paymentSystem === "milestones" || String(c.paymentScheduleJson || "").includes("milestones")))
    );

    const paymentAmt = paymentInfo ? parseFloat(String(paymentInfo.amount || "0")) : 0;
    const reportBudget = selectedReport ? parseFloat(String(selectedReport.budgetSpent || "0")) : 0;
    const quotationAmt = parseFloat(String(
      projectFinancials?.approvedQuotation?.approvedAmount || 
      projectFinancials?.approvedQuotation?.finalAmount || 
      projectFinancials?.approvedQuotation?.totalAmount || 
      projectFinancials?.allQuotations?.[0]?.approvedAmount ||
      projectFinancials?.allQuotations?.[0]?.finalAmount ||
      projectFinancials?.allQuotations?.[0]?.totalAmount || 
      "0"
    ));
    const contractAmt = parseFloat(String(
      contractDetails?.contract?.contractAmount || 
      (projectContracts?.contracts?.[0] as any)?.contractAmount || 
      "0"
    ));
    const projectBudgetAmt = parseFloat(String((projectDetails as any)?.budget || (projectDetails as any)?.actualCost || "0"));

    const progressPct = Number(selectedReport?.actualProgress || 0);
    let invoiceContractAmt = contractAmt;
    if (invoiceContractAmt <= 0 && selectedReport?.workSummary) {
      const match = selectedReport.workSummary.match(/\[قيمة العقد:\s*([\d\.]+)\]/);
      if (match) invoiceContractAmt = parseFloat(match[1]) || 0;
    }
    const invoiceAutoCalculatedAmount = (isInvoice && (invoiceContractAmt > 0 || reportBudget > 0))
      ? (invoiceContractAmt > 0 && progressPct > 0 ? (invoiceContractAmt * progressPct) / 100 : reportBudget)
      : 0;

    const advanceAmt = (isAdvanceSelected && advancePayment) ? parseFloat(String(advancePayment.amount || "0")) : 0;
    const finalClosingAmt = (isFinalClosingSelected && finalClosingPayment) ? parseFloat(String(finalClosingPayment.amount || "0")) : 0;
    // الأولوية الأولى هي قيمة المستخلص المحسوبة تلقائياً في حال المستخلص، أو الدفعة المقدمة، أو الدفعة الختامية، أو الدفعة المجدولة
    const calculatedAmount = advanceAmt > 0
      ? advanceAmt
      : (finalClosingAmt > 0
        ? finalClosingAmt
        : (invoiceAutoCalculatedAmount > 0
          ? invoiceAutoCalculatedAmount
          : (paymentAmt > 0
            ? paymentAmt
            : (reportBudget > 0 ? reportBudget : (contractAmt > 0 ? contractAmt : (quotationAmt > 0 ? quotationAmt : projectBudgetAmt))))));

    const shouldAutoFill = isAdvanceSelected || isFinalClosingSelected || selectedReportId !== lastAutoFilledReportId.current || (suppliers.length > 0 && (!suppliers[0].amount || suppliers[0].amount === 0));

    if (calculatedAmount > 0 && shouldAutoFill) {
      if (selectedReportId) {
        lastAutoFilledReportId.current = selectedReportId;
      }
      setSuppliers(prev => {
        if (prev.length > 0) {
          const updated = [...prev];
          const secondPartyName = contractDetails?.contract?.secondPartyName || (projectContracts?.contracts?.[0] as any)?.secondPartyName || "مورد المشروع";
          const secondPartyIban = contractDetails?.contract?.secondPartyIban || (projectContracts?.contracts?.[0] as any)?.secondPartyIban || "";
          const secondPartyBank = contractDetails?.contract?.secondPartyBankName || (projectContracts?.contracts?.[0] as any)?.secondPartyBankName || "";
          const targetWork = isAdvanceSelected
            ? (advancePayment?.description ? `${advancePayment.description} (دفعة مقدمة)` : "دفعة مقدمة وفق شروط العقد")
            : (isFinalClosingSelected
              ? (finalClosingPayment?.description ? `${finalClosingPayment.description} (دفعة ختامية)` : "الدفعة الختامية للمشروع")
              : (isInvoice
                ? (selectedReport?.title ? `مستخلص إنجاز (${progressPct}%) - ${selectedReport.title}` : `مستخلص إنجاز بنسبة ${progressPct}%`)
                : (selectedReport?.title || contractDetails?.contract?.contractTitle || "أعمال منفذة حسب تقرير الإنجاز")));
          
          updated[0] = {
            ...updated[0],
            amount: calculatedAmount,
            agreedAmount: invoiceContractAmt > 0 ? invoiceContractAmt : (contractAmt > 0 ? contractAmt : (updated[0].agreedAmount > 0 ? updated[0].agreedAmount : calculatedAmount)),
            name: updated[0].name || secondPartyName,
            iban: updated[0].iban || secondPartyIban,
            bank: updated[0].bank || secondPartyBank,
            work: updated[0].work || targetWork,
          };
          return updated;
        }
        return prev;
      });
      setFormData(prev => ({
        ...prev,
        amount: calculatedAmount,
      }));
    }
  }, [isFundProjectSurplus, selectedReport, isAdvanceSelected, isFinalClosingSelected, advancePayment, finalClosingPayment, paymentInfo, contractDetails, projectContracts, projectFinancials, projectDetails, selectedReportId]);

  // اختيار العقد تلقائياً إذا كان هناك عقد للمشروع (حتى لو كان قيد الاعتماد أو مسودة)
  useEffect(() => {
    if (projectContracts && projectContracts.contracts && projectContracts.contracts.length > 0) {
      const activeOrApprovedContracts = projectContracts.contracts.filter(
        c => c.status === "approved" || c.status === "active"
      );
      const targetContracts = activeOrApprovedContracts.length > 0 ? activeOrApprovedContracts : projectContracts.contracts;
      if (targetContracts.length >= 1) {
        if (formData.contractId === 0) {
          setFormData(prev => ({ ...prev, contractId: targetContracts[0].id }));
        }
      }
    }
  }, [projectContracts]);
  
  // حساب الإجمالي من قائمة الموردين
  const rawSuppliersAmount = suppliers.reduce((sum, s) => sum + (s.amount || 0), 0);
  const totalAmount = rawSuppliersAmount;
  const fundSurplusCharge = totalAmount + formData.adminFees;
  const isFundSurplusExceeded = isFundProjectSurplus && fundSurplusCharge > selectedFundSurplus + 0.001;
  
  // حساب قيمة طلب الصرف المتوقع من التقرير، الدفعة المرتبطة، العقد، ميزانية المشروع، أو العرض المعتمد
  const rawReportAmount = parseFloat(String(selectedReport?.budgetSpent || "0"));
  const rawPaymentAmount = isAdvanceSelected && advancePayment
    ? parseFloat(String(advancePayment.amount || "0"))
    : (isFinalClosingSelected && finalClosingPayment
      ? parseFloat(String(finalClosingPayment.amount || "0"))
      : parseFloat(String(paymentInfo?.amount || "0")));
  const rawQuotation = projectFinancials?.approvedQuotation;
  const rawQuotationAmount = parseFloat(String(
    rawQuotation?.approvedAmount || 
    rawQuotation?.finalAmount || 
    rawQuotation?.totalAmount || 
    projectFinancials?.allQuotations?.[0]?.approvedAmount ||
    projectFinancials?.allQuotations?.[0]?.finalAmount ||
    projectFinancials?.allQuotations?.[0]?.totalAmount || 
    "0"
  ));
  const rawContractAmount = parseFloat(String(contractDetails?.contract?.contractAmount || "0"));
  const rawProjectContractAmount = parseFloat(String((projectContracts?.contracts?.[0] as any)?.contractAmount || "0"));
  const rawProjectBudget = parseFloat(String((projectDetails as any)?.budget || (projectDetails as any)?.actualCost || "0"));

  const currentDisbursementAmount = 
    rawSuppliersAmount > 0 
      ? rawSuppliersAmount 
      : (
          rawReportAmount > 0 ? rawReportAmount :
          rawPaymentAmount > 0 ? rawPaymentAmount :
          rawQuotationAmount > 0 ? rawQuotationAmount :
          rawContractAmount > 0 ? rawContractAmount :
          rawProjectContractAmount > 0 ? rawProjectContractAmount :
          rawProjectBudget > 0 ? rawProjectBudget :
          formData.amount || 0
        );
  
  // حساب عجز مدفوعات الداعم مقارنة بالمبلغ المطلوب صرفه
  const funderDeficit = Math.max(0, currentDisbursementAmount - totalSupporterPayments);
  const hasFunderPaymentDeficit = (formData.projectId > 0 || selectedReportId !== null) && currentDisbursementAmount > 0 && funderDeficit > 0.01;

  // حساب المتبقي للصرف (بدون خصم المبلغ الحالي - نحسب المتاح قبل هذا الطلب)
  const totalPaymentsSum = projectDetails?.payments
    ?.reduce((sum: number, p: any) => {
      const isPaid = p.status === "paid" || (p.source === "contract" && (p.status === "paid" || p.paidAt));
      if (!isPaid) return sum;
      return sum + (parseFloat(p.amount) || 0);
    }, 0) || 0;

  // إجمالي ما تم طلبه في طلبات صرف سابقة (معتمدة أو قيد الإجراء - غير المرفوضة)
  const previousRequestsTotal = projectRequests?.requests
    ?.filter((r: any) => r.status !== "rejected" && r.status !== "draft")
    ?.reduce((sum: number, r: any) => sum + (parseFloat(r.amount) || 0), 0) || 0;

  const actualSpentBase = Math.max(totalPaymentsSum, previousRequestsTotal);
  const totalContractsSum = projectDetails?.contracts?.reduce((sum: number, c: any) => sum + parseFloat(c.amount || "0"), 0) || 0;
  const contractAmount = parseFloat(contractDetails?.contract?.contractAmount || "0") || totalContractsSum;
  const calculatedRemainingBudget = Math.max(0, contractAmount - actualSpentBase);
  const isBudgetExceeded = !isCustom && contractAmount > 0 && (actualSpentBase + totalAmount) > contractAmount;

  const remainingForDisbursement = contractAmount - totalPaymentsSum;
  const remainingAmount = remainingForDisbursement - totalAmount;

  // التحقق عند كون طلب الصرف مرتبطاً بتقرير إنجاز لمستخلص، ومبلغه أقل من نسبة الإنجاز
  const isMilestoneLinkedReport = Boolean(
    !isAdvanceSelected && (
      (selectedReport?.workSummary && /\[معرف المستخلص:/i.test(selectedReport.workSummary)) ||
      (selectedReport?.workSummary && /\[نوع:\s*مستخلص/i.test(selectedReport.workSummary)) ||
      (selectedReport?.title && selectedReport.title.includes("مستخلص")) ||
      (paymentInfo && (paymentInfo.source === "milestone" || String(paymentInfo.id).startsWith("disb-"))) ||
      ((contractDetails as any)?.contract?.paymentSystem === "milestones") ||
      ((contractDetails as any)?.paymentSystem === "milestones") ||
      (projectDetails?.contracts?.some((c: any) => c.paymentSystem === "milestones" || String(c.paymentScheduleJson || "").includes("milestones")))
    )
  );

  const reportProgress = Number(selectedReport?.actualProgress ?? formData.completionPercentage ?? 0);
  let effContractAmount = contractAmount;
  if (effContractAmount <= 0 && selectedReport?.workSummary) {
    const match = selectedReport.workSummary.match(/\[قيمة العقد:\s*([\d\.]+)\]/);
    if (match) effContractAmount = parseFloat(match[1]) || 0;
  }
  const disbPct = effContractAmount > 0 ? Number(((totalAmount / effContractAmount) * 100).toFixed(2)) : 0;
  const expectedProgressAmount = effContractAmount > 0 
    ? (effContractAmount * reportProgress) / 100 
    : (selectedReport?.budgetSpent ? parseFloat(String(selectedReport.budgetSpent)) : (paymentInfo?.agreedAmount || paymentInfo?.amount ? Number(paymentInfo.agreedAmount || paymentInfo.amount) : 0));

  const isDisbursementUnderProgress = Boolean(
    isMilestoneLinkedReport && reportProgress > 0 && (
      (effContractAmount > 0 && totalAmount < (expectedProgressAmount - 0.01)) ||
      (expectedProgressAmount > 0 && totalAmount < (expectedProgressAmount - 0.01))
    )
  );

  const isDisbursementOverProgress = Boolean(
    isMilestoneLinkedReport && reportProgress > 0 && expectedProgressAmount > 0 && (
      totalAmount > (expectedProgressAmount + 0.01)
    )
  );

  // تحديث الحساب البنكي والآيبان تلقائياً عند تغيير اسم البنك لمورد جديد
  const handleBankChange = (id: string, bankName: string) => {
    setSuppliers(suppliers.map(s => s.id === id ? { ...s, bank: bankName } : s));
  };

  // دالة مساعدة لتحديث حقول المورد
  const updateSupplier = (id: string, field: keyof SupplierEntry, value: any) => {
    setSuppliers(suppliers.map(s => s.id === id ? { 
      ...s, 
      [field]: value,
      isNew: field === "name" ? !allSuppliers?.some(sup => sup.name === value) : s.isNew
    } : s));
  };

  // إضافة مورد جديد
  const addSupplier = () => {
    setSuppliers([...suppliers, {
      id: crypto.randomUUID(),
      name: "",
      work: "",
      amount: 0,
      iban: "",
      bank: "",
      agreedAmount: 0,
      isNew: true
    }]);
  };
  
  // حذف مورد
  const removeSupplier = (id: string) => {
    if (suppliers.length > 1) {
      setSuppliers(suppliers.filter(s => s.id !== id));
    }
  };

  // معالجة اختيار مورد من القائمة المنسدلة
  const handleSupplierSelect = (id: string, supplierName: string) => {
    const selectedSupplier = allSuppliers?.find(s => s.name === supplierName);
    if (selectedSupplier) {
      setSuppliers(suppliers.map(s => s.id === id ? {
        ...s,
        name: selectedSupplier.name,
        iban: selectedSupplier.iban || s.iban,
        bank: selectedSupplier.bankName || s.bank
      } : s));
    } else {
      updateSupplier(id, "name", supplierName);
    }
  };
  
  // دالة التحقق من تعطيل زر الانتقال من الخطوة 2 إلى الخطوة 3
  const isStep2NextDisabled = () => {
    if (isFundProjectSurplus && linkFundChangeOrder && !selectedChangeOrderId) return true;
    const isFundingRequired = requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses";
    if ((isFundingRequired && !formData.fundingSupport) || !formData.mainProjectName) return true;

    if (requestType === "project_linked") {
      if (isAdvanceSelected) {
        return !advancePayment || isPaymentDisbursed(advancePayment);
      }
      if (isFinalClosingSelected) {
        return !isProjectWorkCompletedForFinalPayment || isFinalClosingDisbursed;
      }
      return !selectedReportId || (selectedReport && isReportLinked(selectedReport));
    }
    
    if (isDonationLinked && !formData.donationOpportunityId) {
      return true;
    }
    
    if (requestType === "supplier_one_time" || requestType === "misc_expenses") {
      return (
        !formData.customProjectName ||
        !formData.projectCity ||
        (formData.projectCity === "other" && !formData.customCity) ||
        !formData.requiredWorksDesc ||
        !formData.beneficiaryName ||
        !formData.bankAccountName ||
        !formData.bankName ||
        !formData.iban ||
        !formData.dateMiladi ||
        formData.amount <= 0 ||
        formData.adminFees < 0 ||
        (isTamamLinked && (formData.actualProjectValue === undefined || formData.actualProjectValue <= 0 || formData.amountsSpent === undefined || formData.amountsSpent < 0))
      );
    }
    
    if (requestType === "sadad_invoice") {
      return (
        !formData.customProjectName ||
        !formData.projectCity ||
        (formData.projectCity === "other" && !formData.customCity) ||
        !formData.requiredWorksDesc ||
        !formData.billerName ||
        !formData.sadadNumber ||
        !formData.billerCode ||
        !formData.dateMiladi ||
        formData.amount <= 0 ||
        formData.adminFees < 0
      );
    }
    
    return false;
  };

  const isNextDisabled = isStep2NextDisabled;

  // معالجة النقر على زر "التالي" بالخطوة الثانية
  const handleStep2Next = () => {
    if (isFundSurplusExceeded) {
      toast.error(`لا يمكن المتابعة: المبلغ مع الأجور الإدارية (${fundSurplusCharge.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال) أكبر من ${fundBalanceLabel} (${selectedFundSurplus.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال).`);
      return;
    }
    if (isDisbursementUnderProgress && !isUnderProgressConfirmed) {
      setShowUnderProgressDialog(true);
      return;
    }
    if (isDisbursementOverProgress && !isOverProgressConfirmed) {
      setShowOverProgressDialog(true);
      return;
    }
    if (hasFunderPaymentDeficit && !disburseFromGeneralAccount) {
      setShowSupporterDeficitDialog(true);
      return;
    }
    if (!isCustom) {
      setSuppliers(prev => prev.map(s => {
        if (s.agreedAmount > 0 && (!s.amount || s.amount === 0)) {
          return { ...s, amount: s.agreedAmount };
        }
        return s;
      }));
    }
    setStep(3);
  };

  // إرسال للاعتماد
  const handleSubmit = () => {
    const isFundingRequired = requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses";
    if (!isFundProjectSurplus && isFundingRequired && !formData.fundingSupport) {
      toast.error("يرجى اختيار التمويل / الدعم");
      return;
    }
    if (!isFundProjectSurplus && !formData.mainProjectName) {
      toast.error("يرجى اختيار اسم المشروع الرئيسي");
      return;
    }
    if (requestType === "project_linked") {
      if (!isAdvanceSelected && !isFinalClosingSelected && !selectedReportId) {
        toast.error("يرجى اختيار الدفعة المقدمة، الدفعة الختامية، أو تقرير إنجاز معتمد");
        return;
      }
      if (isAdvanceSelected && (!advancePayment || isPaymentDisbursed(advancePayment))) {
        toast.error("لا يمكن صرف الدفعة المقدمة لتقديم طلب صرف سابق لها");
        return;
      }
      if (isFinalClosingSelected && !isProjectWorkCompletedForFinalPayment) {
        toast.error("لا يمكن صرف الدفعة الختامية إلا بعد صرف كافة دفعات أعمال المشروع");
        return;
      }
      if (isFinalClosingSelected && isFinalClosingDisbursed) {
        toast.error("تم إنشاء طلب صرف سابق للدفعة الختامية");
        return;
      }
      if (!isAdvanceSelected && !isFinalClosingSelected && selectedReport && isReportLinked(selectedReport)) {
        toast.error("تم إنشاء طلب صرف لهذا التقرير مسبقاً");
        return;
      }
    }
    if ((!isCustom || isFundProjectSurplus) && !formData.projectId) {
      toast.error("يرجى اختيار المشروع");
      return;
    }
    if (!formData.dateMiladi) {
      toast.error("يرجى تحديد التاريخ الميلادي");
      return;
    }
    if (!formData.title) {
      toast.error("يرجى إدخال عنوان طلب الصرف");
      return;
    }
    if (!formData.description) {
      toast.error("يرجى إدخال وصف الأعمال التي سوف تنفذ");
      return;
    }
    if (!isAdvanceSelected && !isFinalClosingSelected && (formData.completionPercentage === undefined || formData.completionPercentage === null || isNaN(formData.completionPercentage) || formData.completionPercentage < 0 || formData.completionPercentage > 100)) {
      toast.error("يرجى إدخال نسبة إنجاز صحيحة (من 0 إلى 100)");
      return;
    }
    if (totalAmount <= 0) {
      toast.error("يرجى إدخال مبلغ صحيح");
      return;
    }
    if (formData.adminFees < 0) {
      toast.error("الأجور الإدارية لا يمكن أن تكون سالبة");
      return;
    }
    if (isFundProjectSurplus && totalAmount + formData.adminFees > selectedFundSurplus + 0.001) {
      toast.error(`المبلغ مع الأجور الإدارية يتجاوز ${fundBalanceLabel} (${selectedFundSurplus.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال)`);
      return;
    }
    if (isTamamLinked) {
      if (formData.actualProjectValue === undefined || formData.actualProjectValue <= 0) {
        toast.error("يرجى إدخال قيمة المشروع الفعلية");
        return;
      }
      if (formData.amountsSpent === undefined || formData.amountsSpent < 0) {
        toast.error("يرجى إدخال المبالغ التي صرفت");
        return;
      }
    }
    if (!isFundProjectSurplus && isCustom && (requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses")) {
      if (!formData.projectCity) {
        toast.error("يرجى اختيار عنوان المشروع");
        return;
      }
      if (formData.projectCity === "other" && !formData.customCity) {
        toast.error("يرجى كتابة عنوان المشروع البديل");
        return;
      }
      if (!formData.requiredWorksDesc) {
        toast.error("يرجى إدخال وصف الأعمال المطلوبة");
        return;
      }
    }
    if (suppliers.some(s => !s.name)) {
      toast.error("يرجى اختيار المورد المستفيد");
      return;
    }

    // التحقق من تجاوز قيمة العقد
    if (!isCustom && contractAmount > 0) {
      if (totalAmount > contractAmount) {
        toast.error(`المبلغ لا يمكن أن يتجاوز قيمة العقد (${contractAmount.toLocaleString()} ريال)`);
        return;
      }
    }

    // 1. التحقق عند كون طلب الصرف المرتبط بتقرير مستخلص أقل من نسبة الإنجاز المعتمدة
    if (isDisbursementUnderProgress && !isUnderProgressConfirmed) {
      setShowUnderProgressDialog(true);
      return;
    }

    // 1.1 التحقق عند كون طلب الصرف المرتبط بتقرير مستخلص أعلى من نسبة الإنجاز المعتمدة
    if (isDisbursementOverProgress && !isOverProgressConfirmed) {
      setShowOverProgressDialog(true);
      return;
    }

    // 2. التحقق الذكي من رصيد مدفوعات الداعم الفعلية (سندات القبض)
    if (hasFunderPaymentDeficit && !disburseFromGeneralAccount) {
      setShowSupporterDeficitDialog(true);
      return;
    }
    
    executeDisbursementSubmit(disburseFromGeneralAccount);
  };

  const executeDisbursementSubmit = (useGeneralAccount: boolean) => {
    const linkAttachments = showAttachmentFields
      ? (() => {
          const seenKeys = new Set<string>();
          const items: Array<{ name: string; url: string; type: string }> = [];
          externalLinks.forEach((entry, idx) => {
            const trimmedUrl = entry.url.trim();
            if (!trimmedUrl) return;
            const resolvedName = entry.name.trim() || (externalLinks.length > 1 ? `رابط خارجي ${idx + 1}` : "رابط خارجي");
            const dedupeKey = `${resolvedName}\0${trimmedUrl}`;
            if (seenKeys.has(dedupeKey)) return;
            seenKeys.add(dedupeKey);
            items.push({
              name: resolvedName,
              url: trimmedUrl,
              type: "link",
            });
          });
          return items;
        })()
      : [];

    if (isFundProjectSurplus) {
      if (isFundSurplusExceeded) {
        toast.error(`المبلغ مع الأجور الإدارية يتجاوز ${fundBalanceLabel} (${selectedFundSurplus.toFixed(2)} ريال)`);
        return;
      }
      if (linkFundChangeOrder && !selectedChangeOrderId) {
        toast.error("يرجى اختيار أمر التغيير المرتبط بطلب الصرف");
        return;
      }
      const supplier = suppliers[0];
      createFundSurplusMutation.mutate({
        projectId: formData.projectId,
        changeOrderId: linkFundChangeOrder ? selectedChangeOrderId || undefined : undefined,
        title: formData.title,
        description: formData.requiredWorksDesc.trim(),
        amount: totalAmount,
        adminFees: formData.adminFees,
        workDescription: formData.requiredWorksDesc,
        beneficiaryName: supplier?.name || formData.beneficiaryName,
        beneficiaryBank: supplier?.bank || formData.bankName || undefined,
        beneficiaryIban: supplier?.iban || formData.iban || undefined,
        source: { restrictionType: "project", restrictedProjectId: formData.projectId },
        attachments: linkAttachments.length > 0 ? linkAttachments : undefined,
      });
      return;
    }
    const currentActivePayment = isAdvanceSelected ? advancePayment : (isFinalClosingSelected ? finalClosingPayment : paymentInfo);
    const isManual = !isCustom && currentActivePayment ? String(currentActivePayment.id).startsWith("manual-") : false;
    const resolvedCity = formData.projectCity === "other" ? formData.customCity : formData.projectCity;
    
    // إدراج الحقول المخصصة في المرفقات كـ metadata لحفظها بالكامل في قاعدة البيانات
    const isSadad = requestType === "sadad_invoice";
    const customSupplierMetadata = isCustom ? [{
      name: "custom_supplier_info",
      url: JSON.stringify({
        name: isSadad ? (formData.billerName || suppliers[0]?.name || "") : (suppliers[0]?.name || ""),
        bank: isSadad ? (formData.billerCode || suppliers[0]?.bank || "") : (suppliers[0]?.bank || ""),
        iban: isSadad ? (formData.sadadNumber || suppliers[0]?.iban || "") : (suppliers[0]?.iban || ""),
        work: suppliers[0]?.work || formData.requiredWorksDesc || "",
        agreedAmount: suppliers[0]?.agreedAmount || formData.amount || 0,
        bankAccountName: formData.bankAccountName || "",
        requestType: requestType,
        paymentMethod: isSadad ? "sadad" : "bank_transfer",
        fundingSupport: formData.fundingSupport,
        mainProjectName: formData.mainProjectName,
        customProjectName: formData.customProjectName || "",
        requiredWorksDesc: formData.requiredWorksDesc || "",
        billerName: formData.billerName || "",
        sadadNumber: formData.sadadNumber || "",
        billerCode: formData.billerCode || "",
        donationOpportunityId: isDonationLinked ? formData.donationOpportunityId : undefined,
        mosqueRequestId: isDonationLinked ? formData.mosqueRequestId : undefined,
        adminFees: formData.adminFees || 0,
        projectCity: resolvedCity || "",
        isTamamLinked: isTamamLinked,
        actualProjectValue: isTamamLinked ? formData.actualProjectValue : undefined,
        amountsSpent: isTamamLinked ? formData.amountsSpent : undefined,
      }),
      type: "metadata"
    }] : [];

    const linkedMetadata = !isCustom ? [{
      name: "linked_request_info",
      url: JSON.stringify({
        requestType: "project_linked",
        fundingSupport: formData.fundingSupport,
        mainProjectName: formData.mainProjectName,
        isAdvancePayment: isAdvanceSelected,
        isFinalClosingPayment: isFinalClosingSelected,
        reportId: (isAdvanceSelected || isFinalClosingSelected) ? null : (selectedReport?.id || null),
        reportNumber: isAdvanceSelected ? null : (isFinalClosingSelected ? "دفعة ختامية" : (selectedReport?.reportNumber || null)),
        recommendations: (isAdvanceSelected || isFinalClosingSelected) ? "" : (selectedReport?.recommendations || ""),
      }),
      type: "metadata"
    }] : [];
    
    const generalAccountNote = (useGeneralAccount && funderDeficit > 0.01)
      ? `\n[تنبيه مالـي: تم التوجيه بالصرف من الحساب العام للجمعية لتغطية العجز البالغ (${funderDeficit.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} ريال) عن مدفوعات الداعم الفعلية المقبوضة]`
      : "";

    const generalAccountMetadata = (useGeneralAccount && funderDeficit > 0.01)
      ? [{
          name: "general_account_coverage",
          url: JSON.stringify({
            funderDeficit,
            totalSupporterPayments,
            currentDisbursementAmount,
            disburseFromGeneralAccount: true,
          }),
          type: "metadata"
        }]
      : [];

    const baseAttachments = isCustom 
      ? customSupplierMetadata 
      : (linkedMetadata.length > 0 ? linkedMetadata : []);

    const finalAttachments = [...baseAttachments, ...generalAccountMetadata, ...linkAttachments];

    createMutation.mutate({
      projectId: formData.projectId && formData.projectId > 0 ? formData.projectId : null,
      contractId: isCustom ? undefined : (formData.contractId || undefined),
      contractPaymentId: isCustom ? undefined : (isManual ? undefined : (formData.contractPaymentId || undefined)),
      paymentId: isCustom ? undefined : (isManual ? formData.contractPaymentId : undefined),
      title: formData.title,
      description: formData.description,
      amount: totalAmount,
      adminFees: (requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses") ? formData.adminFees : undefined,
      paymentType: isAdvanceSelected ? "advance" : (isFinalClosingSelected ? "final" : "progress"),
      dateMiladi: formData.dateMiladi,
      completionPercentage: isAdvanceSelected ? 0 : (isFinalClosingSelected ? 100 : formData.completionPercentage),
      fundingSourceName: formData.fundingSourceName || (supportSources.length === 1 ? supportSources[0].entity : undefined),
      attachments: finalAttachments.length > 0 ? finalAttachments : undefined,
    });
  };
  
  if (userPermsData && !hasAnyCreationPerm) {
    return (
      <DashboardLayout tabletNavigation>
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center p-4 sm:p-6 space-y-4 font-sans" dir="rtl">
          <div className="p-4 rounded-full bg-rose-50 text-rose-600 border border-rose-100 dark:bg-rose-950/30 dark:border-rose-900">
            <AlertCircle className="h-10 w-10 text-rose-600" />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-200">عذراً، ليس لديك صلاحية لإنشاء طلبات الصرف</h2>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-md">يرجى التواصل مع مسؤول النظام لمنحك إحدى صلاحيات إنشاء طلبات الصرف.</p>
          <Button onClick={() => navigate("/disbursements")} className="mt-2 min-h-10 max-lg:min-h-11 bg-[#1a5f4a] hover:bg-[#154d3c] text-white font-bold text-xs sm:text-sm">
            العودة لطلبات الصرف
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout tabletNavigation>
      <div className="w-full min-w-0 max-w-4xl mx-auto overflow-x-hidden space-y-4 sm:space-y-6 animate-fade-in pb-12 sm:pb-20" dir="rtl">
        {/* Header and Visual Step Timeline */}
        <div className="flex flex-col gap-4 sm:gap-6 border-b border-border/40 pb-4 sm:pb-6">
          <div className="flex items-center justify-between pb-1">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <Button 
                variant="outline" 
                size="icon" 
                onClick={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    navigate("/disbursements");
                  }
                }} 
                className="size-10 max-lg:size-11 rounded-full hover:bg-muted text-muted-foreground shrink-0"
              >
                <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
              </Button>
              <div className="text-right min-w-0">
                <h1 className="text-lg sm:text-2xl font-bold text-foreground font-display">
                  إنشاء طلب صرف مالي جديد
                </h1>
                <p className="text-[11px] sm:text-xs text-muted-foreground text-right font-medium mt-0.5">
                  إنشاء طلب صرف مرتبط بتقرير إنجاز أو مستخلص معتمد أو طلب صرف مخصص لمورد أو فاتورة أو مصروفات منوعة 
                </p>
              </div>
            </div>
          </div>

          {/* 3-Step Timeline Header */}
          <div className="max-w-xl mx-auto w-full px-1 sm:px-4 py-1 sm:py-2" dir="rtl">
            <div className="relative flex items-start justify-between gap-2">
              {/* Connecting Line background */}
              <div className="absolute right-6 left-6 top-4 h-0.5 bg-border rounded-full z-0" />
              {/* Connecting Active Line progress */}
              <div 
                className="absolute right-6 top-4 h-0.5 bg-primary rounded-full z-0 transition-all duration-500"
                style={{ width: step === 1 ? '0%' : step === 2 ? 'calc(50% - 1.5rem)' : 'calc(100% - 3rem)' }}
              />

              {/* Step 1 Node */}
              <div className="flex flex-col items-center gap-1.5 z-10 w-1/3 text-center">
                <div 
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all duration-300 border ${
                    step >= 1 
                      ? 'bg-primary border-primary text-primary-foreground shadow-sm' 
                      : 'bg-background border-border text-muted-foreground'
                  }`}
                >
                  {step > 1 ? <Check className="w-4 h-4" /> : "١"}
                </div>
                <span className={`text-[10px] sm:text-xs font-semibold leading-tight ${step >= 1 ? 'text-primary' : 'text-muted-foreground'}`}>
                  نوع مسار الصرف
                </span>
              </div>

              {/* Step 2 Node */}
              <div className="flex flex-col items-center gap-1.5 z-10 w-1/3 text-center">
                <div 
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all duration-300 border ${
                    step >= 2 
                      ? 'bg-primary border-primary text-primary-foreground shadow-sm' 
                      : 'bg-background border-border text-muted-foreground'
                  }`}
                >
                  {step > 2 ? <Check className="w-4 h-4" /> : "٢"}
                </div>
                <span className={`text-[10px] sm:text-xs font-semibold leading-tight ${step >= 2 ? 'text-primary' : 'text-muted-foreground'}`}>
                  المشروع والتقرير
                </span>
              </div>

              {/* Step 3 Node */}
              <div className="flex flex-col items-center gap-1.5 z-10 w-1/3 text-center">
                <div 
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center font-bold text-xs transition-all duration-300 border ${
                    step === 3 
                      ? 'bg-primary border-primary text-primary-foreground shadow-sm' 
                      : 'bg-background border-border text-muted-foreground'
                  }`}
                >
                  ٣
                </div>
                <span className={`text-[10px] sm:text-xs font-semibold leading-tight ${step === 3 ? 'text-primary' : 'text-muted-foreground'}`}>
                  البيانات المالية
                </span>
              </div>
            </div>
          </div>
        </div>
        
        {step === 1 ? (
          /* الخطوة الأولى: اختيار نوع ومسار طلب الصرف */
          <div className="space-y-4 sm:space-y-6">
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="flex items-center gap-2 text-foreground text-sm sm:text-base font-bold">
                  <Layers className="h-4.5 w-4.5 text-primary shrink-0" />
                  الخطوة 1: اختيار نوع ومسار طلب الصرف
                </CardTitle>
                <CardDescription className="text-right text-xs text-muted-foreground">حدد مسار طلب الصرف المناسب للمتابعة إلى اختيار المشروع والتقرير</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 sm:space-y-6 p-4 sm:p-6 text-right">
                <div className="space-y-3 pb-2 border-b border-border/40">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-primary" />
                    نوع طلب الصرف *
                  </Label>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* 1. طلب صرف مرتبط بتقرير انجاز معتمد */}
                    {canCreateProjectLinked && (
                      <button
                        type="button"
                        onClick={() => handleCategoryChange("approved_report")}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border text-right transition-all duration-200 cursor-pointer relative overflow-hidden group ${
                          activeCategory === "approved_report"
                            ? "bg-teal-50/80 dark:bg-teal-950/30 border-teal-500/80 dark:border-teal-500/60 shadow-xs ring-2 ring-teal-500/20"
                            : "bg-background border-border hover:border-teal-300 dark:hover:border-teal-800 hover:bg-slate-50/60 dark:hover:bg-slate-900/60"
                        }`}
                      >
                        <div className={`p-2.5 rounded-lg shrink-0 transition-colors ${
                          activeCategory === "approved_report"
                            ? "bg-teal-600 text-white"
                            : "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400 group-hover:bg-teal-200"
                        }`}>
                          <FileCheck className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className={`text-xs sm:text-sm font-bold block ${activeCategory === "approved_report" ? "text-teal-900 dark:text-teal-200" : "text-foreground"}`}>
                              طلب صرف مرتبط بتقرير انجاز أو مستخلص معتمد
                            </span>
                            {activeCategory === "approved_report" && (
                              <span className="w-2.5 h-2.5 rounded-full bg-teal-600 animate-pulse shrink-0" />
                            )}
                          </div>
                          <p className={`text-[11px] leading-relaxed ${activeCategory === "approved_report" ? "text-teal-750 dark:text-teal-300" : "text-muted-foreground"}`}>
                            ربط طلب الصرف بتقرير إنجاز مشروع أو مستخلص مالي معتمد ودفعات العقد
                          </p>
                        </div>
                      </button>
                    )}

                    {canCreateFromFund && (
                    <button
                      type="button"
                      onClick={() => handleCategoryChange("fund_project_surplus")}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border text-right transition-all duration-200 cursor-pointer relative overflow-hidden group ${
                        activeCategory === "fund_project_surplus"
                          ? "bg-amber-50/80 dark:bg-amber-950/30 border-amber-500/80 dark:border-amber-500/60 shadow-xs ring-2 ring-amber-500/20"
                          : "bg-background border-border hover:border-amber-300 dark:hover:border-amber-800 hover:bg-slate-50/60 dark:hover:bg-slate-900/60"
                      }`}
                    >
                      <div className={`p-2.5 rounded-lg shrink-0 transition-colors ${activeCategory === "fund_project_surplus" ? "bg-amber-600 text-white" : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 group-hover:bg-amber-200"}`}><Coins className="w-5 h-5" /></div>
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center justify-between"><span className={`text-xs sm:text-sm font-bold block ${activeCategory === "fund_project_surplus" ? "text-amber-900 dark:text-amber-200" : "text-foreground"}`}>طلب صرف من صندوق الجمعية</span>{activeCategory === "fund_project_surplus" && <span className="w-2.5 h-2.5 rounded-full bg-amber-600 animate-pulse shrink-0" />}</div>
                        <p className={`text-[11px] leading-relaxed ${activeCategory === "fund_project_surplus" ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"}`}>اختر المشروع ثم استخدم فائضه المتاح والمسجل في صندوق الجمعية.</p>
                      </div>
                    </button>
                    )}

                    {/* 2. المشروع المرتبط (فرصة التبرع) */}
                    {canCreateDonationDisbursement && (
                      <button
                        type="button"
                        onClick={() => handleCategoryChange("donation_opportunity")}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border text-right transition-all duration-200 cursor-pointer relative overflow-hidden group ${
                          activeCategory === "donation_opportunity"
                            ? "bg-pink-50/80 dark:bg-pink-950/30 border-pink-500/80 dark:border-pink-500/60 shadow-xs ring-2 ring-pink-500/20"
                            : "bg-background border-border hover:border-pink-300 dark:hover:border-pink-800 hover:bg-slate-50/60 dark:hover:bg-slate-900/60"
                        }`}
                      >
                        <div className={`p-2.5 rounded-lg shrink-0 transition-colors ${
                          activeCategory === "donation_opportunity"
                            ? "bg-pink-600 text-white"
                            : "bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-400 group-hover:bg-pink-200"
                        }`}>
                          <HeartHandshake className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className={`text-xs sm:text-sm font-bold block ${activeCategory === "donation_opportunity" ? "text-pink-900 dark:text-pink-200" : "text-foreground"}`}>
                              المشروع المرتبط (فرصة التبرع)
                            </span>
                            {activeCategory === "donation_opportunity" && (
                              <span className="w-2.5 h-2.5 rounded-full bg-pink-600 animate-pulse shrink-0" />
                            )}
                          </div>
                          <p className={`text-[11px] leading-relaxed ${activeCategory === "donation_opportunity" ? "text-pink-750 dark:text-pink-300" : "text-muted-foreground"}`}>
                            ربط طلب الصرف بفرصة تبرع معتمدة ومسجلة
                          </p>
                        </div>
                      </button>
                    )}

                    {/* 3. مرتبط بالمنصة السابقة */}
                    {canCreateTamamPlatform && (
                      <button
                        type="button"
                        onClick={() => handleCategoryChange("tamam_platform")}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border text-right transition-all duration-200 cursor-pointer relative overflow-hidden group ${
                          activeCategory === "tamam_platform"
                            ? "bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-500/80 dark:border-emerald-500/60 shadow-xs ring-2 ring-emerald-500/20"
                            : "bg-background border-border hover:border-emerald-300 dark:hover:border-emerald-800 hover:bg-slate-50/60 dark:hover:bg-slate-900/60"
                        }`}
                      >
                        <div className={`p-2.5 rounded-lg shrink-0 transition-colors ${
                          activeCategory === "tamam_platform"
                            ? "bg-emerald-600 text-white"
                            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 group-hover:bg-emerald-200"
                        }`}>
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className={`text-xs sm:text-sm font-bold block ${activeCategory === "tamam_platform" ? "text-emerald-900 dark:text-emerald-200" : "text-foreground"}`}>
                              مرتبط بالمنصة السابقة
                            </span>
                            {activeCategory === "tamam_platform" && (
                              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-pulse shrink-0" />
                            )}
                          </div>
                          <p className={`text-[11px] leading-relaxed ${activeCategory === "tamam_platform" ? "text-emerald-750 dark:text-emerald-300" : "text-muted-foreground"}`}>
                            طلب صرف مرتبط بسجلات المنصة السابقة
                          </p>
                        </div>
                      </button>
                    )}

                    {/* 4. طلب صرف مخصص */}
                    {canCreateCustom && (
                      <button
                        type="button"
                        onClick={() => handleCategoryChange("custom")}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border text-right transition-all duration-200 cursor-pointer relative overflow-hidden group ${
                          activeCategory === "custom"
                            ? "bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-500/80 dark:border-indigo-500/60 shadow-xs ring-2 ring-indigo-500/20"
                            : "bg-background border-border hover:border-indigo-300 dark:hover:border-indigo-800 hover:bg-slate-50/60 dark:hover:bg-slate-900/60"
                        }`}
                      >
                        <div className={`p-2.5 rounded-lg shrink-0 transition-colors ${
                          activeCategory === "custom"
                            ? "bg-indigo-600 text-white"
                            : "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400 group-hover:bg-indigo-200"
                        }`}>
                          <Receipt className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <span className={`text-xs sm:text-sm font-bold block ${activeCategory === "custom" ? "text-indigo-900 dark:text-indigo-200" : "text-foreground"}`}>
                              طلب صرف مخصص
                            </span>
                            {activeCategory === "custom" && (
                              <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse shrink-0" />
                            )}
                          </div>
                          <p className={`text-[11px] leading-relaxed ${activeCategory === "custom" ? "text-indigo-750 dark:text-indigo-300" : "text-muted-foreground"}`}>
                            سداد مورد لمرة واحدة، فواتير سداد، أو مصروفات منوعة
                          </p>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              </CardContent>
              <CardFooter className="border-t border-border/40 p-4 sm:px-6 sm:py-4 flex justify-end gap-2">
                <Button
                  onClick={() => setStep(2)}
                  className="gradient-primary text-white font-bold px-6 h-11 rounded-xl shadow-sm flex items-center justify-center gap-2 w-full sm:w-auto"
                >
                  <span>التالي</span>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </CardFooter>
            </Card>
          </div>
        ) : step === 2 ? (
          /* الخطوة الثانية: اختيار المشروع وتقرير الإنجاز أو المستخلص */
          <div className="space-y-6">
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold">
                  <FileText className="h-4.5 w-4.5 text-primary shrink-0" />
                  الخطوة 2: اختيار المشروع والتقرير أو المستخلص المرتبط
                </CardTitle>
                <CardDescription className="text-right text-xs text-muted-foreground">تحديد المشروع الرئيسي والتمويل والمشروع المخصص أو تقارير الإنجاز والمستخلصات المعتمدة المرتبطة</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 sm:space-y-6 p-4 sm:p-6 text-right">

                {/* 1. نوع طلب الصرف المخصص (إذا كان المسار هو طلب صرف مخصص) */}
                {activeCategory === "custom" && !isFundProjectSurplus && (
                  <div className="space-y-2 text-right pb-4 border-b border-border/40 animate-in slide-in-from-top-2 duration-200">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">نوع طلب الصرف المخصص *</Label>
                    <Select
                      value={requestType}
                      onValueChange={handleRequestTypeChange}
                    >
                      <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                        <SelectValue placeholder="اختر نوع طلب الصرف المخصص" />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        <SelectItem value="supplier_one_time" className="text-right">سداد مورد لمرة واحدة بفاتورة</SelectItem>
                        <SelectItem value="sadad_invoice" className="text-right">فواتير نظام سداد</SelectItem>
                        <SelectItem value="misc_expenses" className="text-right">مصروفات منوعة</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {activeCategory === "fund_project_surplus" && (
                  <div className="space-y-3 border-b border-border/40 pb-4 animate-in slide-in-from-top-2 duration-200">
                    <div className="space-y-2 text-right">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المشروع الذي له فائض في الصندوق *</Label>
                      <Select
                        value={formData.projectId > 0 ? String(formData.projectId) : ""}
                        onValueChange={(value) => {
                          const projectId = Number(value);
                          const project = fundSurplusProjects.find((item: any) => item.id === projectId);
                          setSelectedChangeOrderId(null);
                          setLinkFundChangeOrder(false);
                          setFormData((prev) => ({
                            ...prev,
                            projectId,
                            requiredWorksDesc: "",
                            mainProjectName: project?.name || "",
                            customProjectName: project?.name || "",
                            fundingSupport: "فائض المشروع في صندوق الجمعية",
                            amount: Number(project?.unlinkedFundAvailable || 0),
                          }));
                          setSuppliers((previous) => previous.map((supplier, index) => index === 0
                            ? { ...supplier, amount: Number(project?.unlinkedFundAvailable || 0) }
                            : supplier
                          ));
                        }}
                      >
                        <SelectTrigger className="h-11 w-full rounded-xl border-border bg-background text-right" dir="rtl"><SelectValue placeholder="اختر مشروعاً له فائض متاح في الصندوق" /></SelectTrigger>
                        <SelectContent dir="rtl">
                          {fundSurplusProjects.map((project: any) => (
                            <SelectItem key={project.id} value={String(project.id)} className="text-right">
                              {project.projectNumber} — {project.name} ({Number(project.fundAvailable).toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال متاح)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {fundSurplusProjects.length === 0 && (
                      <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-500">لا توجد مشاريع لها فوائض متاحة في الصندوق حالياً.</p>
                    )}

                    <div className="flex items-center gap-2 rounded-xl border border-border p-3" dir="rtl">
                      <Checkbox
                        id="link-fund-change-order"
                        checked={linkFundChangeOrder}
                        onCheckedChange={(checked) => {
                          setLinkFundChangeOrder(checked === true);
                          if (selectedChangeOrderId) setFormData(previous => ({ ...previous, requiredWorksDesc: "" }));
                          setSelectedChangeOrderId(null);
                        }}
                      />
                      <Label htmlFor="link-fund-change-order" className="cursor-pointer text-xs font-bold">ربط طلب الصرف بأمر تغيير</Label>
                    </div>
                    {!linkFundChangeOrder && <p className="text-xs text-muted-foreground">طلب صرف غير مرتبط بأمر تغيير.</p>}
                    {selectedFundProject && (
                      <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs" dir="rtl">
                        <p>المخصص لأوامر التغيير غير المصروفة: {Number(selectedFundProject.changeOrderReserved || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال</p>
                        <p className="font-bold" role="status">{fundBalanceLabel}: {selectedFundSurplus.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال، شاملاً الأجور الإدارية.</p>
                      </div>
                    )}
                    {linkFundChangeOrder && availableChangeOrders.length === 0 && (
                      <p className="text-xs text-amber-800">لا توجد أوامر تغيير متاحة للربط في المشروع المحدد.</p>
                    )}
                    {linkFundChangeOrder && formData.projectId > 0 && availableChangeOrders.length > 0 && (
                      <div className="mt-3 space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-right">
                        <Label className="text-xs font-bold text-indigo-950 block">
                          أمر التغيير المرتبط بطلب الصرف *
                        </Label>
                        <Select
                          value={selectedChangeOrderId ? String(selectedChangeOrderId) : ""}
                          onValueChange={(val) => {
                            const coId = Number(val);
                            const co = availableChangeOrders.find((o: any) => o.id === coId);
                            setSelectedChangeOrderId(coId || null);
                            if (co) {
                              const itemsText = (co.items || [])
                                .map((it: any) => `${it.name} (${it.quantity} ${it.unit} × ${Number(it.unitPrice).toLocaleString("en-US")} = ${Number(it.total).toLocaleString("en-US")} ر.س)`)
                                .join("، ");
                              const coAmount = Number(co.amount || 0);
                              setFormData((prev) => ({
                                ...prev,
                                amount: coAmount,
                                requiredWorksDesc: `صرف بنود أمر التغيير (${co.orderNumber} - ${co.title}): ${itemsText}`,
                              }));
                              setSuppliers((previous) =>
                                previous.map((supplier, index) =>
                                  index === 0 ? { ...supplier, amount: coAmount, agreedAmount: coAmount } : supplier
                                )
                              );
                            }
                          }}
                        >
                          <SelectTrigger className="h-10 w-full rounded-xl border-indigo-200 bg-white text-right text-xs" dir="rtl">
                            <SelectValue placeholder="اختر أمر التغيير لملء بنوده ومبلغه تلقائياً" />
                          </SelectTrigger>
                          <SelectContent dir="rtl">
                            {availableChangeOrders.map((co: any) => (
                              <SelectItem key={co.id} value={String(co.id)} className="text-right text-xs">
                                {co.orderNumber} — {co.title} ({Number(co.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })} ر.س)
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                )}

                {/* 2. فرصة التبرع (إذا كان المسار هو فرصة التبرع) */}
                {activeCategory === "donation_opportunity" && (
                  <div className="space-y-4 text-right pb-4 border-b border-border/40 animate-in slide-in-from-top-2 duration-200">
                    <div className="space-y-2">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المشروع المرتبط (فرصة التبرع) *</Label>
                      <Select
                        value={formData.donationOpportunityId.toString()}
                        onValueChange={(value) => {
                          const oppId = parseInt(value);
                          const selectedOpp = activeDonationOpportunities?.find((o: any) => o.id === oppId);
                          const parsedAmount = selectedOpp ? parseFloat(selectedOpp.targetAmount) : 0;
                          setFormData({ 
                            ...formData, 
                            donationOpportunityId: oppId,
                            mosqueRequestId: selectedOpp ? (selectedOpp.requestId ?? 0) : 0,
                            projectId: 0,
                            contractId: 0,
                            amount: parsedAmount || formData.amount,
                            customProjectName: selectedOpp ? selectedOpp.title : formData.customProjectName
                          });
                          setSelectedReportId(null);
                        }}
                      >
                        <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full text-xs sm:text-sm" dir="rtl">
                          <SelectValue placeholder="اختر فرصة التبرع للربط بها" />
                        </SelectTrigger>
                        <SelectContent dir="rtl">
                          {activeDonationOpportunities?.map((opp: any) => (
                            <SelectItem key={opp.id} value={opp.id.toString()} className="text-right">
                              {opp.title} - {opp.requestNumber}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* طريقة الدفع للمشروع المرتبط / فرصة التبرع */}
                    <div className="space-y-2">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">طريقة الدفع للمستفيد *</Label>
                      <Select
                        value={requestType === "sadad_invoice" ? "sadad_invoice" : "supplier_one_time"}
                        onValueChange={(val) => handleRequestTypeChange(val)}
                      >
                        <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                          <SelectValue placeholder="اختر طريقة الدفع" />
                        </SelectTrigger>
                        <SelectContent dir="rtl">
                          <SelectItem value="supplier_one_time" className="text-right">سداد مورد لمرة واحدة بفاتورة</SelectItem>
                          <SelectItem value="sadad_invoice" className="text-right">فواتير نظام سداد</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {!isFundProjectSurplus && <div className="border-b border-border/40 pb-4 mb-4">
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المشروع الرئيسي *</Label>
                    <Select
                      value={formData.mainProjectName || ""}
                      onValueChange={(value) => setFormData({ ...formData, mainProjectName: value })}
                    >
                      <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                        <SelectValue placeholder="اختر اسم المشروع الرئيسي" />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        {mainProjectsData?.values?.map((val: any) => (
                          <SelectItem key={val.id} value={val.valueAr} className="text-right">
                            {val.valueAr}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>}

                {/* حقل التمويل / الدعم يظهر ديناميكياً تحت نوع طلب الصرف */}
                {!isFundProjectSurplus && (requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses") && (
                  <div className="space-y-2 text-right animate-in fade-in duration-200">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التمويل / الدعم *</Label>
                    <Select
                      value={formData.fundingSupport || ""}
                      onValueChange={(value) => setFormData({ ...formData, fundingSupport: value })}
                    >
                      <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                        <SelectValue placeholder="اختر التمويل / الدعم" />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        {fundingSupportData?.values?.map((val: any) => (
                          <SelectItem key={val.id} value={val.valueAr} className="text-right">
                            {val.valueAr}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {!isCustom && (
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المشروع *</Label>
                    <ProjectSearchSelect
                      projects={activeProjects}
                      value={formData.projectId > 0 ? formData.projectId.toString() : ""}
                      onValueChange={(value) => {
                        setFormData({ ...formData, projectId: parseInt(value) || 0, contractId: 0, fundingSourceName: "" });
                        setSelectedReportId(null);
                        setIsAdvanceSelected(false);
                        setIsFinalClosingSelected(false);
                      }}
                      placeholder="ابحث واختر المشروع لتحديد تقرير الإنجاز أو المستخلص..."
                    />
                  </div>
                )}



                {isCustom && (
                  <div className="space-y-4 animate-slide-up text-right">
                    {requestType === "custom_standard" && (
                      <>
                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان طلب الصرف *</Label>
                          <Input
                            value={formData.title}
                            onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                            placeholder="أدخل عنوان طلب الصرف المالي"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">الوصف وتفاصيل الأعمال *</Label>
                          <Textarea
                            value={formData.description}
                            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                            placeholder="أدخل وصفاً تفصيلياً للأعمال والمنجزات المصاحبة لطلب الصرف..."
                            rows={4}
                            required
                            className="text-right border-border focus:ring-primary rounded-xl text-xs leading-relaxed bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التاريخ الميلادي *</Label>
                          <Input
                            type="date"
                            value={formData.dateMiladi}
                            onChange={(e) => setFormData({ ...formData, dateMiladi: e.target.value })}
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>
                      </>
                    )}

                    {(requestType === "supplier_one_time" || requestType === "misc_expenses") && (
                      <>
                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المشروع المخصص *</Label>
                          <Input
                            value={formData.customProjectName}
                            onChange={(e) => setFormData({ ...formData, customProjectName: e.target.value })}
                            placeholder="أدخل اسم المشروع المخصص"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان المشروع *</Label>
                          <Select
                            value={formData.projectCity}
                            onValueChange={(value) => setFormData({ ...formData, projectCity: value, customCity: value === "other" ? "" : value })}
                          >
                            <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                              <SelectValue placeholder="اختر عنوان المشروع (المدينة)" />
                            </SelectTrigger>
                            <SelectContent dir="rtl">
                              {citiesData?.values?.map((city: any) => (
                                <SelectItem key={city.id} value={city.valueAr} className="text-right">
                                  {city.valueAr}
                                </SelectItem>
                              ))}
                              <SelectItem value="other" className="text-right text-primary font-bold">أخرى (إدخال يدوي)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {formData.projectCity === "other" && (
                          <div className="space-y-2 text-right animate-in slide-in-from-top-2 duration-200">
                            <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان المشروع (كتابة يدوي) *</Label>
                            <Input
                              value={formData.customCity}
                              onChange={(e) => setFormData({ ...formData, customCity: e.target.value })}
                              placeholder="أدخل اسم المدينة"
                              required
                              className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                            />
                          </div>
                        )}

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">وصف الأعمال المطلوبة *</Label>
                          <Textarea
                            value={formData.requiredWorksDesc}
                            onChange={(e) => setFormData({ ...formData, requiredWorksDesc: e.target.value })}
                            placeholder="أدخل وصف الأعمال المطلوبة"
                            rows={3}
                            required
                            className="text-right border-border focus:ring-primary rounded-xl text-xs leading-relaxed bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المستفيد *</Label>
                          <Input
                            list="suppliers-list"
                            value={formData.beneficiaryName}
                            onChange={(e) => handleBeneficiaryNameChange(e.target.value)}
                            placeholder="أدخل اسم المستفيد"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                          <datalist id="suppliers-list">
                            {allSuppliers?.map((s: any) => (
                              <option key={s.id} value={s.name} />
                            ))}
                          </datalist>
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم الحساب البنكي *</Label>
                          <Input
                            value={formData.bankAccountName}
                            onChange={(e) => setFormData({ ...formData, bankAccountName: e.target.value })}
                            placeholder="أدخل اسم الحساب البنكي"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم البنك *</Label>
                          <Input
                            value={formData.bankName}
                            onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                            placeholder="أدخل اسم البنك"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رقم الآيبان IBAN *</Label>
                          <Input
                            value={formData.iban}
                            onChange={(e) => setFormData({ ...formData, iban: e.target.value.toUpperCase() })}
                            placeholder="SA0000000000000000000000"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background font-mono"
                            dir="ltr"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التاريخ الميلادي *</Label>
                          <Input
                            type="date"
                            value={formData.dateMiladi}
                            onChange={(e) => setFormData({ ...formData, dateMiladi: e.target.value })}
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        {isTamamLinked ? (
                          <>
                            <div className="space-y-2 text-right">
                              <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">قيمة المشروع الفعلية *</Label>
                              <Input
                                type="number"
                                value={formData.actualProjectValue || ""}
                                onChange={(e) => setFormData({ ...formData, actualProjectValue: parseFloat(e.target.value) || 0 })}
                                placeholder="0.00"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                              />
                            </div>

                            <div className="space-y-2 text-right">
                              <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">قيمة الأجور الإدارية *</Label>
                              <Input
                                type="number"
                                value={formData.adminFees || ""}
                                onChange={(e) => setFormData({ ...formData, adminFees: parseFloat(e.target.value) || 0 })}
                                placeholder="0.00"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                              />
                            </div>

                            <div className="space-y-2 text-right">
                              <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المبالغ التي صرفت *</Label>
                              <Input
                                type="number"
                                value={formData.amountsSpent || ""}
                                onChange={(e) => setFormData({ ...formData, amountsSpent: parseFloat(e.target.value) || 0 })}
                                placeholder="0.00"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                              />
                            </div>

                            <div className="space-y-2 text-right">
                              <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المبلغ المطلوب صرفه *</Label>
                              <Input
                                type="number"
                                value={formData.amount || ""}
                                onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
                                placeholder="0.00"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background font-bold text-primary"
                              />
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="space-y-2 text-right">
                              <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المبلغ *</Label>
                              <Input
                                type="number"
                                value={formData.amount || ""}
                                onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
                                placeholder="0.00"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                              />
                            </div>

                            <div className="space-y-2 text-right">
                              <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">الأجور الإدارية *</Label>
                              <Input
                                type="number"
                                value={formData.adminFees || ""}
                                onChange={(e) => setFormData({ ...formData, adminFees: parseFloat(e.target.value) || 0 })}
                                placeholder="0.00"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                              />
                            </div>
                          </>
                        )}
                      </>
                    )}

                    {requestType === "sadad_invoice" && (
                      <>
                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المشروع المخصص *</Label>
                          <Input
                            value={formData.customProjectName}
                            onChange={(e) => setFormData({ ...formData, customProjectName: e.target.value })}
                            placeholder="أدخل اسم المشروع المخصص"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان المشروع *</Label>
                          <Select
                            value={formData.projectCity}
                            onValueChange={(value) => setFormData({ ...formData, projectCity: value, customCity: value === "other" ? "" : value })}
                          >
                            <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                              <SelectValue placeholder="اختر عنوان المشروع (المدينة)" />
                            </SelectTrigger>
                            <SelectContent dir="rtl">
                              {citiesData?.values?.map((city: any) => (
                                <SelectItem key={city.id} value={city.valueAr} className="text-right">
                                  {city.valueAr}
                                </SelectItem>
                              ))}
                              <SelectItem value="other" className="text-right text-primary font-bold">أخرى (إدخال يدوي)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {formData.projectCity === "other" && (
                          <div className="space-y-2 text-right animate-in slide-in-from-top-2 duration-200">
                            <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان المشروع (كتابة يدوي) *</Label>
                            <Input
                              value={formData.customCity}
                              onChange={(e) => setFormData({ ...formData, customCity: e.target.value })}
                              placeholder="أدخل اسم المدينة"
                              required
                              className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                            />
                          </div>
                        )}

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">وصف الأعمال المطلوبة *</Label>
                          <Textarea
                            value={formData.requiredWorksDesc}
                            onChange={(e) => setFormData({ ...formData, requiredWorksDesc: e.target.value })}
                            placeholder="أدخل وصف الأعمال المطلوبة"
                            rows={3}
                            required
                            className="text-right border-border focus:ring-primary rounded-xl text-xs leading-relaxed bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اختر المفوتر (للتعبئة التلقائية)</Label>
                          <Select
                            value={formData.billerCode || ""}
                            onValueChange={handleBillerSelect}
                          >
                            <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                              <SelectValue placeholder="اختر المفوتر للتعبئة التلقائية" />
                            </SelectTrigger>
                            <SelectContent dir="rtl" className="max-h-64">
                              {sadadBillersData?.values?.map((val: any) => (
                                <SelectItem key={val.id} value={val.value} className="text-right cursor-pointer py-2.5">
                                  <div className="flex items-center justify-between w-full gap-4 text-xs font-bold">
                                    <span className="text-slate-800 dark:text-slate-200">{val.valueAr}</span>
                                    <span className="text-[10px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded shrink-0">{val.value}</span>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رمز المفوتر *</Label>
                          <Input
                            value={formData.billerCode}
                            onChange={(e) => handleBillerCodeChange(e.target.value)}
                            placeholder="أدخل رمز المفوتر"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المفوتر *</Label>
                          <Input
                            value={formData.billerName}
                            onChange={(e) => setFormData({ ...formData, billerName: e.target.value })}
                            placeholder="أدخل اسم المفوتر"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رقم سداد *</Label>
                          <Input
                            value={formData.sadadNumber}
                            onChange={(e) => setFormData({ ...formData, sadadNumber: e.target.value })}
                            placeholder="أدخل رقم سداد"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التاريخ الميلادي *</Label>
                          <Input
                            type="date"
                            value={formData.dateMiladi}
                            onChange={(e) => setFormData({ ...formData, dateMiladi: e.target.value })}
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المبلغ *</Label>
                          <Input
                            type="number"
                            value={formData.amount || ""}
                            onChange={(e) => setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 })}
                            placeholder="0.00"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>

                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">الأجور الإدارية *</Label>
                          <Input
                            type="number"
                            value={formData.adminFees || ""}
                            onChange={(e) => setFormData({ ...formData, adminFees: parseFloat(e.target.value) || 0 })}
                            placeholder="0.00"
                            required
                            className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background"
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {formData.projectId > 0 && !isFundProjectSurplus && (
                  <div className="space-y-4 text-right animate-slide-up">
                    {/* اختيار تقرير الإنجاز المعتمد أو المستخلص أو الدفعة المقدمة */}
                    <div className="space-y-2 text-right">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                        ابحث واختر تقرير الإنجاز أو المستخلص المعتمد مباشرة:
                      </Label>
                      <ProgressReportSearchSelect
                        reports={combinedReportsList}
                        value={isAdvanceSelected ? "advance" : isFinalClosingSelected ? "final_closing" : (selectedReportId?.toString() || "")}
                        onValueChange={(value) => {
                          if (value === "advance") {
                            setIsAdvanceSelected(true);
                            setIsFinalClosingSelected(false);
                            setSelectedReportId(null);
                            toast.success("تم اختيار الدفعة المقدمة (غير بحاجة لعمل تقرير إنجاز)");
                          } else if (value === "final_closing") {
                            setIsFinalClosingSelected(true);
                            setIsAdvanceSelected(false);
                            setSelectedReportId(null);
                            toast.success("تم اختيار الدفعة الختامية (غير بحاجة لعمل تقرير إنجاز)");
                          } else {
                            setIsAdvanceSelected(false);
                            setIsFinalClosingSelected(false);
                            const val = value ? parseInt(value) : null;
                            setSelectedReportId(val);
                          }
                        }}
                        placeholder="ابحث واختر تقرير الإنجاز أو المستخلص أو الدفعة الختامية..."
                        isReportDisabled={(r: any) => {
                          if (r.isAdvance || r.id === "advance") {
                            return advancePayment ? isPaymentDisbursed(advancePayment) : false;
                          }
                          if (r.isFinalClosing || r.id === "final_closing") {
                            if (isFinalClosingDisbursed) return true;
                            return !isProjectWorkCompletedForFinalPayment;
                          }
                          return isReportLinked(r);
                        }}
                        getReportDisabledReason={(r: any) => {
                          if (r.isAdvance || r.id === "advance") {
                            return (advancePayment && isPaymentDisbursed(advancePayment))
                              ? "تم إنشاء طلب صرف سابق لهذه الدفعة"
                              : null;
                          }
                          if (r.isFinalClosing || r.id === "final_closing") {
                            if (isFinalClosingDisbursed) {
                              return "تم إنشاء طلب صرف سابق للدفعة الختامية";
                            }
                            if (!isProjectWorkCompletedForFinalPayment) {
                              return "لا يمكن تحديد أو صرف الدفعة الختامية إلا بعد صرف كافة دفعات أعمال المشروع";
                            }
                            return null;
                          }
                          return isReportLinked(r) ? "تم إنشاء طلب صرف له سابقاً" : null;
                        }}
                      />
                    </div>

                    {isFinalClosingSelected && (
                      <div className="space-y-4 animate-slide-up text-right">
                        <div className="p-3.5 sm:p-5 rounded-xl border border-amber-300/80 bg-amber-50/40 dark:bg-amber-950/20 text-right space-y-4 shadow-xs">
                          <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-center justify-between border-b border-amber-200/50 pb-3">
                            <div className="flex items-center gap-2 justify-start min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-600 shrink-0">
                                <Coins className="w-4.5 h-4.5" />
                              </div>
                              <div className="text-right min-w-0">
                                <span className="text-[10px] text-muted-foreground block font-bold">
                                  الدفعة الختامية المعتمدة للمشروع (من دون تقرير إنجاز)
                                </span>
                                <h4 className="text-sm font-bold text-amber-950 dark:text-amber-200 mt-0.5 break-words">
                                  🏆 {finalClosingPayment?.description || "الدفعة الختامية"}
                                </h4>
                              </div>
                            </div>
                            <Badge variant="outline" className="bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30 text-xs font-bold whitespace-normal text-right h-auto py-1 self-start sm:self-center">
                              تصرف عند استلام وإغلاق المشروع (100%)
                            </Badge>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 text-right">
                            <div className="bg-background/80 p-3 rounded-lg border border-amber-100 shadow-xs">
                              <span className="text-[10px] text-muted-foreground block font-semibold">قيمة الدفعة</span>
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1 block">
                                {finalClosingPayment?.amount ? `${parseFloat(String(finalClosingPayment.amount)).toLocaleString()} ر.س` : "حسب العقد"}
                              </span>
                            </div>
                            <div className="bg-background/80 p-3 rounded-lg border border-amber-100 shadow-xs">
                              <span className="text-[10px] text-muted-foreground block font-semibold">نسبة إنجاز المشروع</span>
                              <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                                100% (أعمال مكتملة)
                              </span>
                            </div>
                            <div className="bg-background/80 p-3 rounded-lg border border-amber-100 shadow-xs">
                              <span className="text-[10px] text-muted-foreground block font-semibold">حالة الاستحقاق</span>
                              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-1 block">
                                ✓ كافة دفعات أعمال المشروع مسددة
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedReport && isReportLinked(selectedReport) && !isAdvanceSelected && !isFinalClosingSelected && (
                      <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-900 dark:bg-red-950/20 dark:border-red-900 dark:text-red-200 text-right space-y-2 mt-4">
                        <div className="flex items-center gap-2 text-red-600 font-bold">
                          <AlertCircle className="w-5 h-5" />
                          <span>تنبيه: تم تقديم طلب صرف لهذا التقرير أو المستخلص مسبقاً</span>
                        </div>
                        <p className="text-xs">لقد تم إنشاء طلب صرف مرتبط بتقرير الإنجاز أو المستخلص هذا بالفعل. يرجى اختيار تقرير أو مستخلص آخر لم يصرف له بعد.</p>
                      </div>
                    )}

                    {selectedReport && !isReportLinked(selectedReport) && !isAdvanceSelected && !isFinalClosingSelected && (
                      <div className="space-y-4 animate-slide-up text-right">
                        {/* Premium Linked Report Stats Card */}
                        <div className="p-3.5 sm:p-5 rounded-xl border border-emerald-100 bg-emerald-50/10 dark:bg-emerald-950/5 text-right space-y-4 shadow-inner">
                          <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-center justify-between border-b border-emerald-100/30 dark:border-emerald-900/20 pb-3">
                            <div className="flex items-center gap-2 justify-start min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600 shrink-0">
                                <FileText className="w-4.5 h-4.5" />
                              </div>
                              <div className="text-right min-w-0">
                                <span className="text-[10px] text-muted-foreground block font-bold">
                                  {isInvoiceReport(selectedReport) ? "المستخلص المالي المرتبط بالطلب" : "تقرير الإنجاز المرتبط بالطلب"}
                                </span>
                                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-0.5 break-words">
                                  {selectedReport.reportNumber} — {selectedReport.title}
                                </h4>
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="text-emerald-700 border-emerald-300 bg-background hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-900 dark:hover:bg-emerald-950/20 font-bold h-10 sm:h-9 text-xs px-3 rounded-lg shrink-0 shadow-sm animate-in zoom-in duration-150 w-full sm:w-auto"
                              onClick={handleNavigateToPrint}
                            >
                              <Eye className="ml-1.5 h-3.5 w-3.5" />
                              مراجعة وتدقيق {isInvoiceReport(selectedReport) ? "المستخلص المعتمد" : "التقرير المعتمد"}
                            </Button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 text-right">
                            <div className="bg-background/80 p-3 rounded-lg border border-emerald-100/60 dark:border-emerald-900/10 shadow-sm">
                              <span className="text-[10px] text-muted-foreground block font-semibold">
                                {isInvoiceReport(selectedReport) ? "تاريخ المستخلص" : "تاريخ التقرير"}
                              </span>
                              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 mt-1 block">
                                {new Date(selectedReport.reportDate).toLocaleDateString("ar-SA")}
                              </span>
                            </div>
                            <div className="bg-background/80 p-3 rounded-lg border border-emerald-100/60 dark:border-emerald-900/10 shadow-sm">
                              <span className="text-[10px] text-muted-foreground block font-semibold">الإنجاز الفعلي بالتقرير</span>
                              <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                                {selectedReport.actualProgress}%
                              </span>
                            </div>
                            <div className="bg-background/80 p-3 rounded-lg border border-emerald-100/60 dark:border-emerald-900/10 shadow-sm">
                              <span className="text-[10px] text-muted-foreground block font-semibold">الانحراف المجدول</span>
                              <span className={`text-xs font-black mt-1 block ${
                                ((selectedReport.actualProgress || 0) - (selectedReport.plannedProgress || 0)) >= 0 
                                  ? 'text-emerald-600 dark:text-emerald-400' 
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}>
                                {((selectedReport.actualProgress || 0) - (selectedReport.plannedProgress || 0))}%
                              </span>
                            </div>
                          </div>

                          {selectedReport.recommendations && (
                            <div className="p-3 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 rounded-lg text-right shadow-xs">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 mb-1">
                                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                <span>توصية إدارة المشاريع المعتمدة:</span>
                              </div>
                              <p className="text-xs text-foreground/90 leading-relaxed whitespace-pre-wrap">
                                {selectedReport.recommendations}
                              </p>
                            </div>
                          )}

                          {isMilestoneLinkedReport && expectedProgressAmount > 0 && (
                            <div className="p-3.5 bg-emerald-100/70 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-lg text-right shadow-xs space-y-1">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                <span className="text-xs font-bold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5">
                                  <Badge className="bg-emerald-600 text-white font-bold text-[10px] py-0 px-1.5">مستخلص إنجاز</Badge>
                                  <span>المبلغ المستحق تلقائياً ({selectedReport.actualProgress}% من قيمة العقد):</span>
                                </span>
                                <span className="text-sm font-black text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                                  {expectedProgressAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                                </span>
                              </div>
                              <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                                تم احتساب هذا المبلغ تلقائياً بناءً على نسبة الإنجاز المعتمدة ({selectedReport.actualProgress}%) مقارنة بالقيمة الإجمالية للعقد ({effContractAmount.toLocaleString()} ر.س).
                              </p>
                            </div>
                          )}

                          <div className="p-3 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/40 rounded-lg flex items-start gap-2.5 shadow-sm">
                            <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                            <div className="space-y-0.5">
                              <p className="text-[10px] font-bold text-amber-800 dark:text-amber-400">ملاحظة تنظيمية هامة</p>
                              <p className="text-[10px] leading-relaxed text-amber-700/80 dark:text-slate-300/80 font-medium">
                                يجب تدقيق ومطابقة المبالغ المطروحة بالخطوة التالية مع المنجزات الفعلية لضمان توافق دفعات العقد مع واقع العمل.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* إضافة روابط لطلب الصرف */}
                <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800/40 mt-4 space-y-4 text-right">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 justify-start">
                      <Checkbox 
                        id="add-external-link" 
                        checked={showAttachmentFields}
                        onCheckedChange={(checked) => {
                          const enabled = !!checked;
                          setShowAttachmentFields(enabled);
                          if (!enabled) {
                            setExternalLinks([createEmptyExternalLink()]);
                            setFormData(prev => ({ ...prev, linkName: "", linkUrl: "" }));
                          } else if (externalLinks.length === 0) {
                            setExternalLinks([createEmptyExternalLink()]);
                          }
                        }}
                      />
                      <Label htmlFor="add-external-link" className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5 text-primary" />
                        إضافة روابط لطلب الصرف
                      </Label>
                      {showAttachmentFields && externalLinks.filter(l => l.url.trim()).length > 0 && (
                        <Badge variant="secondary" className="text-[11px] font-semibold">
                          {externalLinks.filter(l => l.url.trim()).length} {externalLinks.filter(l => l.url.trim()).length === 1 ? "رابط" : "روابط"}
                        </Badge>
                      )}
                    </div>

                    {showAttachmentFields && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setExternalLinks(prev => [...prev, createEmptyExternalLink()])}
                        className="h-8 gap-1.5 rounded-lg text-xs font-bold border-primary/30 text-primary hover:bg-primary/5"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة رابط آخر
                      </Button>
                    )}
                  </div>

                  {showAttachmentFields && (
                    <div className="space-y-3 pt-3 border-t border-slate-200/60 dark:border-slate-800/50">
                      {externalLinks.map((entry, idx) => (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-slate-200/70 dark:border-slate-800 bg-background/70 p-3 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-muted-foreground">
                              الرابط {idx + 1}
                            </span>
                            {externalLinks.length > 1 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setExternalLinks(prev => prev.filter(item => item.id !== entry.id))}
                                aria-label={`حذف الرابط ${idx + 1}`}
                                className="h-7 px-2 gap-1 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 rounded-lg"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                حذف
                              </Button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="space-y-1.5 text-right">
                              <Label htmlFor={`external-link-name-${idx}`} className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                                اسم الرابط (اختياري)
                              </Label>
                              <Input
                                id={`external-link-name-${idx}`}
                                placeholder="مثال: عرض سعر شركة الأعمال"
                                value={entry.name}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setExternalLinks(prev => prev.map(item => item.id === entry.id ? { ...item, name: val } : item));
                                }}
                                className="border-border rounded-xl h-10 text-right bg-background"
                              />
                            </div>

                            <div className="space-y-1.5 text-right">
                              <Label htmlFor={`external-link-url-${idx}`} className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                                الرابط
                              </Label>
                              <Input
                                id={`external-link-url-${idx}`}
                                placeholder="https://example.com/quotation"
                                value={entry.url}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setExternalLinks(prev => prev.map(item => item.id === entry.id ? { ...item, url: val } : item));
                                }}
                                className="border-border rounded-xl h-10 text-left bg-background"
                                dir="ltr"
                              />
                            </div>
                          </div>
                        </div>
                      ))}

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setExternalLinks(prev => [...prev, createEmptyExternalLink()])}
                        className="w-full h-9 gap-1.5 rounded-xl border-dashed border-primary/40 text-xs font-bold text-primary hover:bg-primary/5"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة رابط إضافي
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
              <CardFooter className="border-t border-border/40 p-4 sm:px-6 sm:py-4 flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-between items-stretch sm:items-center gap-2.5">
                {isFundSurplusExceeded && (
                  <div className="mb-1 flex basis-full items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-right text-xs font-semibold text-red-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span>لا يمكن المتابعة: المبلغ مع الأجور الإدارية ({fundSurplusCharge.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال) أكبر من {fundBalanceLabel} ({selectedFundSurplus.toLocaleString("en-US", { minimumFractionDigits: 2 })} ريال).</span>
                  </div>
                )}
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  className="font-bold px-5 h-11 rounded-xl flex items-center justify-center gap-2 w-full sm:w-auto"
                >
                  <ArrowRight className="h-4 w-4" />
                  <span>السابق</span>
                </Button>
                <Button
                  onClick={handleStep2Next}
                  disabled={isStep2NextDisabled()}
                  className="gradient-primary text-white font-bold px-6 h-11 rounded-xl shadow-sm flex items-center justify-center gap-2 w-full sm:w-auto"
                >
                  <span>التالي</span>
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </CardFooter>
            </Card>
          </div>
        ) : (
          /* الخطوة الثالثة: البيانات المالية وتحديد مبالغ الموردين */
          <div className="space-y-6">
            {/* البيانات المالية الأساسية */}
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold">
                  <Coins className="h-4.5 w-4.5 text-primary shrink-0" />
                  الخطوة 3: المطابقة والبيانات المالية
                </CardTitle>
                <CardDescription className="text-right text-xs">راجع تفاصيل المبالغ المحددة وحدد الدفعة الفعلية ومطابقة الموردين</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 p-4 sm:p-6 text-right">


                {selectedReport && (
                  <div className="flex justify-start text-right pb-3 mb-2 border-b border-border/40">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-emerald-700 border-emerald-300 bg-background hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-900 dark:hover:bg-emerald-950/20 font-bold h-9 text-xs px-3 rounded-lg shadow-sm"
                      onClick={handleNavigateToPrint}
                    >
                      <Eye className="ml-1.5 h-3.5 w-3.5" />
                      مراجعة وتدقيق {isInvoiceReport(selectedReport) ? "المستخلص المعتمد" : "التقرير المعتمد"}
                    </Button>
                  </div>
                )}


                {!isCustom ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2 text-right">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التاريخ الميلادي *</Label>
                      <Input
                        type="date"
                        value={formData.dateMiladi}
                        readOnly
                        required
                        className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                      />
                    </div>
                    
                    <div className="space-y-2 text-right">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">نسبة الإنجاز الفعلية (%) *</Label>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        required
                        value={formData.completionPercentage}
                        readOnly
                        className="text-right border-border focus:ring-0 rounded-xl h-10 font-black text-primary bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التاريخ الميلادي *</Label>
                    <Input
                      type="date"
                      value={formData.dateMiladi}
                      readOnly
                      required
                      className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                    />
                  </div>
                )}

                <div className="space-y-2 text-right">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان طلب الصرف *</Label>
                  <Input
                    value={formData.title}
                    readOnly
                    placeholder="عنوان طلب الصرف المالي"
                    required
                    className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                  />
                </div>


                
                <div className="space-y-2 text-right">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                    {(requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses") 
                      ? "ملخص معلومات الدفعة *" 
                      : "وصف الأعمال والمنجزات الفعلية *"}
                  </Label>
                  <Textarea
                    value={formData.description}
                    readOnly
                    placeholder={(requestType === "supplier_one_time" || requestType === "sadad_invoice" || requestType === "misc_expenses")
                      ? "ملخص تفصيلي لمعلومات الدفعة..."
                      : (isInvoiceReport(selectedReport) ? "وصف تفصيلي للأعمال والمنجزات الفعلية المصاحبة للمستخلص المالي..." : "وصف تفصيلي للأعمال والمنجزات الفعلية المصاحبة لتقرير الإنجاز المالي...")}
                    rows={4}
                    required
                    className="text-right border-border focus:ring-0 rounded-xl text-xs leading-relaxed font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                  />
                </div>
              </CardContent>
            </Card>

            {/* الموردون المستحقون للصرف الفعلي */}
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <div className="text-right space-y-1">
                  <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold justify-start">
                    <Building2 className="h-4.5 w-4.5 text-primary shrink-0" />
                    الدفعة التي سوف تصرف (المستفيدين والمبالغ الفعلية)
                  </CardTitle>
                  <CardDescription className="text-right text-xs">حدد المبالغ الفعلية التي سوف تصرف وبيانات المستفيدين</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-4 sm:p-6">
                <div className="space-y-5 sm:space-y-6">
                  {suppliers.map((supplier, index) => (
                    <div key={supplier.id} className="p-3.5 sm:p-5 rounded-xl border border-border bg-slate-50/20 dark:bg-slate-900/10 relative space-y-4 text-right animate-slide-up hover:border-primary/30 transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-border/80 pb-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 justify-start">
                          <Building2 className="w-4 h-4 text-primary" />
                          <span>المستفيد #{index + 1} (توزيع مستحقات الدفعة)</span>
                        </div>
                        {/* مستفيد جديد Checkbox */}
                        {isCustom && requestType === "custom_standard" && (
                          <div 
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-all duration-200 select-none shadow-xs hover:shadow-sm ${
                              supplier.isNew 
                                ? "bg-primary/10 border-primary/30 dark:bg-primary/20 dark:border-primary/50 text-primary" 
                                : "bg-slate-100/80 hover:bg-slate-200/80 dark:bg-slate-800/40 dark:hover:bg-slate-800/80 border-slate-200/80 dark:border-slate-700/60 text-slate-700 dark:text-slate-300"
                            }`}
                          >
                            <Checkbox
                              id={`new-beneficiary-${supplier.id}`}
                              checked={supplier.isNew || false}
                              onCheckedChange={(checked) => {
                                setSuppliers(suppliers.map(s => s.id === supplier.id ? {
                                  ...s,
                                  isNew: !!checked,
                                  name: "",
                                  iban: "",
                                  bank: "",
                                } : s));
                              }}
                              className="h-4 w-4 border-slate-300 dark:border-slate-600 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                            />
                            <Label 
                              htmlFor={`new-beneficiary-${supplier.id}`} 
                              className="text-xs font-bold cursor-pointer text-current flex items-center gap-1"
                            >
                              مستفيد جديد
                            </Label>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                        {/* اسم المورد */}
                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                            {requestType === "sadad_invoice" ? "اسم المفوتر *" : (isCustom ? "الاسم *" : "الاسم")}
                          </Label>
                          {isCustom && requestType === "custom_standard" ? (
                            supplier.isNew ? (
                              <Input
                                value={supplier.name}
                                onChange={(e) => updateSupplier(supplier.id, "name", e.target.value)}
                                placeholder="أدخل اسم المستفيد الجديد"
                                required
                                className="text-right border-border focus:ring-primary rounded-xl h-10 bg-background"
                              />
                            ) : (
                              <Select
                                value={supplier.name}
                                onValueChange={(val) => handleSupplierSelect(supplier.id, val)}
                              >
                                <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-10 bg-background w-full" dir="rtl">
                                  <SelectValue placeholder="اختر المستفيد" />
                                </SelectTrigger>
                                <SelectContent dir="rtl">
                                  {allSuppliers?.map((s: any) => (
                                    <SelectItem key={s.id} value={s.name} className="text-right">
                                      {s.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )
                          ) : (
                            <Input
                              value={supplier.name}
                              readOnly
                              className="text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                            />
                          )}
                        </div>

                        {/* الأعمال */}
                        {!isCustom && (
                          <div className="space-y-2 text-right">
                            <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">بيان الأعمال / الدفعة *</Label>
                            <Input
                              value={supplier.work}
                              readOnly={!isCustom}
                              onChange={(e) => updateSupplier(supplier.id, "work", e.target.value)}
                              placeholder="مثال: توريد مواد بنائية"
                              className={`text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 ${
                                isCustom ? "bg-background" : "bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                              }`}
                            />
                          </div>
                        )}

                        {/* البنك */}
                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                            {requestType === "sadad_invoice" ? "رمز المفوتر *" : "اسم البنك *"}
                          </Label>
                          {isCustom && requestType === "custom_standard" && supplier.isNew ? (
                            <Input
                              value={supplier.bank}
                              onChange={(e) => updateSupplier(supplier.id, "bank", e.target.value)}
                              placeholder="مثال: مصرف الراجحي"
                              required
                              className="text-right border-border focus:ring-primary rounded-xl h-10 bg-background"
                            />
                          ) : (
                            <Input
                              value={supplier.bank}
                              readOnly={true}
                              placeholder={requestType === "sadad_invoice" ? "رمز المفوتر" : "مثال: البنك الأهلي"}
                              className="text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                            />
                          )}
                        </div>

                        {/* الآيبان */}
                        <div className="space-y-2 text-right sm:col-span-2 md:col-span-1">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">
                            {requestType === "sadad_invoice" ? "رقم سداد *" : (supplier.isNew ? "الايبان *" : "الايبان")}
                          </Label>
                          {isCustom && requestType === "custom_standard" && supplier.isNew ? (
                            <Input
                              value={supplier.iban}
                              onChange={(e) => updateSupplier(supplier.id, "iban", e.target.value.toUpperCase())}
                              placeholder="SA0000000000000000000000"
                              required
                              className="text-right border-border focus:ring-primary rounded-xl h-10 bg-background font-mono"
                              dir="ltr"
                            />
                          ) : (
                            <Input
                              value={supplier.iban}
                              readOnly={true}
                              placeholder={requestType === "sadad_invoice" ? "رقم سداد" : "SA0000000000000000000000"}
                              className="text-right border-border rounded-xl h-10 font-mono font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                              dir={requestType === "sadad_invoice" ? "rtl" : "ltr"}
                            />
                          )}
                        </div>

                        {/* المبلغ المتفق عليه للدفعة */}
                        {!isCustom && (
                          <div className="space-y-2 text-right">
                            <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300 block">المبلغ المتفق عليه للدفعة *</Label>
                            <Input
                              type="number"
                              value={supplier.agreedAmount !== undefined && supplier.agreedAmount !== 0 ? supplier.agreedAmount : (supplier.amount || "")}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                updateSupplier(supplier.id, "agreedAmount", val);
                              }}
                              placeholder="0.00"
                              className="text-right font-bold text-slate-900 dark:text-slate-100 border-border focus:ring-primary rounded-xl h-10 bg-background"
                            />
                          </div>
                        )}

                        {/* النسبة (%) */}
                        {!isCustom && (
                          <div className="space-y-2 text-right">
                            <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300 block">النسبة (%)</Label>
                            <Input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              value={contractAmount ? Number(((supplier.amount / contractAmount) * 100).toFixed(2)) : ""}
                              onChange={(e) => {
                                  const pct = parseFloat(e.target.value) || 0;
                                  const calculatedAmount = contractAmount ? (contractAmount * pct) / 100 : 0;
                                  updateSupplier(supplier.id, "amount", Number(calculatedAmount.toFixed(2)));
                              }}
                              placeholder="0"
                              className="text-right font-bold text-primary border-border focus:ring-primary rounded-xl h-10 bg-background"
                            />
                          </div>
                        )}

                        {/* المبلغ */}
                        <div className="space-y-2 text-right">
                          <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">المبلغ الفعلي (<SaudiRiyal className="w-3.5 h-3.5" />) *</Label>
                          <Input
                            type="number"
                            value={supplier.amount !== undefined && supplier.amount !== 0 ? supplier.amount : (supplier.agreedAmount || "")}
                            readOnly={isCustom && requestType !== "custom_standard"}
                            onChange={(e) => updateSupplier(supplier.id, "amount", parseFloat(e.target.value) || 0)}
                            placeholder="0.00"
                            required
                            className={`text-right font-black text-primary border-border focus:ring-primary rounded-xl h-10 ${
                              isCustom && requestType !== "custom_standard" 
                                ? "bg-slate-50/50 dark:bg-slate-900/30 cursor-default" 
                                : "bg-background"
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* ملخص الدفعة والتقرير - مدمج عمودياً كبطاقة عادية بآخر الصفحة لتماثل تقارير الإنجاز */}
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="text-base font-bold flex items-center gap-2 text-foreground">
                  <Coins className="w-4.5 h-4.5 text-primary shrink-0" />
                  ملخص الدفعة والتقرير المالي
                </CardTitle>
                <CardDescription>تفاصيل التدقيق والمجاميع المالية لطلب الصرف الحالي</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 space-y-5 sm:space-y-6 text-right">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 text-right">
                  <div className="space-y-1">
                    <span className="text-[10px] text-muted-foreground block font-bold">اسم المشروع</span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-snug break-words">
                      {isCustom ? "طلب صرف مخصص / عام" : (projectDetails?.name || "المشروع المحدد")}
                    </span>
                  </div>
                  {!isCustom && (
                    <div className="space-y-1">
                      <span className="text-[10px] text-muted-foreground block font-bold">
                        {isAdvanceSelected ? "نوع الدفعة التعاقدية" : isFinalClosingSelected ? "نوع الدفعة التعاقدية" : (isInvoiceReport(selectedReport) ? "رقم المستخلص المالي" : "رقم تقرير الإنجاز")}
                      </span>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 break-words">
                        {isAdvanceSelected 
                          ? "الدفعة الأولى: دفعة مقدمة (غير بحاجة لتقرير إنجاز)" 
                          : isFinalClosingSelected
                          ? "الدفعة الختامية: دفعة تسليم ختامية (غير بحاجة لتقرير إنجاز)"
                          : (selectedReport?.reportNumber || "لا يوجد")}
                      </span>
                    </div>
                  )}
                </div>

                <div className="p-3.5 sm:p-4 rounded-xl bg-primary/[0.03] border border-primary/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
                  <div className="space-y-1">
                    <span className="text-[10px] text-primary block font-black">إجمالي الدفعة الفعلية التي سوف تصرف</span>
                    <span className="text-xl sm:text-2xl font-black text-primary inline-flex items-center gap-1">
                      {totalAmount.toLocaleString()} <SaudiRiyal className="w-5 h-5 inline" />
                    </span>
                  </div>
                  
                  {formData.adminFees > 0 && (
                    <div className="text-xs text-right sm:text-left">
                      <span className="text-muted-foreground block text-[10px]">الأجور الإدارية</span>
                      <span className="font-bold text-foreground inline-flex items-center gap-1">{(formData.adminFees || 0).toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5" /></span>
                    </div>
                  )}

                  {!isCustom && contractDetails && (
                    <div className="text-xs text-right sm:text-left">
                      <span className="text-muted-foreground block text-[10px]">قيمة العقد الإجمالي</span>
                      <span className="font-bold text-foreground inline-flex items-center gap-1">{contractAmount.toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5" /></span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Navigation Actions */}
            <div className="flex flex-col sm:flex-row-reverse items-stretch sm:items-center justify-between border-t border-border/60 pt-4 gap-3">
              <Button
                onClick={handleSubmit}
                disabled={createMutation.isPending || createFundSurplusMutation.isPending || totalAmount <= 0 || (isFundProjectSurplus && totalAmount + formData.adminFees > selectedFundSurplus + 0.001) || (!isCustom && contractAmount > 0 && totalAmount > contractAmount)}
                className="gradient-primary text-white font-bold px-6 sm:px-8 h-11 rounded-xl shadow-sm text-xs sm:text-sm w-full sm:w-auto"
              >
                <Send className="ml-2 h-4 w-4" />
                إرسال طلب الصرف للاعتماد
              </Button>
              <Button
                variant="outline"
                onClick={() => setStep(2)}
                className="text-slate-700 border-border hover:bg-muted font-bold px-4 sm:px-6 h-11 text-xs rounded-xl w-full sm:w-auto"
              >
                <ArrowRight className="ml-2 h-4 w-4" />
                السابق
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* نافذة مراجعة تقرير الإنجاز */}
      <Dialog open={showReportReviewDialog} onOpenChange={setShowReportReviewDialog}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:p-6" dir="rtl">
          <DialogHeader className="text-right">
            <DialogTitle className="text-right text-emerald-800 font-bold">
              {isInvoiceReport(selectedReport) ? "مراجعة المستخلص المالي المعتمد" : "مراجعة تقرير الإنجاز المعتمد"}
            </DialogTitle>
            <DialogDescription className="text-right text-xs">
              {selectedReport?.reportNumber} - {selectedReport?.title}
            </DialogDescription>
          </DialogHeader>
          
          {selectedReport && (
            <div className="space-y-6 py-4 text-right">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">{isInvoiceReport(selectedReport) ? "تاريخ المستخلص" : "تاريخ التقرير"}</p>
                  <p className="text-sm font-semibold">{new Date(selectedReport.reportDate).toLocaleDateString("ar-SA")}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">{isInvoiceReport(selectedReport) ? "معد المستخلص" : "معد التقرير"}</p>
                  <p className="text-sm font-semibold">{selectedReport.createdByName}</p>
                </div>
              </div>
              
              <Separator />
              
              <div className="space-y-3">
                <h3 className="font-bold text-sm text-slate-800">نسب الإنجاز</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                  <div className="p-3 bg-muted rounded-lg text-center">
                    <p className="text-2xl font-bold">{selectedReport.overallProgress}%</p>
                    <p className="text-xs text-muted-foreground">الإجمالي</p>
                  </div>
                  <div className="p-3 bg-blue-50 rounded-lg text-center">
                    <p className="text-2xl font-bold text-blue-700">{selectedReport.plannedProgress}%</p>
                    <p className="text-xs text-blue-600">المخطط</p>
                  </div>
                  <div className="p-3 bg-green-50 rounded-lg text-center">
                    <p className="text-2xl font-bold text-green-700">{selectedReport.actualProgress}%</p>
                    <p className="text-xs text-green-600">الفعلي</p>
                  </div>
                </div>
              </div>
              
              <Separator />
              
              {!!selectedReport.workSummary && (
                <div className="space-y-1.5">
                  <h3 className="font-bold text-sm text-slate-800">الأعمال المنجزة</h3>
                  <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">
                    {cleanWorkSummary(selectedReport.workSummary as string)}
                  </p>
                </div>
              )}
              
              {!!selectedReport.challenges && (
                <div className="space-y-1.5">
                  <h3 className="font-bold text-sm text-slate-800">التحديات والمعوقات</h3>
                  <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">
                    {selectedReport.challenges as string}
                  </p>
                </div>
              )}

              {!!selectedReport.photos && (() => {
                try {
                  let photosArr = selectedReport.photos;
                  while (typeof photosArr === 'string') {
                    photosArr = JSON.parse(photosArr);
                  }
                  
                  if (Array.isArray(photosArr) && photosArr.length > 0) {
                    return (
                      <div className="space-y-3">
                        <Separator />
                        <h3 className="font-bold text-sm flex items-center gap-2">
                          <FileText className="w-4 h-4 text-emerald-600" />
                          {isInvoiceReport(selectedReport) ? "مرفقات المستخلص" : "مرفقات التقرير"}
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                          {photosArr.map((photo: string, index: number) => {
                            const isImage = photo.startsWith("data:image/") || photo.startsWith("http") && (photo.endsWith(".png") || photo.endsWith(".jpg") || photo.endsWith(".jpeg") || photo.endsWith(".webp"));
                            return (
                              <div key={index} className="border rounded-lg p-2 flex flex-col items-center justify-center bg-muted/20 relative group">
                                {isImage ? (
                                  <img src={photo} alt={`مرفق ${index + 1}`} className="w-full h-20 object-cover rounded-md mb-2" />
                                ) : (
                                  <div className="w-full h-20 flex items-center justify-center rounded-md bg-background border border-dashed mb-2 text-emerald-800 font-bold text-xs">
                                    مستند PDF
                                  </div>
                                )}
                                <a href={photo} download={`مرفق_${index + 1}`} className="text-[10px] text-emerald-700 font-semibold hover:underline">
                                  تحميل المرفق
                                </a>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }
                } catch (e) {
                  console.error(e);
                }
                return null;
              })()}
            </div>
          )}
          
          <DialogFooter className="text-right border-t pt-4">
            <Button variant="outline" onClick={() => setShowReportReviewDialog(false)} className="w-full sm:w-auto text-xs min-h-10 max-lg:min-h-11">
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>



      {/* Modal تنبيه وتأكيد عند كون طلب الصرف أقل من نسبة الإنجاز لتقرير المستخلص */}
      <Dialog open={showUnderProgressDialog} onOpenChange={setShowUnderProgressDialog}>
        <DialogContent className="dir-rtl text-right w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-4 sm:p-6 border border-amber-300 dark:border-amber-900/70 shadow-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" dir="rtl">
          {/* Header Title */}
          <div className="flex items-start gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800 pr-1 pl-8">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="space-y-1 text-right">
              <DialogTitle className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                تنبيه: طلب الصرف أقل من نسبة إنجاز المستخلص
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                نسبة أو مبلغ الصرف المطلوب إدخاله أقل من نسبة الإنجاز الفعلي المعتمدة في تقرير إنجاز المستخلص.
              </DialogDescription>
            </div>
          </div>

          <div className="space-y-4 py-4 text-xs text-right">
            {/* Comparison Card */}
            <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/40 space-y-2.5">
              <div className="flex justify-between items-center text-xs sm:text-sm font-semibold border-b border-amber-200/50 dark:border-amber-900/40 pb-2">
                <span className="text-slate-700 dark:text-slate-300">نسبة الإنجاز المعتمدة للمستخلص:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm sm:text-base">
                  {reportProgress}%
                </span>
              </div>

              {contractAmount > 0 && (
                <div className="flex justify-between items-center text-xs sm:text-sm">
                  <span className="text-slate-600 dark:text-slate-400">نسبة طلب الصرف الحالي من العقد:</span>
                  <span className="font-bold text-amber-700 dark:text-amber-400">
                    {disbPct}%
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center text-xs sm:text-sm">
                <span className="text-slate-600 dark:text-slate-400">مبلغ طلب الصرف الحالي:</span>
                <span className="font-bold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1">
                  {totalAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                </span>
              </div>

              {expectedProgressAmount > 0 && (
                <div className="flex justify-between items-center border-t border-amber-200/50 dark:border-amber-900/40 pt-2 font-bold text-xs sm:text-sm">
                  <span className="text-slate-700 dark:text-slate-300">المبلغ المقابل لنسبة الإنجاز:</span>
                  <span className="font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1">
                    {expectedProgressAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                  </span>
                </div>
              )}
            </div>

            <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl space-y-1 text-right">
              <p className="font-bold text-amber-950 dark:text-amber-300 text-xs flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>هل ترغب بالتأكيد والمتابعة؟</span>
              </p>
              <p className="text-[11px] text-amber-900 dark:text-amber-200/90 leading-relaxed font-normal">
                سيتم رفع طلب الصرف بالمبلغ المحدد على الرغم من كونه أقل من نسبة الإنجاز الموثقة في تقرير المستخلص.
              </p>
            </div>
          </div>

          <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowUnderProgressDialog(false)}
              className="w-full sm:w-auto text-xs font-semibold rounded-xl min-h-10 max-lg:min-h-11"
            >
              مراجعة وتعديل البيانات
            </Button>
            <Button
              type="button"
              onClick={() => {
                setShowUnderProgressDialog(false);
                setIsUnderProgressConfirmed(true);
                if (hasFunderPaymentDeficit && !disburseFromGeneralAccount) {
                  setShowSupporterDeficitDialog(true);
                  return;
                }
                executeDisbursementSubmit(disburseFromGeneralAccount);
              }}
              className="w-full sm:w-auto bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-sm min-h-10 max-lg:min-h-11"
            >
              نعم، تأكيد ومتابعة الصرف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal التحقق والتنبيه عند كون طلب الصرف أعلى من نسبة الإنجاز المعتمدة لتقرير المستخلص */}
      <Dialog open={showOverProgressDialog} onOpenChange={setShowOverProgressDialog}>
        <DialogContent className="dir-rtl text-right w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-4 sm:p-6 border border-amber-300 dark:border-amber-700 shadow-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" dir="rtl">
          {/* Header Title */}
          <div className="flex items-start gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800 pr-1 pl-8">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="space-y-1 text-right">
              <DialogTitle className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                تنبيه: المبلغ المراد صرفه أعلى من نسبة إنجاز المستخلص
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                مبلغ الصرف المطلوب إدخاله يتجاوز المبلغ المقابل لنسبة الإنجاز الفعلي المعتمدة في تقرير إنجاز المستخلص.
              </DialogDescription>
            </div>
          </div>

          <div className="space-y-4 py-4 text-xs text-right">
            {/* Comparison Card */}
            <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/40 space-y-2.5">
              <div className="flex justify-between items-center text-xs sm:text-sm font-semibold border-b border-amber-200/50 dark:border-amber-900/40 pb-2">
                <span className="text-slate-700 dark:text-slate-300">نسبة الإنجاز المعتمدة للمستخلص:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm sm:text-base">
                  {reportProgress}%
                </span>
              </div>

              {contractAmount > 0 && (
                <div className="flex justify-between items-center text-xs sm:text-sm">
                  <span className="text-slate-600 dark:text-slate-400">نسبة طلب الصرف الحالي من العقد:</span>
                  <span className="font-bold text-amber-700 dark:text-amber-400">
                    {disbPct}%
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center text-xs sm:text-sm">
                <span className="text-slate-600 dark:text-slate-400">مبلغ طلب الصرف المطلوب:</span>
                <span className="font-bold text-rose-700 dark:text-rose-400 text-sm sm:text-base inline-flex items-center gap-1">
                  {totalAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                </span>
              </div>

              {expectedProgressAmount > 0 && (
                <div className="flex justify-between items-center border-t border-amber-200/50 dark:border-amber-900/40 pt-2 font-bold text-xs sm:text-sm">
                  <span className="text-slate-700 dark:text-slate-300">المبلغ المقابل لنسبة الإنجاز المعتمدة:</span>
                  <span className="font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1">
                    {expectedProgressAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                  </span>
                </div>
              )}

              {expectedProgressAmount > 0 && totalAmount > expectedProgressAmount && (
                <div className="flex justify-between items-center border-t border-dashed border-amber-200/50 dark:border-amber-900/40 pt-2 font-bold text-xs">
                  <span className="text-amber-950 dark:text-amber-300">مبلغ الزيادة عن نسبة الإنجاز:</span>
                  <span className="font-bold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1">
                    {(totalAmount - expectedProgressAmount).toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3 h-3" />
                  </span>
                </div>
              )}
            </div>

            <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl space-y-1 text-right">
              <p className="font-bold text-amber-950 dark:text-amber-300 text-xs flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>هل ترغب بالتأكيد والمتابعة؟</span>
              </p>
              <p className="text-[11px] text-amber-900 dark:text-amber-200/90 leading-relaxed font-normal">
                المبلغ المراد صرفه أكبر من المبلغ المستحق بحسب نسبة الإنجاز المعتمدة. يمكنك التأكيد والمتابعة أو التراجع لتعديل المبلغ.
              </p>
            </div>
          </div>

          <DialogFooter className="flex flex-col-reverse sm:flex-row gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowOverProgressDialog(false)}
              className="w-full sm:w-auto text-xs font-semibold rounded-xl min-h-10 max-lg:min-h-11"
            >
              تراجع وتعديل المبلغ
            </Button>
            <Button
              type="button"
              onClick={() => {
                setShowOverProgressDialog(false);
                setIsOverProgressConfirmed(true);
                if (step === 2) {
                  if (hasFunderPaymentDeficit && !disburseFromGeneralAccount) {
                    setShowSupporterDeficitDialog(true);
                    return;
                  }
                  if (!isCustom) {
                    setSuppliers(prev => prev.map(s => {
                      if (s.agreedAmount > 0 && (!s.amount || s.amount === 0)) {
                        return { ...s, amount: s.agreedAmount };
                      }
                      return s;
                    }));
                  }
                  setStep(3);
                } else {
                  if (hasFunderPaymentDeficit && !disburseFromGeneralAccount) {
                    setShowSupporterDeficitDialog(true);
                    return;
                  }
                  executeDisbursementSubmit(disburseFromGeneralAccount);
                }
              }}
              className="w-full sm:w-auto bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-sm min-h-10 max-lg:min-h-11"
            >
              تأكيد ومتابعة الصرف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal التحقق والتنبيه الذكي عند عدم كفاية مدفوعات الداعم المقبوضة فعلياً */}
      <Dialog open={showSupporterDeficitDialog} onOpenChange={setShowSupporterDeficitDialog}>
        <DialogContent className="dir-rtl text-right w-[calc(100vw-1rem)] sm:w-[95vw] sm:max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl p-4 sm:p-6 border border-amber-200/80 dark:border-amber-900/60 shadow-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100" dir="rtl">
          {/* Header Title */}
          <div className="flex items-start gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800 pr-1 pl-8">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center shrink-0 mt-0.5">
              <AlertCircle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="space-y-1 text-right">
              <DialogTitle className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                المبلغ المراد صرفه غير متوافق مع مدفوعات الداعمين
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-medium">
                تبيّن من التدقيق المالي أن إجمالي المقبوض فعلياً من كل الداعمين أقل من المبلغ المطلوب صرفه حالياً.
              </DialogDescription>
            </div>
          </div>

          <div className="space-y-4 py-4 text-xs text-right">
            {/* Financial Breakdown Card */}
            <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-xl border border-amber-200/60 dark:border-amber-900/40 space-y-2.5">
              <div className="flex justify-between items-center text-xs sm:text-sm font-semibold border-b border-amber-200/50 dark:border-amber-900/40 pb-2">
                <span className="text-slate-700 dark:text-slate-300">المبلغ المراد صرفه:</span>
                <span className="font-bold text-blue-800 dark:text-blue-400 text-sm sm:text-base inline-flex items-center gap-1">
                  {currentDisbursementAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="flex justify-between items-center text-xs sm:text-sm">
                <span className="text-slate-600 dark:text-slate-400">إجمالي ما دفعه كل الداعمين (سندات القبض):</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  {totalSupporterPayments.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="flex justify-between items-center border-t border-amber-200/50 dark:border-amber-900/40 pt-2 font-bold text-xs sm:text-sm">
                <span className="text-amber-950 dark:text-amber-300">مبلغ العجز المطلوب تغطيته:</span>
                <span className="font-black text-rose-700 dark:text-rose-400 text-sm sm:text-base inline-flex items-center gap-1">
                  {funderDeficit.toLocaleString("ar-SA", { minimumFractionDigits: 2 })} <SaudiRiyal className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>

            {/* Amber Warning Box (مربع التنبيه الأصلي ذو الإطار البرتقالي) */}
            <div className="p-4 bg-amber-50/90 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/80 rounded-xl space-y-1.5 text-right shadow-xs">
              <p className="font-bold text-amber-950 dark:text-amber-300 text-xs flex flex-wrap items-center gap-1">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 inline" />
                <span>تنبيه مالي: المبلغ المراد صرفه ({currentDisbursementAmount.toLocaleString("ar-SA", { minimumFractionDigits: 2 })}</span>
                <SaudiRiyal className="w-3 h-3 inline" />
                <span>) أكبر من إجمالي ما دفعه كل الداعمين ({totalSupporterPayments.toLocaleString("ar-SA", { minimumFractionDigits: 2 })}</span>
                <SaudiRiyal className="w-3 h-3 inline" />
                <span>)</span>
              </p>
              <p className="text-[11px] text-amber-900 dark:text-amber-200/90 leading-relaxed font-normal pt-0.5 inline-flex flex-wrap items-center gap-1">
                <span>المبلغ المراد صرفه غير متوافق مع المدفوعات المتاحة من الداعمين لهذا المشروع (عجز بمقدار {funderDeficit.toLocaleString("ar-SA", { minimumFractionDigits: 2 })}</span>
                <SaudiRiyal className="w-3 h-3 inline" />
                <span>). عند الإرسال، يمكنك تغطية المتبقي والصرف من الحساب العام للجمعية أو التراجع عن الطلب.</span>
              </p>
            </div>
          </div>

          <DialogFooter className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row-reverse items-stretch sm:items-center justify-between gap-2.5">
            <Button
              type="button"
              onClick={() => {
                setDisburseFromGeneralAccount(true);
                setShowSupporterDeficitDialog(false);
                if (step === 2) {
                  setStep(3);
                } else {
                  executeDisbursementSubmit(true);
                }
              }}
              className="w-full sm:w-auto font-bold text-xs bg-amber-600 hover:bg-amber-700 text-white gap-2 min-h-10 max-lg:min-h-11 px-4 rounded-xl shadow-xs"
            >
              <Coins className="h-4 w-4" />
              الاستمرار والصرف من الحساب العام للجمعية
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowSupporterDeficitDialog(false)}
              className="w-full sm:w-auto text-xs font-semibold min-h-10 max-lg:min-h-11 rounded-xl border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              التراجع عن الطلب
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}

import { useState, useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowRight, Printer, PenTool, ShieldAlert, Check, Loader2, Link2, X, ExternalLink, Copy } from "lucide-react";
import { usePermission } from "@/hooks/usePermission";
import { useAuth } from "@/_core/hooks/useAuth";
import { useDocumentTitle } from "@/contexts/DocumentTitleContext";
import { numberToArabicText } from "@shared/tafqeet";
import { toast } from "sonner";
import { SaudiRiyal } from "@/components/SaudiRiyal";
import {
  DisbursementAttachedLinksList,
  extractDisbursementLinks,
} from "@/components/DisbursementLinksField";

function toHijriDate(date: Date): string {
  let formatted = "";
  try {
    formatted = new Intl.DateTimeFormat("ar-SA-u-ca-islamic", {
      day: "numeric",
      month: "numeric",
      year: "numeric"
    }).format(date);
  } catch (e) {
    const gregorianYear = date.getFullYear();
    const hijriYear = Math.floor((gregorianYear - 622) * (33 / 32));
    formatted = `${date.getDate()}/${date.getMonth() + 1}/${hijriYear}`;
  }
  
  // Remove any existing "هـ" or "ه" to avoid duplicates and ensure clean format
  formatted = formatted.replace(/هـ/g, "").replace(/ه/g, "").trim();
  // Remove any trailing direction marks or spaces
  formatted = formatted.replace(/[\s\u200e\u200f]+$/, "");
  return `${formatted} هـ`;
}

function formatGregorianDate(date: Date): string {
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()} م`;
}

export default function DisbursementRequestPrint() {
  const params = useParams<{ id: string }>();
  const requestId = parseInt(params.id || "0");
  const [, navigate] = useLocation();
  const hasApprovePermission = usePermission("disbursements.approve");
  const hasSignPermission = usePermission("disbursements.sign");
  const hasViewPermission = usePermission("disbursements.view");
  const hasChairmanPerm = usePermission("board_chairman");
  const hasChairmanViewPerm = usePermission("board_chairman_view");
  const hasLeadershipChairmanView = usePermission("board_leadership.board_chairman_view");
  const hasBoardChairmanView = usePermission("board.board_chairman_view");
  const { user: currentUser } = useAuth();
  const isChairmanRole = currentUser?.role === "board_chairman";
  const userPermissionsList = (currentUser as any)?.permissions || [];
  const hasChairmanInPerms = 
    isChairmanRole ||
    hasChairmanPerm || 
    hasChairmanViewPerm || 
    hasLeadershipChairmanView || 
    hasBoardChairmanView ||
    userPermissionsList.includes("board_chairman") || 
    userPermissionsList.includes("board_chairman_view") ||
    userPermissionsList.includes("board_leadership.board_chairman_view") ||
    userPermissionsList.includes("board.board_chairman_view");

  const hasRequestViewPermission = hasViewPermission || hasApprovePermission || hasSignPermission || hasChairmanInPerms;
  const { data: orgSettings } = trpc.organization.getSettings.useQuery();

  const [showExecutiveDirectorSignature, setShowExecutiveDirectorSignature] = useState<boolean>(true);
  const [showCreatorSignature, setShowCreatorSignature] = useState<boolean>(true);
  const [showLinksCard, setShowLinksCard] = useState<boolean>(false);

  const utils = trpc.useContext();
  const updateRequestSigVisibilityMutation = trpc.disbursements.updateRequestSignatureVisibility.useMutation({
    onSuccess: () => {
      utils.disbursements.getRequestById.invalidate({ id: requestId });
    },
  });

  const approveRequestMutation = trpc.disbursements.approveRequest.useMutation({
    onSuccess: async (data) => {
      toast.success(data?.message || "تم اعتماد طلب الصرف بنجاح");
      await refetchRequest();
      utils.disbursements.getRequestById.invalidate();
      utils.disbursements.invalidate();
    },
    onError: (err) => {
      toast.error(err.message || "حدث خطأ أثناء اعتماد طلب الصرف");
    },
  });

  // التحقق من أن المستخدم الحالي هو المدير التنفيذي ولديه توقيع رقمي
  const hasUserSignPerm = hasSignPermission || userPermissionsList.includes("disbursements.sign");
  const isExecutiveDirectorRole = 
    currentUser?.role === "general_manager" ||
    currentUser?.role === "executive_director" ||
    (currentUser as any)?.customRole?.nameAr === "المدير التنفيذي" ||
    currentUser?.name === "المدير التنفيذي" ||
    currentUser?.email === "ceo@manarah.org.sa";

  const currentUserShowSig = 
    (currentUser as any)?.showSignatureInDocuments === true || 
    (currentUser as any)?.showSignatureInDocuments === 1 || 
    (currentUser as any)?.showSignatureInDocuments === null || 
    (currentUser as any)?.showSignatureInDocuments === undefined || 
    String((currentUser as any)?.showSignatureInDocuments) === "true" ||
    String((currentUser as any)?.showSignatureInDocuments) === "1";

  const isExecutiveDirectorSigner = 
    hasUserSignPerm &&
    isExecutiveDirectorRole &&
    !!(currentUser as any)?.signatureUrl &&
    currentUserShowSig;

  const { data: request, isLoading, refetch: refetchRequest } = trpc.disbursements.getRequestById.useQuery(
    { id: parseInt(params.id || "0") },
    { enabled: !!params.id }
  );

  const isExceptionApproved = Boolean((request as any)?.isException);

  // الأولوية دائماً لـ Snapshot التوقيع المحفوظ في سجل طلب الصرف لضمان عدم تغيره عند تعديل الملف الشخصي لاحقاً
  const resolvedSignatureName = isExceptionApproved
    ? (((request as any)?.creatorSignatureName || (request as any)?.liveExceptionApproverName || (request as any)?.requestedBySignatureName || (request as any)?.requestedByName || "").replace(/\s*\(استثناء اعتماد\)/g, ""))
    : ((request as any)?.creatorSignatureName || (request as any)?.requestedBySignatureName || (request as any)?.requestedByName);

  const resolvedSignatureDepartment = isExceptionApproved
    ? (((request as any)?.creatorSignatureDepartment || (request as any)?.liveExceptionApproverDepartment || (request as any)?.requestedBySignatureDepartment || "مُعدّ الطلب").replace(/\s*\(استثناء اعتماد\)/g, ""))
    : ((request as any)?.creatorSignatureDepartment || (request as any)?.requestedBySignatureDepartment || "مُعدّ الطلب");

  const resolvedSignatureUrl = isExceptionApproved
    ? ((request as any)?.creatorSignatureUrl || (request as any)?.liveExceptionApproverSignatureUrl)
    : ((request as any)?.creatorSignatureUrl !== undefined && (request as any)?.creatorSignatureUrl !== null
        ? (request as any)?.creatorSignatureUrl
        : ((request as any)?.requestedByShowSignature === false ? null : (request as any)?.requestedBySignatureUrl));

  const executiveDirectorDepartment = 
    (request as any)?.executiveDirectorSignatureDepartment || 
    (hasUserSignPerm && isExecutiveDirectorRole ? (currentUser as any)?.signatureDepartment : null) || 
    "المدير التنفيذي";

  const executiveDirectorName = 
    (request as any)?.executiveDirectorSignatureName ||
    (request as any)?.executiveDirectorName || 
    (hasUserSignPerm && isExecutiveDirectorRole ? ((currentUser as any)?.signatureName || currentUser?.name) : null) || 
    orgSettings?.executiveDirectorName || 
    "م. عبدالهادي آل فائق";

  const executiveDirectorSignatureUrl = 
    (request as any)?.executiveDirectorSignatureUrl ||
    (isExecutiveDirectorSigner ? (currentUser as any)?.signatureUrl : null);

  // تحديث عنوان الصفحة بسلاسة عبر سياق عناوين المستندات
  useDocumentTitle(request?.requestNumber ? `طباعة طلب صرف رقم ${request.requestNumber}` : "طباعة طلب الصرف");

  useEffect(() => {
    if (request) {
      if ((request as any).showCreatorSignature !== undefined && (request as any).showCreatorSignature !== null) {
        setShowCreatorSignature(Boolean((request as any).showCreatorSignature));
      }
      if ((request as any).showExecutiveDirectorSignature !== undefined && (request as any).showExecutiveDirectorSignature !== null) {
        setShowExecutiveDirectorSignature(Boolean((request as any).showExecutiveDirectorSignature));
      }
    }
  }, [request?.showCreatorSignature, request?.showExecutiveDirectorSignature]);

  // جلب تقارير الإنجاز للمشروع المحدد
  const { data: progressReports } = trpc.progressReports.list.useQuery(
    { projectId: request?.projectId || undefined },
    { enabled: !!request?.projectId }
  );

  // البحث عن تقرير الإنجاز المرتبط بناءً على معرف الدفعة
  const associatedReport = progressReports?.find((r: any) => {
    if (!r.workSummary || !request) return false;
    const match = r.workSummary.match(/\[معرف الدفعة:\s*([^\]]+)\]/);
    if (match) {
      const pId = match[1].trim();
      return pId === request.contractPaymentId?.toString() || 
             pId === `cp-${request.contractPaymentId}` ||
             pId === request.paymentId?.toString() ||
             pId === `manual-${request.paymentId}`;
    }
    return false;
  });

  // تحليل تفاصيل الأعمال المجدولة والمنفذة
  const parsedWorks = (() => {
    const combined = associatedReport?.workSummary || "";
    if (!combined) return { scheduled: "", actual: "" };

    const schedMatch = combined.match(/الأعمال المجدولة للدفعة:\r?\n([\s\S]*?)(?:\r?\n\r?الأعمال المنفذة فعلياً:|\r?\n\r?\[معرف الدفعة:|$)/);
    const actualMatch = combined.match(/الأعمال المنفذة فعلياً:\r?\n([\s\S]*?)(?:\r?\n\r?\[معرف الدفعة:|$)/);

    const schedMatchNoNL = schedMatch ? null : combined.match(/الأعمال المجدولة للدفعة:\s*([\s\S]*?)(?:الأعمال المنفذة فعلياً:|\[معرف الدفعة:|$)/);
    const actualMatchNoNL = actualMatch ? null : combined.match(/الأعمال المنفذة فعلياً:\s*([\s\S]*?)(?:\[معرف الدفعة:|$)/);

    const scheduled = schedMatch 
      ? schedMatch[1].trim() 
      : (schedMatchNoNL 
          ? schedMatchNoNL[1].trim() 
          : combined.replace(/\[معرف الدفعة:\s*[^\]]+\]/g, "").trim());

    const actual = actualMatch 
      ? actualMatch[1].trim() 
      : (actualMatchNoNL 
          ? actualMatchNoNL[1].trim() 
          : "");

    return { scheduled, actual };
  })();

  const handlePrint = () => {
    const prevTitle = document.title;
    if (request?.requestNumber) {
      document.title = `طلب صرف رقم ${request.requestNumber}`;
    }
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 1000);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  if (!hasRequestViewPermission) {
    return (
      <div className="flex items-center justify-center min-h-screen text-red-500 font-bold" dir="rtl">
        عذراً، لا تملك صلاحية عرض تقرير طلب الصرف.
      </div>
    );
  }

  if (!request) {
    return (
      <div className="flex items-center justify-center min-h-screen" dir="rtl">
        <div className="text-center">
          <h2 className="text-xl font-bold mb-2">طلب الصرف غير موجود</h2>
          <Button onClick={() => {
            if (window.history.length > 1) {
              window.history.back();
            } else {
              navigate("/disbursements");
            }
          }}>
            العودة لطلبات الصرف
          </Button>
        </div>
      </div>
    );
  }

  const amount = parseFloat(request.amount?.toString() || "0");
  const project = request.project;
  const contract = request.contract;
  
  let customSupplier: any = null;
  let linkedRequestInfo: any = null;
  if (request?.attachmentsJson) {
    try {
      const attachments = typeof request.attachmentsJson === "string" ? JSON.parse(request.attachmentsJson) : request.attachmentsJson;
      if (Array.isArray(attachments)) {
        const infoAttachment = attachments.find((a: any) => a.name === "custom_supplier_info");
        if (infoAttachment && infoAttachment.url) {
          customSupplier = typeof infoAttachment.url === "string" ? JSON.parse(infoAttachment.url) : infoAttachment.url;
        }
        const linkedAttachment = attachments.find((a: any) => a.name === "linked_request_info");
        if (linkedAttachment && linkedAttachment.url) {
          linkedRequestInfo = typeof linkedAttachment.url === "string" ? JSON.parse(linkedAttachment.url) : linkedAttachment.url;
        }
      }
    } catch (e) {
      console.error("Error parsing supplier/linked print metadata:", e);
    }
  }

  // تجميع كافة الروابط والمرفقات الخارجية لعرضها في زر الروابط المرفقة
  const documentationLinks: { name: string; url: string; type?: string }[] = [];

  rawAttachments.forEach((a: any) => {
    if (a && a.name !== "custom_supplier_info" && a.name !== "linked_request_info" && a.name !== "general_account_coverage" && a.type !== "metadata") {
      const urlStr = (a.url || a.link || "").trim();
      const isExplicitLink = a.type === "link";
      if (urlStr && (isExplicitLink || urlStr.startsWith("http://") || urlStr.startsWith("https://") || urlStr.startsWith("/") || urlStr.includes("."))) {
        const fullUrl = /^(https?:\/\/|\/)/i.test(urlStr) ? urlStr : `https://${urlStr}`;
        const linkName = (a.name || "").trim() || "مستند / رابط خارجي";
        if (!documentationLinks.some(item => item.url === fullUrl && item.name === linkName)) {
          documentationLinks.push({
            name: linkName,
            url: fullUrl,
            type: a.type || "link"
          });
        }
      }
    }
  });

  if (customSupplier?.linkUrl && typeof customSupplier.linkUrl === "string" && !documentationLinks.some(item => item.url === customSupplier.linkUrl)) {
    documentationLinks.push({
      name: customSupplier.linkName?.trim() || "رابط خارجي توثيقي",
      url: customSupplier.linkUrl.trim(),
      type: "link"
    });
  }

  if (linkedRequestInfo?.linkUrl && typeof linkedRequestInfo.linkUrl === "string" && !documentationLinks.some(item => item.url === linkedRequestInfo.linkUrl)) {
    documentationLinks.push({
      name: linkedRequestInfo.linkName?.trim() || "رابط خارجي توثيقي",
      url: linkedRequestInfo.linkUrl.trim(),
      type: "link"
    });
  }

  const isCustomType = !!customSupplier && ["supplier_one_time", "sadad_invoice", "misc_expenses"].includes(customSupplier.requestType);

  const resolvedSupplierName = customSupplier?.name || (request as any)?.supplierName || contract?.secondPartyName || "—";
  const resolvedSupplierAccountName = customSupplier?.name || (request as any)?.supplierAccountName || contract?.secondPartyAccountName || contract?.secondPartyName || "—";
  const resolvedSupplierIban = customSupplier?.iban || (request as any)?.supplierIban || contract?.secondPartyIban || "—";
  const resolvedSupplierBankName = customSupplier?.bank || (request as any)?.supplierBank || contract?.secondPartyBankName || "—";
  const resolvedMainProjectName = customSupplier?.mainProjectName || linkedRequestInfo?.mainProjectName || "—";

  const requestDate = new Date(request.requestedAt || new Date());

  const isProjectFundRequest = (request as any)?.fundRestrictionType === "project";
  const savedFundWorkDescription = typeof request?.description === "string"
    ? request.description.match(/(?:^|\r?\n)الأعمال المطلوبة:[ \t]*([\s\S]*?)(?=\r?\n(?:عنوان المشروع|المستفيد|الحساب البنكي|البنك|الآيبان|المبلغ|الأجور الإدارية):|$)/)?.[1]?.trim()
    : "";
  const rawDescriptionText = isProjectFundRequest
    ? (customSupplier?.requiredWorksDesc || savedFundWorkDescription ||
        (request.description?.startsWith("التمويل/الدعم:") ? "" : request.description) || "—")
    : isCustomType 
    ? (customSupplier?.requiredWorksDesc || customSupplier?.customProjectName || "—") 
    : (parsedWorks.scheduled || request.description || request.title || "—");

  // إزالة أي تنبيه مالي من العرض ليكون الوصف نظيفاً ومرتباً
  const descriptionText = (rawDescriptionText || "—")
    .replace(/\r?\n?\[تنبيه\s*مالـ?ي:[\s\S]*?عن مدفوعات الداعم الفعلية المقبوضة\]/gi, "")
    .replace(/\r?\n?\[تنبيه\s*مالـ?ي:[\s\S]*?\]/gi, "")
    .trim() || "—";

  const descLength = descriptionText.length;
  const descFontSizeClass = descLength > 200 ? "text-[10px] leading-tight p-1.5" : 
                            descLength > 100 ? "text-xs leading-snug p-2" : 
                            "";

  // حساب بيانات الدعم والأجور الإدارية
  // الأولوية الأولى لبيانات قسم المالية في تفاصيل المشروع
  const finDetail = (request as any)?.financialDetail || (project as any)?.financialDetail || null;
  let supportSources: { entity: string; customEntity?: string; amount: number }[] = [];
  
  if (finDetail) {
    if (finDetail.supportSourcesJson) {
      try {
        const parsed = JSON.parse(finDetail.supportSourcesJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          supportSources = parsed.filter((s: any) => (s.entity && s.entity.trim() !== "") || (s.customEntity && s.customEntity.trim() !== ""));
        }
      } catch (e) {
        console.error("Failed to parse financialDetail supportSourcesJson", e);
      }
    }
    if (supportSources.length === 0 && finDetail.supportEntity && finDetail.supportEntity.trim() !== "") {
      supportSources = [{
        entity: finDetail.supportEntity,
        customEntity: finDetail.customSupportEntity || "",
        amount: parseFloat(finDetail.supportAmount || "0"),
      }];
    }
  }

  const supportingEntity = contract?.supportingEntity || "";
  if (supportSources.length === 0 && supportingEntity && supportingEntity.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(supportingEntity);
      if (Array.isArray(parsed)) {
        supportSources = parsed.filter((s: any) => (s.entity && s.entity.trim() !== "") || (s.customEntity && s.customEntity.trim() !== ""));
      }
    } catch (e) {
      console.error("Failed to parse supportingEntity JSON", e);
    }
  }

  const hasContract = !!contract;
  const isTamamLinked = Boolean(
    customSupplier?.isTamamLinked === true || 
    customSupplier?.isTamamLinked === "true" || 
    (request as any)?.isTamamLinked
  );
  const actualProjectCost = isTamamLinked 
    ? parseFloat(customSupplier?.actualProjectValue?.toString() || "0") 
    : (hasContract ? parseFloat(contract.contractAmount || "0") : (project?.budget ? parseFloat(project.budget.toString()) : amount));
  let effectiveAdminFees = 0;
  let effectiveManagementPercentage = hasContract ? parseFloat((contract as any).managementPercentage || "0") : 0;

  const hasConfiguredFinFees = finDetail && (
    (finDetail.adminFeeType === "fixed" && (parseFloat(finDetail.adminFeeAmount || "0") > 0 || parseFloat(finDetail.adminFeeValue || "0") > 0)) ||
    (finDetail.adminFeeType === "percentage" && parseFloat(finDetail.adminFeeValue || "0") > 0) ||
    parseFloat(finDetail.associationFundingAmount || "0") > 0
  );

  if (hasConfiguredFinFees) {
    const feeVal = parseFloat(finDetail.adminFeeValue || "0");
    const feeAmt = parseFloat(finDetail.adminFeeAmount || "0");
    if (finDetail.adminFeeType === "fixed") {
      effectiveAdminFees = feeAmt > 0 ? feeAmt : feeVal;
      effectiveManagementPercentage = actualProjectCost > 0 ? Number(((effectiveAdminFees / actualProjectCost) * 100).toFixed(2)) : effectiveManagementPercentage;
    } else if (finDetail.adminFeeType === "percentage") {
      effectiveManagementPercentage = feeVal;
      effectiveAdminFees = actualProjectCost > 0 ? (actualProjectCost * feeVal) / 100 : feeAmt;
    } else if (parseFloat(finDetail.associationFundingAmount || "0") > 0) {
      effectiveAdminFees = parseFloat(finDetail.associationFundingAmount);
      effectiveManagementPercentage = actualProjectCost > 0 ? Number(((effectiveAdminFees / actualProjectCost) * 100).toFixed(2)) : effectiveManagementPercentage;
    }
  } else if ((request as any)?.computedAdminFees !== undefined && (request as any)?.computedAdminFees > 0) {
    effectiveAdminFees = (request as any).computedAdminFees;
    effectiveManagementPercentage = (request as any).computedManagementPercentage || effectiveManagementPercentage;
  } else if (hasContract && effectiveManagementPercentage > 0) {
    effectiveAdminFees = (actualProjectCost * effectiveManagementPercentage) / 100;
  } else if (request.adminFees) {
    effectiveAdminFees = parseFloat(request.adminFees.toString());
  } else if (customSupplier?.adminFees) {
    effectiveAdminFees = parseFloat(customSupplier.adminFees);
  }

  const adminFees = effectiveAdminFees;
  const managementPercentage = effectiveManagementPercentage;
  const totalOpportunityValue = isTamamLinked 
    ? (actualProjectCost + adminFees) 
    : actualProjectCost;

  if (supportSources.length === 0 && supportingEntity && supportingEntity.trim() !== "" && supportingEntity !== '[{"entity":"","customEntity":"","amount":0}]') {
    const isDonationShop = supportingEntity === "متجر التبرعات";
    const isEhsan = supportingEntity === "منصة احسان" || supportingEntity === "منصة إحسان";
    const isDirectDonation = supportingEntity === "تبرع مباشر";
    const isOther = !isDonationShop && !isEhsan && !isDirectDonation;
    const amt = contract?.supportedAmount ? parseFloat(contract.supportedAmount.toString()) : totalOpportunityValue;
    supportSources = [{
      entity: isDonationShop ? "متجر التبرعات" : isEhsan ? "منصة احسان" : isDirectDonation ? "تبرع مباشر" : "اخرى",
      customEntity: isOther ? supportingEntity : "",
      amount: amt
    }];
  }

  const visibleSupportSources = supportSources.slice(0, 3);
  const hiddenSupportSourcesCount = Math.max(0, supportSources.length - visibleSupportSources.length);
  const resolvedSupportingEntitiesNode = supportSources.length > 0 ? (
    <span>
      {visibleSupportSources.map((s, idx) => {
        const name = s.entity === "other" || s.entity === "اخرى" ? (s.customEntity || "أخرى") : (s.entity || s.customEntity);
        return (
          <span key={idx} className="inline-flex items-center flex-wrap gap-0.5">
            {idx > 0 && <span>، </span>}
            <span>{name}</span>
            {supportSources.length > 1 && hiddenSupportSourcesCount === 0 && s.amount > 0 && (
              <span className="inline-flex items-center gap-0.5 mr-0.5 font-mono">
                ({s.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                <SaudiRiyal className="w-3.5 h-3.5 inline" />)
              </span>
            )}
          </span>
        );
      })}
      {hiddenSupportSourcesCount > 0 && <span className="mr-1 text-gray-500">…</span>}
    </span>
  ) : (
    ((request as any)?.fundingSourceName || (project as any)?.donorName || customSupplier?.fundingSupport || linkedRequestInfo?.fundingSupport || "—")
  );

  const totalSupportedAmount = isTamamLinked 
    ? totalOpportunityValue 
    : (supportSources.length > 0 
        ? supportSources.reduce((sum, s) => sum + (s.amount || 0), 0)
        : totalOpportunityValue);

  // محاولة الحصول على اسم الحي للطلبات المرتبطة ببرنامج بنيان
  const getNeighborhoodName = () => {
    if (project?.programType === "bunyan" && project?.programData) {
      try {
        const data = typeof project.programData === "string" 
          ? JSON.parse(project.programData) 
          : project.programData;
        return data?.neighborhoodName || "";
      } catch (e) {
        console.error("Failed to parse project programData for neighborhood name", e);
      }
    }
    return "";
  };

  const neighborhoodName = getNeighborhoodName();

  const projectAddress = customSupplier?.projectCity || contract?.mosqueCity || 
    [
      project?.city, 
      project?.district, 
      project?.address === "موقع محدد على الخريطة" ? "" : project?.address
    ].filter(Boolean).join(" - ") || 
    neighborhoodName ||
    "—";

  const isSuperAdmin = currentUser?.role === "super_admin" || currentUser?.role === "system_admin";
  const isPreparer = currentUser?.id === request?.requestedBy;
  const isExecDirector = 
    currentUser?.role === "general_manager" ||
    currentUser?.role === "executive_director" ||
    (currentUser as any)?.customRole?.nameAr === "المدير التنفيذي" ||
    currentUser?.email === "ceo@manarah.org.sa";

  const hasRequestApprovePerm = 
    hasApprovePermission || 
    userPermissionsList.includes("disbursements.approve") || 
    userPermissionsList.includes("disbursements.exception_approve");

  const canApproveRequest = (() => {
    if (!request || !currentUser) return false;
    if (request.status === "approved" || request.status === "paid" || request.status === "rejected") return false;

    // المرحلة الأولى: طلب الصرف بانتظار اعتماد مُعد الطلب
    if (request.status === "draft" || request.status === "pending") {
      return isPreparer || isSuperAdmin || hasChairmanInPerms;
    }

    // المرحلة الثانية: بانتظار اعتماد المدير التنفيذي حصراً
    if (request.status === "pending_executive") {
      return isExecDirector || (isSuperAdmin && !isPreparer);
    }

    return false;
  })();

  return (
    <div className="min-h-screen bg-gray-100 pb-6 sm:pb-8 print:py-0 print:bg-white overflow-x-hidden print:overflow-visible" dir="rtl">
      {/* أزرار التحكم والخيارات */}
      <div className="print:hidden w-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-border/70 sticky top-0 z-50 shadow-xs mb-3 sm:mb-6">
        <div className="w-full max-w-[210mm] mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  navigate("/disbursements");
                }
              }}
              className="min-h-10 max-lg:min-h-11 bg-white dark:bg-slate-800 border shadow-xs font-bold text-xs sm:text-sm gap-1 px-3"
            >
              <ArrowRight className="h-4 w-4 ml-1 shrink-0" />
              رجوع
            </Button>

            <Button 
              size="sm"
              onClick={handlePrint} 
              className="flex-1 sm:flex-none min-h-10 max-lg:min-h-11 shadow-sm gradient-primary text-white font-bold text-xs sm:text-sm gap-1.5 px-3 sm:px-4"
            >
              <Printer className="h-4 w-4 ml-1 shrink-0" />
              <span>تنزيل PDF / طباعة</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-start sm:justify-end">
            {/* زر اعتماد طلب الصرف لصاحبي الاعتماد */}
            {canApproveRequest && (
              <Button
                size="sm"
                onClick={() => approveRequestMutation.mutate({ id: requestId })}
                disabled={approveRequestMutation.isPending}
                className="flex-1 sm:flex-none min-h-10 max-lg:min-h-11 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm gap-1.5 px-3 sm:px-4 animate-pulse"
              >
                {approveRequestMutation.isPending ? (
                  <Loader2 className="h-4 w-4 ml-1 animate-spin shrink-0" />
                ) : (
                  <Check className="h-4 w-4 ml-1 shrink-0" />
                )}
                اعتماد طلب الصرف
              </Button>
            )}

            {/* خيارات التوقيع */}
            {(() => {
              const isCreator = currentUser?.id === request?.requestedBy;
              const isExecutiveDirector = 
                currentUser?.role === "general_manager" ||
                currentUser?.role === "executive_director" ||
                (currentUser as any)?.customRole?.nameAr === "المدير التنفيذي";

              const isRequestStage1Approved = request?.status === "pending_executive" || request?.status === "approved" || request?.status === "paid" || !!request?.approvedAt;
              const isRequestStage2Approved = request?.status === "approved" || request?.status === "paid" || !!request?.approvedAt;

              const isExceptionApprover = (request as any)?.exceptionApprovedBy
                ? currentUser?.id === (request as any)?.exceptionApprovedBy
                : (currentUser?.role === "super_admin" || userPermissionsList.includes("disbursements.exception_approve"));
              const canControlCreatorSig = (isExceptionApproved ? isExceptionApprover : isCreator) && !!resolvedSignatureUrl && isRequestStage1Approved;
              const canControlExecSig = isExecutiveDirector && !!executiveDirectorSignatureUrl && isRequestStage2Approved;

              if (!canControlCreatorSig && !canControlExecSig) return null;

              return (
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-start sm:justify-end">
                  {canControlCreatorSig && (
                    <label
                      htmlFor="show-creator-sig"
                      className="flex items-center gap-2 px-3 py-2 min-h-10 max-lg:min-h-11 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 shadow-xs hover:bg-slate-50 transition-colors cursor-pointer select-none text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <PenTool className={`w-3.5 h-3.5 shrink-0 ${showCreatorSignature ? "text-emerald-600" : "text-slate-400"}`} />
                      <span>توقيع مُعدّ الطلب</span>
                      <Checkbox
                        id="show-creator-sig"
                        checked={showCreatorSignature}
                        onCheckedChange={(checked) => {
                          const val = !!checked;
                          setShowCreatorSignature(val);
                          if (request?.id) {
                            updateRequestSigVisibilityMutation.mutate({ id: request.id, showCreatorSignature: val });
                          }
                        }}
                        className="scale-90"
                      />
                    </label>
                  )}

                  {canControlExecSig && (
                    <label
                      htmlFor="show-exec-sig"
                      className="flex items-center gap-2 px-3 py-2 min-h-10 max-lg:min-h-11 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 shadow-xs hover:bg-slate-50 transition-colors cursor-pointer select-none text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      <PenTool className={`w-3.5 h-3.5 shrink-0 ${showExecutiveDirectorSignature ? "text-emerald-600" : "text-slate-400"}`} />
                      <span>توقيع المدير</span>
                      <Checkbox
                        id="show-exec-sig"
                        checked={showExecutiveDirectorSignature}
                        onCheckedChange={(checked) => {
                          const val = !!checked;
                          setShowExecutiveDirectorSignature(val);
                          if (request?.id) {
                            updateRequestSigVisibilityMutation.mutate({ id: request.id, showExecutiveDirectorSignature: val });
                          }
                        }}
                        className="scale-90"
                      />
                    </label>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* صفحة الطباعة - تصميم متوازن لصفحة A4 */}
      <div className="px-2.5 sm:px-6 print:px-0">
      <div className="print-container w-full max-w-full sm:max-w-[210mm] mx-auto bg-white shadow-lg print:shadow-none p-2.5 sm:p-8 print:p-0 min-h-auto sm:min-h-[297mm] relative flex flex-col justify-start overflow-hidden rounded-lg print:rounded-none">
        {/* إطار مزدوج فاخر للمستند */}
        <div className="print-inner border-[2px] sm:border-[3px] border-[#1a5f4a] p-3 sm:p-6 rounded-lg relative overflow-hidden bg-white print:border-[2px] print:p-5 h-full flex-1 flex flex-col justify-start">
          {/* خط ذهبي داخلي رفيع للإطار */}
          <div className="absolute inset-1 border border-[#d4a574] rounded pointer-events-none"></div>

          {/* محتوى المستند */}
          <div className="relative z-10 flex-1 flex flex-col justify-start space-y-4 sm:space-y-8">
            <div>
              {/* الترويسة - الشعار والتاريخ ورقم الطلب */}
              <div className="flex flex-col sm:flex-row print:flex-row justify-between items-center sm:items-start gap-2.5 sm:gap-4 mb-3 sm:mb-4">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  {orgSettings?.logoUrl ? (
                    <img src={orgSettings.logoUrl} alt="شعار الجمعية" className="h-11 sm:h-14 w-auto shrink-0" />
                  ) : (
                    <div className="w-11 h-11 sm:w-12 sm:h-12 bg-primary/10 rounded flex items-center justify-center shrink-0">
                      <span className="text-primary font-bold text-base sm:text-lg">تمام</span>
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-gray-800 leading-tight break-words">
                      {orgSettings?.officialReportsName || ""}
                    </div>
                    <div className="text-[11px] sm:text-[10px] text-gray-500">مكتب إدارة المشاريع</div>
                  </div>
                </div>

                <div className="text-xs space-y-1 text-center sm:text-left print:text-left shrink-0">
                  <div className="flex gap-1.5 justify-center sm:justify-end print:justify-end">
                    <span className="font-bold text-gray-600">التاريخ:</span>
                    <span className="border-b border-dotted border-gray-400 px-1.5">{formatGregorianDate(requestDate)} م</span>
                  </div>
                  <div className="flex gap-1.5 justify-center sm:justify-end print:justify-end">
                    <span className="font-bold text-gray-600">رقم الطلب:</span>
                    <span className="border-b border-dotted border-gray-400 px-1.5 font-mono text-gray-900 font-bold">{request.requestNumber}</span>
                  </div>
                </div>
              </div>

              {/* عنوان النموذج الفاخر */}
              <div className="text-center mb-3 sm:mb-6">
                <h1 className="text-base sm:text-2xl font-black text-gray-800 pb-1 inline-block px-2 sm:px-4 tracking-wide">
                  طلب صرف رقم {request.requestNumber}
                </h1>
              </div>

              {/* 2. خاص بدعم المؤسسات المانحة والمسؤولية المجتمعية */}
              <div className="mb-3 sm:mb-4 border border-gray-300 rounded-lg overflow-hidden bg-white text-xs sm:text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2">
                  <div className="flex border-b sm:border-b-0 print:border-b-0 sm:border-l print:border-l border-gray-200 min-w-0">
                    <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-28 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">اسم الجهة الداعمة:</span>
                    <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{resolvedSupportingEntitiesNode}</span>
                  </div>
                  <div className="flex min-w-0">
                    <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-28 sm:w-32 border-l border-gray-200 text-gray-750 shrink-0">مبلغ الدعم:</span>
                    <span className="p-2 sm:p-2.5 text-gray-800 font-bold font-mono flex-1 inline-flex items-center gap-1">
                      {totalSupportedAmount ? <>{totalSupportedAmount.toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" /></> : <>{totalOpportunityValue.toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" /></>}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. معلومات المشروع */}
              <div className="mb-3 sm:mb-4 border border-gray-300 rounded-lg overflow-hidden bg-white text-xs sm:text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2">
                  <div className="flex border-b sm:border-l print:border-l border-gray-200 min-w-0">
                    <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-28 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">المشروع الرئيسي:</span>
                    <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{resolvedMainProjectName}</span>
                  </div>
                  <div className="flex border-b border-gray-200 min-w-0">
                    <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-28 sm:w-32 border-l border-gray-200 text-gray-750 shrink-0">اسم المشروع:</span>
                    <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{isCustomType ? (customSupplier?.customProjectName || "—") : (project?.name || "—")}</span>
                  </div>
                  <div className="flex col-span-1 sm:col-span-2 print:col-span-2 min-w-0">
                    <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-28 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">عنوان المشروع:</span>
                    <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{projectAddress}</span>
                  </div>
                </div>
              </div>

              {/* 4. وصف الأعمال المطلوبة */}
              <div className="mb-3 sm:mb-4 border border-gray-300 rounded-lg overflow-hidden bg-white">
                <div className="bg-gray-100/80 p-2 font-bold text-xs sm:text-sm border-b text-gray-800">
                  وصف الأعمال المطلوبة
                </div>
                <div className={`bg-white text-gray-800 leading-relaxed whitespace-pre-wrap break-words font-semibold min-h-[45px] sm:min-h-[60px] ${descFontSizeClass ? descFontSizeClass : "p-2.5 sm:p-3 text-xs sm:text-sm"}`}>
                  {descriptionText}
                </div>
              </div>

              {/* 5. جدول التكلفة والرسوم الإدارية */}
              <div className="mb-3 sm:mb-4 border border-gray-300 rounded-lg overflow-hidden bg-white">
                {/* عرض مكدس للجوال */}
                <div className="sm:hidden print:hidden divide-y divide-gray-200 text-xs">
                  <div className="flex items-center justify-between p-2.5">
                    <span className="font-bold text-gray-700">تكلفة المشروع الفعلية</span>
                    <span className="font-bold font-mono text-gray-900">{actualProjectCost.toLocaleString()}</span>
                  </div>
                  <div className="flex items-center justify-between p-2.5">
                    <span className="font-bold text-gray-700">الأجور الإدارية</span>
                    <span className="font-bold font-mono text-gray-900">
                      {adminFees > 0 ? adminFees.toLocaleString("en-US", { minimumFractionDigits: adminFees % 1 !== 0 ? 2 : 0, maximumFractionDigits: 2 }) : "0"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 bg-emerald-50/40">
                    <span className="font-bold text-gray-700">إجمالي قيمة الفرصة</span>
                    <span className="font-bold font-mono text-emerald-800">{totalOpportunityValue.toLocaleString()}</span>
                  </div>
                </div>

                {/* جدول الشاشات المتوسطة والكبيرة والطباعة A4 */}
                <table className="hidden sm:table print:table w-full text-xs sm:text-sm text-center border-collapse">
                  <tbody>
                    <tr className="border-b border-gray-200">
                      <td className="p-2 sm:p-2.5 bg-gray-50/50 font-bold text-gray-750 border-l border-gray-200 w-1/3">تكلفة المشروع الفعلية</td>
                      <td className="p-2 sm:p-2.5 font-bold font-mono text-gray-800 border-l border-gray-200 w-1/3">
                        {actualProjectCost.toLocaleString()}
                      </td>
                      <td className="p-2 sm:p-2.5 bg-gray-50/50 font-bold text-gray-750 border-l border-gray-200 w-1/6">الأجور الإدارية</td>
                      <td className="p-2 sm:p-2.5 font-bold font-mono text-gray-800 w-1/6">
                        {adminFees > 0 ? adminFees.toLocaleString("en-US", { minimumFractionDigits: adminFees % 1 !== 0 ? 2 : 0, maximumFractionDigits: 2 }) : "0"}
                      </td>
                    </tr>
                    <tr>
                      <td className="p-2 sm:p-2.5 bg-gray-50/50 font-bold text-gray-750 border-l border-gray-200">إجمالي قيمة الفرصة</td>
                      <td className="p-2 sm:p-2.5 font-bold font-mono text-emerald-800 border-l border-gray-200">
                        {totalOpportunityValue.toLocaleString()}
                      </td>
                      <td className="p-2 sm:p-2.5 border-l border-gray-200" colSpan={2}></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 6. الموردون والمقاولون */}
              <div className="mb-3 sm:mb-4 border border-gray-300 rounded-lg overflow-hidden bg-white">
                <div className="bg-gray-100/80 p-2 font-bold text-xs sm:text-sm border-b text-center text-gray-800">
                  الموردون والمقاولون
                </div>
                <table className="w-full text-xs sm:text-sm text-center border-collapse">
                  <thead>
                    <tr className="bg-gray-55 border-b border-gray-200 text-gray-750">
                      <th className="p-2 font-bold border-l border-gray-200 w-1/2">اسم المورد</th>
                      <th className="p-2 font-bold w-1/2">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-2 sm:p-2.5 border-l border-gray-200 font-bold text-gray-800 text-right pr-2.5 sm:pr-4 break-words">{resolvedSupplierName}</td>
                      <td className="p-2 sm:p-2.5 font-bold font-mono text-emerald-700">
                        <span className="inline-flex items-center gap-1">
                          {amount.toLocaleString()} <SaudiRiyal className="w-3.5 h-3.5 inline" />
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* المعلومات البنكية للمورد */}
              <div className="mb-3 sm:mb-4 border border-gray-300 rounded-lg overflow-hidden bg-white">
                <div className="bg-gray-100/80 p-2 font-bold text-xs sm:text-sm border-b text-center text-gray-800">
                  {customSupplier?.requestType === "sadad_invoice" ? "تفاصيل نظام سداد" : "المعلومات البنكية للمورد"}
                </div>
                <div className="flex flex-col text-xs sm:text-sm">
                  {customSupplier?.requestType === "sadad_invoice" ? (
                    <>
                      <div className="flex border-b border-gray-200 min-w-0">
                        <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-24 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">المفوتر:</span>
                        <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{customSupplier?.billerName || "—"}</span>
                      </div>
                      <div className="flex border-b border-gray-200 min-w-0">
                        <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-24 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">رمز المفوتر:</span>
                        <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 font-mono break-all">{customSupplier?.billerCode || "—"}</span>
                      </div>
                      <div className="flex min-w-0">
                        <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-24 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">رقم سداد:</span>
                        <span className="p-2 sm:p-2.5 text-gray-800 font-bold font-mono flex-1 text-xs tracking-wider break-all">{customSupplier?.sadadNumber || "—"}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex border-b border-gray-200 min-w-0">
                        <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-24 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">اسم الحساب:</span>
                        <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{resolvedSupplierAccountName}</span>
                      </div>
                      <div className="flex border-b border-gray-200 min-w-0">
                        <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-24 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">اسم البنك:</span>
                        <span className="p-2 sm:p-2.5 text-gray-800 font-bold flex-1 min-w-0 break-words">{resolvedSupplierBankName}</span>
                      </div>
                      <div className="flex min-w-0">
                        <span className="p-2 sm:p-2.5 bg-gray-50/50 font-bold w-24 sm:w-36 border-l border-gray-200 text-gray-750 shrink-0">الآيبان:</span>
                        <span className="p-2 sm:p-2.5 text-slate-800 font-mono font-bold flex-1 text-[11px] sm:text-xs tracking-wider break-all" dir="ltr">{resolvedSupplierIban}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* 7. التوقيعات والاعتماد */}
            <div className="break-inside-avoid pt-2 sm:pt-4">
              <div className={`grid ${(resolvedSignatureName && resolvedSignatureDepartment) ? "grid-cols-1 sm:grid-cols-2 print:grid-cols-2" : "grid-cols-1 max-w-xs mx-auto"} gap-4 sm:gap-6 text-center`}>
                {/* معد الطلب */}
                {(resolvedSignatureName && resolvedSignatureDepartment) && (
                  <div className="p-2">
                    <div className="font-bold text-gray-800 text-xs sm:text-sm mb-2 sm:mb-4">
                      {resolvedSignatureDepartment}
                    </div>
                    <div className="space-y-1 text-xs flex flex-col items-center justify-center">
                      {(showCreatorSignature && resolvedSignatureUrl && (request.status === "pending_executive" || request.status === "approved" || request.status === "paid" || !!request.approvedAt)) ? (
                        <div className="h-12 sm:h-14 flex items-center justify-center mx-auto w-36 sm:w-44 overflow-hidden my-0.5 sm:my-1">
                          <img 
                            src={resolvedSignatureUrl} 
                            alt="التوقيع الرقمي" 
                            className="max-h-12 sm:max-h-14 max-w-full object-contain" 
                          />
                        </div>
                      ) : (
                        <div className="h-10 sm:h-11 border-b border-dashed border-gray-300 mx-auto w-32 sm:w-40"></div>
                      )}
                      <div className="text-gray-900 font-bold text-xs">{resolvedSignatureName}</div>
                    </div>
                  </div>
                )}

                {/* المدير التنفيذي */}
                <div className="p-2">
                  <div className="font-bold text-gray-800 text-xs sm:text-sm mb-2 sm:mb-4">
                    {executiveDirectorDepartment}
                  </div>
                  <div className="space-y-1 text-xs flex flex-col items-center justify-center">
                    {(showExecutiveDirectorSignature && executiveDirectorSignatureUrl && (request.status === "approved" || request.status === "paid" || !!request.approvedAt)) ? (
                      <div className="h-12 sm:h-14 flex items-center justify-center mx-auto w-36 sm:w-44 overflow-hidden my-0.5 sm:my-1">
                        <img
                          src={executiveDirectorSignatureUrl}
                          alt="توقيع المدير التنفيذي"
                          className="max-h-12 sm:max-h-14 max-w-full object-contain"
                        />
                      </div>
                    ) : (
                      <div className="h-10 sm:h-11 border-b border-dashed border-gray-300 mx-auto w-32 sm:w-40"></div>
                    )}
                    <div className="text-gray-900 font-bold text-xs">{executiveDirectorName}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {documentationLinks.length > 0 && (
        <div className="w-full max-w-full sm:max-w-[210mm] mx-auto mt-4 print:hidden">
          <DisbursementAttachedLinksList
            links={documentationLinks}
            className="bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-sm"
          />
        </div>
      )}
      </div>

      {/* نافذة / زر الروابط المرفقة العائم */}
      {documentationLinks.length > 0 && (
        <div className="fixed bottom-4 left-4 sm:left-6 z-40 print:hidden text-right" dir="rtl">
          {showLinksCard ? (
            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200/90 dark:border-slate-700 shadow-2xl p-4 space-y-3 w-[calc(100vw-2rem)] max-w-[300px] animate-in fade-in-50 slide-in-from-bottom-2 duration-200">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-700/80 pb-2.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="p-1.5 rounded-lg bg-primary/10 text-primary shrink-0">
                    <Link2 className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate block">
                      الروابط المرفقة
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                    {documentationLinks.length}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full shrink-0"
                  onClick={() => setShowLinksCard(false)}
                  title="إغلاق"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="space-y-2.5 max-h-64 overflow-y-auto pl-0.5">
                {documentationLinks.map((item, idx) => (
                  <div 
                    key={idx}
                    className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-700/60 bg-slate-50/80 dark:bg-slate-900/60 space-y-1.5 text-right text-xs"
                  >
                    <div className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate">
                      {item.name || `رابط مرفق #${idx + 1}`}
                    </div>

                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-[11px] font-mono text-blue-600 dark:text-blue-400 hover:underline truncate bg-white dark:bg-slate-800 p-1.5 rounded border border-slate-100 dark:border-slate-700/50 text-left"
                      dir="ltr"
                    >
                      {item.url}
                    </a>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-9 py-1.5 px-2.5 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-medium transition-colors shadow-xs"
                      >
                        <span>فتح الرابط</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 w-9 p-0 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg shrink-0"
                        onClick={() => {
                          navigator.clipboard.writeText(item.url);
                          toast.success("تم نسخ الرابط للحافظة");
                        }}
                        title="نسخ الرابط"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowLinksCard(true)}
              className="bg-white dark:bg-slate-800 shadow-lg border border-slate-200/90 dark:border-slate-700 rounded-full min-h-10 max-lg:min-h-11 px-4 py-2 flex items-center gap-2 text-xs font-bold text-primary hover:bg-primary/5 transition-all animate-in fade-in-50"
            >
              <Link2 className="w-4 h-4" />
              <span>الروابط المرفقة ({documentationLinks.length})</span>
            </Button>
          )}
        </div>
      )}

      {/* أنماط الطباعة المتقدمة */}
      <style>{`
        @media print {
          @page {
            size: A4;
            margin: 0 !important;
          }
          body {
            background-color: white !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .print\\:hidden {
            display: none !important;
          }
          .min-h-screen {
            background-color: white !important;
            padding: 0 !important;
          }
          .print-container {
            max-width: 100% !important;
            width: 100% !important;
            box-shadow: none !important;
            padding: 8mm !important;
            margin: 0 !important;
            min-height: 0 !important;
            height: auto !important;
          }
          .print-inner {
            min-height: 275mm !important;
            border-width: 2px !important;
            padding: 12px !important;
          }
          /* تقليص الفراغات والهوامش أثناء الطباعة لضمان ملاءمة الصفحة الواحدة */
          .mb-6 {
            margin-bottom: 8px !important;
          }
          .mb-4 {
            margin-bottom: 6px !important;
          }
          .p-2.5 {
            padding: 6px !important;
          }
          .p-2 {
            padding: 5px !important;
          }
          .py-4 {
            padding-top: 6px !important;
            padding-bottom: 6px !important;
          }
          .h-10 {
            height: 24px !important;
          }
        }
      `}</style>
    </div>
  );
}

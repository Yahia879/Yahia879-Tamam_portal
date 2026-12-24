import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useLocation, useSearch } from "wouter";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/routers";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { usePermission } from "@/hooks/usePermission";
import { numberToArabicText as baseNumberToArabicText } from "@shared/tafqeet";
import DashboardLayout from "@/components/DashboardLayout";
import { MawasimSettlementPage, type MawasimSettlementDraft } from "@/features/mawasim/components/MawasimSettlementPage";
import { MawasimSettlementSelectionPage } from "@/features/mawasim/components/MawasimSettlementSelectionPage";
import { completeSettlementSelection, type SettlementSelection } from "@/features/mawasim/utils/settlementSelection";
import { DirectOrderTypeStep } from "@/features/disbursements/components/DirectOrderTypeStep";
import { customDirectOrderSteps, DirectOrderProgress, mawasimDirectOrderSteps } from "@/features/disbursements/components/DirectOrderProgress";
import { DIRECT_ORDER_PATH, isDirectMawasimSettlement, isDirectOrderTypeStep } from "@/features/disbursements/utils/directOrderRoute";
import { SaudiRiyal } from "@/components/SaudiRiyal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowRight,
  Send,
  Building2,
  CheckCircle,
  ArrowLeft,
  Check,
  Coins,
  ShoppingCart,
  FileText,
  Package,
  AlertCircle,
  Calculator,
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

type MawasimOrderSource = inferRouterInputs<AppRouter>["mawasim"]["disbursementDraft"];
type MawasimOrderDraft = inferRouterOutputs<AppRouter>["mawasim"]["disbursementDraft"];
type MawasimFormContext =
  | { kind: "single"; source: MawasimOrderSource; draft: MawasimOrderDraft; returnUrl: string }
  | { kind: "batch"; source: SettlementSelection; draft: MawasimSettlementDraft; returnUrl: string; entryPoint?: "direct" };

export default function NewDirectDisbursementOrder() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const source = params.get("source");
  const seasonId = Number(params.get("seasonId"));
  if (source === "mawasim-selection") {
    return <MawasimSettlementSelectionPage key={search} initialSeasonId={seasonId} backUrl={DIRECT_ORDER_PATH} />;
  }
  if (source === "mawasim-settlement" || source === "mawasim-stock") {
    const entryPoint = isDirectMawasimSettlement(params) ? "direct" : undefined;
    const backUrl = entryPoint
      ? `${DIRECT_ORDER_PATH}?source=mawasim-selection&seasonId=${seasonId}` : undefined;
    return <MawasimSettlementPage key={search} seasonId={seasonId} stockOnly={source === "mawasim-stock"} backUrl={backUrl} entryPoint={entryPoint}
      renderOrder={(selection, draft, returnUrl) => <DirectOrderForm stepOffset={backUrl ? 1 : 0} mawasim={{ kind: "batch", source: selection, draft, returnUrl, entryPoint }} />} />;
  }
  if (source === "mawasim") {
    return <MawasimDirectOrder key={search} source={{
      seasonId,
      requestId: Number(params.get("requestId")),
      workOrderId: params.get("workOrderId")?.trim() ?? "",
    }} />;
  }
  if (isDirectOrderTypeStep(params)) return <DirectOrderTypeStep search={search} />;
  if (source === "custom") {
    params.delete("source");
    const backUrl = params.size ? `${DIRECT_ORDER_PATH}?${params}` : DIRECT_ORDER_PATH;
    return <DirectOrderForm backUrl={backUrl} stepOffset={1} />;
  }
  return <DirectOrderForm />;
}

function MawasimDirectOrder({ source }: { source: MawasimOrderSource }) {
  const returnUrl = `/mawasim?seasonId=${source.seasonId}`;
  const valid = Number.isSafeInteger(source.seasonId) && source.seasonId > 0 &&
    Number.isSafeInteger(source.requestId) && source.requestId > 0 &&
    source.workOrderId.length > 0 && source.workOrderId.length <= 64;
  const draft = trpc.mawasim.disbursementDraft.useQuery(source, { enabled: valid, retry: false });
  if (draft.data) return <DirectOrderForm mawasim={{ kind: "single", source, draft: draft.data, returnUrl }} />;

  return (
    <DashboardLayout tabletNavigation>
      <div className="mx-auto max-w-4xl space-y-4 text-right" dir="rtl">
        <p role={valid && draft.isPending ? "status" : "alert"}>
          {!valid ? "رابط أمر العمل غير مكتمل." : draft.error?.message || "جاري تحميل بيانات أمر الصرف من مواسم..."}
        </p>
        <Button asChild variant="outline"><Link href={valid ? returnUrl : "/mawasim"}>العودة إلى مواسم</Link></Button>
      </div>
    </DashboardLayout>
  );
}

function DirectOrderForm({ mawasim, backUrl, stepOffset = 0 }: { mawasim?: MawasimFormContext; backUrl?: string; stepOffset?: number }) {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const search = useSearch();
  const utils = trpc.useUtils();
  const canViewDisbursements = usePermission("disbursement_orders.view");
  const singleDraft = mawasim?.kind === "single" ? mawasim.draft : undefined;
  const batch = mawasim?.kind === "batch" ? mawasim : undefined;
  const directMawasim = batch?.entryPoint === "direct";
  const detailsLabel = mawasim ? "تعبئة البيانات" : customDirectOrderSteps[1];
  const financialLabel = mawasim ? "المطابقة والبيانات المالية" : customDirectOrderSteps[2];

  // الحالات والخطوات
  const [step, setStep] = useState<number>(1);
  const [requestType, setRequestType] = useState<string>(mawasim ? "mawasim" : "supplier_one_time");
  const [showAttachmentFields, setShowAttachmentFields] = useState<boolean>(false);

  // حالات أوامر الشراء وخطابات المسؤولية المجتمعية
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string>("");
  const [procurementItems, setProcurementItems] = useState<Array<{
    id: string;
    itemName: string;
    description: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    totalPrice: number;
  }>>([]);
  const [adminFees, setAdminFees] = useState<number>(0);

  // بيانات النموذج
  const [formData, setFormData] = useState({
    fundingSupport: "",
    mainProjectName: mawasim?.draft.mainProjectName ?? "",
    customProjectName: mawasim?.draft.customProjectName ?? "",
    requiredWorksDesc: mawasim?.draft.description ?? "",
    title: mawasim?.draft.title ?? "",
    amount: mawasim?.draft.amount ?? 0,
    dateMiladi: new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
    linkName: "",
    linkUrl: "",
    
    // بيانات المستفيد
    beneficiaryName: singleDraft?.beneficiaryName ?? "",
    beneficiaryBank: singleDraft?.beneficiaryBank ?? "",
    beneficiaryIban: singleDraft?.beneficiaryIban ?? "",
    bankAccountName: singleDraft?.bankAccountName ?? "",
    sadadNumber: "",
    billerCode: "",
    billerName: "",
  });

  // استعلامات TRPC
  const { data: fundingSupportData } = trpc.categories.getCategoryByType.useQuery({ type: "funding_support" });
  const { data: mainProjectsData } = trpc.categories.getCategoryByType.useQuery({ type: "main_projects" });
  const { data: sadadBillersData } = trpc.categories.getCategoryByType.useQuery({ type: "sadad_billers" });
  const { data: allSuppliers } = trpc.suppliers.getActiveSuppliers.useQuery({ includeUnapproved: true });
  const { data: approvedProcurement, isLoading: isLoadingProcurement } = trpc.disbursements.getApprovedProcurementOrders.useQuery(undefined, { enabled: !mawasim });

  // تصفية الأوامر المعتمدة حسب نوع الصرف
  const filteredProcurementOrders = useMemo(() => {
    if (!approvedProcurement) return [];
    if (requestType === "purchase_order") {
      return approvedProcurement.filter((o: any) => o.type === "purchase_order");
    }
    if (requestType === "csr_letter") {
      return approvedProcurement.filter((o: any) => o.type === "csr_letter");
    }
    return [];
  }, [approvedProcurement, requestType]);

  // التحقق مما إذا كان المستند ممرراً عبر الرابط لتثبيته
  const hasUrlOrder = useMemo(() => {
    const params = new URLSearchParams(search);
    return Boolean(params.get("po") || params.get("csr") || params.get("orderNumber") || params.get("letterNumber"));
  }, [search]);

  // استخراج معلمات URL إن وجدت (للربط المباشر من صفحات المشتريات)
  useEffect(() => {
    if (mawasim) return;
    const params = new URLSearchParams(search);
    const poNum = params.get("po");
    const csrNum = params.get("csr");
    const src = params.get("source");
    const ordNum = params.get("orderNumber") || params.get("letterNumber");

    if (poNum) {
      setRequestType("purchase_order");
      setSelectedOrderNumber(poNum.trim());
    } else if (csrNum) {
      setRequestType("csr_letter");
      setSelectedOrderNumber(csrNum.trim());
    } else if (src === "purchase_order" || src === "csr_letter") {
      setRequestType(src);
      if (ordNum) {
        setSelectedOrderNumber(ordNum.trim());
      }
    }
  }, [mawasim, search]);

  // إذا تم اختيار نوع الصرف ولم يتم تحديد رقم المستند بعد، وكان هناك مستند واحد فقط متاح، حدده تلقائياً
  useEffect(() => {
    if ((requestType === "purchase_order" || requestType === "csr_letter") && !selectedOrderNumber && filteredProcurementOrders.length === 1) {
      setSelectedOrderNumber(filteredProcurementOrders[0].orderNumber);
    }
  }, [requestType, selectedOrderNumber, filteredProcurementOrders]);

  const lastLoadedOrderRef = useRef<string | null>(null);

  // عند اختيار أمر شراء أو خطاب مسؤولية مجتمعية: تعبئة البيانات والبنود ووصف الأعمال تلقائياً
  useEffect(() => {
    if (!selectedOrderNumber || !approvedProcurement) return;
    const found = approvedProcurement.find((o: any) => 
      o.orderNumber?.trim().toLowerCase() === selectedOrderNumber?.trim().toLowerCase()
    );
    if (found) {
      const items = Array.isArray(found.items) ? found.items.map((it: any) => {
        const qty = parseFloat(it.quantity || "1");
        const price = parseFloat(it.unitPrice || "0");
        return {
          id: String(it.id),
          itemName: it.itemName || "صنف",
          description: it.description || "",
          quantity: qty,
          unit: it.unit || "وحدة",
          unitPrice: price,
          totalPrice: it.totalPrice ? parseFloat(it.totalPrice) : qty * price,
        };
      }) : [];
      setProcurementItems(items);

      const itemsSum = items.reduce((sum: number, it: any) => sum + (it.totalPrice || 0), 0);
      const totalAmt = itemsSum + (adminFees || 0);

      // إنشاء وصف الأعمال التلقائي من تفاصيل أمر الشراء وبنود التوريد
      const itemsSummary = items
        .map((it: any) => {
          const qty = it.quantity ? ` (${it.quantity} ${it.unit || "وحدة"})` : "";
          const desc = it.description && it.description.trim() !== it.itemName?.trim() ? ` - ${it.description}` : "";
          return `${it.itemName}${qty}${desc}`;
        })
        .filter(Boolean)
        .join("، ");

      let autoWorkDesc = "";
      const sourceNotes = (found.notes || found.description || "").trim();
      const requestWorkDesc = (found.requestWorkDescription || "").trim();

      if (sourceNotes) {
        autoWorkDesc = sourceNotes;
        if (itemsSummary && !autoWorkDesc.includes(itemsSummary)) {
          autoWorkDesc += ` (البنود: ${itemsSummary})`;
        }
      } else if (requestWorkDesc) {
        autoWorkDesc = requestWorkDesc;
        if (itemsSummary && !autoWorkDesc.includes(itemsSummary)) {
          autoWorkDesc += ` - البنود: ${itemsSummary}`;
        }
      } else if (itemsSummary) {
        autoWorkDesc = `توريد وتنفيذ أصناف ومستلزمات: ${itemsSummary}`;
        if (found.mosqueName) {
          autoWorkDesc += ` لصالح (${found.mosqueName})`;
        }
      } else {
        autoWorkDesc = `توريد وتنفيذ الأعمال المطلوبة بموجب ${found.typeLabel} رقم ${found.orderNumber}${found.mosqueName ? ` لصالح (${found.mosqueName})` : ""}`;
      }

      setFormData(prev => ({
        ...prev,
        mainProjectName: prev.mainProjectName || "برنامج سدانة لعمارة المساجد",
        fundingSupport: prev.fundingSupport || "دعم مخصص / سدانة",
        customProjectName: found.mosqueName ? `مشروع سدانة - ${found.mosqueName}` : `طلب سدانة #${found.requestNumber}`,
        title: `${found.typeLabel} رقم ${found.orderNumber} - ${found.supplierName}`,
        requiredWorksDesc: (lastLoadedOrderRef.current !== found.orderNumber || !prev.requiredWorksDesc) ? autoWorkDesc : prev.requiredWorksDesc,
        amount: totalAmt,
        beneficiaryName: found.supplierName || prev.beneficiaryName,
        bankAccountName: found.supplierAccountName || found.supplierName || prev.bankAccountName,
        beneficiaryBank: found.supplierBank || prev.beneficiaryBank,
        beneficiaryIban: found.supplierIban || prev.beneficiaryIban,
      }));
      lastLoadedOrderRef.current = found.orderNumber;
    }
  }, [selectedOrderNumber, approvedProcurement]);

  // حساب مجموع البنود تلقائياً
  const itemsTotal = useMemo(() => {
    return procurementItems.reduce((sum, it) => sum + (it.totalPrice || 0), 0);
  }, [procurementItems]);

  // تحديث المبلغ الإجمالي عند تغير البنود أو الأجور الإدارية
  useEffect(() => {
    if (requestType === "purchase_order" || requestType === "csr_letter") {
      const total = itemsTotal + (Number(adminFees) || 0);
      setFormData(prev => ({ ...prev, amount: total }));
    }
  }, [itemsTotal, adminFees, requestType]);

  // تعديل كمية أو سعر بند
  const handleItemChange = (index: number, field: 'quantity' | 'unitPrice', val: number) => {
    setProcurementItems(prev => {
      const updated = [...prev];
      const it = { ...updated[index] };
      if (field === 'quantity') it.quantity = val;
      if (field === 'unitPrice') it.unitPrice = val;
      it.totalPrice = Math.round((it.quantity * it.unitPrice) * 100) / 100;
      updated[index] = it;
      return updated;
    });
  };

  const createDirectOrderMutation = trpc.disbursements.createDirectOrder.useMutation({
    onSuccess: (data) => {
      toast.success("تم إنشاء أمر الصرف المباشر بنجاح");
      const returnUrl = new URLSearchParams(search).get("returnUrl");
      if (returnUrl) {
        navigate(returnUrl);
      } else {
        navigate("/disbursement-orders");
      }
    },
    onError: (error) => {
      toast.error(`خطأ: ${error.message}`);
    },
  });

  const createMawasimOrder = trpc.mawasim.createDisbursementOrder.useMutation({
    onSuccess: data => {
      toast.success(`تم إصدار أمر الصرف رقم ${data.orderNumber} بنجاح.`);
      void utils.mawasim.staff.invalidate();
      void utils.mawasim.workOrder.invalidate();
      void utils.disbursements.invalidate();
      navigate(mawasim?.returnUrl ?? "/mawasim");
    },
    onError: error => toast.error(error.message),
  });
  const createMawasimSettlement = trpc.mawasim.createSettlement.useMutation({
    onSuccess: data => {
      if (batch) completeSettlementSelection(user?.id, batch.source);
      toast.success(`تم إصدار أمر الصرف رقم ${data.orderNumber}.`);
      void utils.mawasim.settlementCandidates.invalidate();
      void utils.mawasim.staff.invalidate();
      void utils.mawasim.workOrder.invalidate();
      void utils.disbursements.invalidate();
      navigate(canViewDisbursements ? "/disbursement-orders" : batch?.returnUrl ?? "/mawasim", { replace: true });
    },
    onError: error => toast.error(error.message),
  });
  const isSaving = createDirectOrderMutation.isPending || createMawasimOrder.isPending || createMawasimSettlement.isPending;

  // معالجة تغيير اسم المستفيد والبحث عن مورد متطابق للتعبئة التلقائية
  const handleBeneficiaryNameChange = (val: string) => {
    setFormData(prev => {
      const matches = allSuppliers?.filter(s => s.name.trim() === val.trim());
      const matched = batch && matches?.length !== 1 ? undefined : matches?.[0];
      if (mawasim && prev.beneficiaryName.trim() !== val.trim()) {
        return {
          ...prev,
          beneficiaryName: val,
          bankAccountName: matched?.bankAccountName || matched?.name || "",
          beneficiaryBank: matched?.bankName || "",
          beneficiaryIban: matched?.iban || "",
        };
      }
      if (matched) {
        return {
          ...prev,
          beneficiaryName: val,
          bankAccountName: matched.bankAccountName || prev.bankAccountName,
          beneficiaryBank: matched.bankName || prev.beneficiaryBank,
          beneficiaryIban: matched.iban || prev.beneficiaryIban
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

  // تغيير نوع الصرف
  const handleRequestTypeChange = (value: string) => {
    setRequestType(value);
    setSelectedOrderNumber("");
    lastLoadedOrderRef.current = null;
    setProcurementItems([]);
    setAdminFees(0);
    setFormData(prev => ({
      ...prev,
      beneficiaryName: "",
      beneficiaryBank: "",
      beneficiaryIban: "",
      bankAccountName: "",
      sadadNumber: "",
      billerCode: "",
      billerName: "",
      amount: 0,
      title: "",
      requiredWorksDesc: "",
    }));
  };

  // استخراج الحقول الناقصة لإرشاد المستخدم بدقة
  const getMissingFields = () => {
    const missing: string[] = [];
    if (requestType === "purchase_order" || requestType === "csr_letter") {
      if (!selectedOrderNumber) missing.push(requestType === "purchase_order" ? "اختيار أمر الشراء المعتمد" : "اختيار خطاب المسؤولية المعتمد");
      if (procurementItems.length === 0) missing.push("بنود المشتريات المعتمدة");
      if (!formData.title) missing.push("عنوان أمر الصرف");
      if (!formData.requiredWorksDesc) missing.push("وصف الأعمال المطلوبة");
      if (formData.amount <= 0) missing.push("المبلغ الإجمالي المحسوب");
      if (!formData.dateMiladi) missing.push("تاريخ الصرف");
      if (!formData.beneficiaryName) missing.push("اسم المورد / المستفيد");
      if (!formData.beneficiaryBank) missing.push("اسم البنك للمستفيد");
      if (!formData.beneficiaryIban) missing.push("رقم الآيبان (IBAN)");
      return missing;
    }

    if (!formData.mainProjectName) missing.push("اسم المشروع الرئيسي");
    if (!batch && !formData.fundingSupport) missing.push("التمويل / الدعم");
    if (!formData.title) missing.push("عنوان أمر الصرف");
    if (formData.amount <= 0) missing.push("المبلغ الإجمالي");
    if (!formData.dateMiladi) missing.push("تاريخ الصرف");
    if (!formData.customProjectName) missing.push("اسم المشروع المخصص");
    if (!formData.requiredWorksDesc) missing.push("وصف الأعمال المطلوبة");

    if (requestType === "sadad_invoice") {
      if (!formData.billerName) missing.push("اسم المفوتر");
      if (!formData.billerCode) missing.push("رمز المفوتر");
      if (!formData.sadadNumber) missing.push("رقم سداد");
    } else {
      if (!formData.beneficiaryName) missing.push("اسم المستفيد");
      if (!formData.beneficiaryBank) missing.push("اسم البنك");
      if (!formData.beneficiaryIban) missing.push("رقم الآيبان");
      if (!formData.bankAccountName) missing.push("اسم الحساب البنكي");
    }
    return missing;
  };

  // التحقق من صلاحية البيانات للخطوة التالية
  const isNextDisabled = () => {
    return getMissingFields().length > 0;
  };

  const handleNextStep = () => {
    const missing = getMissingFields();
    if (missing.length > 0) {
      toast.error(`يرجى إكمال الحقول التالية للمتابعة: ${missing.join("، ")}`);
      return;
    }
    setStep(2);
  };

  const handleSubmit = () => {
    if (formData.linkUrl.trim()) {
      const url = formData.linkUrl.trim();
      if (!url.startsWith("http://") && !url.startsWith("https://")) {
        toast.error("يرجى إدخال رابط صحيح (يجب أن يبدأ بـ http:// أو https://)");
        return;
      }
    }

    if (batch) {
      if (isSaving) return;
      createMawasimSettlement.mutate({
        ...batch.source,
        entryPoint: batch.entryPoint,
        expectedTotalHalalas: batch.draft.totalHalalas,
        expectedQuantities: batch.draft.quantities,
        beneficiary: { name: formData.beneficiaryName, bank: formData.beneficiaryBank, iban: formData.beneficiaryIban, accountName: formData.bankAccountName },
        formDetails: {
          title: formData.title, description: formData.requiredWorksDesc, customProjectName: formData.customProjectName,
          fundingSupport: formData.fundingSupport, date: formData.dateMiladi,
          ...(formData.linkUrl.trim() ? { attachment: { name: formData.linkName.trim() || "رابط خارجي", url: formData.linkUrl.trim() } } : {}),
        },
      });
      return;
    }

    if (mawasim?.kind === "single") {
      const beneficiaryName = formData.beneficiaryName.trim();
      const supplierId = beneficiaryName === mawasim.draft.beneficiaryName.trim()
        ? mawasim.draft.supplierId
        : allSuppliers?.find(supplier => supplier.name.trim() === beneficiaryName)?.id ?? null;
      createMawasimOrder.mutate({
        ...mawasim.source,
        supplierId,
        title: formData.title,
        description: formData.requiredWorksDesc,
        customProjectName: formData.customProjectName,
        fundingSupport: formData.fundingSupport,
        expectedAmount: formData.amount,
        dateMiladi: formData.dateMiladi,
        beneficiaryName,
        beneficiaryBank: formData.beneficiaryBank,
        beneficiaryIban: formData.beneficiaryIban,
        beneficiaryAccountName: formData.bankAccountName,
        attachment: formData.linkUrl.trim() ? {
          name: formData.linkName.trim() || "رابط خارجي",
          url: formData.linkUrl.trim(),
        } : undefined,
      });
      return;
    }

    const isSadad = requestType === "sadad_invoice";
    const isProcurement = requestType === "purchase_order" || requestType === "csr_letter";
    const selectedProcOrder = approvedProcurement?.find((o: any) => o.orderNumber === selectedOrderNumber);

    const customSupplierMetadata = [{
      name: "custom_supplier_info",
      url: JSON.stringify({
        name: isSadad ? formData.billerName : formData.beneficiaryName,
        bank: isSadad ? formData.billerCode : formData.beneficiaryBank,
        iban: isSadad ? formData.sadadNumber : formData.beneficiaryIban,
        work: formData.title,
        agreedAmount: formData.amount,
        bankAccountName: formData.bankAccountName || "",
        requestType: requestType,
        fundingSupport: formData.fundingSupport,
        mainProjectName: formData.mainProjectName,
        customProjectName: formData.customProjectName || "",
        requiredWorksDesc: formData.requiredWorksDesc || "",
        billerName: isSadad ? formData.billerName : "",
        sadadNumber: isSadad ? formData.sadadNumber : "",
        billerCode: isSadad ? formData.billerCode : "",
        purchaseOrderNumber: requestType === "purchase_order" ? selectedOrderNumber : undefined,
        csrLetterNumber: requestType === "csr_letter" ? selectedOrderNumber : undefined,
        itemsTotal: isProcurement ? itemsTotal : undefined,
        adminFees: isProcurement ? (Number(adminFees) || 0) : undefined,
      }),
      type: "metadata"
    }];

    const attachmentsList = [...customSupplierMetadata];
    if (formData.linkUrl.trim()) {
      attachmentsList.push({
        name: formData.linkName.trim() || "رابط خارجي",
        url: formData.linkUrl.trim(),
        type: "link"
      });
    }

    createDirectOrderMutation.mutate({
      projectId: null,
      requestId: selectedProcOrder?.requestId || null,
      purchaseOrderNumber: requestType === "purchase_order" ? selectedOrderNumber : undefined,
      csrLetterNumber: requestType === "csr_letter" ? selectedOrderNumber : undefined,
      sourceType: isProcurement ? requestType : "direct",
      itemsJson: isProcurement && procurementItems.length > 0 ? JSON.stringify(procurementItems) : undefined,
      itemsTotal: isProcurement ? itemsTotal : undefined,
      adminFees: isProcurement ? (Number(adminFees) || 0) : undefined,
      title: formData.title,
      description: formData.requiredWorksDesc,
      amount: formData.amount,
      dateMiladi: formData.dateMiladi,
      attachments: attachmentsList,
      
      // بيانات المستفيد
      beneficiaryName: isSadad ? formData.billerName : formData.beneficiaryName,
      beneficiaryBank: isSadad ? formData.billerCode : formData.beneficiaryBank,
      beneficiaryIban: isSadad ? formData.sadadNumber : formData.beneficiaryIban,
      beneficiaryAccountName: isSadad ? undefined : formData.bankAccountName,
      paymentMethod: isSadad ? "sadad" : "bank_transfer",
      sadadNumber: isSadad ? formData.sadadNumber : undefined,
      billerCode: isSadad ? formData.billerCode : undefined,
    });
  };

  return (
    <DashboardLayout tabletNavigation>
      <div className="space-y-5 sm:space-y-6 w-full min-w-0 max-w-4xl mx-auto overflow-x-hidden">
        {/* رأس الصفحة */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                if (step === 2) setStep(1);
                else {
                  const returnUrl = backUrl ?? mawasim?.returnUrl ?? new URLSearchParams(search).get("returnUrl");
                  if (returnUrl) {
                    navigate(returnUrl);
                  } else if (typeof window !== "undefined" && window.history.length > 1) {
                    window.history.back();
                  } else {
                    navigate("/disbursement-orders");
                  }
                }
              }}
              className="rounded-xl shrink-0 size-10 max-lg:size-11"
            >
              <ArrowRight className="h-4 w-4" />
            </Button>
            <div className="text-right min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold truncate">إضافة أمر صرف مباشر</h1>
              <p className="text-muted-foreground text-xs sm:text-sm mt-0.5">إنشاء أمر صرف مباشر على الفور للبنود المدعومة</p>
            </div>
          </div>
        </div>

        {/* مؤشر الخطوات */}
        {directMawasim ? <DirectOrderProgress labels={mawasimDirectOrderSteps} firstStep={2} current={step + 2} /> : <div className="w-full bg-white dark:bg-slate-900 border border-border/40 p-3 sm:p-4 rounded-xl flex items-center justify-between gap-2 text-right">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${step === 1 ? 'bg-primary text-white' : 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400'}`}>
              {step === 1 ? 1 + stepOffset : <Check className="w-4 h-4" />}
            </div>
            <span className="text-xs sm:text-sm font-bold leading-tight">{detailsLabel}</span>
          </div>
          <div className="flex-1 border-t border-dashed border-slate-200 dark:border-slate-800 mx-1 sm:mx-4 min-w-[20px]"></div>
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${step === 2 ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
              {2 + stepOffset}
            </div>
            <span className={`text-xs sm:text-sm font-bold leading-tight ${step === 2 ? 'text-primary' : 'text-muted-foreground'}`}>{financialLabel}</span>
          </div>
        </div>}

        {step === 1 ? (
          /* الخطوة الأولى: تعبئة البيانات */
          <div className="space-y-5 sm:space-y-6">
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold">
                  <Coins className="h-4.5 w-4.5 text-primary shrink-0" />
                  تفاصيل الصرف
                </CardTitle>
                <CardDescription className="text-right text-xs text-muted-foreground">حدد نوع الصرف والمشروع والمبلغ</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 sm:space-y-6 p-4 sm:p-6 text-right" dir="rtl">
                {/* خيار نوع طلب الصرف كقائمة منسدلة */}
                <div className="space-y-2 text-right">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">نوع الصرف *</Label>
                  <Select
                    value={requestType}
                    onValueChange={handleRequestTypeChange}
                    disabled={hasUrlOrder || Boolean(mawasim)}
                  >
                    <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full disabled:opacity-75 disabled:cursor-not-allowed" dir="rtl">
                      <SelectValue placeholder="اختر نوع الصرف" />
                    </SelectTrigger>
                    <SelectContent>
                      {mawasim && <SelectItem value="mawasim">مستحقات تنفيذ أعمال برنامج مواسم</SelectItem>}
                      <SelectItem value="supplier_one_time" className="text-right">سداد مورد لمرة واحدة بفاتورة</SelectItem>
                      <SelectItem value="sadad_invoice" className="text-right">فواتير نظام سداد</SelectItem>
                      <SelectItem value="misc_expenses" className="text-right">مصروفات منوعة</SelectItem>
                      <SelectItem value="purchase_order" className="text-right font-bold text-emerald-700 dark:text-emerald-400">أمر شراء معتمد (سدانة)</SelectItem>
                      <SelectItem value="csr_letter" className="text-right font-bold text-sky-700 dark:text-sky-400">خطاب مسؤولية مجتمعية معتمد (سدانة)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* بطاقة تحديد أمر الشراء أو خطاب المسؤولية المجتمعية والبنود */}
                {(requestType === "purchase_order" || requestType === "csr_letter") && (
                  <div className="space-y-4 p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-emerald-500/5 via-primary/5 to-slate-500/5 border-2 border-primary/20">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {requestType === "purchase_order" ? (
                          <ShoppingCart className="w-5 h-5 text-emerald-600 shrink-0" />
                        ) : (
                          <FileText className="w-5 h-5 text-sky-600 shrink-0" />
                        )}
                        <span className="font-bold text-sm text-foreground">
                          {requestType === "purchase_order"
                            ? "اختيار أمر الشراء المعتمد (سدانة)"
                            : "اختيار خطاب المسؤولية المجتمعية المعتمد (سدانة)"}
                        </span>
                      </div>
                      <Badge variant="secondary" className="text-xs shrink-0">
                        {filteredProcurementOrders.length} مستندات معتمدة متاحة
                      </Badge>
                    </div>

                    {/* اختيار المستند المعتمد */}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">
                        {requestType === "purchase_order" ? "أمر الشراء المعتمد *" : "خطاب المسؤولية المجتمعية المعتمد *"}
                      </Label>
                      <Select
                        value={selectedOrderNumber}
                        onValueChange={(val) => setSelectedOrderNumber(val)}
                        disabled={hasUrlOrder}
                      >
                        <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full disabled:opacity-75 disabled:cursor-not-allowed" dir="rtl">
                          <SelectValue placeholder={isLoadingProcurement ? "جاري جلب المستندات المعتمدة..." : "اختر المستند المعتمد للربط..."} />
                        </SelectTrigger>
                        <SelectContent dir="rtl" className="max-h-72">
                          {filteredProcurementOrders.map((ord: any) => (
                            <SelectItem key={ord.orderNumber} value={ord.orderNumber} className="text-right py-2.5">
                              <div className="flex flex-col gap-0.5 text-right">
                                <div className="flex items-center justify-between gap-3">
                                  <span className="font-mono font-bold text-foreground text-xs">{ord.orderNumber}</span>
                                  <span className="text-[11px] text-muted-foreground">{ord.mosqueName}</span>
                                </div>
                                <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
                                  <span>المورد: {ord.supplierName}</span>
                                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                    {ord.itemsCount} أصناف • {ord.itemsTotal.toLocaleString()} ريال
                                  </span>
                                </div>
                                {ord.disbursementOrder && (
                                  <div className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                                    ⚠️ مرتبط بأمر صرف سابق: {ord.disbursementOrder.orderNumber} ({ord.disbursementOrder.status})
                                  </div>
                                )}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {filteredProcurementOrders.length === 0 && !isLoadingProcurement && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>لا توجد {requestType === "purchase_order" ? "أوامر شراء معتمدة" : "خطابات مسؤولية مجتمعية معتمدة"} متاحة حالياً. تأكد من اعتمادها أولاً من قسم المشتريات.</span>
                        </p>
                      )}
                    </div>

                    {/* جدول البنود المشتراة المحسوبة تلقائياً */}
                    {selectedOrderNumber && procurementItems.length > 0 && (
                      <div className="space-y-3 pt-3 border-t border-border/60">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            <Package className="w-4 h-4 text-primary shrink-0" />
                            <span>بنود التوريد والمشتريات المعتمدة ({procurementItems.length} بنود):</span>
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            بيانات البنود معتمدة رسمياً ولا يمكن تعديلها (تحديد الأجور الإدارية فقط متاح أدناه)
                          </span>
                        </div>

                        {/* Mobile items cards */}
                        <div className="md:hidden space-y-2.5">
                          {procurementItems.map((item, idx) => (
                            <div key={item.id || idx} className="p-3 rounded-xl border border-border/80 bg-background space-y-2 text-xs">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <span className="font-bold text-foreground block break-words">{idx + 1}. {item.itemName}</span>
                                  {item.description && (
                                    <span className="text-[11px] text-muted-foreground block mt-0.5 break-words">{item.description}</span>
                                  )}
                                </div>
                                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0 inline-flex items-center gap-1">
                                  {(item.totalPrice || 0).toLocaleString()} <SaudiRiyal className="w-3 h-3" />
                                </span>
                              </div>
                              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/50 text-[11px]">
                                <div className="bg-muted/40 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                                  <span className="text-muted-foreground">الكمية:</span>
                                  <span className="font-mono font-bold">{item.quantity}</span>
                                </div>
                                <div className="bg-muted/40 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
                                  <span className="text-muted-foreground">سعر الوحدة:</span>
                                  <span className="font-mono font-bold">{Number(item.unitPrice || 0).toLocaleString()}</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Desktop & iPad table */}
                        <div className="hidden md:block border border-border/80 rounded-xl overflow-x-auto bg-background">
                          <Table className="text-xs text-right">
                            <TableHeader className="bg-muted/40">
                              <TableRow>
                                <TableHead className="w-8 text-center font-bold">#</TableHead>
                                <TableHead className="font-bold">اسم البند والوصف</TableHead>
                                <TableHead className="w-24 text-center font-bold">الكمية</TableHead>
                                <TableHead className="w-28 text-center font-bold">سعر الوحدة (ر.س)</TableHead>
                                <TableHead className="w-28 text-center font-bold">الإجمالي (ر.س)</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody className="divide-y divide-border">
                              {procurementItems.map((item, idx) => (
                                <TableRow key={item.id || idx}>
                                  <TableCell className="text-center font-mono text-muted-foreground">{idx + 1}</TableCell>
                                  <TableCell>
                                    <div className="font-bold text-foreground">{item.itemName}</div>
                                    {item.description && (
                                      <div className="text-[10px] text-muted-foreground">{item.description}</div>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-center">
                                    <Input
                                      type="number"
                                      value={item.quantity}
                                      disabled
                                      className="h-8 text-center font-mono font-bold text-xs bg-muted/50 text-foreground cursor-not-allowed disabled:opacity-90 border-muted"
                                    />
                                  </TableCell>
                                  <TableCell className="text-center">
                                    <Input
                                      type="number"
                                      value={item.unitPrice}
                                      disabled
                                      className="h-8 text-center font-mono font-bold text-xs bg-muted/50 text-foreground cursor-not-allowed disabled:opacity-90 border-muted"
                                    />
                                  </TableCell>
                                  <TableCell className="text-center font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                    {(item.totalPrice || 0).toLocaleString()} <SaudiRiyal className="w-3 h-3 inline" />
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>

                        {/* ملخص الحسابات وخانة الأجور الإدارية المخصصة */}
                        <div className="p-3.5 bg-background rounded-xl border border-border/80 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                            <div className="space-y-1">
                              <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                                مجموع بنود المشتريات (تلقائي):
                              </Label>
                              <div className="text-lg font-black text-emerald-700 dark:text-emerald-400 font-mono">
                                {itemsTotal.toLocaleString()} <SaudiRiyal className="w-4 h-4 inline" />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                                <span>الأجور الإدارية الإضافية</span>
                                <span className="text-[10px] text-muted-foreground font-normal">(ر.س)</span>
                              </Label>
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                value={adminFees || ""}
                                onChange={(e) => setAdminFees(parseFloat(e.target.value) || 0)}
                                className="h-10 max-md:text-base font-mono font-bold text-right text-xs bg-background border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary"
                              />
                            </div>
                          </div>

                          <div className="pt-2.5 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <span className="text-xs font-black text-foreground block">
                                المبلغ الإجمالي المحسوب لأمر الصرف:
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                (مجموع البنود {itemsTotal.toLocaleString()} + الأجور الإدارية {adminFees.toLocaleString()})
                              </span>
                            </div>
                            <div className="text-xl font-black text-primary font-mono flex items-center gap-1 shrink-0">
                              {formData.amount.toLocaleString()} <SaudiRiyal className="w-5 h-5 inline" />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* اسم المشروع الرئيسي */}
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المشروع الرئيسي *</Label>
                    <Select
                      value={formData.mainProjectName || ""}
                      onValueChange={(value) => setFormData({ ...formData, mainProjectName: value })}
                      disabled={Boolean(mawasim)}
                    >
                      <SelectTrigger className="text-right border-border focus:ring-primary rounded-xl h-11 bg-background w-full" dir="rtl">
                        <SelectValue placeholder="اختر اسم المشروع الرئيسي" />
                      </SelectTrigger>
                      <SelectContent dir="rtl">
                        {mawasim ? <SelectItem value={mawasim.draft.mainProjectName}>{mawasim.draft.mainProjectName}</SelectItem> : mainProjectsData?.values?.map((val: any) => (
                          <SelectItem key={val.id} value={val.valueAr} className="text-right">
                            {val.valueAr}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* التمويل / الدعم */}
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التمويل / الدعم{!batch && " *"}</Label>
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
                </div>

                <div className="space-y-2 text-right">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المشروع المخصص *</Label>
                  <Input
                    placeholder="مثال: ترميم دورات المياه بمسجد الميقات"
                    value={formData.customProjectName}
                    onChange={(e) => setFormData({ ...formData, customProjectName: e.target.value })}
                    className="border-border rounded-xl h-11 text-right focus:ring-primary w-full"
                  />
                </div>

                <div className="space-y-2 text-right">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">وصف الأعمال المطلوبة *</Label>
                  <Textarea
                    placeholder="أدخل وصف الأعمال المطلوبة المصاحبة لأمر الصرف..."
                    value={formData.requiredWorksDesc}
                    onChange={(e) => setFormData(prev => ({ ...prev, requiredWorksDesc: e.target.value }))}
                    rows={3}
                    required
                    className="text-right border-border focus:ring-primary rounded-xl text-xs leading-relaxed bg-background"
                  />
                </div>

                <Separator className="my-2 border-border/40" />

                {/* تفاصيل المبلغ والبيانات المالية */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان أمر الصرف *</Label>
                    <Input
                      placeholder="عنوان مختصر للعملية"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="border-border rounded-xl h-11 text-right"
                    />
                  </div>

                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">المبلغ الإجمالي (<SaudiRiyal className="w-3.5 h-3.5" />) *</Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={formData.amount || ""}
                      readOnly={Boolean(mawasim) || requestType === "purchase_order" || requestType === "csr_letter"}
                      onChange={(e) => {
                        if (!mawasim && requestType !== "purchase_order" && requestType !== "csr_letter") {
                          setFormData({ ...formData, amount: parseFloat(e.target.value) || 0 });
                        }
                      }}
                      className={`border-border rounded-xl h-11 text-right ${
                        (mawasim || requestType === "purchase_order" || requestType === "csr_letter")
                          ? "bg-muted/50 font-mono font-bold text-primary cursor-default"
                          : ""
                      }`}
                    />
                  </div>

                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">تاريخ الصرف (الميلادي) *</Label>
                    <Input
                      type="date"
                      value={formData.dateMiladi}
                      onChange={(e) => setFormData({ ...formData, dateMiladi: e.target.value })}
                      className="border-border rounded-xl h-11 text-right"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800/40 mt-4 space-y-4">
                  <div className="flex items-center gap-2 justify-start">
                    <Checkbox 
                      id="add-external-link" 
                      checked={showAttachmentFields}
                      onCheckedChange={(checked) => {
                        setShowAttachmentFields(!!checked);
                        if (!checked) {
                          setFormData(prev => ({ ...prev, linkName: "", linkUrl: "" }));
                        }
                      }}
                    />
                    <Label htmlFor="add-external-link" className="text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      إضافة رابط لأمر الصرف
                    </Label>
                  </div>

                  {showAttachmentFields && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200/60 dark:border-slate-800/50">
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم الرابط (اختياري)</Label>
                        <Input
                          placeholder="مثال: عرض سعر شركة الأعمال"
                          value={formData.linkName}
                          onChange={(e) => setFormData({ ...formData, linkName: e.target.value })}
                          className="border-border rounded-xl h-11 text-right bg-background"
                        />
                      </div>

                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">الرابط (اختياري)</Label>
                        <Input
                          placeholder="https://example.com/quotation"
                          value={formData.linkUrl}
                          onChange={(e) => setFormData({ ...formData, linkUrl: e.target.value })}
                          className="border-border rounded-xl h-11 text-left bg-background"
                          dir="ltr"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* تفاصيل الجهة المستفيدة ودفعات سداد */}
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold">
                  <Building2 className="h-4.5 w-4.5 text-primary shrink-0" />
                  بيانات المستفيد
                </CardTitle>
                <CardDescription className="text-right text-xs text-muted-foreground">تفاصيل تحويل المبالغ المالية</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 space-y-5 sm:space-y-6 text-right" dir="rtl">
                {requestType === "sadad_invoice" ? (
                  /* واجهة فواتير نظام سداد */
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                        placeholder="رمز المفوتر بالنظام"
                        value={formData.billerCode}
                        onChange={(e) => handleBillerCodeChange(e.target.value)}
                        className="border-border rounded-xl h-11 text-right font-mono bg-background"
                      />
                    </div>

                    <div className="space-y-2 text-right">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المفوتر *</Label>
                      <Input
                        placeholder="أدخل اسم المفوتر"
                        value={formData.billerName}
                        onChange={(e) => setFormData({ ...formData, billerName: e.target.value })}
                        className="border-border rounded-xl h-11 text-right bg-background"
                      />
                    </div>

                    <div className="space-y-2 text-right">
                      <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رقم سداد *</Label>
                      <Input
                        placeholder="رقم الفاتورة للسداد"
                        value={formData.sadadNumber}
                        onChange={(e) => setFormData({ ...formData, sadadNumber: e.target.value })}
                        className="border-border rounded-xl h-11 text-right font-mono bg-background"
                      />
                    </div>
                  </div>
                ) : (
                  /* واجهة التحويل البنكي للموردين والجهات الأخرى */
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المستفيد / المورد *</Label>
                        <Input
                          placeholder="الاسم الثلاثي أو اسم الشركة"
                          list="suppliers-list"
                          value={formData.beneficiaryName}
                          onChange={(e) => handleBeneficiaryNameChange(e.target.value)}
                          className="border-border rounded-xl h-11 text-right"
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
                          placeholder="أدخل اسم الحساب البنكي"
                          value={formData.bankAccountName}
                          onChange={(e) => setFormData({ ...formData, bankAccountName: e.target.value })}
                          className="border-border rounded-xl h-11 text-right"
                        />
                      </div>

                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم البنك للمستفيد *</Label>
                        <Input
                          placeholder="مثال: مصرف الراجحي"
                          value={formData.beneficiaryBank}
                          onChange={(e) => setFormData({ ...formData, beneficiaryBank: e.target.value })}
                          className="border-border rounded-xl h-11 text-right"
                        />
                      </div>

                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رقم الآيبان للمستفيد (IBAN) *</Label>
                        <Input
                          placeholder="SA..."
                          value={formData.beneficiaryIban}
                          onChange={(e) => setFormData({ ...formData, beneficiaryIban: e.target.value.toUpperCase() })}
                          className="border-border rounded-xl h-11 text-left font-mono"
                          dir="ltr"
                        />
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {/* أزرار الانتقال */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t border-border/60">
              <div className="text-xs">
                {isNextDisabled() ? (
                  <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1.5 font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>الحقول المتبقية للمتابعة: {getMissingFields().join(" • ")}</span>
                  </span>
                ) : (
                  <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 font-bold">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>كافة البيانات مكتملة، يمكنك المتابعة للخطوة التالية.</span>
                  </span>
                )}
              </div>
              <Button
                onClick={handleNextStep}
                disabled={isNextDisabled()}
                className="bg-primary hover:bg-primary/95 text-white font-bold h-11 px-8 rounded-xl gap-2 shadow-sm transition-all cursor-pointer"
              >
                <span>{directMawasim ? "التالي · المراجعة" : "الخطوة التالية"}</span>
                <ArrowLeft className="w-4 h-4" />
              </Button>
            </div>
          </div>
        ) : (
          /* الخطوة الثانية: المطابقة والبيانات المالية */
          <div className="space-y-5 sm:space-y-6">
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold">
                  <CheckCircle className="h-4.5 w-4.5 text-primary shrink-0" />
                  {directMawasim ? mawasimDirectOrderSteps[2] : mawasim ? `الخطوة 2: ${financialLabel}` : financialLabel}
                </CardTitle>
                <CardDescription className="text-right text-xs">تأكد من صحة كافة تفاصيل البنود والتحويل المالي المعبأة قبل الإرسال</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 p-4 sm:p-6 text-right" dir="rtl">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">تاريخ الصرف الميلادي *</Label>
                    <Input
                      type="date"
                      value={formData.dateMiladi}
                      readOnly
                      className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                    />
                  </div>
                  
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">التمويل / الدعم *</Label>
                    <Input
                      value={formData.fundingSupport}
                      readOnly
                      className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">المشروع الرئيسي *</Label>
                    <Input
                      value={formData.mainProjectName}
                      readOnly
                      className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                    />
                  </div>

                  <div className="space-y-2 text-right">
                    <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المشروع المخصص *</Label>
                    <Input
                      value={formData.customProjectName}
                      readOnly
                      className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                    />
                  </div>
                </div>

                <div className="space-y-2 text-right">
                  <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">عنوان أمر الصرف *</Label>
                  <Input
                    value={formData.title}
                    readOnly
                    className="text-right border-border focus:ring-0 rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                  />
                </div>
              </CardContent>
            </Card>

            {/* تفاصيل الجهة المستفيدة ودفعات سداد */}
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <div className="text-right space-y-1">
                  <CardTitle className="flex items-center gap-2 text-foreground text-base font-bold justify-start">
                    <Building2 className="h-4.5 w-4.5 text-primary shrink-0" />
                    الدفعة التي سوف تصرف (المستفيد والمبالغ الفعلية)
                  </CardTitle>
                  <CardDescription className="text-right text-xs">تفاصيل تحويل المبالغ المالية الفعلية المستحقة</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 text-right" dir="rtl">
                <div className="p-3.5 sm:p-5 rounded-xl border border-border bg-slate-50/20 dark:bg-slate-900/10 space-y-4 hover:border-primary/30 transition-colors">
                  {requestType === "sadad_invoice" ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم الجهة المفوترة *</Label>
                        <Input
                          value={formData.billerName}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                        />
                      </div>
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رمز المفوتر *</Label>
                        <Input
                          value={formData.billerCode}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-mono font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                        />
                      </div>
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رقم سداد *</Label>
                        <Input
                          value={formData.sadadNumber}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-mono font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم المستفيد / المورد *</Label>
                        <Input
                          value={formData.beneficiaryName}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                        />
                      </div>
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم الحساب البنكي *</Label>
                        <Input
                          value={formData.bankAccountName}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                        />
                      </div>
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">اسم البنك *</Label>
                        <Input
                          value={formData.beneficiaryBank}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                        />
                      </div>
                      <div className="space-y-2 text-right">
                        <Label className="text-right text-xs font-bold text-slate-700 dark:text-slate-300">رقم الآيبان (IBAN) *</Label>
                        <Input
                          value={formData.beneficiaryIban}
                          readOnly
                          className="text-right border-border rounded-xl h-10 font-mono font-bold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900/30 cursor-default"
                          dir="ltr"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>


            {/* ملخص الدفعة والتقرير المالي */}
            <Card className="border-border/60 shadow-sm rounded-xl overflow-hidden bg-white dark:bg-slate-900 py-0 gap-0">
              <CardHeader className="bg-muted/30 border-b border-border/40 p-4 sm:px-6 sm:py-4 text-right">
                <CardTitle className="text-base font-bold flex items-center gap-2 text-foreground justify-start">
                  <Coins className="w-4.5 h-4.5 text-primary shrink-0" />
                  ملخص الصرف والتقرير المالي
                </CardTitle>
                <CardDescription className="text-right text-xs">تفاصيل التدقيق والمجاميع المالية لأمر الصرف المالي</CardDescription>
              </CardHeader>
              <CardContent className="p-4 sm:p-6 space-y-5 sm:space-y-6 text-right" dir="rtl">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 text-right">
                  <div className="space-y-1">
                    <span className="text-[10px] text-muted-foreground block font-bold">اسم المشروع</span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-snug break-words">
                      {formData.customProjectName}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] text-muted-foreground block font-bold">وصف الأعمال المطلوبة</span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 leading-snug whitespace-pre-wrap break-words">
                      {formData.requiredWorksDesc || "—"}
                    </span>
                  </div>
                </div>

                <Separator />

                <div className="p-3.5 sm:p-4 rounded-xl bg-primary/[0.03] border border-primary/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
                  <div className="space-y-1">
                    <span className="text-[10px] text-primary block font-black">إجمالي الدفعة الفعلية التي سوف تصرف</span>
                    <span className="text-xl sm:text-2xl font-black text-primary inline-flex items-center gap-1">
                      {formData.amount.toLocaleString()} <SaudiRiyal className="w-5 h-5 inline" />
                    </span>
                  </div>
                  <div className="text-xs text-right sm:text-left">
                    <span className="text-muted-foreground block text-[10px]">تفقيط المبلغ</span>
                    <span className="font-bold text-foreground block">{numberToArabicText(formData.amount)}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Navigation Actions */}
            <div className="flex flex-col sm:flex-row-reverse items-stretch sm:items-center justify-between border-t border-border/60 pt-4 gap-3">
              <Button
                onClick={handleSubmit}
                disabled={isSaving}
                className="gradient-primary text-white font-bold px-6 sm:px-8 h-11 rounded-xl shadow-sm text-xs sm:text-sm w-full sm:w-auto cursor-pointer"
              >
                {isSaving ? "جاري الحفظ..." : "تأكيد وإنشاء أمر الصرف"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setStep(1)}
                className="text-slate-700 border-border hover:bg-muted font-bold px-4 sm:px-6 h-11 text-xs rounded-xl w-full sm:w-auto cursor-pointer"
              >
                السابق
              </Button>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

import { useRef, useState } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { toast } from "sonner";
import { MawasimMergedWorkOrderReport } from "@/components/MawasimMergedWorkOrderReport";
import { MawasimScheduleReportDocument } from "@/components/MawasimScheduleReport";
import { getWorkOrderSheets, MawasimClosureSheet, MawasimWorkOrderSheet } from "@/components/MawasimWorkOrderSheet";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/contexts/DocumentTitleContext";
import { usePermission } from "@/hooks/usePermission";
import { downloadMawasimWorkOrders } from "@/lib/mawasimWorkOrderPdf";
import { trpc } from "@/lib/trpc";
import { AlertTriangle, ArrowRight, Download, FileCheck2, Loader2, Printer } from "lucide-react";

export default function MawasimWorkOrderPrint() {
  const params = useParams<{ seasonId: string; requestId: string }>();
  const searchStr = useSearch();
  const [, navigate] = useLocation();
  const searchParams = new URLSearchParams(searchStr);
  const modeParam = searchParams.get("mode");
  const mode = modeParam === "closure" || modeParam === "merged" ? modeParam : "work_order";
  const workOrderId = mode === "merged" ? undefined : searchParams.get("workOrderId") || undefined;
  const mergeIds = new Set(searchParams.getAll("orderId"));
  const [mergedAt] = useState(() => new Date());
  const [exporting, setExporting] = useState(false);
  const mergedReport = useRef<HTMLDivElement>(null);

  const canView = usePermission("mawasim.view_requests");
  const canApprove = usePermission("mawasim.approve_requests");
  const canRevoke = usePermission("mawasim.revoke_approval");
  const canSchedule = usePermission("mawasim.schedule_execution");
  const canClose = usePermission("mawasim.issue_closing_order");
  const canDelete = usePermission("mawasim.delete_requests");
  const canViewRequests = canView || canApprove || canRevoke || canSchedule || canClose || canDelete;
  const seasonId = params.seasonId ? parseInt(params.seasonId, 10) : 0;
  const requestId = params.requestId ? parseInt(params.requestId, 10) : 0;

  const { data, isLoading, error } = trpc.mawasim.workOrder.useQuery(
    { seasonId, requestId, workOrderId },
    { enabled: canViewRequests && seasonId > 0 && requestId > 0 },
  );
  const { data: orgSettings } = trpc.organization.getSettings.useQuery();

  const request = data?.request;
  const season = data?.season;
  const selectedWorkOrder = data?.selectedWorkOrder ?? null;
  const closure = mode === "closure" ? selectedWorkOrder?.closure : null;
  const orders = selectedWorkOrder ? [selectedWorkOrder] : (request?.workOrders ?? []).filter(order => order.status === "scheduled" || order.status === "completed");
  const sheets = request && mode === "work_order" ? orders.flatMap(order => getWorkOrderSheets(request, order)) : [];
  const mergedOrders = request && mode === "merged" && request.status !== "rejected"
    ? orders.filter(order => mergeIds.has(order.id) && getWorkOrderSheets(request, order).length > 0)
    : [];
  const invalidMerge = mode === "merged" && (!mergedOrders.length || mergedOrders.length !== mergeIds.size);

  const docTitle = request
    ? `${mode === "merged" ? "تقرير أوامر العمل المدمج" : mode === "closure" ? "تقرير الإغلاق الفعلي" : "أمر العمل"}${selectedWorkOrder ? ` (${selectedWorkOrder.orderNumber})` : ""} - طلب #${request.id} - ${request.mosqueName}`
    : "أمر العمل - برنامج مواسم";

  useDocumentTitle(docTitle);

  const handleBack = () => {
    if (mode === "merged" && seasonId && requestId) {
      navigate(`/mawasim/requests/${seasonId}/${requestId}/orders`);
      return;
    }
    if (window.opener && !window.opener.closed) {
      try {
        window.close();
      } catch {
        // ignore
      }
    }
    navigate(seasonId && requestId ? `/mawasim/requests/${seasonId}/${requestId}` : "/mawasim");
  };

  if (!canViewRequests) {
    return (
      <div className="flex items-center justify-center min-h-screen" dir="rtl">
        <div className="text-center space-y-3">
          <AlertTriangle className="h-12 w-12 text-destructive mx-auto" />
          <h2 className="text-xl font-bold">ليس لديك صلاحية عرض أمر العمل</h2>
          <Button onClick={handleBack}>العودة إلى برنامج مواسم</Button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen" dir="rtl">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !request || !season || invalidMerge || (workOrderId && !selectedWorkOrder) || (mode === "closure" && !selectedWorkOrder?.closure)) {
    return (
      <div className="flex items-center justify-center min-h-screen" dir="rtl">
        <div className="text-center space-y-3">
          <AlertTriangle className="h-12 w-12 text-destructive mx-auto" />
          <h2 className="text-xl font-bold">{invalidMerge ? "تعذّر العثور على أوامر العمل المختارة." : "تعذّر العثور على أمر العمل المطلوب"}</h2>
          {error?.message && <p className="text-sm text-muted-foreground">{error.message}</p>}
          <Button onClick={handleBack}>العودة إلى برنامج مواسم</Button>
        </div>
      </div>
    );
  }

  const handlePrint = () => {
    const prevTitle = document.title;
    document.title = docTitle;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 1000);
  };
  const handleDownload = async () => {
    if (!mergedReport.current || exporting) return;
    setExporting(true);
    try {
      await downloadMawasimWorkOrders([mergedReport.current], `request-${requestId}`);
    } catch {
      toast.error("تعذّر تنزيل التقرير المدمج. يمكنك حفظه من نافذة الطباعة.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 6mm !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            box-sizing: border-box !important;
          }
          html, body {
            width: 100% !important;
            height: auto !important;
            min-height: 100% !important;
            background-color: white !important;
            color: black !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
          }
          .max-w-\\[210mm\\] {
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
            margin: 0 auto !important;
          }
          .print\\:hidden {
            display: none !important;
          }
          .print\\:overflow-visible {
            overflow: visible !important;
          }
          .mawasim-work-order-page + .mawasim-work-order-page { break-before: page; }
        }
      `}</style>

      {/* شريط التحكم العلوي مثل صفحة طباعة تقرير الإنجاز */}
      <div className="print:hidden sticky top-0 z-50 w-full border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur-md" dir="rtl">
        <div className="mx-auto flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={handleBack}
              className="min-h-10 cursor-pointer border bg-white px-3 text-xs font-semibold shadow-xs sm:px-4 sm:text-sm"
            >
              <ArrowRight className="ml-1.5 h-4 w-4 shrink-0" />
              {mode === "merged" ? "رجوع إلى اختيار الأوامر" : "رجوع للطلب"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === "merged" && (
              <Button type="button" variant="outline" disabled={exporting} onClick={() => void handleDownload()}>
                {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                تنزيل PDF
              </Button>
            )}
            {mode === "work_order" && selectedWorkOrder?.closure && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate(`/mawasim/requests/${seasonId}/${requestId}/print?${new URLSearchParams({ workOrderId: selectedWorkOrder.id, mode: "closure" })}`)}
                className="h-9 text-xs cursor-pointer"
              >
                <FileCheck2 className="ml-1 h-3.5 w-3.5" />
                تقرير الإغلاق
              </Button>
            )}
            <Button
              type="button"
              onClick={handlePrint}
              className="min-h-10 cursor-pointer bg-[#1a5f4a] px-3 text-xs font-semibold text-white shadow-sm hover:bg-[#1a5f4a]/90 sm:px-4 sm:text-sm"
            >
              <Printer className="ml-1.5 h-4 w-4 shrink-0" />
              <span>طباعة / حفظ PDF</span>
            </Button>
          </div>
        </div>
      </div>

      {/* صفحة المستند المستقلة */}
      <div className="min-h-screen overflow-x-hidden bg-slate-50/70 font-sans print:overflow-visible print:bg-white print:p-0" dir="rtl">
        <div className="mx-auto w-full max-w-[210mm] p-2.5 sm:p-6 md:p-8 print:max-w-none print:p-0">
          {mode === "merged" ? (
            <div ref={mergedReport}><MawasimMergedWorkOrderReport request={request} orders={mergedOrders} mergedAt={mergedAt} branding={orgSettings} /></div>
          ) : closure && selectedWorkOrder ? (
            <MawasimClosureSheet request={request} orderNumber={selectedWorkOrder.orderNumber} closure={closure} branding={orgSettings} />
          ) : sheets.length > 0 ? sheets.map(sheet => (
            <div key={sheet.key} className="mawasim-work-order-page mb-5 print:mb-0">
              <MawasimWorkOrderSheet sheet={sheet} branding={orgSettings} />
            </div>
          )) : <MawasimScheduleReportDocument
            request={request}
            season={season}
            workOrder={selectedWorkOrder}
            mode={mode}
            orgSettings={orgSettings}
          />}
        </div>
      </div>
    </>
  );
}

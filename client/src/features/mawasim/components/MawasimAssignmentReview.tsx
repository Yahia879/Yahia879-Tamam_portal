import { useEffect, useRef, useState } from "react";
import { ArrowRight, Printer } from "lucide-react";
import type { inferRouterInputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import { MawasimMergedWorkOrderReport } from "@/components/MawasimMergedWorkOrderReport";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";

type ReportOrders =
  inferRouterInputs<AppRouter>["mawasim"]["assignmentPreview"]["orders"];

const printStyles = `
  @media print {
    @page { size: A4 portrait; margin: 8mm 6mm; }
    body:has([data-mawasim-assignment-print])
      *:not([data-mawasim-assignment-print], [data-mawasim-assignment-print] *, :has([data-mawasim-assignment-print])) {
      display: none !important;
    }
    html:has([data-mawasim-assignment-print]),
    body:has([data-mawasim-assignment-print]),
    body :has([data-mawasim-assignment-print]) {
      display: block !important;
      position: static !important;
      width: 100% !important;
      max-width: none !important;
      height: auto !important;
      min-height: 0 !important;
      max-height: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      overflow: visible !important;
      background: white !important;
    }
    [data-mawasim-assignment-print] { margin: 0 !important; }
  }
`;

export function MawasimAssignmentReview({
  orders,
  onBack,
}: {
  orders: ReportOrders;
  onBack: () => void;
}) {
  const [mergedAt] = useState(() => new Date());
  const review = useRef<HTMLElement>(null);
  useEffect(() => {
    review.current?.focus();
  }, []);
  const report = trpc.mawasim.assignmentPreview.useQuery(
    { orders },
    { retry: false }
  );
  const { data: branding, isLoading: brandingLoading } =
    trpc.organization.getSettings.useQuery();
  const ready =
    Boolean(report.data?.length) && !report.error && !brandingLoading;

  return (
    <section
      ref={review}
      tabIndex={-1}
      className="mx-auto max-w-[210mm] space-y-3 focus:outline-none"
      aria-label="المرحلة الثانية · مراجعة التقرير"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <ArrowRight aria-hidden="true" /> رجوع إلى اختيار الأوامر
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!ready}
          onClick={() => window.print()}
        >
          <Printer aria-hidden="true" /> طباعة التقرير
        </Button>
      </div>

      {report.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive"
        >
          {report.error.message}
        </p>
      ) : ready && report.data ? (
        <div data-mawasim-assignment-print>
          <style>{printStyles}</style>
          <MawasimMergedWorkOrderReport
            requests={report.data}
            mergedAt={mergedAt}
            branding={branding}
          />
        </div>
      ) : (
        <p
          role="status"
          className="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
        >
          جارٍ تجهيز تقرير أوامر العمل…
        </p>
      )}
    </section>
  );
}

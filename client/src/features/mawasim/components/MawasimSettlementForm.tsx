import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight, Banknote, FileText } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { seasonalServices } from "@shared/mawasim";
import type { SettlementSelection } from "../utils/settlementSelection";
import { MawasimSupplierSelect } from "./MawasimSupplierSelect";

const display = (value: number) => value.toLocaleString("ar-SA", { maximumFractionDigits: 2 });

export function MawasimSettlementForm({ selection, backUrl, onComplete }: {
  selection: SettlementSelection;
  backUrl: string;
  onComplete: (payment: { id: number; orderNumber: string }) => void;
}) {
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const draft = { ...selection, supplierId: supplierId ?? 0 };
  const utils = trpc.useUtils();
  const preview = trpc.mawasim.settlementDraft.useQuery(draft, { enabled: supplierId !== null, retry: false });
  const issue = trpc.mawasim.createSettlement.useMutation({
    onSuccess: result => {
      void utils.mawasim.settlementCandidates.invalidate();
      void utils.mawasim.staff.invalidate();
      void utils.mawasim.workOrder.invalidate();
      void utils.disbursements.invalidate();
      toast.success(`تم إصدار أمر الصرف ${result.orderNumber}.`);
      onComplete(result);
    },
    onError: error => {
      toast.error(error.message);
      void preview.refetch();
    },
  });
  const data = supplierId === null || preview.isError ? undefined : preview.data;

  return (
    <Card className="border-border/60 shadow-xs">
      <CardHeader className="flex flex-wrap items-start justify-between gap-3 space-y-0 sm:flex-row">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2 text-base"><Banknote className="size-5 text-teal-700 dark:text-teal-400" /> إنشاء أمر صرف</CardTitle>
          <CardDescription>راجع جهة الصرف والتقارير والبنود قبل إصدار الأمر للاعتماد.</CardDescription>
        </div>
        {issue.isPending ? <Button variant="outline" disabled><ArrowRight className="size-4" /> العودة إلى أوامر الإغلاق</Button>
          : <Button asChild variant="outline"><Link href={backUrl}><ArrowRight className="size-4" /> العودة إلى أوامر الإغلاق</Link></Button>}
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="max-w-lg">
          <MawasimSupplierSelect seasonId={selection.seasonId} supplierId={supplierId} onChange={setSupplierId} disabled={issue.isPending} />
        </div>
        {supplierId === null && <p className="text-sm text-muted-foreground">اختر المورد أو المقاول لتعبئة بيانات أمر الصرف.</p>}
        {preview.isLoading && <p role="status" className="text-sm text-muted-foreground">جاري تعبئة أمر الصرف…</p>}
        {preview.isError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{preview.error.message}</p>}
        {data && (
          <form className="space-y-5" onSubmit={event => {
            event.preventDefault();
            if (issue.isPending || preview.isFetching || data.paymentPreview) return;
            issue.mutate({ ...draft, expectedTotalHalalas: data.totalHalalas, expectedQuantities: data.quantities });
          }}>
            <section aria-label="بيانات أمر الصرف" className="space-y-3 rounded-xl border bg-muted/25 p-4">
              {data.paymentPreview && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-sm font-semibold">تقارير تجريبية لمعاينة النموذج فقط.</p>}
              <h3 className="font-bold">{data.title}</h3>
              <p className="text-sm text-muted-foreground">{data.description}</p>
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div><dt className="text-xs text-muted-foreground">الموسم</dt><dd className="font-semibold">{data.seasonTitle}</dd></div>
                <div><dt className="text-xs text-muted-foreground">المورد / المقاول</dt><dd className="font-semibold">{data.supplierName}</dd></div>
                <div><dt className="text-xs text-muted-foreground">اسم صاحب الحساب</dt><dd className="font-semibold">{data.accountName}</dd></div>
                <div><dt className="text-xs text-muted-foreground">البنك / آخر أرقام الآيبان</dt><dd className="font-semibold">{data.bank} · <bdi>•••• {data.ibanLastFour}</bdi></dd></div>
              </dl>
            </section>
            <div className="overflow-hidden rounded-xl border">
              <Table>
                <TableHeader><TableRow>
                  <TableHead className="text-right">الخدمة</TableHead><TableHead className="text-right">الكمية</TableHead>
                  <TableHead className="text-right">سعر الوحدة</TableHead><TableHead className="text-right">المبلغ</TableHead>
                </TableRow></TableHeader>
                <TableBody>{data.items.map(item => <TableRow key={item.id}>
                  <TableCell>{item.itemName}</TableCell>
                  <TableCell>{display(item.quantity)} {item.unit}</TableCell>
                  <TableCell>{display(item.unitPrice)} ريال</TableCell>
                  <TableCell>{display(item.totalPrice)} ريال</TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </div>
            <section aria-label="التقارير المدرجة" className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-bold"><FileText className="size-4 text-primary" /> أوامر الإغلاق المدرجة ({data.reports.length})</h3>
              <ul className="max-h-52 divide-y overflow-auto rounded-xl border text-sm">
                {data.reports.map(report => <li key={`${report.requestId}:${report.workOrderId}`} className="flex flex-wrap justify-between gap-2 px-3 py-2.5">
                  <span className="font-medium">{report.mosqueName}</span><span className="text-muted-foreground"><bdi>{report.orderNumber}</bdi> · <bdi>{report.closedAt}</bdi></span>
                </li>)}
              </ul>
            </section>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-teal-600/10 p-4">
              <div className="space-y-1">
                <p className="text-sm font-bold">المبلغ الإجمالي {display(data.totalHalalas / 100)} ريال</p>
                <p className="text-xs text-muted-foreground">{data.services.map(service => `${seasonalServices[service].label} ${display((data.quantities[service] ?? 0) / 100)} ${seasonalServices[service].unit}`).join(" · ")}</p>
              </div>
              <Button type="submit" disabled={data.paymentPreview || issue.isPending || preview.isFetching}>{issue.isPending ? "جاري الإصدار…" : "إصدار أمر الصرف للاعتماد"}</Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

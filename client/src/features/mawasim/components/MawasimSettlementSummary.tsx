import { FileText } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type MawasimSettlementDraft = inferRouterOutputs<AppRouter>["mawasim"]["settlementDraft"];

const display = (value: number) => value.toLocaleString("ar-SA", { maximumFractionDigits: 2 });

export function MawasimSettlementSummary({ draft }: { draft: MawasimSettlementDraft }) {
  return (
    <Card className="gap-3 rounded-xl border-border/60 shadow-sm">
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="size-4 text-primary" /> بنود أوامر الإغلاق</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {draft.paymentPreview && <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-sm font-semibold">تقارير تجريبية لمعاينة النموذج فقط.</p>}
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead className="text-right">الخدمة</TableHead><TableHead className="text-right">الكمية</TableHead><TableHead className="text-right">سعر الوحدة</TableHead><TableHead className="text-right">المبلغ</TableHead></TableRow></TableHeader>
            <TableBody>{draft.items.map(item => <TableRow key={item.id}>
              <TableCell>{item.itemName}</TableCell><TableCell>{display(item.quantity)} {item.unit}</TableCell>
              <TableCell>{display(item.unitPrice)} ريال</TableCell><TableCell>{display(item.totalPrice)} ريال</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>
        <details className="rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold">أوامر الإغلاق المدرجة ({draft.reports.length})</summary>
          <ul className="mt-2 max-h-52 divide-y overflow-auto">
            {draft.reports.map(report => <li key={`${report.requestId}:${report.workOrderId}`} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{report.mosqueName}</span><span className="text-muted-foreground"><bdi>{report.orderNumber}</bdi> · <bdi>{report.closedAt}</bdi></span>
            </li>)}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}

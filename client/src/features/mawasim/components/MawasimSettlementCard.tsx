import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Banknote } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { seasonalServices } from "@shared/mawasim";
import { MAX_MAWASIM_SETTLEMENT_REPORTS, mawasimBatchServiceSchema, type MawasimBatchService } from "@shared/mawasimPayments";
import { MawasimSupplierSelect } from "./MawasimSupplierSelect";
import { MawasimWaterBalance } from "./MawasimWaterBalance";

function number(value: number) {
  return value.toLocaleString("ar-SA", { maximumFractionDigits: 2 });
}

function entryKey(entry: { requestId: number; workOrderId: string }) {
  return `${entry.requestId}:${entry.workOrderId}`;
}

export function MawasimSettlementCard({ seasonId, canManageStock }: { seasonId: number; canManageStock: boolean }) {
  const [service, setService] = useState<MawasimBatchService>("water");
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState<{
    entries: { requestId: number; workOrderId: string }[];
    amountHalalas: number;
    quantityHundredths: number;
    includesUnassigned: boolean;
    payee: string;
  }>();
  const [result, setResult] = useState<{ id: number; orderNumber: string }>();
  const utils = trpc.useUtils();
  const filter = { seasonId, service, supplierId: supplierId ?? 0 };
  const query = trpc.mawasim.settlementCandidates.useQuery(filter, { enabled: supplierId !== null });
  const rows = query.data ?? [];
  const chosen = rows.filter(row => selected.has(entryKey(row)));
  const totalHalalas = chosen.reduce((sum, row) => sum + row.amountHalalas, 0);
  const totalQuantity = chosen.reduce((sum, row) => sum + row.quantityHundredths, 0);
  const unit = seasonalServices[service].unit;
  const issue = trpc.mawasim.createSettlement.useMutation({
    onSuccess: payment => {
      setConfirmation(undefined);
      setSelected(new Set());
      setResult(payment);
      void utils.mawasim.settlementCandidates.invalidate();
      void utils.mawasim.staff.invalidate();
      void utils.mawasim.workOrder.invalidate();
      void utils.disbursements.invalidate();
      toast.success(`تم إصدار أمر الصرف المجمّع ${payment.orderNumber}.`);
    },
    onError: error => {
      setConfirmation(undefined);
      void query.refetch();
      toast.error(error.message);
    },
  });
  const canReview = supplierId !== null && totalHalalas > 0 && !query.isFetching && !query.isError && !issue.isPending;
  const selectableCount = Math.min(rows.length, MAX_MAWASIM_SETTLEMENT_REPORTS);
  const selectedAll = chosen.length === selectableCount;

  return (
    <Card id="settlements" className="scroll-mt-24 border-border/60 shadow-xs">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Banknote className="size-5 text-teal-700 dark:text-teal-400" /> دفعات مواسم ورصيد السقيا</CardTitle>
        <CardDescription>اختر جهة الصرف والخدمة واجمع تقارير الإغلاق المستحقة في دفعة واحدة.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <MawasimSupplierSelect seasonId={seasonId} supplierId={supplierId} disabled={issue.isPending} onChange={id => {
            setSupplierId(id);
            setSelected(new Set());
          }} />
          <div className="space-y-2">
            <Label htmlFor="mawasim-settlement-service" className="text-xs font-bold">الخدمة</Label>
            <Select value={service} disabled={issue.isPending} onValueChange={value => {
              setService(mawasimBatchServiceSchema.parse(value));
              setSelected(new Set());
            }}>
              <SelectTrigger id="mawasim-settlement-service"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="water">{seasonalServices.water.label}</SelectItem>
                <SelectItem value="carpet">{seasonalServices.carpet.label}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {supplierId && service === "water" && <MawasimWaterBalance key={supplierId} seasonId={seasonId} supplierId={supplierId} canManage={canManageStock} />}
        {supplierId && (
          <section aria-label="تقارير الإغلاق المستحقة" className="space-y-3">
            {query.isLoading && <p role="status" className="text-sm text-muted-foreground">جاري تحميل تقارير الإغلاق…</p>}
            {query.isError && <p role="alert" className="text-sm text-destructive">تعذّر تحميل تقارير الإغلاق المستحقة.</p>}
            {query.isSuccess && rows.length === 0 && <p className="text-sm text-muted-foreground">لا توجد تقارير إغلاق مستحقة لهذا الاختيار.</p>}
            {query.isSuccess && rows.length > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">تقارير الإغلاق المستحقة ({number(rows.length)})</h3>
                  <Button type="button" size="sm" variant="outline" disabled={issue.isPending} onClick={() => {
                    setSelected(selectedAll ? new Set() : new Set(rows.slice(0, selectableCount).map(entryKey)));
                  }}>{selectedAll ? "إلغاء تحديد الكل" : selectableCount === rows.length ? "تحديد الكل" : `تحديد أول ${number(selectableCount)} تقرير`}</Button>
                </div>
                <ul className="max-h-80 divide-y overflow-auto rounded-lg border">
                  {rows.map(row => (
                    <li key={entryKey(row)}>
                      <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-sm">
                        <Checkbox checked={selected.has(entryKey(row))} disabled={issue.isPending || (selectedAll && !selected.has(entryKey(row)))} onCheckedChange={checked => setSelected(previous => {
                          const next = new Set(previous);
                          if (checked === true) next.add(entryKey(row));
                          else next.delete(entryKey(row));
                          return next;
                        })} />
                        <span className="min-w-0">
                          <span className="block font-semibold">{row.mosqueName}</span>
                          <span className="text-xs text-muted-foreground"><bdi>{row.orderNumber}</bdi> · <bdi>{row.closedAt}</bdi>{row.unassigned ? " · يحتاج تأكيد الجهة" : ""}</span>
                        </span>
                        <span className="text-end tabular-nums">
                          <span className="block">{number(row.quantityHundredths / 100)} {unit}</span>
                          <span className="text-xs text-muted-foreground">{number(row.amountHalalas / 100)} ريال</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-bold">{number(chosen.length)} تقرير · {number(totalQuantity / 100)} {unit} · {number(totalHalalas / 100)} ريال</p>
                  <Button type="button" disabled={!canReview} onClick={() => setConfirmation({
                    entries: chosen.map(({ requestId, workOrderId }) => ({ requestId, workOrderId })),
                    amountHalalas: totalHalalas, quantityHundredths: totalQuantity,
                    includesUnassigned: chosen.some(row => row.unassigned),
                    payee: utils.mawasim.paymentSuppliers.getData({ seasonId })?.find(supplier => supplier.id === supplierId)?.name ?? "الجهة المختارة",
                  })}>مراجعة إصدار الدفعة</Button>
                </div>
              </>
            )}
          </section>
        )}
        {result && <Button asChild variant="outline"><Link href={`/disbursement-orders/${result.id}/print`}>عرض أمر الصرف <bdi>{result.orderNumber}</bdi></Link></Button>}
      </CardContent>
      <AlertDialog open={Boolean(confirmation)} onOpenChange={open => { if (!open && !issue.isPending) setConfirmation(undefined); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader className="text-right sm:text-right">
            <AlertDialogTitle>إصدار أمر صرف مجمّع</AlertDialogTitle>
            {confirmation && <AlertDialogDescription>
              إصدار أمر قيد الاعتماد لـ{number(confirmation.entries.length)} تقرير، بإجمالي {number(confirmation.quantityHundredths / 100)} {unit} ومبلغ {number(confirmation.amountHalalas / 100)} ريال لحساب {confirmation.payee}.
              {confirmation.includesUnassigned && " بتأكيدك تربط التقارير غير المسندة بهذه الجهة."}
            </AlertDialogDescription>}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={issue.isPending}>رجوع</AlertDialogCancel>
            <Button disabled={!confirmation || issue.isPending} onClick={() => confirmation && issue.mutate({
              ...filter,
              entries: confirmation.entries,
              expectedTotalHalalas: confirmation.amountHalalas,
              expectedQuantityHundredths: confirmation.quantityHundredths,
            })}>{issue.isPending ? "جاري الإصدار…" : "تأكيد الإصدار"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

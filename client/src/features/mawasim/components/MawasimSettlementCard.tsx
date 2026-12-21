import { useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Banknote, ClipboardCheck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { seasonalServiceIds, seasonalServices, type SeasonalService } from "@shared/mawasim";
import { MAX_MAWASIM_SETTLEMENT_REPORTS, settlementSelectionSchema } from "@shared/mawasimPayments";
import { readSettlementSelection, saveSettlementSelection, type SettlementSelection } from "../utils/settlementSelection";

const entryKey = (entry: SettlementSelection["entries"][number]) => `${entry.requestId}:${entry.workOrderId}`;
const formatNumber = (value: number) => value.toLocaleString("ar-SA", { maximumFractionDigits: 2 });

export function MawasimSettlementCard({ seasonId }: { seasonId: number }) {
  const [, navigate] = useLocation();
  const search = useSearch();
  const { user } = useAuth();
  const page = `/mawasim?seasonId=${seasonId}&tab=disbursements`;
  const preview = new URLSearchParams(search).get("preview") === "1";
  const [saved] = useState(() => readSettlementSelection(user?.id, seasonId));
  const [services, setServices] = useState<SeasonalService[]>(saved?.services ?? seasonalServiceIds);
  const [selected, setSelected] = useState(() => new Set(saved?.entries.map(entryKey) ?? []));
  const query = trpc.mawasim.settlementCandidates.useQuery({ seasonId, services });
  const candidates = query.isSuccess ? query.data : [];
  const rows = candidates.filter(row => Boolean(row.paymentPreview) === preview);
  const chosen = rows.filter(row => selected.has(entryKey(row)));
  const selectedAmount = chosen.reduce((sum, row) => sum + row.amountHalalas, 0);
  const selectionLimit = Math.min(rows.length, MAX_MAWASIM_SETTLEMENT_REPORTS);
  const selectedAll = chosen.length > 0 && chosen.length === selectionLimit;

  function openDraft() {
    const parsed = settlementSelectionSchema.safeParse({ seasonId, services, entries: chosen.map(({ requestId, workOrderId }) => ({ requestId, workOrderId })) });
    if (!parsed.success || query.isFetching) return;
    if (!saveSettlementSelection(user?.id, parsed.data)) {
      toast.error("تعذّر حفظ أوامر الإغلاق المحددة في هذه الجلسة.");
      return;
    }
    navigate(`/disbursement-orders/new-direct?source=mawasim-settlement&seasonId=${seasonId}${preview ? "&preview=1" : ""}`);
  }

  return (
    <Card className="border-border/60 shadow-xs">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><ClipboardCheck className="size-5 text-teal-700 dark:text-teal-400" /> أوامر الإغلاق المستحقة</CardTitle>
        <CardDescription>حدّد أوامر الإغلاق من خدمة واحدة أو عدة خدمات، ثم اختر المورد في نموذج إنشاء أمر الصرف.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {(preview || candidates.some(row => row.paymentPreview)) && (
            <Button type="button" size="sm" variant={preview ? "secondary" : "outline"} aria-pressed={preview} onClick={() => {
              setSelected(new Set());
              navigate(preview ? page : `${page}&preview=1`);
            }}>{preview ? "العودة إلى التقارير الفعلية" : "عرض التقارير التجريبية"}</Button>
          )}
          <Button asChild size="sm" variant="outline"><Link href={`/disbursement-orders/new-direct?source=mawasim-stock&seasonId=${seasonId}`}>رصيد السقيا المسبق</Link></Button>
        </div>
        <div role="group" aria-label="فلترة أوامر الإغلاق حسب الخدمة" className="flex flex-wrap gap-2">
          <Button type="button" variant={services.length === seasonalServiceIds.length ? "default" : "outline"} size="sm" aria-pressed={services.length === seasonalServiceIds.length}
            onClick={() => { setServices(seasonalServiceIds); setSelected(new Set()); }}>كل الخدمات</Button>
          {seasonalServiceIds.map(service => {
            const active = services.length < seasonalServiceIds.length && services.includes(service);
            return <Button key={service} type="button" size="sm" variant={active ? "secondary" : "outline"} aria-pressed={active} onClick={() => {
              const next = services.length === seasonalServiceIds.length ? [service] : active ? services.filter(item => item !== service) : [...services, service];
              setServices(next.length ? next : seasonalServiceIds);
              setSelected(new Set());
            }}>{seasonalServices[service].label}</Button>;
          })}
        </div>
        {preview && <Badge variant="secondary">تقارير تجريبية للمعاينة</Badge>}
        {query.isLoading && <p role="status" className="text-sm text-muted-foreground">جاري تحميل أوامر الإغلاق…</p>}
        {query.isError && <p role="alert" className="text-sm text-destructive">تعذّر تحميل أوامر الإغلاق المستحقة.</p>}
        {query.isSuccess && !rows.length && <p className="text-sm text-muted-foreground">لا توجد أوامر إغلاق مستحقة لهذا الاختيار.</p>}
        {rows.length > 0 && (
          <section aria-label="اختيار أوامر الإغلاق" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">{formatNumber(rows.length)} أمر إغلاق</h3>
              <Button type="button" size="sm" variant="outline" onClick={() => {
                setSelected(selectedAll ? new Set() : new Set(rows.slice(0, selectionLimit).map(entryKey)));
              }}>{selectedAll ? "إلغاء تحديد الكل" : selectionLimit === rows.length ? "تحديد الكل" : `تحديد أول ${formatNumber(selectionLimit)} أمر`}</Button>
            </div>
            <ul className="max-h-96 divide-y overflow-auto rounded-xl border">
              {rows.map(row => {
                const checked = selected.has(entryKey(row));
                return <li key={entryKey(row)}>
                  <label className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-3 text-sm has-[:enabled]:cursor-pointer">
                    <Checkbox checked={checked} disabled={selectedAll && !checked} onCheckedChange={value => setSelected(previous => {
                      const next = new Set(previous);
                      if (value === true) next.add(entryKey(row));
                      else next.delete(entryKey(row));
                      return next;
                    })} />
                    <span className="min-w-0 space-y-1">
                      <span className="block font-bold">{row.mosqueName}</span>
                      <span className="block text-xs text-muted-foreground"><bdi>{row.orderNumber}</bdi> · <bdi>{row.closedAt}</bdi> · {row.contractorName || "جهة غير مسندة"}</span>
                      <span className="flex flex-wrap gap-1">
                        {seasonalServiceIds.filter(service => row.quantities[service] !== undefined).map(service => (
                          <Badge key={service} variant="secondary">{seasonalServices[service].label} · {formatNumber(row.quantities[service]! / 100)} {seasonalServices[service].unit}</Badge>
                        ))}
                      </span>
                    </span>
                    <span className="text-end font-bold tabular-nums">{formatNumber(row.amountHalalas / 100)} ريال</span>
                  </label>
                </li>;
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-700/15 bg-teal-700/5 p-3">
              <span className="text-sm font-semibold">المحدد {formatNumber(chosen.length)} · الإجمالي {formatNumber(selectedAmount / 100)} ريال</span>
              <Button type="button" disabled={!chosen.length || query.isFetching} onClick={openDraft}><Banknote className="size-4" /> إنشاء أمر صرف</Button>
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

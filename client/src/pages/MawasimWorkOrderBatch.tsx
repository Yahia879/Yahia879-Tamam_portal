import { useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowRight, Eye } from "lucide-react";
import DashboardLayout from "@/components/DashboardLayout";
import { getWorkOrderSheets } from "@/components/MawasimWorkOrderSheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { usePermission } from "@/hooks/usePermission";
import { trpc } from "@/lib/trpc";

export default function MawasimWorkOrderBatch() {
  const params = useParams<{ seasonId: string; requestId: string }>();
  const seasonId = Number(params.seasonId);
  const requestId = Number(params.requestId);
  const valid = Number.isSafeInteger(seasonId) && seasonId > 0 && Number.isSafeInteger(requestId) && requestId > 0;
  const canView = usePermission("mawasim.view_requests");
  const canApprove = usePermission("mawasim.approve_requests");
  const canRevoke = usePermission("mawasim.revoke_approval");
  const canSchedule = usePermission("mawasim.schedule_execution");
  const canClose = usePermission("mawasim.issue_closing_order");
  const canDelete = usePermission("mawasim.delete_requests");
  const canPrint = canView || canApprove || canRevoke || canSchedule || canClose || canDelete;
  const [excluded, setExcluded] = useState<string[]>([]);
  const query = trpc.mawasim.workOrder.useQuery({ seasonId, requestId }, { enabled: valid && canPrint });
  const request = query.data?.request;
  const orders = request && request.status !== "rejected"
    ? (request.workOrders ?? [])
      .filter(order => order.status === "scheduled" || order.status === "completed")
      .map(order => ({ order, sheets: getWorkOrderSheets(request, order) }))
      .filter(({ sheets }) => sheets.length > 0)
    : [];
  const selected = orders.filter(({ order }) => !excluded.includes(order.id));
  const printPath = `/mawasim/requests/${seasonId}/${requestId}/print`;
  const mergeParams = new URLSearchParams({ mode: "merged" });
  selected.forEach(({ order }) => mergeParams.append("orderId", order.id));

  return (
    <DashboardLayout tabletNavigation>
      <div dir="rtl" className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        <Button asChild variant="outline"><Link href={valid ? `/mawasim/requests/${seasonId}/${requestId}` : "/mawasim"}><ArrowRight className="size-4" /> رجوع إلى الطلب</Link></Button>
        <header>
          <h1 className="text-xl font-bold">تجميع أوامر عمل الطلب {valid && <bdi dir="ltr">#{requestId}</bdi>}</h1>
          {request && <p className="mt-1 text-sm text-muted-foreground">{request.mosqueName}</p>}
        </header>
        {!valid || !canPrint ? <p role="alert">تعذّر عرض أوامر العمل لهذا الطلب.</p> : (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
              <Button type="button" variant="outline" disabled={!orders.length}
                onClick={() => setExcluded(selected.length === orders.length ? orders.map(({ order }) => order.id) : [])}>
                {selected.length === orders.length && orders.length > 0 ? "إلغاء تحديد الكل" : "تحديد الكل"}
              </Button>
              {selected.length > 0 ? (
                <Button asChild>
                  <Link href={`${printPath}?${mergeParams}`}><Eye className="size-4" /> معاينة التقرير المدمج ({selected.length})</Link>
                </Button>
              ) : <Button type="button" disabled><Eye className="size-4" /> معاينة التقرير المدمج</Button>}
            </div>
            {query.isLoading ? <p role="status">جارٍ تحميل أوامر العمل…</p>
              : query.error ? <p role="alert">{query.error.message}</p>
              : !orders.length ? <p>لا توجد أوامر عمل قابلة للطباعة لهذا الطلب.</p>
              : <ul className="space-y-3">
                {orders.map(({ order, sheets }) => (
                  <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-4">
                    <div>
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <Checkbox checked={!excluded.includes(order.id)} onCheckedChange={checked => {
                          setExcluded(previous => checked ? previous.filter(id => id !== order.id) : [...previous, order.id]);
                        }} /> <bdi dir="ltr">{order.orderNumber}</bdi>
                      </label>
                      <p className="mt-1 text-sm text-muted-foreground">{sheets.map(sheet => sheet.label).join("، ")}</p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href={`${printPath}?${new URLSearchParams({ workOrderId: order.id })}`}>معاينة أمر العمل</Link>
                    </Button>
                  </li>
                ))}
              </ul>}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

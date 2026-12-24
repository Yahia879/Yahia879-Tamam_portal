import { useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowRight, Eye } from "lucide-react";
import { toast } from "sonner";
import { getMawasimOrderGroup, MAWASIM_ASSIGNMENT_MAX_ORDERS, MAWASIM_WORK_ORDER_GROUPS_PATH } from "@shared/mawasimAssignments";
import DashboardLayout from "@/components/DashboardLayout";
import { getWorkOrderSheets } from "@/components/MawasimWorkOrderSheet";
import { MawasimGroupedOrdersPreview } from "@/features/mawasim/components/MawasimGroupedOrdersPreview";
import { Badge } from "@/components/ui/badge";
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
  const [savedOrderIds, setSavedOrderIds] = useState<string[] | null>(null);
  const utils = trpc.useUtils();
  const query = trpc.mawasim.workOrder.useQuery({ seasonId, requestId }, { enabled: valid && canPrint });
  const merge = trpc.mawasim.mergeRequestOrders.useMutation({
    onSuccess: (_group, input) => {
      setSavedOrderIds(input.orderIds);
      toast.success("تم حفظ أمر العمل المدمج.");
      void utils.mawasim.workOrder.invalidate({ seasonId, requestId });
      void utils.mawasim.assignmentOptions.invalidate();
      void utils.mawasim.workOrderGroups.invalidate();
    },
    onError: error => { toast.error(error.message); void query.refetch(); },
  });
  const request = query.data?.request;
  const orders = request && request.status !== "rejected"
    ? (request.workOrders ?? [])
      .filter(order => order.status === "scheduled" || order.status === "completed")
      .map(order => ({ order, sheets: getWorkOrderSheets(request, order) }))
      .filter(({ sheets }) => sheets.length > 0)
    : [];
  const available = orders.filter(({ order }) => !getMawasimOrderGroup(order));
  const limit = Math.min(available.length, MAWASIM_ASSIGNMENT_MAX_ORDERS);
  const selected = available.filter(({ order }) => !excluded.includes(order.id)).slice(0, limit);
  const preview = savedOrderIds ? orders.filter(({ order }) => savedOrderIds.includes(order.id)) : selected;
  const printPath = `/mawasim/requests/${seasonId}/${requestId}/print`;
  const mergeParams = new URLSearchParams({ mode: "merged" });
  preview.forEach(({ order }) => mergeParams.append("orderId", order.id));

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
              {!savedOrderIds && <Button type="button" variant="outline" disabled={!limit || merge.isPending}
                onClick={() => setExcluded(selected.length === limit ? available.map(({ order }) => order.id) : [])}>
                {selected.length === limit && limit > 0 ? "إلغاء التحديد" : limit < available.length ? `تحديد أول ${limit} أمراً` : "تحديد الكل"}
              </Button>}
              {canSchedule && !savedOrderIds && <Button type="button" disabled={selected.length < 2 || merge.isPending}
                onClick={() => merge.mutate({ seasonId, requestId, orderIds: selected.map(({ order }) => order.id) })}>
                {merge.isPending ? "جارٍ حفظ الدمج…" : "حفظ أمر العمل المدمج"}
              </Button>}
              {preview.length > 0 && (savedOrderIds || !canSchedule) && (
                <Button asChild>
                  <Link href={`${printPath}?${mergeParams}`}><Eye className="size-4" /> عرض التقرير المدمج للطباعة ({preview.length})</Link>
                </Button>
              )}
              {savedOrderIds && <Button asChild variant="outline"><Link href={MAWASIM_WORK_ORDER_GROUPS_PATH}>أوامر العمل المجمّعة</Link></Button>}
            </div>
            {request && preview.length > 0 && <MawasimGroupedOrdersPreview orders={preview.map(({ order, sheets }) => ({
              requestId: request.id, mosqueId: request.mosqueId, mosqueName: request.mosqueName,
              workOrderId: order.id, orderNumber: order.orderNumber, labels: sheets.map(sheet => sheet.label),
            }))} />}
            {query.isLoading ? <p role="status">جارٍ تحميل أوامر العمل…</p>
              : query.error ? <p role="alert">{query.error.message}</p>
              : !orders.length ? <p>لا توجد أوامر عمل قابلة للطباعة لهذا الطلب.</p>
              : <ul className="space-y-3">
                {orders.map(({ order, sheets }) => {
                  const grouped = getMawasimOrderGroup(order);
                  const checked = preview.some(({ order: item }) => item.id === order.id);
                  return (
                  <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-4">
                    <div>
                      <label className="flex items-center gap-2 text-sm font-medium">
                        <Checkbox checked={checked} disabled={!!grouped || !!savedOrderIds || merge.isPending || (!checked && selected.length >= limit)} onCheckedChange={next => {
                          setExcluded(previous => next ? previous.filter(id => id !== order.id) : [...previous, order.id]);
                        }} /> <bdi dir="ltr">{order.orderNumber}</bdi>
                        {grouped && <Badge variant="secondary" className="bg-violet-500/15 text-violet-800 dark:text-violet-200">مجمّع سابقاً</Badge>}
                      </label>
                      <p className="mt-1 text-sm text-muted-foreground">{sheets.map(sheet => sheet.label).join("، ")}</p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href={`${printPath}?${new URLSearchParams({ workOrderId: order.id })}`}>معاينة أمر العمل</Link>
                    </Button>
                  </li>
                  );
                })}
              </ul>}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

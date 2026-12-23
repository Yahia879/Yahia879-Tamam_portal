import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { displayQuantity, MawasimField } from "@/components/MawasimRequestForm";
import { MawasimSupplierSelect } from "@/features/mawasim/components/MawasimSupplierSelect";
import { calculateMawasimClosureAmountSar, defaultMawasimExtraUnitPriceSar, directMawasimItems, mawasimBatchService, unsettledMawasimItems } from "@shared/mawasimPayments";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  defaultUnitPriceSarForService,
  formatSeasonalTimeSlot,
  getApprovedServicesSummary,
  getSeasonalWorkOrderHours,
  hasLegacySeasonalAppointment,
  seasonalClosureUnitPriceSchema,
  seasonalServices,
  seasonalWorkOrderStatusLabels,
  type SeasonalClosureItem,
  type SeasonalExtraServiceItem,
  type SeasonalExecution,
  type SeasonalQuantities,
  type SeasonalService,
  type SeasonalServiceApprovals,
  type SeasonalSettings,
  type SeasonalWorkOrder,
} from "@shared/mawasim";
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  Loader2,
  Plus,
  Printer,
  Trash2,
  UserCheck,
  Wrench,
} from "lucide-react";

export interface MawasimWorkflowEmployee {
  id: number;
  name: string;
  email: string | null;
  role: string;
  roleNameAr: string | null;
  position: string | null;
  department: string | null;
}

export interface MawasimWorkflowRequest {
  id: number;
  seasonId: number;
  mosqueName: string;
  status: string;
  scheduledFor?: string | null;
  execution?: SeasonalExecution | null;
  assignedTo?: number | null;
  assignee?: string | null;
  snapshot: {
    city: string;
    district: string;
    address: string;
    worshippers: number;
    men?: { lengthCm: number; widthCm: number } | null;
    women?: { lengthCm: number; widthCm: number } | null;
  };
  requested: SeasonalQuantities;
  approved?: SeasonalQuantities | null;
  serviceApprovals?: SeasonalServiceApprovals | null;
  extraServices?: SeasonalExtraServiceItem[] | null;
  workOrders?: SeasonalWorkOrder[] | null;
}

export interface MawasimWorkflowSeason {
  id: number;
  title: string;
  hijriYear: number;
  managerId: number | null;
  managerName?: string | null;
  settings: SeasonalSettings;
}

function todayIsoDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

type ClosureItemDraft = Omit<SeasonalClosureItem, "unitPriceSar"> & { unitPriceSar?: number };

function buildDefaultClosureItems(
  request: MawasimWorkflowRequest,
  season: MawasimWorkflowSeason,
  workOrder: SeasonalWorkOrder,
): ClosureItemDraft[] {
  const items: ClosureItemDraft[] = [];
  const targetExtraIds = new Set(workOrder.extraServiceIds ?? []);

  for (const service of workOrder.services) {
    const meta = seasonalServices[service];
    const approvedScaled = request.approved?.[service] ?? request.requested[service] ?? 0;
    const approvedDisplay = Number((approvedScaled / meta.scale).toFixed(2));
    const defaultUnitPrice = defaultUnitPriceSarForService(season.settings, service);
    const actualAmountSar = calculateMawasimClosureAmountSar(approvedDisplay, defaultUnitPrice);
    items.push({
      id: `std_${service}`,
      kind: "standard",
      service,
      label: meta.label,
      unit: meta.unit,
      approvedQuantity: approvedDisplay,
      actualQuantity: approvedDisplay,
      delivered: true,
      defaultUnitPriceSar: defaultUnitPrice,
      unitPriceSar: defaultUnitPrice,
      actualAmountSar,
      notes: "",
    });
  }

  for (const extra of request.extraServices ?? []) {
    if (!targetExtraIds.has(extra.id)) continue;
    const unitPrice = defaultMawasimExtraUnitPriceSar(extra);
    items.push({
      id: `ext_${extra.id}`,
      kind: "extra",
      extraServiceId: extra.id,
      label: extra.title,
      unit: extra.unit,
      approvedQuantity: extra.quantity,
      actualQuantity: extra.quantity,
      delivered: true,
      defaultUnitPriceSar: unitPrice,
      unitPriceSar: unitPrice > 0 ? unitPrice : undefined,
      actualAmountSar: calculateMawasimClosureAmountSar(extra.quantity, unitPrice),
      notes: extra.notes ?? "",
    });
  }

  return items;
}

export function MawasimWorkOrdersSection({
  request,
  season,
  employees,
  canScheduleExecution = false,
  canIssueClosingOrder = false,
  canIssueDisbursement,
  refresh,
}: {
  request: MawasimWorkflowRequest;
  season: MawasimWorkflowSeason;
  employees: MawasimWorkflowEmployee[];
  canScheduleExecution?: boolean;
  canIssueClosingOrder?: boolean;
  canIssueDisbursement: boolean;
  refresh: () => void;
}) {
  const [showCreateOrderModal, setShowCreateOrderModal] = useState(false);
  const [closingOrder, setClosingOrder] = useState<SeasonalWorkOrder | null>(null);
  const [reschedulingOrder, setReschedulingOrder] = useState<SeasonalWorkOrder | null | undefined>(undefined);

  const { approvedServices, approvedExtras, hasApproved } = useMemo(
    () => getApprovedServicesSummary(request),
    [request],
  );
  const workOrders = useMemo(() => request.workOrders ?? [], [request.workOrders]);

  const cancelMutation = trpc.mawasim.cancelWorkOrder.useMutation({
    onSuccess: () => {
      toast.success("تم إلغاء أمر العمل بنجاح.");
      refresh();
    },
    onError: error => toast.error(error.message),
  });

  const legacyAppointment = hasLegacySeasonalAppointment(request);
  if (!hasApproved && workOrders.length === 0 && !legacyAppointment) return null;

  return (
    <section className="space-y-3 rounded-2xl border border-border/60 bg-card p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <ClipboardCheck className="size-4 text-primary" />
            <span>التكليف وأوامر العمل وتقارير الإغلاق والصرف</span>
          </h4>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            يصدر أمر عمل مستقل لكل خدمة معتمدة، ويمكن طباعة كل أمر وإغلاقه على حدة.
          </p>
        </div>

        {canScheduleExecution && request.status !== "rejected" && (
          <div className="flex flex-wrap items-center gap-2">
            {canScheduleExecution && legacyAppointment && !request.execution && request.status !== "completed" && (
              <Button type="button" size="sm" variant="outline" onClick={() => setReschedulingOrder(null)}>
                <Calendar className="size-3.5" /> تعديل موعد التنفيذ
              </Button>
            )}
            {canScheduleExecution && hasApproved && request.status !== "completed" && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowCreateOrderModal(true)}
                className="h-8 gap-1.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>جدولة وتكليف / إصدار أمر عمل</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {legacyAppointment && (
        <p className="rounded-xl border bg-background p-3 text-xs">
          موعد التنفيذ <bdi className="font-semibold">{request.scheduledFor}</bdi>
        </p>
      )}
      {workOrders.length === 0 && hasApproved && !legacyAppointment ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/70 bg-muted/15 px-4 py-6 text-center text-xs text-muted-foreground">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Calendar className="size-5" />
          </div>
          <p className="font-semibold text-foreground">لا توجد أوامر عمل صادرة بعد</p>
          <p className="max-w-md">
            {canScheduleExecution
              ? <>تم اعتماد الخدمات بنجاح. اضغط على <strong>«جدولة وتكليف / إصدار أمر عمل»</strong> لتحديد الخدمة وتاريخ وفترة التنفيذ والمكلّف، وإشعار الإمام بالموعد.</>
              : "تم اعتماد الخدمات بنجاح، وبانتظار جدولة التنفيذ وإصدار أمر العمل."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {workOrders.map(wo => {
            const isCancelled = wo.status === "cancelled";
            const isCompleted = wo.status === "completed";
            const awaitingSchedule = wo.status === "awaiting_schedule";
            const extraItems = (request.extraServices ?? []).filter(ex => (wo.extraServiceIds ?? []).includes(ex.id));
            const periodLabel = formatSeasonalTimeSlot(wo.timeSlot, wo.customTimeFrom, wo.customTimeTo);
            const closure = wo.closure;

            return (
              <div
                key={wo.id}
                className={cn(
                  "rounded-xl border bg-background p-3.5 shadow-2xs transition-all",
                  isCancelled
                    ? "border-border/50 opacity-60"
                    : isCompleted
                      ? "border-emerald-200 dark:border-emerald-900/60"
                      : "border-indigo-200/80 dark:border-indigo-900/60",
                )}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-indigo-100 px-2 py-0.5 font-mono text-xs font-bold text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                        {wo.orderNumber}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-full text-[11px] font-semibold",
                          isCompleted
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : isCancelled
                              ? "border-slate-200 bg-slate-100 text-slate-600"
                              : "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300",
                        )}
                      >
                        {seasonalWorkOrderStatusLabels[wo.status]}
                      </Badge>
                      {closure?.disbursementOrderNumber && (
                        <Badge
                          variant="outline"
                          className="gap-1 rounded-full border-teal-300 bg-teal-50 text-[11px] font-bold text-teal-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
                        >
                          <Banknote className="size-3" />
                          أمر صرف: {closure.disbursementOrderNumber}
                        </Badge>
                      )}
                      {closure?.prepaidWater && (
                        <Badge variant="secondary">خُصم {closure.prepaidWater.quantity.toLocaleString("ar-SA")} كرتون من الرصيد المسبق</Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-medium text-foreground">
                        <Calendar className="size-3.5 text-indigo-600" />
                        {awaitingSchedule ? (wo.assignment ? "الموعد قيد الجدولة" : "جاهز للتكليف المجمّع") : wo.scheduledFor}
                      </span>
                      {!awaitingSchedule && <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5 text-indigo-600" />
                        {periodLabel}
                      </span>}
                      {wo.assigneeName && (
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className="size-3.5 text-primary" />
                          المسؤول: {wo.assigneeName}
                        </span>
                      )}
                      {wo.contractorName && (
                        <span className="inline-flex items-center gap-1">
                          <Wrench className="size-3.5 text-amber-600" />
                          المنفّذ/المقاول: {wo.contractorName}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {wo.services.map(service => {
                        const actual = closure?.items.find(item => item.kind === "standard" && item.service === service)?.actualQuantity;
                        return <Badge key={service} variant="secondary" className="rounded-md text-[11px] font-medium">
                          {seasonalServices[service].label} ({actual === undefined
                            ? displayQuantity(service, request.approved?.[service] ?? 0)
                            : `المنفّذ ${actual.toLocaleString("ar-SA")}`} {seasonalServices[service].unit})
                        </Badge>;
                      })}
                      {extraItems.map(extra => {
                        const actual = closure?.items.find(item => item.kind === "extra" && item.extraServiceId === extra.id)?.actualQuantity;
                        return <Badge key={extra.id} variant="secondary" className="rounded-md bg-amber-50 text-amber-900 text-[11px] font-medium">
                          + {extra.title} ({actual === undefined ? extra.quantity : `المنفّذ ${actual.toLocaleString("ar-SA")}`} {extra.unit})
                        </Badge>;
                      })}
                    </div>

                    {wo.notes && (
                      <p className="text-[11px] text-muted-foreground">
                        <strong className="text-foreground">ملاحظة التكليف:</strong> {wo.notes}
                      </p>
                    )}
                  </div>

                  {!isCancelled && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {!awaitingSchedule && <Button
                        asChild
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1 rounded-lg border-[#1a5f4a]/35 px-2.5 text-xs font-semibold text-[#1a5f4a] hover:bg-[#1a5f4a]/5 cursor-pointer"
                      >
                        <Link href={`/mawasim/requests/${request.seasonId}/${request.id}/print?workOrderId=${encodeURIComponent(wo.id)}`}>
                          <Printer className="size-3.5" />
                          <span>طباعة أمر العمل</span>
                        </Link>
                      </Button>}

                      {canScheduleExecution && wo.status === "scheduled" && request.status !== "completed" && (
                        <Button type="button" size="sm" variant="outline" onClick={() => setReschedulingOrder(wo)}
                          className="h-8 gap-1 rounded-lg px-2.5 text-xs font-semibold">
                          <Calendar className="size-3.5" /> تعديل موعد التنفيذ
                        </Button>
                      )}

                      {canIssueClosingOrder && wo.status === "scheduled" && !closure && request.status !== "submitted" && request.status !== "rejected" && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setClosingOrder(wo)}
                          className="h-8 gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <FileCheck2 className="size-3.5" />
                          <span>رفع تقرير الإغلاق</span>
                        </Button>
                      )}

                      {isCompleted && closure && (
                        <Button
                          asChild
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 rounded-lg border-emerald-300 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                        >
                          <Link href={`/mawasim/requests/${request.seasonId}/${request.id}/print?workOrderId=${encodeURIComponent(wo.id)}&mode=closure`}>
                            <FileText className="size-3.5" />
                            <span>طباعة تقرير الإغلاق</span>
                          </Link>
                        </Button>
                      )}

                      {canIssueDisbursement && isCompleted && closure && !closure.disbursementOrderId &&
                        directMawasimItems(closure, request.extraServices).some(item => item.actualAmountSar > 0) && (
                        <Button
                          asChild
                          size="sm"
                          className="h-8 gap-1 rounded-lg bg-teal-700 px-2.5 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer"
                        >
                          <Link href={`/disbursement-orders/new-direct?${new URLSearchParams({
                            source: "mawasim",
                            seasonId: String(request.seasonId),
                            requestId: String(request.id),
                            workOrderId: wo.id,
                          })}`}>
                            <Banknote className="size-3.5" />
                            <span>إصدار أمر صرف</span>
                          </Link>
                        </Button>
                      )}

                      {canIssueDisbursement && isCompleted && closure && unsettledMawasimItems(closure, request.extraServices)
                        .some(item => mawasimBatchService(item, request.extraServices) && item.delivered !== false && item.actualAmountSar > 0) && (
                        <Button asChild size="sm" variant="outline" className="h-8 gap-1 rounded-lg px-2.5 text-xs">
                          <Link href={`/mawasim?seasonId=${request.seasonId}&tab=disbursements`}><Banknote className="size-3.5" /> أوامر الصرف</Link>
                        </Button>
                      )}
                      {isCompleted && Object.values(closure?.batchSettlements ?? {}).map(payment => (
                        <Button key={payment.orderId} asChild size="sm" variant="outline" className="h-8 gap-1 rounded-lg px-2.5 text-xs">
                          <Link href={`/disbursement-orders/${payment.orderId}/print`}>
                            <ExternalLink className="size-3.5" /> الدفعة المجمّعة <bdi>{payment.orderNumber}</bdi>
                          </Link>
                        </Button>
                      ))}

                      {isCompleted && closure?.disbursementOrderId && (
                        <Button
                          asChild
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 rounded-lg border-teal-400 bg-teal-50/70 px-2.5 text-xs font-bold text-teal-800 hover:bg-teal-100 cursor-pointer"
                        >
                          <Link href={`/disbursement-orders/${closure.disbursementOrderId}/print`}>
                            <ExternalLink className="size-3.5" />
                            <span>عرض أمر الصرف</span>
                          </Link>
                        </Button>
                      )}

                      {canScheduleExecution && !isCompleted && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={cancelMutation.isPending}
                          onClick={() => cancelMutation.mutate({ seasonId: request.seasonId, requestId: request.id, workOrderId: wo.id })}
                          className="h-8 w-8 p-0 text-destructive hover:bg-destructive/10 cursor-pointer"
                          title="إلغاء أمر العمل"
                          aria-label="إلغاء أمر العمل"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Closure Report Summary */}
                {isCompleted && closure && (
                  <div className="mt-3 rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-3 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-900 dark:text-emerald-200">
                        تقرير الإغلاق الفعلي ({closure.closedAt})
                        {closure.closedByName ? ` · بواسطة: ${closure.closedByName}` : ""}
                      </span>
                      <span className="rounded-md bg-emerald-700 px-2 py-0.5 font-bold text-white tabular-nums">
                        الإجمالي الفعلي: {closure.totalAmountSar.toLocaleString("ar-SA", { maximumFractionDigits: 2 })} ريال
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-[11px]">
                        <thead>
                          <tr className="border-b border-emerald-200/80 text-muted-foreground">
                            <th className="py-1 pe-2">الخدمة</th>
                            <th className="py-1 px-2 text-center">المعتمد</th>
                            <th className="py-1 px-2 text-center">الفعلي المنفّذ</th>
                            <th className="py-1 px-2 text-center">سعر الوحدة</th>
                            <th className="py-1 ps-2 text-left">المبلغ الفعلي</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-emerald-200/50">
                          {closure.items.map(it => {
                            const excess = Number(Math.max(0, Number(it.actualQuantity || 0) - Number(it.approvedQuantity || 0)).toFixed(2));
                            return (
                              <tr key={it.id}>
                                <td className="py-1.5 pe-2 font-semibold text-foreground">
                                  {it.label}
                                  {!it.delivered && (
                                    <span className="ms-1 text-[10px] text-amber-700">(لم يُنفّذ)</span>
                                  )}
                                  {excess > 0 && (
                                    <span className="ms-1.5 inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                      <AlertTriangle className="size-2.5" />
                                      تجاوز (+{excess} {it.unit})
                                    </span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-center tabular-nums text-muted-foreground">
                                  {it.approvedQuantity} {it.unit}
                                </td>
                                <td className={cn("py-1.5 px-2 text-center font-bold tabular-nums", excess > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-800 dark:text-emerald-300")}>
                                  {it.actualQuantity} {it.unit}
                                </td>
                                <td className="py-1.5 px-2 text-center tabular-nums text-muted-foreground">
                                  {it.unitPriceSar.toLocaleString("ar-SA", { maximumFractionDigits: 2 })} ريال
                                </td>
                                <td className="py-1.5 ps-2 text-left font-bold tabular-nums text-foreground">
                                  {it.actualAmountSar.toLocaleString("ar-SA", { maximumFractionDigits: 2 })} ريال
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {(closure.hasQuantityOverrun || closure.items.some(it => Number(it.actualQuantity) > Number(it.approvedQuantity))) && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50/80 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                        <span>
                          مسجّل تجاوز عن الكمية المعتمدة
                          {closure.overrunSummary ? `: ${closure.overrunSummary}` : "."}
                        </span>
                      </div>
                    )}
                    {closure.notes && (
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        <strong className="text-foreground">ملاحظات الإغلاق:</strong> {closure.notes}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal 2: Create Work Order (Scheduling + Splitting + Time) */}
      {canScheduleExecution && (
        <CreateWorkOrderModal
          open={showCreateOrderModal}
          onOpenChange={setShowCreateOrderModal}
          request={request}
          season={season}
          approvedServices={approvedServices}
          approvedExtras={approvedExtras}
          employees={employees}
          refresh={refresh}
        />
      )}

      {/* Modal 3: Close Work Order (Actual Quantities + Actual Costs) */}
      {canIssueClosingOrder && closingOrder && (
        <CloseWorkOrderModal
          onClose={() => setClosingOrder(null)}
          request={request}
          season={season}
          workOrder={closingOrder}
          refresh={refresh}
        />
      )}

      {canScheduleExecution && reschedulingOrder !== undefined && (
        <RescheduleExecutionDialog request={request} order={reschedulingOrder}
          onClose={() => setReschedulingOrder(undefined)} refresh={refresh} />
      )}
    </section>
  );
}

export function RescheduleExecutionDialog({ request, order, assignmentId, onClose, refresh }: {
  request: Pick<MawasimWorkflowRequest, "id" | "seasonId"> & { scheduledFor?: string | null };
  order: Pick<SeasonalWorkOrder, "id" | "orderNumber" | "scheduledFor" | "timeSlot" | "customTimeFrom" | "customTimeTo" | "status"> | null;
  assignmentId?: string; onClose: () => void; refresh: () => void;
}) {
  const awaitingSchedule = order?.status === "awaiting_schedule";
  const originalStart = order && !awaitingSchedule ? getSeasonalWorkOrderHours(order)[0] : "";
  const originalDate = awaitingSchedule ? "" : order?.scheduledFor ?? request.scheduledFor ?? "";
  const [date, setDate] = useState(originalDate);
  const [start, setStart] = useState(originalStart);
  const unchanged = date === originalDate && start === originalStart;
  const canSave = (awaitingSchedule || !unchanged) && Boolean(date && (!order || start));
  const mutation = trpc.mawasim.rescheduleExecution.useMutation({
    onSuccess: ({ changed }) => {
      toast.success(changed ? "تم تحديث موعد التنفيذ." : "الموعد المختار هو الموعد الحالي.");
      onClose();
      refresh();
    },
    onError: error => toast.error(error.message),
  });

  return (
    <Dialog open onOpenChange={open => { if (!open && !mutation.isPending) onClose(); }}>
      <DialogContent dir="rtl" className="rounded-2xl sm:max-w-lg">
        <DialogHeader className="text-right sm:text-right pe-8">
          <DialogTitle>{awaitingSchedule ? "جدولة التنفيذ" : "تعديل موعد التنفيذ"} {order && <bdi>({order.orderNumber})</bdi>}</DialogTitle>
          <DialogDescription>سيُشعَر المستفيد بالموعد بعد الحفظ.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          if (!canSave || mutation.isPending) return;
          mutation.mutate({ seasonId: request.seasonId, requestId: request.id, workOrderId: order?.id, assignmentId,
            scheduledFor: date, startTime: start || undefined });
        }}>
          <MawasimField label="تاريخ التنفيذ">
            <Input type="date" required value={date} onChange={event => setDate(event.target.value)} />
          </MawasimField>
          {order && <MawasimField label="وقت التنفيذ"><Input type="time" required value={start} onChange={event => setStart(event.target.value)} /></MawasimField>}
          <DialogFooter className="sm:justify-start">
            <Button type="submit" disabled={mutation.isPending || !canSave}>
              {mutation.isPending ? "جاري الحفظ…" : "حفظ الموعد الجديد"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>إلغاء</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateWorkOrderModal({
  open,
  onOpenChange,
  request,
  season,
  approvedServices,
  approvedExtras,
  employees,
  refresh,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  request: MawasimWorkflowRequest;
  season: MawasimWorkflowSeason;
  approvedServices: SeasonalService[];
  approvedExtras: SeasonalExtraServiceItem[];
  employees: MawasimWorkflowEmployee[];
  refresh: () => void;
}) {
  const alreadyCoveredStandard = useMemo(() => {
    const set = new Set<SeasonalService>();
    for (const wo of request.workOrders ?? []) {
      if (wo.status === "cancelled") continue;
      for (const s of wo.services) set.add(s);
    }
    return set;
  }, [request.workOrders]);

  const alreadyCoveredExtras = useMemo(() => {
    const set = new Set<string>();
    for (const wo of request.workOrders ?? []) {
      if (wo.status === "cancelled") continue;
      for (const ex of wo.extraServiceIds ?? []) set.add(ex);
    }
    return set;
  }, [request.workOrders]);

  const [selectedServices, setSelectedServices] = useState<SeasonalService[]>([]);
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);
  const [scheduledFor, setScheduledFor] = useState<string>(todayIsoDate());
  const [scheduledTime, setScheduledTime] = useState<string>("09:00");
  const [assignedTo, setAssignedTo] = useState<number | null>(request.assignedTo ?? season.managerId ?? employees[0]?.id ?? null);
  const [scheduleLater, setScheduleLater] = useState(false);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    const unscheduledStd = approvedServices.filter(s => !alreadyCoveredStandard.has(s));
    const unscheduledExt = approvedExtras.filter(ex => !alreadyCoveredExtras.has(ex.id)).map(ex => ex.id);
    setSelectedServices(unscheduledStd);
    setSelectedExtraIds(unscheduledExt);
    setScheduledFor(request.scheduledFor || todayIsoDate());
    setScheduledTime("09:00");
    setAssignedTo(request.assignedTo ?? season.managerId ?? employees[0]?.id ?? null);
    setScheduleLater(false);
    setNotes("");
  }, [open, approvedServices, approvedExtras, alreadyCoveredStandard, alreadyCoveredExtras, request.scheduledFor, request.assignedTo, season.managerId, employees]);

  const createMutation = trpc.mawasim.createWorkOrder.useMutation({
    onSuccess: data => {
      toast.success(data.createdWorkOrders.length === 1
        ? `تم إصدار أمر العمل ${data.workOrder.orderNumber}.`
        : `تم إصدار ${data.createdWorkOrders.length} أوامر عمل مستقلة.`);
      onOpenChange(false);
      refresh();
    },
    onError: error => toast.error(error.message),
  });

  const toggleService = (service: SeasonalService) => {
    setSelectedServices(prev =>
      prev.includes(service) ? prev.filter(s => s !== service) : [...prev, service],
    );
  };

  const toggleExtra = (extraId: string) => {
    setSelectedExtraIds(prev =>
      prev.includes(extraId) ? prev.filter(id => id !== extraId) : [...prev, extraId],
    );
  };

  const handleSubmit = () => {
    if (selectedServices.length === 0 && selectedExtraIds.length === 0) {
      toast.error("اختر خدمة معتمدة واحدة على الأقل لتضمينها في أمر العمل.");
      return;
    }
    if (!scheduleLater && !scheduledFor) {
      toast.error("حدد تاريخ موعد التنفيذ.");
      return;
    }
    if (!scheduleLater && !scheduledTime) {
      toast.error("حدد الساعة لموعد التنفيذ.");
      return;
    }
    if (!scheduleLater && !assignedTo) {
      toast.error("يجب اختيار المسؤول المكلّف من الفريق.");
      return;
    }
    createMutation.mutate({
      seasonId: request.seasonId,
      requestId: request.id,
      services: selectedServices,
      extraServiceIds: selectedExtraIds,
      ...(scheduleLater ? { scheduleLater: true } : {
        scheduledFor,
        timeSlot: "custom" as const,
        customTimeFrom: scheduledTime,
        customTimeTo: null,
        assignedTo: assignedTo ?? undefined,
      }),
      notes: notes.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent dir="rtl" className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-xl">
        <DialogHeader className="text-right sm:text-right pe-8">
          <DialogTitle className="flex items-start gap-2 text-right text-base font-bold leading-snug text-foreground">
            <Calendar className="mt-0.5 size-4 shrink-0 text-indigo-600" />
            <span>2. جدولة وتكليف وإصدار أمر عمل — {request.mosqueName}</span>
          </DialogTitle>
          <DialogDescription className="text-right text-xs leading-relaxed text-muted-foreground">
            حدّد الخدمات وتاريخ التنفيذ والساعة والمسؤول المكلّف. سيصدر أمر عمل مستقل لكل خدمة تحددها.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Services selection checkboxes */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-foreground">
              الخدمات المراد إصدار أوامر عمل لها
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              {approvedServices.map(service => {
                const checked = selectedServices.includes(service);
                const covered = alreadyCoveredStandard.has(service);
                const meta = seasonalServices[service];
                return (
                  <label
                    key={service}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition-colors",
                      checked
                        ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-700 dark:bg-indigo-950/30"
                        : "border-border/70 bg-background hover:bg-muted/30",
                    )}
                  >
                    <Checkbox
                      checked={checked}
                          disabled={covered}
                      onCheckedChange={() => toggleService(service)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-foreground">{meta.label}</span>
                        {covered && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            صدر له أمر عمل
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        المعتمد: {displayQuantity(service, request.approved?.[service] ?? 0)} {meta.unit}
                      </span>
                    </div>
                  </label>
                );
              })}

              {approvedExtras.map(extra => {
                const checked = selectedExtraIds.includes(extra.id);
                const covered = alreadyCoveredExtras.has(extra.id);
                return (
                  <label
                    key={extra.id}
                    className={cn(
                      "flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition-colors",
                      checked
                        ? "border-amber-400 bg-amber-50/70 dark:border-amber-700 dark:bg-amber-950/30"
                        : "border-border/70 bg-background hover:bg-muted/30",
                    )}
                  >
                    <Checkbox
                      checked={checked}
                          disabled={covered}
                      onCheckedChange={() => toggleExtra(extra.id)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-foreground">{extra.title}</span>
                        {covered && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                            صدر لها أمر عمل
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        الكمية: {extra.quantity} {extra.unit}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {!hasLegacySeasonalAppointment(request) && (
            <label className="flex items-center gap-2 text-sm font-medium">
              <Checkbox checked={scheduleLater} onCheckedChange={checked => setScheduleLater(checked === true)} />
              تجهيز للتكليف المجمّع والجدولة لاحقاً
            </label>
          )}
          {scheduleLater ? (
            <p className="text-xs text-muted-foreground">بعد الإصدار يمكن اختيار الأوامر من «تكليف مجمّع» في قائمة طلبات مواسم.</p>
          ) : <>
          <div className="grid gap-3 sm:grid-cols-2">
            <MawasimField label="تاريخ التنفيذ *">
              <Input
                type="date"
                required
                value={scheduledFor}
                onChange={e => setScheduledFor(e.target.value)}
                className="h-10 rounded-xl bg-background tabular-nums"
              />
            </MawasimField>

            <MawasimField label="الساعة *">
              <Input
                type="time"
                required
                value={scheduledTime}
                onChange={e => setScheduledTime(e.target.value)}
                className="h-10 rounded-xl bg-background tabular-nums"
              />
            </MawasimField>
          </div>

          <MawasimField label="المسؤول المكلّف من الفريق *">
            <Select
              value={assignedTo ? String(assignedTo) : ""}
              onValueChange={val => setAssignedTo(val ? Number(val) : null)}
            >
              <SelectTrigger aria-label="المسؤول المكلّف من الفريق" className="h-10 w-full rounded-xl bg-background text-xs">
                <SelectValue placeholder="اختر المسؤول المكلّف من الفريق (إجباري)" />
              </SelectTrigger>
              <SelectContent>
                {employees.map(emp => (
                  <SelectItem key={emp.id} value={String(emp.id)}>
                    {emp.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </MawasimField>
          </>}

          <MawasimField label="ملاحظات وتوجيهات أمر العمل (اختياري)">
            <Textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="أي تعليمات خاصة للتنفيذ أو التواصل مع الإمام..."
              className="rounded-xl bg-background"
              rows={2}
            />
          </MawasimField>
        </div>

        <DialogFooter className="gap-2 sm:justify-start">
          <Button
            type="button"
            disabled={createMutation.isPending || (!scheduleLater && (!scheduledFor || !scheduledTime || !assignedTo)) || (selectedServices.length === 0 && selectedExtraIds.length === 0)}
            onClick={handleSubmit}
            className="gap-1.5 rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
          >
            {createMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
            <span>{scheduleLater ? "إصدار أوامر العمل للتكليف المجمّع" : "تأكيد التكليف وإصدار أوامر العمل"}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="rounded-xl cursor-pointer"
          >
            إلغاء
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CloseWorkOrderModal({
  onClose,
  request,
  season,
  workOrder,
  refresh,
}: {
  onClose: () => void;
  request: MawasimWorkflowRequest;
  season: MawasimWorkflowSeason;
  workOrder: SeasonalWorkOrder;
  refresh: () => void;
}) {
  const [closedAt, setClosedAt] = useState(todayIsoDate());
  const [items, setItems] = useState(() => buildDefaultClosureItems(request, season, workOrder));
  const [supplierId, setSupplierId] = useState<number | null>(workOrder.supplierId ?? null);
  const [notes, setNotes] = useState("");
  const canAssignSupplier = !workOrder.supplierId && items.some(item => mawasimBatchService(item, request.extraServices));
  const invalidExtraUnitPrice = items.some(item => item.kind === "extra" && !seasonalClosureUnitPriceSchema.safeParse(item.unitPriceSar).success);

  const updateItem = (idx: number, patch: Partial<ClosureItemDraft>, recalcTotal = false) => {
    setItems(prev =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const next = { ...it, ...patch };
        if (recalcTotal) {
          next.actualAmountSar = next.kind === "extra" && !next.delivered
            ? 0 : calculateMawasimClosureAmountSar(next.actualQuantity, Math.max(0, next.unitPriceSar ?? 0));
        }
        return next;
      }),
    );
  };

  const overrunItems = useMemo(
    () => items.filter(it => Number(it.actualQuantity || 0) > Number(it.approvedQuantity || 0)),
    [items],
  );

  const grandTotalSar = useMemo(
    () => Number(items.reduce((sum, it) => sum + Math.max(0, Number(it.actualAmountSar) || 0), 0).toFixed(2)),
    [items],
  );

  const closeMutation = trpc.mawasim.closeWorkOrder.useMutation({
    onSuccess: data => {
      if (data.workOrder.closure?.prepaidWater) {
        toast.success(`تم حفظ التقرير وخصم ${data.workOrder.closure.prepaidWater.quantity.toLocaleString("ar-SA")} كرتون من الرصيد المسبق.`);
      }
      if (data.hasQuantityOverrun) {
        toast.warning("تم حفظ تقرير الإغلاق مع تسجيل تجاوز في الكمية وإشعار الإدارة بذلك.");
      } else if (!data.workOrder.closure?.prepaidWater) {
        toast.success("تم حفظ تقرير الإغلاق الفعلي بنجاح.");
      }
      onClose();
      refresh();
    },
    onError: error => toast.error(error.message),
  });

  const handleSubmit = () => {
    if (items.length === 0) {
      toast.error("لا توجد بنود لإغلاقها.");
      return;
    }
    if (invalidExtraUnitPrice) return;

    closeMutation.mutate({
      seasonId: request.seasonId,
      requestId: request.id,
      workOrderId: workOrder.id,
      supplierId: canAssignSupplier ? supplierId ?? undefined : undefined,
      closedAt,
      items,
      notes,
    });
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !closeMutation.isPending) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[92dvh] overflow-y-auto rounded-2xl sm:max-w-2xl">
        <DialogHeader className="text-right sm:text-right pe-8">
          <DialogTitle className="flex items-start gap-2 text-right text-base font-bold leading-snug text-foreground">
            <FileCheck2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <span>
              3. تقرير الإغلاق الفعلي ({workOrder.orderNumber}) — {request.mosqueName}
            </span>
          </DialogTitle>
          <DialogDescription className="text-right text-xs leading-relaxed text-muted-foreground">
            أدخل الكميات الفعلية التي تم تنفيذها على أرض الواقع (سواء كانت أكبر أو أقل من الكمية المعتمدة، وبإمكانك الحفظ مباشرة). في حال تجاوز الكمية المعتمدة سيتم تسجيل التجاوز تلقائياً وإشعار الإدارة دون منع الحفظ.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2 [&_label]:grid [&_label]:gap-2 [&_label]:space-y-0">
          <MawasimField label="تاريخ الإغلاق الفعلي">
            <Input
              type="date"
              value={closedAt}
              onChange={e => setClosedAt(e.target.value)}
              className="h-9 rounded-xl bg-background tabular-nums sm:max-w-xs"
            />
          </MawasimField>

          {canAssignSupplier && (
            <div className="space-y-2">
              <MawasimSupplierSelect seasonId={request.seasonId} supplierId={supplierId} onChange={setSupplierId} disabled={closeMutation.isPending} />
              <p className="text-xs text-muted-foreground">اربط المورد عند التسليم حتى يُخصم من رصيد السقيا المسبق إن كان مسجّلاً له.</p>
            </div>
          )}

          <div className="space-y-3">
            <h5 className="text-xs font-bold text-foreground">الكميات المنفّذة</h5>
            {items.map((item, idx) => {
              const excess = Number(Math.max(0, Number(item.actualQuantity || 0) - Number(item.approvedQuantity || 0)).toFixed(2));
              const isOverrun = excess > 0;
              return (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-xl border p-4 space-y-3 transition-colors",
                    isOverrun
                      ? "border-amber-400 bg-amber-50/50 dark:border-amber-700 dark:bg-amber-950/25"
                      : "border-border/70 bg-muted/15",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={item.delivered}
                        onCheckedChange={checked => {
                          const isDelivered = Boolean(checked);
                          updateItem(
                            idx,
                            {
                              delivered: isDelivered,
                              actualQuantity: isDelivered ? item.actualQuantity : 0,
                              actualAmountSar: isDelivered ? item.actualAmountSar : 0,
                            },
                            item.kind === "extra",
                          );
                        }}
                      />
                      <span className="text-xs font-bold text-foreground">{item.label}</span>
                      <Badge variant="outline" className="text-[10px]">
                        المعتمد: {item.approvedQuantity} {item.unit}
                      </Badge>
                      {isOverrun && (
                        <Badge
                          variant="outline"
                          className="gap-1 border-amber-400 bg-amber-100 text-[10px] font-bold text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        >
                          <AlertTriangle className="size-3" />
                          تجاوز عن الكمية (+{excess} {item.unit})
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className={cn("grid gap-3", item.kind === "extra" && "sm:grid-cols-2")}>
                    <MawasimField label={`الكمية المنفّذة / العدد (${item.unit})`}>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.actualQuantity}
                        onChange={e => updateItem(idx, { actualQuantity: Math.max(0, Number(e.target.value) || 0) }, true)}
                        className={cn(
                          "h-9 rounded-lg bg-background tabular-nums sm:max-w-xs",
                          isOverrun && "border-amber-400 focus-visible:ring-amber-400",
                        )}
                      />
                    </MawasimField>
                    {item.kind === "extra" && (
                      <MawasimField label="سعر الوحدة (ريال) *">
                        <Input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          required
                          value={item.unitPriceSar ?? ""}
                          onChange={e => {
                            const price = e.currentTarget.valueAsNumber;
                            updateItem(idx, { unitPriceSar: Number.isFinite(price) ? price : undefined }, true);
                          }}
                          className="h-9 rounded-lg bg-background tabular-nums"
                        />
                      </MawasimField>
                    )}
                  </div>

                  {isOverrun && (
                    <p className="flex items-start gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                      <span>
                        تنبيه معلوماتي: الكمية المدخلة ({item.actualQuantity} {item.unit}) تتجاوز الكمية المعتمدة ({item.approvedQuantity} {item.unit}) بزيادة قدرها +{excess} {item.unit}.
                      </span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {overrunItems.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400 bg-amber-50/90 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <span>
                يوجد تجاوز في الكمية المنفّذة لعدد ({overrunItems.length}) بند. يمكنك حفظ التقرير مباشرةً (وإضافة سبب التجاوز في ملاحظات الإغلاق أدناه )، وسيتم تسجيل التجاوز.
              </span>
            </div>
          )}

          {grandTotalSar > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50/70 px-4 py-2.5 dark:border-emerald-800 dark:bg-emerald-950/30">
              <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                الإجمالي المحسوب تلقائياً وفق الكميات الفعلية:
              </span>
              <span className="text-base font-extrabold tabular-nums text-emerald-800 dark:text-emerald-300">
                {grandTotalSar.toLocaleString("ar-SA", { maximumFractionDigits: 2 })} ريال
              </span>
            </div>
          )}

          <MawasimField label="ملاحظات الإغلاق">
            <Textarea
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="ملخص التنفيذ الميداني وأي ملاحظات حول جودة العمل أو سبب تجاوز الكمية..."
              className="rounded-xl bg-background"
              rows={3}
            />
          </MawasimField>

        </div>

        {invalidExtraUnitPrice && <p role="status" className="text-xs text-muted-foreground">أدخل سعر وحدة صالحاً لكل خدمة إضافية.</p>}
        <DialogFooter className="gap-2 sm:justify-start">
          <Button
            type="button"
            disabled={closeMutation.isPending || items.length === 0 || invalidExtraUnitPrice}
            onClick={handleSubmit}
            className="gap-1.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
          >
            {closeMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <FileCheck2 className="size-4" />}
            <span>حفظ تقرير الإغلاق الفعلي</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="rounded-xl cursor-pointer"
          >
            إلغاء
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useDeferredValue, useState, type FormEvent } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { toast } from "sonner";
import type { AppRouter } from "../../../../../server/routers";
import {
  seasonalServiceIds,
  seasonalServices,
  type SeasonalService,
} from "@shared/mawasim";
import {
  MAWASIM_ASSIGNMENT_MAX_ORDERS,
  mawasimAssignmentOrderKey,
} from "@shared/mawasimAssignments";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { trpc } from "@/lib/trpc";

type AssignmentCandidate =
  inferRouterOutputs<AppRouter>["mawasim"]["assignmentOptions"]["orders"][number];

export function MawasimAssignOrdersDialog({
  onClose,
}: {
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [service, setService] = useState<SeasonalService | "all" | "extra">(
    "all"
  );
  const [employeeId, setEmployeeId] = useState("");
  const [selected, setSelected] = useState<Map<string, AssignmentCandidate>>(
    new Map()
  );
  const options = trpc.mawasim.assignmentOptions.useQuery({
    search: useDeferredValue(search),
    service: service === "all" ? undefined : service,
  });
  const utils = trpc.useUtils();
  const assign = trpc.mawasim.assignWorkOrders.useMutation({
    onSuccess: ({ orderCount }) => {
      toast.success(`تم إرسال تكليف يضم ${orderCount} أمر عمل.`);
      void utils.mawasim.staff.invalidate();
      void utils.mawasim.workOrder.invalidate();
      void utils.mawasim.portal.invalidate();
      void utils.mawasim.myWorkOrderAssignments.invalidate();
      void utils.mawasim.assignmentOptions.invalidate();
      void utils.calendar.getUnifiedEvents.invalidate();
      void utils.calendar.getCalendarSummaryStats.invalidate();
      onClose();
    },
    onError: error => {
      toast.error(error.message);
      void options.refetch();
    },
  });

  const requestCount = new Set(
    Array.from(selected.values(), order => order.requestId)
  ).size;
  const canAssign = Boolean(employeeId) && requestCount >= 2;

  function selectOrder(order: AssignmentCandidate, checked: boolean) {
    setSelected(previous => {
      const key = mawasimAssignmentOrderKey(order);
      if (checked && previous.size >= MAWASIM_ASSIGNMENT_MAX_ORDERS)
        return previous;
      const next = new Map(previous);
      if (checked) next.set(key, order);
      else next.delete(key);
      return next;
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAssign || assign.isPending) return;
    assign.mutate({
      employeeId: Number(employeeId),
      orders: Array.from(
        selected.values(),
        ({ seasonId, requestId, workOrderId }) => ({
          seasonId,
          requestId,
          workOrderId,
        })
      ),
    });
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !assign.isPending) onClose();
      }}
    >
      <DialogContent
        dir="rtl"
        className="max-h-[90dvh] gap-3 overflow-y-auto rounded-2xl sm:max-w-3xl"
      >
        <DialogHeader className="pe-8 text-right sm:text-right">
          <DialogTitle>تكليف مجمّع بأوامر عمل</DialogTitle>
          <DialogDescription>
            اختر أوامر عمل من طلبين مختلفين على الأقل لإرسالها إلى موظف واحد
            يتولّى تحديد مواعيد تنفيذها.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="mawasim-assignment-search">
                بحث في أوامر العمل
              </Label>
              <Input
                id="mawasim-assignment-search"
                value={search}
                maxLength={120}
                onChange={event => setSearch(event.target.value)}
                placeholder="رقم الطلب أو اسم المسجد"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mawasim-assignment-service">الخدمة</Label>
              <Select
                value={service}
                onValueChange={value => setService(value as typeof service)}
              >
                <SelectTrigger
                  id="mawasim-assignment-service"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="all">جميع الخدمات</SelectItem>
                  {seasonalServiceIds.map(id => (
                    <SelectItem key={id} value={id}>
                      {seasonalServices[id].label}
                    </SelectItem>
                  ))}
                  <SelectItem value="extra">الخدمات الإضافية</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="mawasim-assignment-employee">
                الموظف المكلّف
              </Label>
              <Select value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger
                  id="mawasim-assignment-employee"
                  className="w-full"
                >
                  <SelectValue placeholder="اختر الموظف" />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {options.data?.employees.map(employee => (
                    <SelectItem key={employee.id} value={String(employee.id)}>
                      {employee.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {options.isLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              جارٍ تحميل أوامر العمل…
            </p>
          ) : options.error ? (
            <p role="alert" className="text-sm text-destructive">
              {options.error.message}
            </p>
          ) : !options.data?.orders.length ? (
            <p className="text-sm text-muted-foreground">
              لا توجد أوامر عمل متاحة للتكليف حسب البحث.
            </p>
          ) : (
            <ul className="max-h-[34dvh] divide-y overflow-y-auto rounded-xl border">
              {options.data.orders.map(order => (
                <li key={mawasimAssignmentOrderKey(order)}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-muted/50">
                    <Checkbox
                      className="mt-1"
                      checked={selected.has(mawasimAssignmentOrderKey(order))}
                      disabled={
                        assign.isPending ||
                        (selected.size >= MAWASIM_ASSIGNMENT_MAX_ORDERS &&
                          !selected.has(mawasimAssignmentOrderKey(order)))
                      }
                      onCheckedChange={checked =>
                        selectOrder(order, checked === true)
                      }
                    />
                    <span>
                      <span className="block font-semibold">
                        {order.mosqueName} · <bdi>#{order.requestId}</bdi>
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        <bdi>{order.orderNumber}</bdi> ·{" "}
                        {order.labels.join("، ")} · {order.seasonTitle}
                      </span>
                      {order.scheduledFor && (
                        <span className="block text-xs text-muted-foreground">
                          الموعد الحالي <bdi>{order.scheduledFor}</bdi>
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {options.data?.hasMore && (
            <p className="text-xs text-muted-foreground">
              توجد نتائج إضافية. حدّد الخدمة أو ابحث عن الطلب المطلوب.
            </p>
          )}
          {Array.from(selected.values()).some(order => order.scheduledFor) && (
            <p className="text-xs text-muted-foreground">
              الأوامر المجدولة المحددة ستعود إلى انتظار الجدولة ليحدد الموظف مواعيدها.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span aria-live="polite">
              {selected.size} أمر عمل من {requestCount} طلبات محددة
            </span>
            {selected.size > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={assign.isPending}
                onClick={() => setSelected(new Map())}
              >
                مسح التحديد
              </Button>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!canAssign || assign.isPending}>
              {assign.isPending ? "جارٍ إرسال التكليف…" : "إرسال التكليف"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={assign.isPending}
              onClick={onClose}
            >
              إلغاء
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

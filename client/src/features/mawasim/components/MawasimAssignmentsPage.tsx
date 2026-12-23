import { useState } from "react";
import type { inferRouterOutputs } from "@trpc/server";
import { Calendar } from "lucide-react";
import type { AppRouter } from "../../../../../server/routers";
import {
  formatSeasonalTimeSlot,
  seasonalWorkOrderStatusLabels,
} from "@shared/mawasim";
import DashboardLayout from "@/components/DashboardLayout";
import { RescheduleExecutionDialog } from "@/components/MawasimWorkflowModals";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";

type AssignedOrder =
  inferRouterOutputs<AppRouter>["mawasim"]["myWorkOrderAssignments"][number];

export function MawasimAssignmentsPage() {
  const assignments = trpc.mawasim.myWorkOrderAssignments.useQuery();
  const [selected, setSelected] = useState<AssignedOrder | null>(null);
  const utils = trpc.useUtils();
  const groups = new Map<string, AssignedOrder[]>();
  for (const item of assignments.data ?? []) {
    const id = item.order.assignment.id;
    const existing = groups.get(id);
    if (existing) existing.push(item);
    else groups.set(id, [item]);
  }

  return (
    <DashboardLayout tabletNavigation>
      <main dir="rtl" className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
        <h1 className="text-xl font-bold">تكليفاتي في مواسم</h1>
        {assignments.isLoading ? (
          <p role="status">جارٍ تحميل التكليفات…</p>
        ) : assignments.error ? (
          <p role="alert" className="text-destructive">
            {assignments.error.message}
          </p>
        ) : groups.size === 0 ? (
          <p className="text-muted-foreground">
            لا توجد تكليفات مجمّعة مسندة إليك.
          </p>
        ) : (
          Array.from(groups, ([id, items]) => (
            <Card key={id} className="gap-3">
              <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">
                  تكليف يضم {items.length} أمر عمل
                </CardTitle>
                <time
                  className="text-xs text-muted-foreground"
                  dateTime={items[0].order.assignment.assignedAt}
                >
                  {new Date(
                    items[0].order.assignment.assignedAt
                  ).toLocaleDateString("ar-SA")}
                </time>
              </CardHeader>
              <CardContent>
                <ul className="divide-y">
                  {items.map(item => {
                    const { order } = item;
                    const pending = order.status === "awaiting_schedule";
                    return (
                      <li
                        key={order.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-3"
                      >
                        <div className="space-y-1">
                          <p className="text-sm font-semibold">
                            {item.mosqueName} · <bdi>{order.orderNumber}</bdi>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.labels.join("، ")} · {item.seasonTitle} · طلب{" "}
                            <bdi>#{item.requestId}</bdi>
                          </p>
                          <Badge variant="outline">
                            {seasonalWorkOrderStatusLabels[order.status]}
                          </Badge>
                          {order.status === "scheduled" && (
                            <span className="ms-2 text-xs text-muted-foreground">
                              <bdi>{order.scheduledFor}</bdi> ·{" "}
                              {formatSeasonalTimeSlot(
                                order.timeSlot,
                                order.customTimeFrom,
                                order.customTimeTo
                              )}
                            </span>
                          )}
                        </div>
                        {(pending || order.status === "scheduled") && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setSelected(item)}
                          >
                            <Calendar className="size-4" />{" "}
                            {pending ? "جدولة التنفيذ" : "تعديل الموعد"}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          ))
        )}
        {selected && (
          <RescheduleExecutionDialog
            request={{ id: selected.requestId, seasonId: selected.seasonId }}
            order={selected.order}
            assignmentId={selected.order.assignment.id}
            onClose={() => setSelected(null)}
            refresh={() => {
              void utils.mawasim.myWorkOrderAssignments.invalidate();
              void utils.mawasim.staff.invalidate();
              void utils.mawasim.workOrder.invalidate();
              void utils.mawasim.portal.invalidate();
              void utils.calendar.getUnifiedEvents.invalidate();
              void utils.calendar.getCalendarSummaryStats.invalidate();
            }}
          />
        )}
      </main>
    </DashboardLayout>
  );
}

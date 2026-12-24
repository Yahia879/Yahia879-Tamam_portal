import {
  Building2,
  CalendarDays,
  ChevronDown,
  LockKeyhole,
} from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import { seasonalWorkOrderStatusLabels } from "@shared/mawasim";
import {
  MAWASIM_ASSIGNMENT_MAX_ORDERS,
  mawasimAssignmentOrderKey,
} from "@shared/mawasimAssignments";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

type AssignmentRequest =
  inferRouterOutputs<AppRouter>["mawasim"]["assignmentOptions"]["requests"][number];
export type AssignmentCandidate = AssignmentRequest["orders"][number];

function orderBadge(order: AssignmentCandidate) {
  if (order.closed)
    return {
      label: "صدر أمر إغلاق",
      tone: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200",
    };
  if (order.grouped)
    return {
      label: "مجمّع سابقاً",
      tone: "border-violet-500/30 bg-violet-500/10 text-violet-800 dark:text-violet-200",
    };
  if (order.status === "scheduled")
    return {
      label: "مجدول",
      tone: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200",
    };
  return {
    label: order.selectable
      ? "جاهز للتكليف"
      : seasonalWorkOrderStatusLabels[order.status],
    tone: order.selectable
      ? "border-primary/25 bg-primary/5 text-primary"
      : "bg-muted text-muted-foreground",
  };
}

export function MawasimAssignmentRequestList({
  requests,
  selected,
  onSelect,
}: {
  requests: readonly AssignmentRequest[];
  selected: ReadonlyMap<string, AssignmentCandidate>;
  onSelect: (order: AssignmentCandidate, checked: boolean) => void;
}) {
  return (
    <ul className="space-y-2">
      {requests.map(request => {
        const selectedCount = Array.from(selected.values()).filter(
          order => order.requestId === request.requestId
        ).length;
        return (
          <li key={request.requestId}>
            <details
              className={cn(
                "group rounded-xl border bg-card transition-colors open:border-primary/35",
                selectedCount > 0 && "border-primary/40"
              )}
            >
              <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-xl p-2.5 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring sm:px-3 [&::-webkit-details-marker]:hidden">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-primary/15 bg-primary/8 text-primary">
                  <Building2 aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-bold">
                    {request.mosqueName}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <span>
                      طلب <bdi dir="ltr">#{request.requestId}</bdi>
                    </span>
                    <span>·</span>
                    <span>
                      أوامر العمل{" "}
                      {request.orders.length.toLocaleString("ar-SA")}
                    </span>
                  </span>
                </span>
                {selectedCount > 0 && (
                  <Badge className="shrink-0">
                    {selectedCount.toLocaleString("ar-SA")} محدد
                  </Badge>
                )}
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                />
              </summary>
              <ul className="space-y-1.5 border-t bg-muted/25 p-2.5 sm:px-3">
                {request.orders.map(order => {
                  const key = mawasimAssignmentOrderKey(order);
                  const checked = selected.has(key);
                  const badge = orderBadge(order);
                  const locked =
                    !checked &&
                    (!order.selectable ||
                      selected.size >= MAWASIM_ASSIGNMENT_MAX_ORDERS);
                  return (
                    <li key={key}>
                      <label
                        className={cn(
                          "flex items-start gap-2.5 rounded-lg border bg-card px-2.5 py-2 text-sm transition-colors",
                          locked
                            ? "cursor-not-allowed"
                            : "cursor-pointer hover:border-primary/40 hover:bg-primary/5",
                          checked && "border-primary/55 bg-primary/5",
                          order.closed && "border-amber-500/20 bg-amber-500/5"
                        )}
                      >
                        <Checkbox
                          className="mt-1"
                          checked={checked}
                          disabled={locked}
                          onCheckedChange={value =>
                            onSelect(order, value === true)
                          }
                        />
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <bdi dir="ltr" className="break-all font-semibold">
                              {order.orderNumber}
                            </bdi>
                            <Badge variant="outline" className={badge.tone}>
                              {order.closed && (
                                <LockKeyhole aria-hidden="true" />
                              )}
                              {badge.label}
                            </Badge>
                          </span>
                          <span className="block break-words text-muted-foreground">
                            {order.labels.join("، ")}
                          </span>
                          {order.scheduledFor && (
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <CalendarDays
                                aria-hidden="true"
                                className="size-3.5"
                              />
                              الموعد الحالي{" "}
                              <bdi dir="ltr">{order.scheduledFor}</bdi>
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

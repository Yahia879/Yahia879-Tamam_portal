import { ChevronDown, ClipboardList } from "lucide-react";
import { Link } from "wouter";
import { MAWASIM_ASSIGN_WORK_ORDERS_PATH } from "@shared/mawasimAssignments";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../../../server/routers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MawasimGroupedOrdersPreview } from "./MawasimGroupedOrdersPreview";

type WorkOrderGroup =
  inferRouterOutputs<AppRouter>["mawasim"]["workOrderGroups"]["groups"][number];
const groupDate = new Intl.DateTimeFormat("ar-SA-u-ca-gregory", {
  dateStyle: "medium",
  timeZone: "Asia/Riyadh",
});

export function requestGroupPrintPath(group: WorkOrderGroup) {
  const first = group.orders[0];
  if (group.kind !== "request" || !first) return undefined;
  const query = new URLSearchParams({ mode: "merged" });
  for (const order of group.orders) query.append("orderId", order.workOrderId);
  return `/mawasim/requests/${first.seasonId}/${first.requestId}/print?${query}`;
}

export function MawasimWorkOrderGroupCards({
  groups,
}: {
  groups: readonly WorkOrderGroup[];
}) {
  return (
    <ul className="space-y-2">
      {groups.map(group => {
        const seasons = Array.from(
          new Set(group.orders.map(order => order.seasonTitle).filter(Boolean))
        );
        const seasonLabel = seasons.length > 1 ? "عدة مواسم" : seasons[0];
        const printPath =
          group.kind === "report" && group.orders[0]
            ? `${MAWASIM_ASSIGN_WORK_ORDERS_PATH}/${group.orders[0].seasonId}?reportId=${group.id}`
            : requestGroupPrintPath(group);
        return (
          <li key={group.id}>
            <details className="group overflow-hidden rounded-xl border bg-card shadow-xs open:border-primary/30">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 p-2.5 hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden sm:px-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <ClipboardList aria-hidden="true" className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
                    {group.kind === "assignment"
                      ? "تكليف مجمّع"
                      : group.kind === "report"
                        ? "تقرير أوامر العمل المدمج"
                        : "تقرير دمج داخل الطلب"}
                    <Badge variant="secondary" className="px-1.5">
                      {group.orders.length.toLocaleString("ar-SA")} أمر عمل
                    </Badge>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <time dateTime={group.createdAt}>
                      {groupDate.format(new Date(group.createdAt))}
                    </time>
                    {seasonLabel && <span>· {seasonLabel}</span>}
                    {group.assigneeName && (
                      <span>· المكلّف {group.assigneeName}</span>
                    )}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                />
              </summary>
              <div className="space-y-2 border-t bg-muted/20 p-2.5 sm:p-3">
                <MawasimGroupedOrdersPreview
                  orders={group.orders}
                  title="أوامر العمل ضمن الدمج"
                />
                {printPath && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={printPath}>عرض التقرير للطباعة</Link>
                  </Button>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

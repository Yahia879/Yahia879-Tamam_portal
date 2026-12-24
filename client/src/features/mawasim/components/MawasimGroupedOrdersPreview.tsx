import { Building2 } from "lucide-react";
import type { MawasimOrderPreviewEntry } from "@shared/mawasimAssignments";
import { mawasimAssignmentOrderKey } from "@shared/mawasimAssignments";

export function MawasimGroupedOrdersPreview({
  orders,
  title = "معاينة أمر العمل المدمج",
}: {
  orders: readonly MawasimOrderPreviewEntry[];
  title?: string;
}) {
  const mosques = new Map<string, MawasimOrderPreviewEntry[]>();
  for (const order of orders) {
    const key =
      order.mosqueId == null
        ? `request:${order.requestId}`
        : `mosque:${order.mosqueId}`;
    const entries = mosques.get(key);
    if (entries) entries.push(order);
    else mosques.set(key, [order]);
  }

  return (
    <section
      aria-label={title}
      className="min-w-0 space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4"
    >
      <h3 className="text-sm font-bold">{title}</h3>
      {orders.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          حدّد أوامر العمل لعرض المساجد والخدمات هنا.
        </p>
      ) : (
        Array.from(mosques, ([key, entries]) => (
          <section
            key={key}
            className="min-w-0 space-y-2 rounded-lg border bg-card p-3"
          >
            <h4 className="flex items-center gap-2 break-words text-sm font-bold">
              <Building2 className="size-4 shrink-0 text-primary" />
              {entries[0].mosqueName}
            </h4>
            <ul className="divide-y text-sm">
              {entries.map(order => (
                <li
                  key={mawasimAssignmentOrderKey(order)}
                  className="py-2 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap gap-x-2 text-xs font-medium text-muted-foreground">
                    <bdi>{order.orderNumber}</bdi>
                    <span>
                      طلب <bdi>#{order.requestId}</bdi>
                    </span>
                  </div>
                  <p className="mt-1 break-words">{order.labels.join("، ")}</p>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}

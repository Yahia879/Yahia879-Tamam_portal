import { Layers3, type LucideIcon } from "lucide-react";
import type { SeasonalExtraServiceItem, SeasonalService } from "@shared/mawasim";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { groupExtraServices } from "../utils/groupExtraServices";

type ServiceVisual = { icon: LucideIcon; iconBg: string };

export function MawasimExtraServicesCards({ items, visuals }: {
  items: readonly Pick<SeasonalExtraServiceItem, "category" | "title" | "unit" | "quantity">[];
  visuals: Record<SeasonalService, ServiceVisual>;
}) {
  const services = groupExtraServices(items);
  return (
    <section aria-labelledby="mawasim-extra-services-title" className="space-y-3">
      <div className="flex items-center gap-2.5 px-1">
        <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
          <Layers3 className="size-4" aria-hidden="true" />
        </span>
        <h2 id="mawasim-extra-services-title" className="text-base font-bold text-foreground">الخدمات الإضافية</h2>
      </div>
      {services.length ? (
        <ul className="grid max-h-[34rem] gap-3 overflow-y-auto p-1 sm:grid-cols-2 xl:grid-cols-3">
          {services.map(service => {
            const visual = service.category === "other" ? undefined : visuals[service.category];
            const Icon = visual?.icon ?? Layers3;
            return (
              <li className="min-w-0" key={service.id}>
                <Card className="h-full gap-3 rounded-2xl border-border/60 p-4 shadow-xs transition-colors hover:border-primary/35">
                  <div className="flex items-center gap-2.5">
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", visual?.iconBg ?? "bg-primary/10 text-primary")}>
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="min-w-0 break-words text-sm font-bold leading-snug text-foreground">{service.title}</h3>
                  </div>
                  <dl className="mt-auto rounded-xl bg-muted/45 px-3 py-2.5">
                    <dt className="text-xs text-muted-foreground">إجمالي الكمية</dt>
                    {Array.from(service.quantities, ([unit, quantity]) => (
                      <dd key={unit} className="mt-1 text-sm font-bold text-foreground tabular-nums">
                        <bdi>{quantity.toLocaleString("ar-SA", { maximumFractionDigits: 2 })}</bdi> {unit}
                      </dd>
                    ))}
                  </dl>
                </Card>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">لا توجد خدمات إضافية في هذا الموسم.</p>
      )}
    </section>
  );
}

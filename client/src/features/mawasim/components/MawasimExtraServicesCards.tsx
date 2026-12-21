import { ArrowUpLeft, Layers3, type LucideIcon } from "lucide-react";
import { Link } from "wouter";
import { normalizeSeasonalReviewStatus, seasonalStatusLabels, type SeasonalExtraExpenseEntry, type SeasonalService } from "@shared/mawasim";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type ServiceVisual = { icon: LucideIcon; iconBg: string };

export function MawasimExtraServicesCards({ seasonId, items, visuals }: {
  seasonId: number;
  items: SeasonalExtraExpenseEntry[];
  visuals: Record<SeasonalService, ServiceVisual>;
}) {
  return (
    <section aria-labelledby="mawasim-extra-services-title" className="space-y-3">
      <div className="flex items-center gap-2.5 px-1">
        <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
          <Layers3 className="size-4" aria-hidden="true" />
        </span>
        <h2 id="mawasim-extra-services-title" className="text-base font-bold text-foreground">الخدمات الإضافية</h2>
      </div>
      {items.length ? (
        <ul className="grid max-h-[34rem] gap-3 overflow-y-auto p-1 sm:grid-cols-2 xl:grid-cols-3">
          {items.map(item => {
            const visual = item.category === "other" ? undefined : visuals[item.category];
            const Icon = visual?.icon ?? Layers3;
            const status = normalizeSeasonalReviewStatus(item.requestStatus);
            return (
              <li className="min-w-0" key={`${item.requestId}-${item.id}`}>
                <Card className="h-full gap-3 rounded-2xl border-border/60 p-4 shadow-xs transition-colors hover:border-primary/35">
                  <div className="flex items-start gap-2.5">
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", visual?.iconBg ?? "bg-primary/10 text-primary")}>
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-sm font-bold leading-snug text-foreground">{item.title}</h3>
                      <Link href={`/mawasim/requests/${seasonId}/${item.requestId}`} className="mt-1 inline-flex max-w-full items-start gap-1 text-xs font-medium text-primary hover:underline">
                        <span className="break-words">{item.mosqueName} <bdi className="text-muted-foreground">#{item.requestId}</bdi></span>
                        <ArrowUpLeft className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/45 px-3 py-2.5">
                    <p className="text-xs text-muted-foreground">
                      الكمية <strong className="ms-1 text-sm font-bold text-foreground tabular-nums">
                        <bdi>{item.quantity.toLocaleString("ar-SA", { maximumFractionDigits: 2 })}</bdi> {item.unit}
                      </strong>
                    </p>
                    <Badge variant="outline" className="rounded-md bg-background text-[11px] font-semibold">الطلب {seasonalStatusLabels[status]}</Badge>
                  </div>
                  {item.notes && <p className="break-words text-xs leading-relaxed text-muted-foreground">{item.notes}</p>}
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

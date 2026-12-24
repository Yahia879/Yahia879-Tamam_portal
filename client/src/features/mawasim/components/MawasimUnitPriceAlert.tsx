import { AlertTriangle } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { seasonalServices, type SeasonalService } from "@shared/mawasim";

export function MawasimUnitPriceAlert({ services, settingsUrl }: {
  services: readonly SeasonalService[];
  settingsUrl?: string;
}) {
  if (!services.length) return null;

  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" />
        <div className="space-y-1">
          <p className="text-sm font-bold">أسعار وحدات الخدمات غير مكتملة</p>
          <p className="text-xs">أدخل سعر وحدة موجباً لكل خدمة في إعدادات الموسم، بما فيها الخدمات غير المفعّلة.</p>
          <p className="text-xs font-semibold">{services.map(service => seasonalServices[service].label).join("، ")}</p>
        </div>
      </div>
      {settingsUrl && <Button asChild variant="outline" size="sm"><Link href={settingsUrl}>استكمال أسعار الوحدات</Link></Button>}
    </div>
  );
}
